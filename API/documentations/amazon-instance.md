# Operación de la instancia de producción

Esta guía describe cómo está montada la instancia EC2 que corre la API y la base de datos, y cómo revisarla y actualizarla sin interrumpir la recepción de reportes. La instancia no se actualiza sola: cada cambio mergeado en `master` llega a producción solo cuando alguien lo despliega a mano siguiendo estos pasos.

Los valores sensibles (IP, ruta de la llave, contraseñas, correos) no se escriben en este repositorio, que es público. Donde aparecen `<IP_PUBLICA>`, `<ruta-a-la-llave.pem>` o `<DB_USERNAME>`, se deben reemplazar por los valores que tiene la persona responsable del proyecto.

## Cómo está montada

La instancia tiene menos de 1 GB de RAM y un swap de 2 GB, así que cualquier consulta o proceso que cargue muchos datos en memoria puede dejarla sin responder. Sobre ella corren los siguientes componentes:

| Componente | Dónde | Notas |
|---|---|---|
| Nginx | Host, puertos 80 y 443 | Termina TLS con certificados de Certbot y reenvía `promedicionbackend.com` a `localhost:3000` |
| `api` | Contenedor Docker | Express con `node src/server.js`. El código se monta desde `~/WellProject/API` como volumen. Healthcheck en `/health` |
| `wellproject-db-1` | Contenedor Docker | PostgreSQL 14, base `db-well`, volumen persistente |

El `docker-compose.yml` publica los puertos 3000 y 5432 en todas las interfaces del host, y Docker se salta las reglas de firewall del sistema operativo (ufw). Por eso el security group de AWS es la única barrera de red que los separa de internet: debe aceptar solo 22, 80 y 443, y nunca abrir 3000 ni 5432.

El frontend no vive en esta instancia. Se sirve desde S3 y CloudFront, y su despliegue está documentado en el repositorio `WellProjectFront`, en `documentations/deployment.md`.

### Variables de entorno

Hay dos archivos de entorno en la instancia, ninguno versionado:

1. `~/WellProject/.env`, que docker-compose inyecta en el contenedor `api` al crearlo. Contiene la conexión a la base.
2. `~/WellProject/API/.env`, que la API lee con `dotenv` al arrancar. Contiene, entre otras, `JWT_SECRET`, las credenciales de correo, y la programación de la alerta y del reintento a la DGA (`ALERT_CRON_SCHEDULE`, `DGA_RETRY_CRON_SCHEDULE`, `CRON_TIMEZONE`).

Algunas variables están repetidas en los dos archivos (las `DB_*`, `API_PORT` y `NODE_ENV`). Como `dotenv` no sobrescribe variables que ya existen, en esos casos gana el valor de `~/WellProject/.env`, y cambiarlas en `API/.env` no tiene efecto. La forma de aplicar un cambio también depende del archivo, como se explica en "Aplicar cambios de entorno".

Para revisar qué variables existen sin mostrar sus valores, ni los comentarios del archivo, se puede usar:

```sh
grep -oE '^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=' ~/WellProject/API/.env | tr -d ' ='
```

## Acceso

```sh
ssh -i <ruta-a-la-llave.pem> ubuntu@<IP_PUBLICA>
```

La llave debe tener permisos `600`; de lo contrario SSH la rechaza. El acceso por contraseña está deshabilitado.

## Revisiones de solo lectura

Antes de desplegar, o cuando algo parece fallar, conviene partir por revisiones que no cambian nada. La primera confirma qué versión del código está en disco y si hay cambios locales:

```sh
cd ~/WellProject
git log -1 --format='%h %cd %s' --date=short
git status -sb
```

`git status` no debe mostrar cambios en archivos versionados. La única excepción conocida es `SENDER/wellproject/config/schedule.rb`, mientras no se haga el retiro del SENDER (ver "Retirar el SENDER (una sola vez)"). Los archivos sin seguimiento conocidos, como los respaldos antiguos de `API/.env`, pueden quedarse. Cualquier cambio en un archivo versionado hay que entenderlo antes de desplegar.

La segunda revisión muestra el estado de los contenedores y desde cuándo corren:

```sh
sudo docker ps --format '{{.Names}}  {{.Status}}  {{.Ports}}'
```

Que el commit en disco sea el correcto no garantiza que el proceso lo haya cargado. Para comprobarlo, se compara la hora de inicio del proceso de Node con la del último despliegue:

```sh
sudo docker exec api sh -c 'ps -o pid,etime,args | grep "node src/server.js" | grep -v grep'
```

Los logs de la API incluyen el cuerpo de cada reporte recibido, así que conviene filtrarlos. Este comando muestra las respuestas de la DGA y los errores de la última hora:

```sh
sudo docker logs api --since 1h 2>&1 | grep -aE '\[dga\]|"level":"(error|fatal)"|\[scheduler\]'
```

Por último, para revisar la memoria y el disco:

```sh
free -m; df -h /; sudo du -sh /var/lib/docker/containers
```

### Consultas a la base

La base guarda datos reales de clientes. Para revisarla sin riesgo de modificarla, la sesión se abre en modo solo lectura y con un límite de tiempo por consulta. Así, un `UPDATE` o `DELETE` escrito por error es rechazado por Postgres, y una consulta pesada se corta antes de afectar la instancia:

```sh
sudo docker exec -it -e PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=30000" \
  wellproject-db-1 psql -U <DB_USERNAME> -d db-well
```

La tabla `"wellData"` crece con cada reporte y no tiene índices por `code` ni por `createdAt`, de modo que las consultas sobre ella recorren la tabla completa. Filtrar por fecha no evita ese recorrido, pero sí reduce lo que la consulta agrupa y devuelve, que es lo que consume memoria. Por eso deben ir siempre filtradas por fecha y nunca hacer `SELECT *` sin límite. Algunas consultas útiles son las siguientes:

```sql
-- Migraciones aplicadas
SELECT count(*), max(name) FROM "SequelizeMeta";

-- Último reporte y último envío aceptado por pozo, en los últimos 7 días
SELECT w.code, w.name, w."isActived",
  max(d."createdAt") AS ultimo_reporte,
  max(d."createdAt") FILTER (WHERE d.sent) AS ultimo_envio
FROM wells w
LEFT JOIN "wellData" d ON d.code = w.code AND d."createdAt" > now() - interval '7 days'
GROUP BY 1, 2, 3 ORDER BY 1;

-- Recibidos y enviados por día
SELECT "createdAt"::date AS dia, count(*) AS recibidos, count(*) FILTER (WHERE sent) AS enviados
FROM "wellData" WHERE "createdAt" > now() - interval '10 days' GROUP BY 1 ORDER BY 1;
```

Al leer el último resultado hay que considerar que los pozos pueden enviar más de un reporte por hora y la DGA rechaza los siguientes con el mensaje "Ya existe un registro en esa fecha, hora para la obra". Como la hora sí quedó registrada, la API marca ese reporte como enviado y lo deja en el log como `se marca como enviado`. Los reportes rechazados así antes del PR #97 (noviembre de 2026) siguen con `sent = false`, de modo que en los datos históricos una proporción alta de reportes no enviados no indica por sí sola una pérdida.

## Desplegar la API

El código de la API se monta como volumen, pero la API corre con `node` y no recarga sola: después de actualizar los archivos sigue corriendo la versión anterior hasta que se reinicia el contenedor (paso 9). Al reiniciar, `server.js` deja de aceptar conexiones y espera hasta 13 segundos a que terminen las peticiones en curso, y Docker le da 15 antes de forzar el cierre, siempre que se use `restart -t 15`: en docker-compose 2.17, `restart` usa 10 segundos si no se indica. Aun así, durante unos segundos la API no responde, y un reporte que llegue en ese momento puede perderse si el dispositivo no reintenta. Antes de desplegar conviene revisar en los logs en qué minutos reportan los pozos y elegir un momento lejano a ellos, y también evitar las 08:00, la hora del chequeo diario de alertas.

La instancia no tiene una llave registrada en GitHub, por lo que `git pull origin master` falla con un error de permisos. Como el repositorio es público, los cambios se bajan por HTTPS sin credenciales y sin modificar el remoto configurado. El procedimiento es el siguiente:

1. Anotar el commit actual, que es el punto de retorno si algo falla:

   ```sh
   cd ~/WellProject
   echo "$(date -u +%FT%TZ) antes=$(git rev-parse HEAD)" >> ~/deploys.log
   ```

2. Bajar `master` sin aplicarlo todavía y revisar qué va a cambiar:

   ```sh
   git fetch https://github.com/Emiliax16/WellProject.git master
   git log --oneline HEAD..FETCH_HEAD
   git diff --stat HEAD FETCH_HEAD
   ```

3. Comprobar que ningún archivo nuevo del despliegue exista ya sin versionar en la instancia. Este comando los lista; si imprime algo, ese archivo se mueve a un respaldo fuera del repositorio antes de seguir. No se usa con `set -e`, porque el último `[ -e ]` falso cortaría el script:

   ```sh
   git diff --name-only --diff-filter=A HEAD FETCH_HEAD | while read f; do if [ -e "$f" ]; then echo "choca: $f"; fi; done
   ```

   Si el despliegue es el que elimina el SENDER, antes del merge hay que seguir la sección "Retirar el SENDER (una sola vez)": la instancia tiene un cambio local en un archivo que ese despliegue borra, y sin ese paso el merge aborta.

4. Revisar si el cambio trae migraciones nuevas o cambios de dependencias:

   ```sh
   git diff --stat HEAD FETCH_HEAD -- API/migrations API/package.json API/package-lock.json docker-compose.yml API/development.Dockerfile
   ```

5. **Solo si hay migraciones:** respaldar la base ahora, antes de aplicar el código. Si el respaldo falla, no se sigue:

   ```sh
   ( umask 077
     sudo docker exec wellproject-db-1 pg_dump -U <DB_USERNAME> -d db-well -Fc > ~/respaldo-$(date +%F).dump \
       && sudo docker exec -i wellproject-db-1 pg_restore -l < ~/respaldo-$(date +%F).dump > /dev/null \
       && echo "respaldo OK" )
   ```

   El respaldo contiene las credenciales DGA de los pozos en texto plano. Por eso se crea con permisos solo para el dueño y se borra cuando ya no sea necesario. El `umask` va entre paréntesis para que no afecte a los archivos que Git escribe en el paso siguiente.

6. Aplicar el cambio. `--ff-only` evita que Git cree un merge si la instancia divergió de `master`:

   ```sh
   git merge --ff-only FETCH_HEAD
   ```

7. **Solo si hay migraciones:** aplicarlas inmediatamente después del merge. Se fija la versión de `sequelize-cli` porque no está en `package.json`, y sin versión `npx` descargaría y ejecutaría la última que exista en npm:

   ```sh
   sudo docker exec api npx sequelize-cli@6.6.5 db:migrate:status
   sudo docker exec api npx sequelize-cli@6.6.5 db:migrate
   ```

8. **Solo si cambiaron `package.json`, `package-lock.json`, `docker-compose.yml` o `development.Dockerfile`:** reconstruir la imagen y recrear el contenedor con un volumen de `node_modules` nuevo (`-V`). De lo contrario, el contenedor sigue usando las dependencias antiguas. Se hace en dos etapas para elegir el momento del corte.

   Antes de construir, revisar que haya espacio en disco y etiquetar la imagen actual como `wellproject-api:anterior`, para poder volver atrás sin reconstruir. Si el paso 8 se repite en el mismo despliegue, no se vuelve a etiquetar, porque la etiqueta quedaría en la imagen nueva. Luego construir la imagen nueva, mientras la versión anterior sigue atendiendo:

   ```sh
   df -h /
   sudo docker tag $(sudo docker inspect --type container --format '{{.Image}}' api) wellproject-api:anterior
   sudo docker-compose build api
   ```

   El comando siguiente recrea el contenedor, y durante unos segundos la API no responde. Se ejecuta en un momento sin reportes de pozos, elegido como se indica al inicio de esta sección. `--force-recreate` asegura que el contenedor se recree aunque docker-compose no detecte el cambio de imagen. El contenedor nuevo ya arranca con el código nuevo, así que en este caso se salta el paso 9:

   ```sh
   sudo docker-compose up -d -V --force-recreate --no-deps api
   ```

   No se usa `up -d --build`, porque recrea el contenedor apenas termina el build, en un momento que no se elige y que puede coincidir con el reporte de un pozo. Como en el resto de la guía, nunca se usa `docker-compose down` ni `up -d` sin `--no-deps`.

9. Reiniciar la API para que cargue el código nuevo. `-t 15` le da a las peticiones en curso el margen completo:

   ```sh
   sudo docker-compose restart -t 15 api
   ```

10. Verificar que la API arrancó, que está sana y que vuelve a recibir reportes:

    ```sh
    sudo docker logs api --since 2m 2>&1 | grep -aE 'Escuchando|scheduler|Error|fatal'
    sudo docker ps --filter name=api --format '{{.Names}} {{.Status}}'   # debe decir (healthy)
    ```

    Luego, esperar al siguiente reporte de un pozo y confirmar que aparece una línea `[dga]`.

11. Registrar el commit nuevo con `echo "despues=$(git rev-parse HEAD)" >> ~/deploys.log`.

### Volver atrás

Si el despliegue que se revierte es el que eliminó el SENDER, antes de cualquier comando de docker-compose hay que seguir "Si hay que volver atrás" en la sección "Retirar el SENDER (una sola vez)".

Para volver atrás se mueve el repositorio al commit anotado en `~/deploys.log`. Antes hay que deshacer lo que el despliegue haya hecho fuera del código, en este orden:

1. Si se aplicaron migraciones, revertirlas mientras los archivos de migración todavía existen, con `sudo docker exec api npx sequelize-cli@6.6.5 db:migrate:undo` (una vez por migración aplicada). Si eso falla, la base se restaura desde el respaldo del paso 5. Restaurar sobre la base en uso exige detener antes la API (`sudo docker-compose stop api`) y reemplaza todos los datos, incluidos los reportes recibidos después del respaldo:

   ```sh
   sudo docker exec -i wellproject-db-1 pg_restore -U <DB_USERNAME> -d db-well --clean --if-exists < ~/respaldo-<fecha>.dump
   sudo docker-compose start api
   ```
2. Mover el código. `--keep` conserva los cambios locales que no forman parte del despliegue y aborta si alguno chocaría:

   ```sh
   git reset --keep <commit-anterior>
   ```

3. Si el despliegue había cambiado dependencias, volver a la imagen que se etiquetó en el paso 8 y recrear el contenedor en un momento sin reportes de pozos. No hace falta reconstruir:

   ```sh
   sudo docker tag wellproject-api:anterior wellproject-api:latest
   sudo docker-compose up -d -V --force-recreate --no-deps api
   ```

   Si esa etiqueta no existe, se ejecutan `sudo docker-compose build api` y luego `sudo docker-compose up -d -V --force-recreate --no-deps api` sobre el código ya revertido.

   Si el despliegue no había cambiado dependencias, basta con reiniciar la API para que cargue el código anterior: `sudo docker-compose restart -t 15 api`.

### Aplicar cambios de entorno

La forma de aplicar un cambio de variables depende del archivo. Para `API/.env` basta con reiniciar el proceso, porque `dotenv` lo vuelve a leer al arrancar:

```sh
sudo docker-compose restart -t 15 api
```

Para `~/WellProject/.env`, en cambio, `restart` no sirve: docker-compose lee ese archivo al crear el contenedor, así que hay que recrearlo:

```sh
sudo docker-compose up -d --no-deps api
```

En ningún caso se debe usar `docker-compose down` para esto, porque detiene también Postgres.

Tampoco se debe usar `docker-compose up -d` sin nombrar el servicio y sin `--no-deps`. Si la configuración de `db` en `docker-compose.yml` difiere de la de su contenedor, la recrea, y la base se detiene en medio del tráfico. Siempre `up -d --no-deps <servicio>`.

### Salud de la API

`GET /health` responde `200 {"status":"ok"}` si la API está viva y la base responde, y `503` si no. Es pública y no devuelve detalles. Docker la consulta cada minuto, y `docker ps` muestra el resultado como `(healthy)` o `(unhealthy)`.

Un contenedor `unhealthy` no se reinicia solo: docker-compose solo informa el estado. Lo que sí se reinicia solo es un proceso que termina, porque la API corre con `node` y el contenedor tiene `restart: unless-stopped`. Para enterarse de una caída sin estar mirando la instancia, conviene configurar un monitor externo gratuito, por ejemplo UptimeRobot, que consulte `https://promedicionbackend.com/health` cada pocos minutos y avise por correo.

### Cambio a `node`, healthcheck y rotación de logs (una sola vez)

Hasta noviembre de 2026 la API corría con nodemon, el contenedor no tenía healthcheck y los logs no rotaban. Esos cambios están en `docker-compose.yml` y solo se aplican al recrear cada contenedor:

1. **`api`:** se recrea con el paso 8 del despliegue, porque el mismo cambio movió dependencias en `package.json`. Al recrearlo se elimina el log anterior, que llegó a pesar 3 GB.
2. **`db`:** su nuevo margen de apagado (60 s) y la rotación de logs se aplican al recrearla. El contenedor actual todavía tiene el margen de 3 s, así que antes hay que detenerla a mano con un margen amplio, en un momento sin tráfico: `sudo docker stop -t 60 wellproject-db-1 && sudo docker-compose up -d --no-deps db`. Mientras tanto la API responde error.

## Reintento diario a la DGA

La API reenvía una vez al día, a las 03:00 de `CRON_TIMEZONE`, los reportes de días anteriores que la DGA no aceptó, hasta 35 días hacia atrás. Envía una medición por pozo y hora, con 5 minutos entre cada envío, como pide el documento de transmisión de la DGA, y como máximo 250 por corrida. Primero van las mediciones de ayer y después las más antiguas. El detalle de qué reportes toma está en `src/jobs/dga-retry.js`. Reemplaza al SENDER.

Cada corrida deja estas líneas en el log de la API:

```sh
sudo docker logs api --since 24h 2>&1 | grep -aE '\[reintento-dga\]|reintento a la DGA'
```

La primera dice cuántas mediciones quedaron pendientes y la última resume cuántas aceptó la DGA, cuántas fallaron y cuántas se omitieron porque se enviaron o el pozo se desactivó mientras esperaban su turno. Cada falla aparece como `falló el reintento del reporte` con la obra, la fecha, la hora y el motivo, sin credenciales.

Como el job vive dentro del proceso de la API, un reinicio a mitad de una corrida la corta. No queda nada a medias: lo que falte se toma al día siguiente. Por eso conviene no desplegar entre las 03:00 y el fin de la corrida si hay muchos pendientes. La hora se cambia con `DGA_RETRY_CRON_SCHEDULE` en `API/.env`, seguida de un `restart -t 15 api`.

## Retirar el SENDER (una sola vez)

El SENDER era un servicio en Rails que reintentaba los envíos fallidos a la DGA llamando a `/fetchUnsentReports` y `/repostToDGA` con una clave interna. Su cron no corría desde marzo de 2025 y quedó reemplazado por el reintento diario de la API. El despliegue que lo elimina del repositorio requiere pasos antes y después del procedimiento de "Desplegar la API".

### Antes del merge

Estos pasos van después del paso 5 de "Desplegar la API" (respaldo de la base) y antes del merge del paso 6. Ninguno corta el servicio.

1. Revisar cuánto pesa la carpeta y si tiene archivos de otro dueño. Si el segundo comando imprime algo, los comandos `tar` y `rm` de esta sección se ejecutan con `sudo`:

   ```sh
   cd ~/WellProject
   du -sh SENDER
   find SENDER ! -user "$(id -un)" | head
   ```

2. Respaldar la carpeta completa, incluidos los archivos sin seguimiento y su `.env`, con permisos solo para el dueño, y comprobar que el respaldo se puede leer entero:

   ```sh
   ( umask 077 && tar czf ~/sender-respaldo-$(date +%F).tgz SENDER ) \
     && tar tzf ~/sender-respaldo-$(date +%F).tgz > /dev/null && echo "respaldo OK"
   ```

3. Detener y eliminar el contenedor. Detenerlo basta para que no vuelva a levantarse; eliminarlo además libera su imagen y evita que docker-compose avise de un contenedor huérfano:

   ```sh
   sudo docker stop sender && sudo docker rm sender
   ```

4. Quitar `INTERNAL_API_KEY` de `~/WellProject/API/.env`, que ya no la usa nadie. El archivo es de `root`, así que se edita con `sudo`. El respaldo que deja `sed` tiene todos los secretos, así que se mueve fuera del repositorio con permisos 600: dentro quedaría a la vista en `git status` y se copiaría a la imagen en el próximo build. La API en curso ya cargó su entorno, así que el cambio se aplica recién con el reinicio del despliegue:

   ```sh
   sudo sed -i.bak-sender '/^[[:space:]]*INTERNAL_API_KEY[[:space:]]*=/d' ~/WellProject/API/.env
   sudo mv ~/WellProject/API/.env.bak-sender ~/API.env.bak-sender-$(date +%F)
   sudo chmod 600 ~/API.env.bak-sender-$(date +%F)
   ls -la ~/WellProject/API/.env    # debe seguir siendo de root
   ```

5. Descartar el cambio local de `SENDER/wellproject/config/schedule.rb`, que ya quedó en el respaldo. El despliegue borra ese archivo, y con el cambio local el merge aborta:

   ```sh
   git checkout -- SENDER/wellproject/config/schedule.rb
   ```

Con eso se sigue con el merge y el resto de "Desplegar la API". Si el único cambio de `docker-compose.yml` es la eliminación del servicio `sender`, no hace falta reconstruir la imagen (paso 8): basta con el reinicio del paso 9. El paso 8 sigue aplicando si cambiaron las dependencias o el Dockerfile.

### Después del despliegue

Estos pasos van después de la verificación del paso 10.

6. Borrar lo que quede de la carpeta, que después del merge tiene solo archivos sin seguimiento (`bundle/`, `log/`, `.env` y otros). El comando comprueba antes que está dentro del repositorio y que git ya no versiona nada bajo `SENDER`; si no, no borra nada:

   ```sh
   cd ~/WellProject && git rev-parse --git-dir > /dev/null && [ -z "$(git ls-files SENDER)" ] \
     && rm -rf ~/WellProject/SENDER || echo "SENDER sigue versionado o no es el repositorio: revisar antes de borrar"
   ```

7. Opcionalmente, liberar los cerca de 840 MB de la imagen. Su nombre depende de la versión de docker-compose que la construyó, así que se revisa antes:

   ```sh
   sudo docker images | grep -i sender
   sudo docker rmi <nombre de la imagen>
   ```

8. Verificar que el contenedor ya no existe y que las rutas del SENDER responden 404:

   ```sh
   sudo docker ps -a --format '{{.Names}}' | grep -c sender    # debe imprimir 0
   curl -s -o /dev/null -w "%{http_code}\n" https://promedicionbackend.com/fetchUnsentReports    # 404
   ```

### Si hay que volver atrás

El código está en el historial de git y la configuración local, en el respaldo del paso 2. El `docker-compose.yml` anterior al retiro apunta a `SENDER/wellproject/.env`, y docker-compose falla si ese archivo no existe. Por eso, después del `git reset --keep` y **antes de cualquier comando de docker-compose**, hay que restaurarlo desde el respaldo:

```sh
cd ~/WellProject && tar xzf ~/sender-respaldo-<fecha>.tgz SENDER/wellproject/.env
```

## Actualizar PostgreSQL a la 14.25 (una sola vez)

Hasta diciembre de 2026 la base corría con la imagen `postgres:14.11-alpine3.19`, cuya versión es de febrero de 2024. La rama 14 de PostgreSQL publicó su última versión, la 14.25, en noviembre de 2026, y `docker-compose.yml` fija ahora `postgres:14.25-alpine3.24` (#112).

Las versiones menores de una misma rama usan el mismo formato de datos, así que no hay migración: basta con recrear el contenedor `db` sobre el mismo volumen `postgres_data`, y volver atrás es el mismo cambio en sentido inverso.

Este cambio no deja la base con soporte, porque la rama 14 ya no recibe parches. La migración a una versión con soporte sí cambia el formato de los datos y se planifica aparte en el mismo issue.

Mientras el contenedor se recrea, la base no responde y la API devuelve error, así que un reporte que llegue en ese momento puede perderse si el dispositivo no reintenta. Por eso el corte se hace en una ventana sin reportes, elegida igual que en "Desplegar la API": revisando en los logs en qué minutos reportan los pozos y lejos de las 03:00 (reintento a la DGA) y de las 08:00 (alerta diaria).

Las notas de versión de la 14.12 a la 14.25 piden pasos manuales en algunos casos: un script por el CVE-2024-4317 para las estadísticas extendidas, REINDEX de índices que no son btree, de índices btree sobre columnas `bpchar` y de índices de extensiones, recrear foreign keys de tablas particionadas y ajustar la configuración si hay replicación lógica.

El esquema de la API no tiene nada de eso: solo índices btree, sin columnas `bpchar` ni `char(n)`, sin tablas particionadas, sin estadísticas extendidas, sin extensiones aparte de `plpgsql` y sin replicación lógica. La consulta del primer paso lo confirma en producción.

Tampoco hace falta REINDEX por el cambio de Alpine 3.19 a 3.24. Las dos imágenes usan musl, que ordena el texto por código Unicode aunque la base use el locale `en_US.utf8`, y ese orden no cambia de musl 1.2.4 a 1.2.6.

Una imagen basada en Debian (glibc), o una versión futura de musl que implemente collation, ordena distinto. Si el paso 2 de #112 cambia de imagen con `pg_upgrade`, habrá que reconstruir todos los índices de texto, como los únicos de correo, código de pozo, RUT de empresa y el de código, fecha y hora de `"wellData"`. Con `pg_dump` y `pg_restore` los índices se reconstruyen solos.

### Antes del corte

Estos pasos no cortan el servicio.

1. Confirmar en una sesión de solo lectura que el esquema no tiene nada que las notas de versión pidan revisar. Debe responder `0|0|0|0|0|0`; si algún número no es 0, no se sigue hasta revisar la nota de versión que corresponda:

   ```sh
   sudo docker exec -e PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=30000" wellproject-db-1 \
     psql -U <DB_USERNAME> -d db-well -Atc "SELECT
       (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am a ON a.oid = c.relam JOIN pg_namespace n ON n.oid = c.relnamespace WHERE a.amname <> 'btree' AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')),
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND data_type = 'character'),
       (SELECT count(*) FROM pg_partitioned_table),
       (SELECT count(*) FROM pg_statistic_ext),
       (SELECT count(*) FROM pg_extension WHERE extname <> 'plpgsql'),
       (SELECT count(*) FROM pg_replication_slots) + (SELECT count(*) FROM pg_publication)"
   ```

2. Respaldar la base y comprobar que el respaldo se puede leer, con el mismo comando del paso 5 de "Desplegar la API". Antes conviene revisar con `df -h /` que quede espacio para el respaldo y para la imagen nueva. Si el respaldo falla, no se sigue:

   ```sh
   cd ~/WellProject
   ( umask 077
     sudo docker exec wellproject-db-1 pg_dump -U <DB_USERNAME> -d db-well -Fc > ~/respaldo-$(date +%F).dump \
       && sudo docker exec -i wellproject-db-1 pg_restore -l < ~/respaldo-$(date +%F).dump > /dev/null \
       && echo "respaldo OK" )
   ```

   Igual que en el despliegue, el respaldo contiene las credenciales DGA de los pozos en texto plano, así que se borra cuando ya no sea necesario.

3. Crear un snapshot del volumen EBS de la instancia desde la consola de AWS (EC2, Volumes, el volumen de la instancia, Actions, Create snapshot) y esperar a que quede en estado `Completed`. Se toma con todo corriendo: para Postgres equivale a un corte de luz, del que se recupera solo al arrancar.

   Es la vía de recuperación si se daña el volumen de Docker, mientras que el respaldo del paso 2 sirve para restaurar solo la base. El snapshot tiene costo, así que se puede borrar cuando la actualización lleve unos días sin problemas.

4. Seguir los pasos 1 a 4 de "Desplegar la API" (anotar el commit actual en `~/deploys.log`, bajar `master` y revisar qué cambia) y aplicar el cambio:

   ```sh
   git merge --ff-only FETCH_HEAD
   ```

   El merge solo cambia archivos: la base sigue corriendo con la imagen anterior hasta el paso 7. El cambio de `docker-compose.yml` toca solo el servicio `db`, así que no obliga a reconstruir la API (paso 8 del despliegue). Si el despliegue no trae otros cambios, la API tampoco necesita el reinicio del paso 9; si los trae, se completan los pasos 7 a 10 del despliegue antes de seguir.

5. Descargar la imagen nueva. Solo la descarga: el contenedor en uso no cambia y no hay corte:

   ```sh
   sudo docker-compose pull db
   sudo docker images postgres    # debe aparecer 14.25-alpine3.24, junto a la 14.11-alpine3.19
   ```

   La imagen anterior no se borra hasta que la actualización lleve unos días sin problemas, porque es la que usa la vuelta atrás.

### Corte, en la ventana sin reportes

6. Anotar los conteos de las tablas principales en una sesión de solo lectura. Se toman recién ahora, justo antes de detener la base, porque `"wellData"` crece con cada reporte:

   ```sh
   sudo docker exec -e PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=30000" wellproject-db-1 \
     psql -U <DB_USERNAME> -d db-well -c 'SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM clients) AS clients,
       (SELECT count(*) FROM wells) AS wells, (SELECT count(*) FROM "wellData") AS "wellData"' > ~/conteos-antes.txt
   cat ~/conteos-antes.txt
   ```

7. Detener la base con un margen amplio y recrearla con la imagen nueva:

   ```sh
   sudo docker stop -t 60 wellproject-db-1 && sudo docker-compose up -d --no-deps db
   ```

   `stop -t 60` le da a Postgres el tiempo para cerrar limpio, sin depender del margen con que se creó el contenedor actual. `--no-deps` evita que docker-compose toque la API. Como en el resto de la guía, aquí tampoco se usa `docker-compose down` ni `up -d` sin `--no-deps`, ni `docker volume prune` (ver "Problemas conocidos").

### Verificación

8. Revisar que Postgres arrancó con los datos existentes y sin errores. En el log deben aparecer `Skipping initialization`, que indica que usó el directorio de datos que ya existía, `starting PostgreSQL 14.25` y `database system is ready to accept connections`, sin líneas `FATAL` ni `PANIC`.

   También debe aparecer `database system was shut down at`, que confirma que la base anterior cerró limpio; `was interrupted` indicaría que se recuperó de un corte:

   ```sh
   sudo docker logs wellproject-db-1 2>&1 | grep -E 'Skipping|shut down at|interrupted|starting PostgreSQL|ready to accept|FATAL|PANIC'
   sudo docker exec wellproject-db-1 psql -U <DB_USERNAME> -d db-well -Atc 'SELECT version()'    # PostgreSQL 14.25
   ```

9. Repetir los conteos del paso 6, cambiando el archivo de destino por `~/conteos-despues.txt`, y compararlos:

   ```sh
   diff ~/conteos-antes.txt ~/conteos-despues.txt && echo "conteos iguales"
   ```

   Si entre ambos conteos llegó un reporte, `"wellData"` sube en esa cantidad. Cualquier otra diferencia es motivo para detenerse y revisar antes de seguir.

10. Confirmar que la API volvió a conectarse a la base. No hace falta reiniciarla: Sequelize descarta las conexiones cortadas y abre otras, así que la primera consulta después del corte puede fallar y las siguientes responden:

    ```sh
    curl -s -o /dev/null -w "%{http_code}\n" https://promedicionbackend.com/health    # 200
    ```

    Solo si `/health` sigue respondiendo 503 después de un minuto, se reinicia la API con `sudo docker-compose restart -t 15 api` y se vuelve a comprobar.

11. Esperar al siguiente reporte de cada pozo activo, confirmar que aparece una línea `[dga]` en el log de la API y que el reporte quedó guardado, con la consulta de último reporte por pozo de "Consultas a la base". Luego, registrar el commit nuevo con `echo "despues=$(git rev-parse HEAD)" >> ~/deploys.log`.

### Volver atrás

Como la 14.11 lee el mismo formato de datos, volver atrás no requiere restaurar nada. Se mueve el código al commit anotado en `~/deploys.log` y se recrea el contenedor con la imagen anterior, con los mismos dos comandos del paso 7:

```sh
cd ~/WellProject
git reset --keep <commit-anterior>
sudo docker stop -t 60 wellproject-db-1 && sudo docker-compose up -d --no-deps db
```

Después se repite la verificación de los pasos 8 a 11, esperando `PostgreSQL 14.11`, y en el último paso se registra `rollback=` en lugar de `despues=`. El respaldo del paso 2 y el snapshot del paso 3 solo hacen falta si la base no arranca o los datos no coinciden. Restaurar el respaldo reemplaza todos los datos, incluidos los reportes recibidos después de tomarlo, como se explica en "Volver atrás" de "Desplegar la API".

## Alertas de monitoreo

La API ejecuta un job interno una vez al día, a las 08:00 de `CRON_TIMEZONE`, que revisa qué pozos activos llevan más de 6 horas sin reportar y qué mediciones no llegaron a la DGA. Envía el correo si algún pozo pasó a ese estado desde el chequeo anterior o si alguna medición de ayer sigue sin aceptarse (ver más abajo). Los pozos que ya estaban caídos, por ejemplo por una falla de hardware conocida, aparecen al final del correo como recordatorio, pero no lo disparan por sí solos.

La hora se configura con `ALERT_CRON_SCHEDULE` en `API/.env` (por defecto, `0 8 * * *`). La lógica de "pasó a rojo en las últimas 24 horas" asume un chequeo diario: con una programación más frecuente, cada pozo se repetiría en 3 o 4 correos, y la API lo advierte en el log al arrancar. Hasta noviembre de 2026, producción tenía `0 0,8,16 * * *` en `API/.env`; ese valor manda sobre el del código, así que hay que cambiarlo a `0 8 * * *`, o quitar la línea, y reiniciar la API.

La alerta tiene que correr después del reintento de las 03:00 (`DGA_RETRY_CRON_SCHEDULE`). Si se programa antes, informa como pendientes mediciones que el reintento todavía no tomó; y si corre antes de las 02:00, las fallas de las últimas 2 horas del día anterior quedan fuera de la cuenta de "ayer".

Hay dos limitaciones propias de un chequeo diario sin estado. Una caída que empieza y termina entre dos chequeos no se avisa, porque el chequeo solo ve el estado del momento. Y si la API está detenida o reiniciándose justo a las 08:00, ese día no hay chequeo: los pozos que cayeron en esas 24 horas no se avisan, y las mediciones de ayer que no llegaron a la DGA tampoco disparan el correo, aunque siguen apareciendo como recordatorio en los correos siguientes. Conviene evitar desplegar cerca de esa hora. Para ver todos los pozos caídos en cualquier momento, un admin puede llamar a `POST /monitoring/send-alert-email`, que envía la lista completa.

El mismo correo avisa de las mediciones que no llegaron a la DGA (#70). Si alguna medición de ayer sigue sin aceptarse a las 08:00, el correo sale aunque ningún pozo esté en rojo, con una tabla por pozo: horas de ayer sin aceptar, total pendiente dentro de la ventana de 35 días y la medición pendiente más antigua. Las pendientes de días anteriores aparecen como recordatorio, pero no disparan el correo por sí solas. Una falla persistente, como las credenciales vencidas de un pozo, sí genera un correo cada día, porque cada día suma mediciones nuevas sin aceptar.

La sección también dice qué pasó con el reintento de ese día: si terminó (con cuántas aceptadas, fallidas y omitidas, y si llegó al máximo de 250 envíos), si sigue en curso o si no hay registro, porque no corrió o la API se reinició después. El reintento envía primero las mediciones de ayer y después las más antiguas, así que con hasta unas 60 mediciones de ayer alcanza a probarlas todas antes de las 08:00. Si la consulta de entrega falla, el correo de pozos en rojo sale igual, con un aviso de que no se pudo revisar la entrega. El envío manual de `POST /monitoring/send-alert-email` no revisa la entrega. Para ver el motivo de cada rechazo, hay que buscar las líneas `[reintento-dga]` del log, como se explica en la sección del reintento.

Como el job vive dentro del proceso de la API, si la API se cae las alertas también dejan de llegar.

## Problemas conocidos

Los siguientes puntos están registrados como issues o pendientes y explican comportamientos que se pueden observar en la instancia:

- La rotación de logs (5 archivos de 20 MB por contenedor) solo aplica a los contenedores recreados después de noviembre de 2026. Conviene revisar el tamaño con `sudo du -sh /var/lib/docker/containers`.
- Sequelize ya no imprime cada consulta SQL. Para diagnosticar se puede activar con `DB_LOGGING=true` en `API/.env` y reiniciar la API.
- PostgreSQL 14 ya no recibe parches desde noviembre de 2026. La 14.25 es su última versión, y la migración a una versión con soporte está pendiente en el #112.
- Producción corre con `NODE_ENV=development`, y `config/config.js` solo define `development` y `test`. Cambiar `NODE_ENV` a `production` sin agregar antes esa configuración deja a la API sin conexión a la base.
- `docker-compose up -d -V` deja un volumen anónimo huérfano en cada ejecución. Se pueden listar con `sudo docker volume ls -f dangling=true`. No se debe usar `docker volume prune` si el contenedor de la base no existe, por ejemplo después de un `down`, porque en ese momento ningún contenedor referencia su volumen y según la versión de Docker podría borrarse junto con los datos.

# CLAUDE.md - WellProject (Backend)

Esta documentación proporciona una guía completa para trabajar con el backend del sistema de gestión de pozos de agua chileno.

## Resumen del Proyecto

**WellProject** es el backend del sistema de administración de pozos de agua en Chile y del envío automático de reportes a la DGA (Dirección General de Aguas). Es una sola API en Node.js/Express, que también reintenta cada día los envíos fallidos a la DGA (`src/jobs/dga-retry.js`).

Hasta noviembre de 2026 existía además el SENDER, un servicio en Ruby on Rails que hacía ese reintento llamando a la API por HTTP. Se eliminó al pasar el reintento a la API; su código queda en el historial de git.

## Stack Tecnológico - API

### Core
- **Node.js** 21 (Alpine en Docker)
- **Express.js** 4.19.2 - Framework web
- **PostgreSQL** 14.11 - Base de datos
- **Sequelize** 6.37.3 - ORM

### Autenticación & Seguridad
- **jsonwebtoken** 9.0.2 - JWT para autenticación
- **bcryptjs** 2.4.3 - Hashing de contraseñas

### Utilidades
- **axios** 1.7.2 - Cliente HTTP (comunicación con DGA)
- **cors** 2.8.5 - CORS middleware
- **dotenv** 16.4.5 - Gestión de variables de entorno
- **xml2js** 0.6.2 - Parsing de XML (respuestas DGA)
- **nodemailer** 6.9.13 - Envío de emails
- **pg** y **pg-hstore** - Cliente PostgreSQL de Sequelize
- **moment-timezone** - Fechas en hora de Chile para la DGA

### DevDependencies
- **nodemon** 3.1.0 - Hot reload en desarrollo
- **jest** 29.7.0 - Testing framework
- **@faker-js/faker** 8.4.1 - Datos de prueba

## Estructura del Proyecto

```
WellProject/
├── API/                         # Servicio principal del API
│   ├── config/                  # Configuración
│   │   ├── config.js           # Configuración de base de datos Sequelize
│   │   └── index.js            # Exports de configuración
│   ├── documentations/         # Documentación técnica del proyecto
│   │   ├── amazon-instance.md  # Operación y despliegue de producción
│   │   ├── dev-process.md      # Proceso de desarrollo
│   │   ├── files-order.md      # Estructura de archivos
│   │   ├── git-conventions.md  # Convenciones de Git
│   │   ├── model.md            # Modelos de datos
│   │   ├── review-pr-process.md # Revisión de PRs
│   │   ├── sequelize-commands.md # Comandos de Sequelize
│   │   ├── setup.md            # Instrucciones de instalación
│   │   └── technologies.md     # Tecnologías utilizadas
│   ├── migrations/             # Migraciones de base de datos (30 archivos)
│   │   ├── 20240422175827-create-user.js
│   │   ├── 20240422180040-create-person.js
│   │   ├── 20240422180259-create-role.js
│   │   ├── 20240425032531-create-client.js
│   │   ├── 20240426034150-create-well.js
│   │   ├── 20240426140041-create-well-data.js
│   │   ├── 20240721190555-create-company.js
│   │   ├── 20250513012834-create-distributor.js
│   │   └── ... (otras migraciones)
│   ├── models/                 # Modelos Sequelize
│   │   ├── index.js           # Inicialización de modelos y asociaciones
│   │   ├── user.js            # Usuario (autenticación base)
│   │   ├── role.js            # Roles (admin, company, distributor, normal)
│   │   ├── person.js          # Información personal del usuario
│   │   ├── client.js          # Cliente (usuario normal con pozos)
│   │   ├── company.js         # Empresa (gestiona clientes)
│   │   ├── distributor.js     # Distribuidora (gestiona empresas)
│   │   ├── well.js            # Pozo de agua
│   │   ├── welldata.js        # Datos de telemetría del pozo
│   │   └── convention.md      # Convenciones de modelos
│   ├── seeders/               # Seeds de base de datos
│   ├── src/                   # Código fuente
│   │   ├── controllers/       # Controladores (lógica de request/response)
│   │   │   ├── user.controller.js       # Auth, registro, roles
│   │   │   ├── client.controller.js     # CRUD de clientes
│   │   │   ├── company.controller.js    # CRUD de empresas
│   │   │   ├── distributor.controller.js # CRUD de distribuidoras
│   │   │   ├── well.controller.js       # CRUD y activación de pozos
│   │   │   ├── wellData.controller.js   # Reportes y envío a DGA
│   │   │   └── placeholder.controller.js # Controller de ejemplo
│   │   ├── middlewares/       # Middleware de Express
│   │   │   ├── auth.middleware.js       # Verificación JWT y roles
│   │   │   ├── error.middleware.js      # Manejo de errores global
│   │   │   ├── validate-params.middleware.js # Validación de parámetros
│   │   │   ├── check-troll.middleware.js # Prevención de spam
│   │   │   └── placeholder.middleware.js # Request logger
│   │   ├── routes/            # Definición de rutas
│   │   │   ├── user.route.js            # Rutas de usuario/auth
│   │   │   ├── client.route.js          # Rutas de clientes
│   │   │   ├── company.route.js         # Rutas de empresas
│   │   │   ├── distributor.route.js     # Rutas de distribuidoras
│   │   │   ├── well.route.js            # Rutas de pozos
│   │   │   ├── wellData.route.js        # Rutas de reportes
│   │   │   ├── contact.route.js         # Formulario de contacto
│   │   │   └── placeholder.route.js     # Ruta de ejemplo
│   │   ├── services/          # Lógica de negocio
│   │   │   └── wellData/
│   │   │       └── handleSendData.service.js # Envío de datos a DGA
│   │   ├── utils/             # Funciones de utilidad
│   │   │   ├── auth.util.js            # JWT y hashing
│   │   │   ├── error.util.js           # Manejo de errores
│   │   │   ├── errorcodes.util.js      # Códigos de error
│   │   │   ├── allowed-roles.util.js   # Definiciones de roles permitidos
│   │   │   ├── check-permissions.js    # Verificación de permisos
│   │   │   ├── convention.util.js      # Convenciones
│   │   │   ├── query-params.util.js    # Procesamiento de query params
│   │   │   ├── month-year-params.util.js # Validación fecha
│   │   │   └── params/                 # Validaciones de parámetros
│   │   │       ├── user/user.params.js
│   │   │       └── client/client.params.js
│   │   ├── app.js             # Configuración de Express
│   │   └── server.js          # Punto de entrada del servidor
│   ├── tests/                 # Tests (Jest)
│   ├── .dockerignore
│   ├── .env                   # Variables de entorno (NO commitear)
│   ├── .env.example           # Plantilla de variables de entorno
│   ├── .gitignore
│   ├── .sequelizerc           # Configuración de Sequelize CLI
│   ├── development.Dockerfile # Dockerfile para desarrollo
│   ├── package.json           # Dependencias y scripts
│   └── README.md              # Documentación del API
├── docker-compose.yml         # Orquestación de servicios
├── .env.sample               # Variables de entorno globales
├── .gitignore
└── README.md                  # Documentación general del proyecto
```

## Arquitectura

### Patrón MVC (Model-View-Controller)

**Models** (`models/`):
- Definición de esquemas de base de datos
- Asociaciones entre modelos
- Métodos de instancia personalizados
- Validaciones a nivel de modelo

**Controllers** (`src/controllers/`):
- Manejo de requests HTTP
- Orquestación de servicios
- Formateo de responses
- Manejo de errores (delegado a middleware)

**Routes** (`src/routes/`):
- Definición de endpoints
- Aplicación de middlewares (auth, validación)
- Mapeo de URLs a controladores

**Middlewares** (`src/middlewares/`):
- Interceptan requests antes de llegar a controladores
- Autenticación, validación, logging, error handling

**Services** (`src/services/`):
- Lógica de negocio compleja
- Interacción con servicios externos (DGA)
- Procesamiento de datos

**Utils** (`src/utils/`):
- Funciones auxiliares reutilizables
- Helpers de autenticación, validación, etc.

### Flujo de Request

```
Cliente HTTP
    ↓
Express App (app.js)
    ↓
Middleware Global (CORS, JSON parser, logger)
    ↓
Route Handler (user.route.js, client.route.js, etc.)
    ↓
Auth Middleware (validación JWT y roles)
    ↓
Validation Middleware (validación de parámetros)
    ↓
Controller (user.controller.js, etc.)
    ↓
Sequelize Model (consultas a base de datos)
    ↓
Service (lógica de negocio compleja) [opcional]
    ↓
Response al Cliente
    ↓
Error Middleware (si hay error en cualquier paso)
```

## Modelos de Base de Datos

### Diagrama de Relaciones

```
role (1) ──────< user (N)
                  │
                  ├──────> person (1:1)
                  │
                  ├──────> client (1:1)
                  │           │
                  │           └──────< well (N)
                  │                      │
                  │                      └──────< wellData (N)
                  │
                  ├──────> company (1:1)
                  │           │
                  │           ├──────< client (N)
                  │           └──────< distributor (N:1)
                  │
                  └──────> distributor (1:1)
                              │
                              └──────< company (N)
```

### Modelos Detallados

#### **user** (Usuario base)
```javascript
{
  id: INTEGER (PK, auto-increment),
  name: STRING (NOT NULL),
  email: STRING (NOT NULL, UNIQUE, email validation),
  encrypted_password: STRING (NOT NULL, bcrypt hashed),
  roleId: INTEGER (FK → role.id, default: 2),
  isActived: BOOLEAN (default: true),
  createdBy: INTEGER (FK → user.id, nullable)
}
```
**Asociaciones**:
- `hasOne` person
- `hasOne` client
- `hasOne` company
- `hasOne` distributor
- `belongsTo` role

**Métodos de instancia**:
- `generateToken()` - Genera JWT
- `handlePasswordChange(oldPassword, newPassword)` - Cambiar contraseña
- `checkPassword(password)` - Verificar contraseña
- `checkPasswordValidation(password)` - Validar formato (min 8 chars)
- `updatePassword(newPassword)` - Actualizar contraseña hasheada
- `createPerson(personParams, Person)` - Crear registro person
- `createCompany(companyParams, Company)` - Crear registro company
- `createDistributor(distributorParams, Distributor)` - Crear registro distributor

**Hooks**:
- `beforeCreate`: Hashea la contraseña antes de crear

#### **role** (Roles del sistema)
```javascript
{
  id: INTEGER (PK, auto-increment),
  type: STRING (NOT NULL, UNIQUE, enum: ['admin', 'normal', 'company', 'distributor']),
  description: STRING (NOT NULL),
  isAdmin: BOOLEAN (default: false),
  isCompany: BOOLEAN (default: false),
  isDistributor: BOOLEAN (default: false)
}
```
**Asociaciones**:
- `hasMany` user

**Roles predefinidos**:
1. **admin** (id: 1): isAdmin: true - Acceso total
2. **normal** (id: 2): Todos false - Usuario estándar
3. **company** (id: 3): isCompany: true - Empresa
4. **distributor** (id: 4): isDistributor: true - Distribuidora

#### **person** (Información personal)
```javascript
{
  id: INTEGER (PK, auto-increment),
  userId: INTEGER (FK → user.id, NOT NULL),
  fullName: STRING (NOT NULL),
  personalEmail: STRING (UNIQUE, nullable, email validation),
  phoneNumber: STRING (NOT NULL),
  location: STRING (NOT NULL)
}
```
**Asociaciones**:
- `belongsTo` user (onDelete: CASCADE)

**Uso**: Información adicional para usuarios **admin** y **normal**

#### **client** (Cliente con pozos)
```javascript
{
  id: INTEGER (PK, auto-increment),
  userId: INTEGER (FK → user.id, NOT NULL, UNIQUE),
  companyId: INTEGER (FK → company.id, nullable)
}
```
**Asociaciones**:
- `belongsTo` user (onDelete: CASCADE)
- `belongsTo` company (onDelete: CASCADE)
- `hasMany` well (onDelete: CASCADE)

**Métodos de instancia**:
- `updateDetails(user, person, data)` - Actualizar detalles del cliente
- `checkUserPasswordValidation(password)` - Validar contraseña

**Jerarquía**: Cliente pertenece a una Company (opcional)

#### **company** (Empresa gestora)
```javascript
{
  id: INTEGER (PK, auto-increment),
  userId: INTEGER (FK → user.id, NOT NULL, UNIQUE),
  companyLogo: STRING (nullable),
  companyRut: STRING (UNIQUE, nullable),
  phoneNumber: STRING (nullable),
  recoveryEmail: STRING (nullable),
  location: STRING (nullable),
  distributorId: INTEGER (FK → distributor.id, nullable)
}
```
**Asociaciones**:
- `belongsTo` user (onDelete: CASCADE)
- `belongsTo` distributor (onDelete: CASCADE)
- `hasMany` client (onDelete: CASCADE)

**Métodos de instancia**:
- `updateDetails(user, data)` - Actualizar detalles de la empresa

**Jerarquía**: Empresa pertenece a una Distributor (opcional)

#### **distributor** (Distribuidora top-level)
```javascript
{
  id: INTEGER (PK, auto-increment),
  userId: INTEGER (FK → user.id, NOT NULL, UNIQUE),
  distributorLogo: STRING (nullable),
  distributorRut: STRING (UNIQUE, nullable),
  phoneNumber: STRING (nullable),
  recoveryEmail: STRING (UNIQUE, nullable, email validation),
  location: STRING (nullable)
}
```
**Asociaciones**:
- `belongsTo` user (onDelete: CASCADE)
- `hasMany` company (onDelete: CASCADE)

**Métodos de instancia**:
- `updateDetails(user, data)` - Actualizar detalles de la distribuidora

**Jerarquía**: Nivel más alto, gestiona múltiples empresas

#### **well** (Pozo de agua)
```javascript
{
  id: INTEGER (PK, auto-increment),
  clientId: INTEGER (FK → client.id, NOT NULL),
  name: STRING,
  location: STRING (NOT NULL),
  code: STRING (NOT NULL, UNIQUE),
  isActived: BOOLEAN (default: false),
  editStatusDate: DATE (nullable),
  rutEmpresa: STRING (nullable),
  rutUsuario: STRING (nullable),
  password: STRING (nullable)
}
```
**Asociaciones**:
- `belongsTo` client (onDelete: CASCADE)
- `hasMany` wellData (foreignKey: 'code', sourceKey: 'code', onDelete: CASCADE)

**Jerarquía**: Pertenece a un Cliente
**Nota**: `code` es la clave única de identificación (ej: "ABC1638234")

#### **wellData** (Reporte de telemetría)
```javascript
{
  id: INTEGER (PK, auto-increment),
  code: STRING (FK → well.code, NOT NULL, length: 1-20),
  date: STRING (NOT NULL, formato: "DD/MM/YYYY"),
  realDate: DATEONLY (nullable, para filtros),
  hour: STRING (NOT NULL, formato: "HH:MM:SS"),
  totalizador: INTEGER (NOT NULL, m³),
  caudal: FLOAT (NOT NULL, L/s),
  nivel_freatico: FLOAT (NOT NULL, metros),
  sent: BOOLEAN (default: false),
  sentDate: STRING (nullable)
}
```
**Asociaciones**:
- `belongsTo` well (foreignKey: 'code', targetKey: 'code', onDelete: CASCADE)

**Índices**:
- Índice único: `[date, hour, code]` - Previene reportes duplicados

**Hooks**:
- `afterCreate`: Si el pozo está activo (`well.isActived = true`), envía automáticamente el reporte a DGA vía `processAndPostData()`

**Jerarquía**: Pertenece a un Pozo (múltiples reportes por pozo)

## API Endpoints

Todas las rutas se registran en la raíz, sin prefijo (`src/app.js`). En cada ruta, **Auth** indica los roles que acepta `authMiddleware`, que exige el header `Authorization: Bearer <token>`, y **Permisos**, las restricciones que aplica después el controlador, en general con `src/utils/check-permissions.js`. Admin no tiene restricciones de pertenencia.

Las rutas paginadas reciben `page`, que parte en 0, y `size`, que por defecto es 25 (`src/utils/query-params.util.js`).

### Autenticación y Usuarios

**POST** `/users/login`
- **Descripción**: Autenticación de usuario
- **Body**: `{ email, password }`
- **Response**: `{ user, token }` (JWT con expiración 24h)
- **Errores**: 401 "Correo o contraseña incorrectos." tanto si el correo no existe como si la contraseña falla (mismo tiempo de respuesta); 429 tras 5 intentos fallidos de la misma cuenta en 15 minutos; 401 "Recurso no autorizado." si la cuenta está desactivada y no es de admin
- **Roles**: Público

**POST** `/users/register`
- **Descripción**: Registrar nuevo usuario (cliente, empresa, distribuidora)
- **Auth**: Requerido (Admin, Company, Distributor)
- **Body**:
  ```javascript
  {
    name, email, encrypted_password, roleId, isActived,
    // Si roleId = 2 (normal):
    fullName, location, phoneNumber, personalEmail, companyId?,
    // Si roleId = 3 (company):
    companyLogo?, companyRut?, phoneNumber?, recoveryEmail?, location?, distributorId?,
    // Si roleId = 4 (distributor):
    distributorLogo?, distributorRut?, phoneNumber?, recoveryEmail?, location?
  }
  ```
- **Response**: `{ user, token }`
- **Permisos**: Company solo crea clientes, que quedan en su empresa aunque el body no traiga `companyId`. Distributor crea empresas y clientes, y si indica `distributorId` o `companyId`, deben ser su distribuidora o una de sus empresas. Solo Admin crea admins y distribuidoras.
- **Nota**: Crea automáticamente registros asociados (person, client, company, o distributor) según el rol

**GET** `/users`
- **Descripción**: Obtener todos los usuarios (sin contraseñas)
- **Auth**: Requerido (Admin)
- **Response**: Array de users

**GET** `/users/data`
- **Descripción**: Obtener datos del usuario autenticado
- **Auth**: Requerido (All roles)
- **Response**: User con client/company/distributor según rol
- **Nota**: Retorna diferentes asociaciones según `user.role.type`

**GET** `/users/data/:id`
- **Descripción**: Obtener datos de usuario por ID de cliente
- **Auth**: Requerido (All roles)
- **Response**: User con person, y el tipo de rol en `role`
- **Permisos**: Normal, solo su propio cliente; Company, solo los clientes de su empresa; Distributor, solo los clientes de sus empresas

**GET** `/users/role/:id`
- **Descripción**: Obtener rol de un usuario
- **Auth**: Requerido (All roles). Cada usuario solo puede consultar su propio rol; un admin, el de cualquiera
- **Response**: Role object

**GET** `/users/roles`
- **Descripción**: Obtener todos los roles disponibles
- **Auth**: Requerido (Admin, Company, Distributor)
- **Response**: Array de roles

### Clientes

**GET** `/clients`
- **Descripción**: Obtener los clientes que quien consulta puede ver
- **Auth**: Requerido (Admin, Company, Normal)
- **Response**: Array de clientes con usuario (sin contraseña) y persona
- **Permisos**: Admin recibe todos; Company, solo los de su empresa; Normal, solo su propio cliente. Una cuenta Company sin empresa asociada recibe un array vacío

**GET** `/clients/:id/wells`
- **Descripción**: Obtener pozos de un cliente (paginado)
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los clientes de su empresa; Normal, solo su propio cliente
- **Query Params**: `page`, `size`
- **Response**: `{ count, rows }`, con la contraseña DGA de cada pozo reemplazada por `********` cuando existe

**GET** `/clients/:id/wells/:code`
- **Descripción**: Obtener detalles de un pozo específico
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los clientes de su empresa; Normal, solo su propio cliente
- **Response**: Well object, con la contraseña DGA enmascarada igual que en el listado

**GET** `/clients/:id/wells/:code/data`
- **Descripción**: Obtener reportes de un pozo (paginado, filtrable por mes/año), del más reciente al más antiguo
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los clientes de su empresa; Normal, solo su propio cliente
- **Query Params**: `page`, `size`, `month` (1-12), `year` (YYYY, desde 2023 hasta el año en curso). Si falta `month` o `year`, usa el mes en curso; con valores fuera de rango responde 400
- **Response**: `{ count, rows }`

**POST** `/clients/:id/wells/create`
- **Descripción**: Crear un pozo para el cliente
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los clientes de su empresa; Normal, solo su propio cliente
- **Body**: `{ name, location, code, isActived?, rutEmpresa?, rutUsuario?, password? }`. Los demás campos se ignoran, y el cliente es el de la ruta
- **Response**: Well object sin credenciales DGA; 400 si `code` ya existe
- **Nota**: No actualiza pozos existentes. La creación queda en el registro de actividad

**POST** `/clients/:id/wells/:code/add`
- **Descripción**: Agregar a mano un reporte a un pozo del cliente
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los clientes de su empresa; Normal, solo su propio cliente
- **Body**: `{ code, date, hour, totalizador, caudal, nivel_freatico, realDate? }`. El validador exige `code`, pero el reporte toma el código del pozo de la ruta; `sent` y `sentDate` se ignoran
- **Response**: WellData object
- **Nota**: Si el pozo está activo, el hook `afterCreate` envía el reporte a la DGA

**PUT** `/clients/:id/edit`
- **Descripción**: Editar los datos de usuario y persona de un cliente
- **Auth**: Requerido (Admin, Company)
- **Permisos**: Company, solo los clientes de su empresa. Solo Admin puede cambiar `roleId`
- **Body**: `{ name?, email?, encrypted_password?, roleId?, isActived?, fullName?, personalEmail?, phoneNumber?, location? }`. Responde 400 si trae `id`, `userId`, `createdAt` o `updatedAt`
- **Response**: `{ message }`

**DELETE** `/clients/:id/delete`
- **Descripción**: Eliminar un cliente. Borra su usuario, y la base elimina en cascada el cliente, su persona, sus pozos y los reportes de esos pozos
- **Auth**: Requerido (Admin, Company)
- **Permisos**: Company, solo los clientes de su empresa
- **Response**: `{ message }`

**PUT** `/clients/:id/wells/:code/edit`
- **Descripción**: Editar un pozo del cliente
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los clientes de su empresa; Normal, solo su propio cliente
- **Body**: `{ name?, location?, code?, isActived?, rutEmpresa?, rutUsuario?, password? }`. Responde 400 si trae `id`, `createdAt` o `updatedAt`, e ignora los demás campos. Una credencial DGA vacía, o la contraseña igual a `********`, no reemplaza la guardada
- **Response**: `{ message }`; 400 si se cambia `code` y el pozo tiene reportes
- **Nota**: Un cambio de `isActived` actualiza `editStatusDate` (hook del modelo) y queda en el registro de actividad

**DELETE** `/clients/:id/wells/:code/delete`
- **Descripción**: Eliminar un pozo del cliente
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los clientes de su empresa; Normal, solo su propio cliente
- **Response**: `{ message }`; 400 si el pozo tiene reportes asociados

### Empresas

**GET** `/companies`
- **Descripción**: Obtener las empresas que quien consulta puede ver
- **Auth**: Requerido (Admin, Company, Distributor)
- **Response**: Array de empresas con user (sin contraseña)
- **Permisos**: Admin recibe todas; Distributor, solo sus empresas; Company, solo la propia

**GET** `/companies/:id`
- **Descripción**: Obtener detalles de una empresa
- **Auth**: Requerido (Admin, Company, Distributor)
- **Permisos**: Company, solo la propia; Distributor, solo sus empresas
- **Response**: Company con user (sin contraseña)

**GET** `/companies/:id/clients`
- **Descripción**: Obtener clientes de una empresa
- **Auth**: Requerido (Admin, Company)
- **Permisos**: Company, solo la propia
- **Response**: Array de clients con user y person

**PUT** `/companies/:id/edit`
- **Descripción**: Editar los datos de usuario y empresa
- **Auth**: Requerido (Admin, Company, Distributor)
- **Permisos**: Company, solo la propia; Distributor, solo sus empresas. Solo Admin puede cambiar `roleId` y `distributorId`; si otro rol envía `distributorId`, se ignora
- **Body**: `{ name?, email?, encrypted_password?, roleId?, isActived?, companyLogo?, companyRut?, phoneNumber?, recoveryEmail?, location?, distributorId? }`
- **Response**: `{ message }`

**POST** `/companies/:id/clients/:clientId`
- **Descripción**: Asignar un cliente a la empresa
- **Auth**: Requerido (Admin)
- **Response**: `{ message }`

**DELETE** `/companies/:id/clients/:clientId`
- **Descripción**: Quitar un cliente de la empresa, que queda sin empresa
- **Auth**: Requerido (Admin)
- **Response**: `{ message }`; 400 si el cliente no pertenece a esa empresa

**DELETE** `/companies/:id/delete`
- **Descripción**: Eliminar una empresa y su usuario. La base elimina en cascada sus clientes, con sus pozos y reportes; los usuarios de esos clientes se conservan
- **Auth**: Requerido (Admin)
- **Response**: `{ message }`

### Distribuidoras

**GET** `/distributors`
- **Descripción**: Obtener todas las distribuidoras
- **Auth**: Requerido (Admin)
- **Response**: Array de distributors con user

**GET** `/distributors/:id`
- **Descripción**: Obtener detalles de una distribuidora
- **Auth**: Requerido (Admin, Distributor)
- **Permisos**: Distributor, solo la propia
- **Response**: Distributor con user (sin contraseña)

**GET** `/distributors/:id/companies`
- **Descripción**: Obtener empresas de una distribuidora
- **Auth**: Requerido (Admin, Distributor)
- **Permisos**: Distributor, solo la propia
- **Response**: Array de companies con user

**PUT** `/distributors/:id/edit`
- **Descripción**: Editar los datos de usuario y distribuidora
- **Auth**: Requerido (Admin)
- **Body**: `{ name?, email?, encrypted_password?, roleId?, isActived?, distributorLogo?, distributorRut?, phoneNumber?, recoveryEmail?, location? }`
- **Response**: `{ message }`

**POST** `/distributors/:id/companies/:companyId`
- **Descripción**: Asignar una empresa a la distribuidora
- **Auth**: Requerido (Admin)
- **Response**: `{ message }`

**DELETE** `/distributors/:id/companies/:companyId`
- **Descripción**: Quitar una empresa de la distribuidora, que queda sin distribuidora
- **Auth**: Requerido (Admin)
- **Response**: `{ message }`; 400 si la empresa no pertenece a esa distribuidora

**DELETE** `/distributors/:id/delete`
- **Descripción**: Eliminar una distribuidora y su usuario. Sus empresas se conservan, sin distribuidora
- **Auth**: Requerido (Admin)
- **Response**: `{ message }`

### Pozos

**GET** `/well`
- **Descripción**: Obtener todos los pozos, sin credenciales DGA
- **Response**: Array de wells
- **Auth**: Requerido (Admin). Lo usan solo consultas manuales de soporte; el portal no lo llama.

**GET** `/well/:id`
- **Descripción**: Obtener los reportes (wellData) de un pozo, buscado por su `id`
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los pozos de sus clientes; Normal, solo los propios
- **Response**: Array de wellData con todos los reportes del pozo, sin paginar; 404 si el pozo no existe

**POST** `/well`
- **Descripción**: Crear un pozo para el cliente indicado en `clientId`
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los clientes de su empresa; Normal, solo su propio cliente
- **Body**: `{ clientId, name, location, code, isActived?, rutEmpresa?, rutUsuario?, password? }`. `clientId` debe ser un entero positivo; si no, responde 400
- **Response**: `{ created }`, con el pozo sin credenciales DGA

**PUT** `/wells/:id/active`
- **Descripción**: Activar o desactivar un pozo. Invierte el valor actual de `isActived`, sin leer el body
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Company, solo los pozos de sus clientes; Normal, solo los propios
- **Response**: Well object actualizado, sin credenciales DGA
- **Nota**: El modelo actualiza `editStatusDate` automáticamente, y el cambio queda en el registro de actividad

### Datos de Pozos (WellData)

**POST** `/wellData`
- **Descripción**: Crear un reporte de telemetría
- **Body**: `{ code, date, hour, totalizador, caudal, nivel_freatico }`
- **Response**: WellData object; 404 si `code` no corresponde a un pozo registrado; 400 si ya existe un reporte de ese pozo para esa fecha y hora
- **Roles**: Público (usado por dispositivos IoT)
- **Nota**: Si el pozo está activo, envía automáticamente a DGA (hook `afterCreate`). Acepta coma decimal en `caudal` y `nivel_freatico`, y calcula `realDate` a partir de `date` (`DD/MM/YYYY` o `YYYY-MM-DD`)

**POST** `/massImportWellData`
- **Descripción**: Importar múltiples reportes en bulk
- **Body**: Array de reportes, cada uno con los mismos campos que `POST /wellData`
- **Response**: `{ message, errors }`, donde `errors` lista los reportes descartados por pozo inexistente o por fecha y hora repetidas; 400 si no se creó ninguno
- **Roles**: Público
- **Nota**: Usa `bulkCreate`, que no ejecuta el hook `afterCreate`, así que no envía los reportes a la DGA al crearlos

**POST** `/repostAllReportsToDGA`
- **Descripción**: Reenviar a la DGA los reportes seleccionados
- **Body**: `{ reportIds: [] }`
- **Response**: `{ message }` cuando termina de intentar todos los envíos; 400 si falta `reportIds` o viene vacío; 404 si no encuentra ninguno
- **Auth**: Requerido (Admin, Company, Normal). Lo usa el portal.
- **Permisos**: Todos los reportes deben ser de clientes sobre los que quien llama tiene permiso; si alguno no lo es, rechaza la petición completa
- **Nota**: Busca los reportes en la base y llama directamente al servicio de envío (`processAndPostData`), con hasta 3 envíos simultáneos

**DELETE** `/wellData/bulk`
- **Descripción**: Eliminar varios reportes
- **Body**: `{ reportIds: [] }`
- **Response**: `{ message, deletedCount }`; 400 si `reportIds` no es un array con elementos; 404 si no encuentra ninguno
- **Auth**: Requerido (Admin, Company, Normal)
- **Permisos**: Los mismos de `/repostAllReportsToDGA`: si algún reporte es de un cliente sobre el que quien llama no tiene permiso, no borra ninguno

### Contacto

**POST** `/send-email`
- **Descripción**: Enviar formulario de contacto de landing page
- **Body**: `{ name, email, message }` (texto; nombre hasta 100, correo válido hasta 254, mensaje hasta 5000 caracteres)
- **Response**: `{ success: true, message }`; 400 si un campo no es válido, 429 si se superan 10 envíos por hora en total, 500 sin detalles si falla el envío
- **Roles**: Público. Despacha desde la misma cuenta de Gmail que las alertas de pozos.

### Estadísticas y Actividad

**GET** `/stats/global`
- **Descripción**: Totales para el panel de admin: usuarios activos con rol de cliente, empresa y distribuidora, y pozos activos
- **Auth**: Requerido (Admin)
- **Response**: `{ clients, companies, distributors, wells }`, cada uno con `{ total, trend }`, donde `trend` cuenta los creados desde el inicio del mes

**GET** `/activity-logs`
- **Descripción**: Registro de actividad (altas de clientes, empresas, distribuidoras y pozos, y activación o desactivación de pozos), del más reciente al más antiguo
- **Auth**: Requerido (Admin)
- **Query Params**: `page`, `size`
- **Response**: `{ data, total, page, size }`

### Monitoreo

**GET** `/monitoring/wells-status`
- **Descripción**: Estado de comunicación de los pozos activos según su último reporte: verde hasta 60 minutos sin reportar, amarillo hasta 6 horas, y rojo pasadas las 6 horas o si no tiene reportes
- **Auth**: Requerido (Admin)
- **Response**: `{ summary, wells, alert, thresholds, generatedAt }`, con los pozos en rojo primero

**POST** `/monitoring/send-alert-email`
- **Descripción**: Enviar a pedido el correo de alerta con todos los pozos en rojo. A diferencia del chequeo diario, no revisa la entrega a la DGA
- **Auth**: Requerido (Admin)
- **Response**: `{ sent, criticalCount, newCount }`, más `message` cuando no hay pozos en rojo y no se envía correo

### Salud y Otras Rutas

**GET** `/health`
- **Descripción**: Indicar si la API está viva y la base responde. La usan el healthcheck de docker-compose y, si se configura, un monitor externo
- **Response**: 200 `{ "status": "ok" }` o 503 `{ "status": "error" }`, sin otros detalles
- **Roles**: Público. Se registra antes del logger de peticiones, para no llenar el log con el healthcheck

**GET** `/placeholder`
- **Descripción**: Ruta de ejemplo que responde `{ data: 'This is a placeholder' }`
- **Roles**: Público

Cualquier otra ruta responde 404 con `{ error: 'Ruta no encontrada.' }`.

## Autenticación y Autorización

### JWT (JSON Web Tokens)

**Generación** (`src/utils/auth.util.js`):
```javascript
function generateToken(user) {
  const role = await user.getRole();
  const payload = { id: user.id, type: role.type };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' });
}
```

**Payload del Token**:
```javascript
{
  id: 123,           // user.id
  type: "company",   // role.type ('admin', 'company', 'distributor', 'normal')
  iat: 1234567890,   // Issued at
  exp: 1234654290    // Expiration (24 horas después)
}
```

**Verificación** (Middleware `auth.middleware.js`):
1. Extrae token de header `Authorization: Bearer <token>`
2. Decodifica y verifica con `jwt.verify(token, JWT_SECRET)`
3. Revalida al usuario en la base: que exista, que tenga rol y que esté activo (un admin inactivo puede pasar, igual que en el login). Así, borrar, desactivar o cambiar de rol a un usuario tiene efecto inmediato, sin esperar a que venza el token de 24 h
4. Verifica que el rol **actual** (el de la base, no el del token) esté en los roles permitidos
5. Adjunta `req.user` con el `id` y el `type` vigentes para uso en controladores

### Roles Permitidos (`src/utils/allowed-roles.util.js`)

```javascript
const Admin = ['admin'];
const AllRoles = ['admin', 'company', 'distributor', 'normal'];
const AdminAndCompany = ['admin', 'company'];
const AdminAndCompanyAndNormal = ['admin', 'company', 'normal'];
const AdminAndCompanyAndDistributor = ['admin', 'company', 'distributor'];
```

**Uso en rutas**:
```javascript
router.post('/users/register',
  authMiddleware(...AdminAndCompanyAndDistributor),
  registerUser
);
```

### Verificación de Permisos (`src/utils/check-permissions.js`)

Lógica adicional para verificar que:
- Admin puede acceder a todo
- Company solo puede gestionar sus propios clientes
- Normal solo puede acceder a sus propios recursos
- Distributor puede ver empresas y clientes asociados

## Seguridad

### Hashing de Contraseñas

**Bcrypt** (`src/utils/auth.util.js`):
```javascript
async function hashPassword(password) {
  return await bcrypt.hash(password, 10); // 10 salt rounds
}

async function comparePassword(password, hash) {
  return await bcrypt.compare(password, hash);
}
```

**Hook de Modelo**:
```javascript
user.init({
  // ...campos
}, {
  hooks: {
    beforeCreate: async (user) => {
      user.encrypted_password = await hashPassword(user.encrypted_password);
    }
  }
});
```

### Validaciones

**A nivel de modelo** (Sequelize):
- Email válido: `validate: { isEmail: true }`
- Unicidad: `unique: { args: true, msg: "Email ya existe" }`
- Enums: `validate: { isIn: [['admin', 'normal', 'company', 'distributor']] }`
- Longitud: `validate: { len: [1, 20] }`

**A nivel de middleware** (`validate-params.middleware.js`):
- Validación de parámetros de request
- Esquemas en `src/utils/params/`

**Validaciones de contraseña** (Modelo user):
- Mínimo 8 caracteres
- Verificación de contraseña antigua antes de cambiar
- Nueva contraseña no puede ser igual a la antigua

### CORS

**Configuración** (`src/app.js`):
```javascript
const cors = require('cors');
app.use(cors()); // Permitir todas las origins (configurar en producción)
```

### Manejo de Errores

**ErrorHandler** (`src/utils/error.util.js`):
```javascript
class ErrorHandler extends Error {
  constructor(error) {
    super(error.message);
    this.statusCode = error.statusCode;
    this.message = error.message;
  }
}
```

**Códigos de error** (`src/utils/errorcodes.util.js`):
- `userNotFound`: 404, "Usuario no encontrado"
- `unauthorized`: 401, "No autorizado"
- `passwordsDontMatch`: 400, "Contraseñas no coinciden"
- `badPasswordValidation`: 400, "Contraseña debe tener al menos 8 caracteres"
- Y muchos más...

**Middleware global** (`src/middlewares/error.middleware.js`):
```javascript
function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    message: err.message,
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });
}
```

## Integración con DGA

### Servicio de Envío (`src/services/wellData/handleSendData.service.js`)

**Función**: `processAndPostData(wellData, well)`

**Flujo**:
1. Recibe un `wellData` recién creado
2. Verifica que el pozo esté activo (`well.isActived`)
3. Si otro reporte de la misma obra, fecha y hora ya está enviado, no envía y marca este como enviado: la DGA guarda una medición por hora y advierte que retransmitir puede bloquear al centro de control
4. Formatea los datos según el formato requerido por DGA
5. Realiza POST a la API de DGA (vía axios, con timeout de 12 s)
6. Lee la respuesta JSON de la DGA: éxito con `status: '00'`
7. Actualiza `wellData.sent = true` si éxito
8. Guarda `sentDate` con fecha/hora del envío

**Trigger**: Hook `afterCreate` en modelo `wellData`. `POST /massImportWellData` usa `bulkCreate` sin `individualHooks`, así que los reportes que entran por esa ruta no se envían a la DGA.

**Credenciales DGA**: son propias de cada pozo y se guardan en `wells.rutEmpresa`, `wells.rutUsuario` y `wells.password`. El MOP las entrega una sola vez y no se pueden rotar, por lo que no deben aparecer en respuestas HTTP ni en logs. Las variables `DGA_*` de las plantillas antiguas no se usan.

**Rechazo por duplicado**: los pozos pueden enviar más de un reporte por hora y la DGA rechaza los siguientes con "Ya existe un registro en esa fecha, hora para la obra". Como la hora sí quedó registrada en la DGA, `processAndPostData` trata ese rechazo como envío exitoso y marca el reporte con `sent = true`. Los reportes rechazados así antes del PR #97 (noviembre de 2026) siguen con `sent = false`.

### Reintento diario (`src/jobs/dga-retry.js`)

Reenvía a la DGA los reportes que no recibieron `00`. Corre dentro de la API, una vez al día a las 03:00 (`DGA_RETRY_CRON_SCHEDULE`), y reemplaza al SENDER. Sigue la sección 6 del documento de transmisión de la DGA:

- **§6.2:** cada medición fallida se reenvía una vez al día, a partir del día siguiente, hasta recibir `00`. La ventana es de 35 días.
- **§6.1:** las mediciones atrasadas se envían de a una, con 5 minutos entre cada envío. Cada corrida envía como máximo 250, y el resto queda para el día siguiente. Van primero las de ayer y después las más antiguas, para que cada falla nueva tenga su reintento al día siguiente aunque haya mucha cola atrasada.
- **§6.3:** no se retransmite lo que la DGA ya tiene. Se envía una sola medición por pozo, fecha y hora (la primera que llegó), y se omite toda hora que ya tenga un reporte enviado.

Qué cuenta como pendiente lo define `src/services/wellData/pendientesDga.service.js`, que comparten el reintento y la alerta de las 08:00. La alerta avisa si alguna medición de ayer sigue sin aceptarse después del reintento (#70).

Solo toma reportes de pozos activos, creados en días anteriores al de la corrida (y hace más de 2 horas, para dar tiempo al envío automático) y después de la última activación del pozo (`editStatusDate`, que el modelo `well` fija cada vez que cambia `isActived`). Un rechazo o un error no detiene la corrida: se registra y sigue con el siguiente. `processAndPostData` relee el reporte antes de decidir, para que nadie que lo tenga cargado de antes retransmita lo que otro ya envió.

### SENDER (eliminado)

El SENDER era un servicio en Ruby on Rails que reintentaba los envíos fallidos llamando a `/fetchUnsentReports` y `/repostToDGA` con una clave interna (`INTERNAL_API_KEY`). No corría desde marzo de 2025 y se eliminó en noviembre de 2026, junto con esas dos rutas y la clave, al pasar el reintento a la API.

## Configuración

### Variables de Entorno

**Archivo**: `.env` (ver `.env.example` como plantilla)

```bash
# Base de datos PostgreSQL
DB_USERNAME=postgres
DB_PASSWORD=password123
DB_NAME=wellproject_dev
DB_PORT=5432
DB_HOST=db              # 'db' para Docker, 'localhost' para local
DB_HOST_LOCAL=localhost

# Entorno
NODE_ENV=development    # 'development', 'test', 'production'

# Autenticación
JWT_SECRET=your_jwt_secret_key_here
BCRYPT_SALT_ROUNDS=10

# Email (Nodemailer)
EMAIL_USER=your_email@gmail.com
EMAIL_PASS=your_app_password

# Alertas de monitoreo de pozos
ALERT_EMAIL_TO=destino@example.com
ALERT_CRON_SCHEDULE=0 8 * * *    # una vez al día; la alerta asume chequeos cada 24 h
DGA_RETRY_CRON_SCHEDULE=0 3 * * *    # reintento diario a la DGA
CRON_TIMEZONE=America/Santiago
```

En producción existen dos archivos: `~/WellProject/.env`, que docker-compose inyecta al crear el contenedor, y `~/WellProject/API/.env`, que `dotenv` lee al arrancar. Las variables repetidas en ambos toman el valor del primero, porque `dotenv` no sobrescribe las que ya existen. Un cambio en `API/.env` se aplica con `docker-compose restart api`; uno en `.env` raíz requiere recrear el contenedor con `docker-compose up -d --no-deps api`.

### Configuración de Sequelize

**Archivo**: `config/config.js`

```javascript
module.exports = {
  development: {
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: process.env.DB_PORT,
    host: process.env.DB_HOST,
    dialect: 'postgres',
  },
  test: {
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: `${process.env.DB_NAME}_test`,
    port: process.env.DB_PORT,
    host: process.env.DB_HOST,
    dialect: 'postgres',
  }
}
```

**Sequelize CLI**: `.sequelizerc`
```javascript
const path = require('path');

module.exports = {
  'config': path.resolve('config', 'config.js'),
  'models-path': path.resolve('models'),
  'seeders-path': path.resolve('seeders'),
  'migrations-path': path.resolve('migrations')
};
```

## Docker

### docker-compose.yml

**Servicios**:

1. **api** (Node.js/Express)
   - Build: `API/development.Dockerfile`
   - Puerto: 3000
   - Depends on: `db`
   - Código montado como volumen (`./API:/usr/src/app`), pero corre con `node src/server.js`: no recarga sola
   - Healthcheck: `GET /health` cada minuto; `docker ps` muestra `(healthy)` o `(unhealthy)`
   - Logs con rotación: 5 archivos de 20 MB

2. **db** (PostgreSQL)
   - Imagen: `postgres:14.11-alpine3.19`
   - Puerto: 5432
   - Volumen persistente: `postgres_data`
   - Env vars: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`

Los puertos 3000 y 5432 se publican en todas las interfaces del host. En producción el security group de AWS es lo único que los mantiene cerrados a internet.

**Comandos** (desarrollo local; en producción seguir `API/documentations/amazon-instance.md`, que reemplaza `down` por `restart -t 15 api` y nunca usa `up -d` sin `--no-deps`):
```bash
# Iniciar todos los servicios
docker-compose up -d

# Ver logs
docker-compose logs -f api

# Detener servicios
docker-compose down

# Reconstruir contenedores
docker-compose up -d --build
```

## Comandos de Desarrollo

### Instalación y Setup

```bash
cd API

# Instalar dependencias
npm install

# Configurar variables de entorno
cp .env.example .env
# Editar .env con tus credenciales

# Crear base de datos (si no existe)
npx sequelize-cli db:create

# Ejecutar migraciones
npx sequelize-cli db:migrate

# (Opcional) Ejecutar seeds
npx sequelize-cli db:seed:all
```

### Desarrollo

```bash
# Producción (lo que corre el contenedor api)
npm start

# Desarrollo con hot reload (nodemon)
npm run dev

# Tests (excluye los de modelos y migraciones, que limpian la base)
npm test

# Tests de modelos
npm run test:models

# Tests con base real: migraciones y consultas SQL (reconstruye la base de pruebas)
npm run test:db
```

Producción corre con `node src/server.js`: si el proceso termina por un error, Docker reinicia el contenedor. nodemon queda solo para desarrollo; en docker-compose se activa con un `docker-compose.override.yml` local (ver `API/README.md`).

Sequelize no imprime las consultas SQL salvo con `DB_LOGGING=true`. Producción corre con `NODE_ENV=development` y `config/config.js` solo define `development` y `test`: no cambiar `NODE_ENV` a `production` sin agregar antes esa configuración.

### Sequelize CLI

```bash
# Crear nueva migración
npx sequelize-cli migration:generate --name add-new-field

# Ejecutar migraciones pendientes
npx sequelize-cli db:migrate

# Revertir última migración
npx sequelize-cli db:migrate:undo

# Revertir todas las migraciones
npx sequelize-cli db:migrate:undo:all

# Crear seed
npx sequelize-cli seed:generate --name demo-users

# Ejecutar seeds
npx sequelize-cli db:seed:all

# Revertir último seed
npx sequelize-cli db:seed:undo

# Crear modelo (genera modelo + migración)
npx sequelize-cli model:generate --name User --attributes name:string,email:string
```

## Testing

**Framework**: Jest 29.7.0

**Ubicación**: `tests/`

**Configuración**: `package.json`
```json
{
  "scripts": {
    "test": "NODE_ENV=test jest --testPathIgnorePatterns tests/models tests/migrations tests/db",
    "test:models": "NODE_ENV=test jest tests/models",
    "test:db": "NODE_ENV=test jest --runInBand tests/migrations tests/db"
  }
}
```

**Faker**: `@faker-js/faker` para generar datos de prueba

**Estado actual**: `npm test` cubre controladores, middlewares y utilidades con los modelos mockeados, sin base de datos ni red, y corre en el CI de cada PR que cambia `API/`. Los tests de `tests/models` usan una base real y la limpian, por eso van aparte en `npm run test:models`. Los de `tests/migrations` y `tests/db` reconstruyen la base de pruebas ejecutando todas las migraciones, para probar las migraciones y las consultas SQL propias sobre el mismo esquema que producción; corren con `npm run test:db` y en un segundo job del CI con Postgres 14.11.

## Deployment

### Entorno de Producción

**Plataforma**: una instancia AWS EC2 con docker-compose (API y PostgreSQL en contenedor) detrás de Nginx. No hay RDS ni PM2.

**Despliegue**: manual. Lo mergeado en `master` no llega a producción hasta que alguien lo despliega. El procedimiento completo, con verificaciones de solo lectura, respaldo y rollback, está en `API/documentations/amazon-instance.md`. Los puntos que más suelen fallar son los siguientes:

1. La instancia no tiene llave de GitHub, así que los cambios se bajan por HTTPS (`git fetch https://github.com/Emiliax16/WellProject.git master`).
2. La API corre con `node` y no recarga sola: después del merge hay que hacer `docker-compose restart -t 15 api` (sin `-t`, la versión 2.17 corta a los 10 s).
3. Si cambia `package.json`, la imagen se reconstruye en dos pasos para elegir el momento del corte: primero `docker-compose build api`, que corre con la API arriba, y luego, en un momento sin reportes de pozos, `docker-compose up -d -V --force-recreate --no-deps api`, que recrea el contenedor y deja la API unos segundos sin responder. Nunca `down`, ni `up -d` sin `--no-deps`.
4. Antes de migrar, hay que hacer `pg_dump`.

**Variables de entorno**: ver la sección Configuración. Nunca se commitean.

## Convenciones de Desarrollo

### Git

**Convenciones detalladas**: Ver `documentations/git-conventions.md`

**Branches**:
- `master` - Rama principal (producción)
- `feature/nombre-descriptivo` - Nuevas funcionalidades
- `bugfix/nombre-descriptivo` - Corrección de bugs

**Commits**:
- Mensajes en español
- Conciso y descriptivo
- Enfocar en el "por qué", no solo el "qué"

**Pull Requests**:
1. Crear branch desde `master`
2. Commits pequeños y descriptivos
3. Crear PR con descripción clara
4. Requiere revisión y aprobación
5. Merge a `master`

**Proceso detallado**: Ver `documentations/dev-process.md` y `documentations/review-pr-process.md`

### Código

**Nombres de archivos**:
- Modelos: camelCase (`user.js`, `wellData.js`)
- Controladores: camelCase con sufijo `.controller.js` (`user.controller.js`)
- Rutas: camelCase con sufijo `.route.js` (`user.route.js`)
- Middlewares: camelCase con sufijo `.middleware.js` (`auth.middleware.js`)
- Utilidades: camelCase con sufijo `.util.js` (`auth.util.js`)

**Estructura de controladores**:
```javascript
const controllerFunction = async (req, res, next) => {
  try {
    // Lógica
    res.status(200).json(data);
  } catch (error) {
    next(error); // Delegar a error middleware
  }
};
```

**Manejo de errores**:
- Usar `throw new ErrorHandler(errorCode)` para errores esperados
- `try/catch` en todos los controladores async
- Delegar a `next(error)` para manejo global

## Documentación Adicional

Ver carpeta `documentations/`:

- **amazon-instance.md**: Operación de la instancia de producción: revisiones, despliegue, rollback, base en solo lectura, reintento a la DGA y alertas
- **dev-process.md**: Proceso de desarrollo completo
- **files-order.md**: Estructura de archivos detallada
- **git-conventions.md**: Convenciones de Git y commits
- **model.md**: Diagramas y explicación de modelos
- **review-pr-process.md**: Proceso de revisión de PRs
- **sequelize-commands.md**: Comandos de Sequelize CLI
- **setup.md**: Instrucciones de instalación paso a paso
- **technologies.md**: Explicación de tecnologías utilizadas

## Recursos Adicionales

### Documentación Externa
- [Express.js](https://expressjs.com/)
- [Sequelize ORM](https://sequelize.org/)
- [PostgreSQL](https://www.postgresql.org/docs/)
- [JWT](https://jwt.io/)
- [bcrypt.js](https://www.npmjs.com/package/bcryptjs)

### Repositorio
- GitHub: https://github.com/Emiliax16/WellProject
- Rama principal: `master`

### Endpoints de Producción
- API Backend: `https://promedicionbackend.com/`
- Frontend: `https://promedicion.cl/` (servido desde S3/CloudFront, repositorio `WellProjectFront`)

---

**Última actualización**: 2026-11-15
**Autor**: Equipo WellProject

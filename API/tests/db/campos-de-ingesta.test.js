// campos-de-ingesta.test.js
//
// Comprueba contra Postgres lo que `tests/controllers/campos-de-ingesta.test.js`
// comprueba con los modelos mockeados: cada reporte de la ingesta queda con los
// valores que fija el servidor en `id`, `sent`, `sentDate`, `createdAt` y
// `updatedAt`, y los ids salen de la secuencia en orden.
//
// El pozo está inactivo, así que el hook `afterCreate` no intenta enviar nada.

const { sequelize } = require('../../models');
const { createWellData, bulkCreateWellData } = require('../../src/controllers/wellData.controller');
const { migrarTodo } = require('../helpers/migrar');

jest.setTimeout(60000);

const CODIGO = 'OB-0902-639';

const medicion = (hora) => ({
  code: CODIGO,
  date: '07/12/2026',
  hour: hora,
  totalizador: 123456,
  caudal: '2,50',
  nivel_freatico: '30,10',
});

const CAMPOS_AJENOS = {
  id: 1,
  sent: true,
  sentDate: '07/12/2026 14:00:05',
  createdAt: '2020-01-01T00:00:00.000Z',
  updatedAt: '2020-01-01T00:00:00.000Z',
};

const crearRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.send = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const llamar = async (handler, body) => {
  const res = crearRes();
  const next = jest.fn();
  await handler({ body }, res, next);
  if (next.mock.calls.length > 0) {
    throw next.mock.calls[0][0];
  }
  return res;
};

const leerReportes = async () =>
  (await sequelize.query(
    `SELECT id, hour, sent, "sentDate", "createdAt", "updatedAt" FROM "wellData" ORDER BY hour`
  ))[0];

describe('ingesta pública contra la base', () => {
  let inicio;

  beforeEach(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    await migrarTodo();
    await sequelize.query(`
      INSERT INTO roles (id, type, description, "isAdmin", "isCompany", "isDistributor", "createdAt", "updatedAt")
        VALUES (2, 'normal', 'Cliente', false, false, false, now(), now());
      INSERT INTO users (id, name, email, encrypted_password, "roleId", "isActived", "createdAt", "updatedAt")
        VALUES (1, 'Cliente', 'cliente@example.com', 'x', 2, true, now(), now());
      INSERT INTO clients (id, "userId", "createdAt", "updatedAt") VALUES (1, 1, now(), now());
      INSERT INTO wells (name, location, "isActived", "clientId", code, "createdAt", "updatedAt")
        VALUES ('Pozo 1', 'Región de Valparaíso', false, 1, '${CODIGO}', now(), now());`);
    inicio = Date.now() - 60 * 1000;
  });

  afterEach(() => {
    console.log.mockRestore();
  });

  afterAll(async () => {
    await sequelize.close();
  });

  const comprobarValoresDelServidor = (reporte) => {
    expect(reporte.sent).toBe(false);
    expect(reporte.sentDate).toBeNull();
    expect(reporte.createdAt.getTime()).toBeGreaterThanOrEqual(inicio);
    expect(reporte.updatedAt.getTime()).toBeGreaterThanOrEqual(inicio);
  };

  test('POST /wellData: guardar el reporte con los valores del servidor y el siguiente sin chocar', async () => {
    await llamar(createWellData, { ...medicion('14:00:00'), ...CAMPOS_AJENOS, id: 2 });
    await llamar(createWellData, medicion('15:00:00'));
    await llamar(createWellData, medicion('16:00:00'));

    const reportes = await leerReportes();
    expect(reportes.map((r) => r.id)).toEqual([1, 2, 3]);
    reportes.forEach(comprobarValoresDelServidor);
  });

  test('POST /massImportWellData: guardar el lote con los valores del servidor y el siguiente sin chocar', async () => {
    await llamar(bulkCreateWellData, [
      { ...medicion('14:00:00'), ...CAMPOS_AJENOS, id: 3 },
      { ...medicion('15:00:00'), ...CAMPOS_AJENOS, id: 4 },
    ]);
    await llamar(createWellData, medicion('16:00:00'));
    await llamar(createWellData, medicion('17:00:00'));

    const reportes = await leerReportes();
    expect(reportes.map((r) => r.id)).toEqual([1, 2, 3, 4]);
    reportes.forEach(comprobarValoresDelServidor);
  });
});

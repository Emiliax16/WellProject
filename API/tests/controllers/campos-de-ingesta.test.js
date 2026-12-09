// campos-de-ingesta.test.js
//
// `POST /wellData` y `POST /massImportWellData` guardan de cada reporte solo
// los campos de la medición que envía el datalogger. `realDate` se calcula
// desde `date`, y el resto de las columnas las fija el servidor.
//
// Los modelos van mockeados, así que no hace falta base de datos ni red. La
// prueba contra Postgres está en `tests/db/campos-de-ingesta.test.js`.

const mockWellFindOne = jest.fn();
const mockWellFindAll = jest.fn();
const mockWellDataFindOne = jest.fn();
const mockWellDataFindAll = jest.fn();
const mockWellDataCreate = jest.fn();
const mockWellDataBulkCreate = jest.fn();

jest.mock('../../models', () => ({
  Op: require('sequelize').Op,
  well: {
    findOne: (...a) => mockWellFindOne(...a),
    findAll: (...a) => mockWellFindAll(...a),
  },
  wellData: {
    findOne: (...a) => mockWellDataFindOne(...a),
    findAll: (...a) => mockWellDataFindAll(...a),
    create: (...a) => mockWellDataCreate(...a),
    bulkCreate: (...a) => mockWellDataBulkCreate(...a),
  },
  client: {},
  company: {},
  distributor: {},
}));

jest.mock('../../src/services/wellData/handleSendData.service', () => jest.fn());

const { createWellData, bulkCreateWellData } = require('../../src/controllers/wellData.controller');

// Lo que manda hoy el datalogger: seis campos, con decimales con coma.
const MEDICION = {
  code: 'OB-0902-639',
  date: '07/12/2026',
  hour: '14:00:00',
  totalizador: 123456,
  caudal: '2,50',
  nivel_freatico: '30,10',
};

// Columnas que fija el servidor, más un campo que no existe en el modelo.
const CAMPOS_AJENOS = {
  id: 1,
  sent: true,
  sentDate: '07/12/2026 14:00:05',
  createdAt: '2020-01-01T00:00:00.000Z',
  updatedAt: '2020-01-01T00:00:00.000Z',
  campoInventado: 'x',
};

// Lo que debe llegar al modelo: la medición, con los decimales normalizados y
// `realDate` calculada desde `date`.
const GUARDADO = {
  code: 'OB-0902-639',
  date: '07/12/2026',
  hour: '14:00:00',
  totalizador: 123456,
  caudal: 2.5,
  nivel_freatico: 30.1,
  realDate: new Date(2026, 11, 7),
};

const crearRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.send = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockWellFindOne.mockResolvedValue({ code: 'OB-0902-639' });
  mockWellFindAll.mockResolvedValue([{ code: 'OB-0902-639' }]);
  mockWellDataFindOne.mockResolvedValue(null);
  mockWellDataFindAll.mockResolvedValue([]);
  mockWellDataCreate.mockImplementation(async (datos) => ({ id: 10, ...datos }));
  mockWellDataBulkCreate.mockResolvedValue([]);
});

afterEach(() => {
  console.log.mockRestore();
});

describe('POST /wellData', () => {
  test('guardar solo los campos de la medición', async () => {
    const res = crearRes();
    const next = jest.fn();

    await createWellData({ body: { ...MEDICION, ...CAMPOS_AJENOS } }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockWellDataCreate).toHaveBeenCalledTimes(1);
    expect(mockWellDataCreate.mock.calls[0][0]).toEqual(GUARDADO);
  });

  test('guardar igual que antes una medición sin campos extra', async () => {
    const res = crearRes();

    await createWellData({ body: { ...MEDICION } }, res, jest.fn());

    expect(mockWellDataCreate.mock.calls[0][0]).toEqual(GUARDADO);
    expect(res.json).toHaveBeenCalledWith({ id: 10, ...GUARDADO });
  });

  test('seguir respondiendo 404 si el código no es de ningún pozo', async () => {
    mockWellFindOne.mockResolvedValue(null);
    const res = crearRes();

    await createWellData({ body: { ...MEDICION, ...CAMPOS_AJENOS } }, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).toHaveBeenCalledWith({ message: 'Code no pertenece a ningún pozo registrado' });
    expect(mockWellDataCreate).not.toHaveBeenCalled();
  });
});

describe('POST /massImportWellData', () => {
  test('guardar solo los campos de la medición en cada reporte del lote', async () => {
    const res = crearRes();
    const next = jest.fn();
    const otraHora = { ...MEDICION, hour: '15:00:00' };

    await bulkCreateWellData(
      { body: [{ ...MEDICION, ...CAMPOS_AJENOS }, { ...otraHora, ...CAMPOS_AJENOS, id: 2 }] },
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    expect(mockWellDataBulkCreate).toHaveBeenCalledTimes(1);
    expect(mockWellDataBulkCreate.mock.calls[0][0]).toEqual([GUARDADO, { ...GUARDADO, hour: '15:00:00' }]);
  });

  test('conservar en los errores el reporte tal como llegó', async () => {
    mockWellFindAll.mockResolvedValue([]);
    const res = crearRes();
    const reporte = { ...MEDICION, ...CAMPOS_AJENOS };

    await bulkCreateWellData({ body: [reporte] }, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.send).toHaveBeenCalledWith({
      message: 'No se pudo crear ningún reporte',
      errors: [{ message: 'Code no pertenece a ningún pozo registrado', report: reporte }],
    });
  });
});

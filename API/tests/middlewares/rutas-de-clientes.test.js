// rutas-de-clientes.test.js
//
// Editar o borrar la cuenta de un cliente lo hacen su empresa o un admin, que
// es lo que ofrece el portal: los botones de editar y eliminar cliente solo
// aparecen para esos dos roles. Las rutas de los pozos del cliente siguen
// abiertas también para el propio cliente.
//
// Se ejercita el middleware real de cada ruta con tokens firmados, tomándolo de
// la pila del router de Express, igual que en `rutas-de-asignacion.test.js`.
// Los modelos van mockeados y el handler nunca llega a ejecutarse.

process.env.JWT_SECRET = 'secreto-solo-para-tests';

// El middleware revalida al usuario en la base. Cada rol tiene un id fijo y el
// usuario mockeado devuelve ese mismo rol, igual que en una sesión vigente.
const ROL_POR_ID = { 1: 'admin', 2: 'company', 3: 'distributor', 4: 'normal' };
jest.mock('../../models', () => ({
  company: {}, distributor: {}, client: {}, well: {}, wellData: {}, person: {},
  user: {
    findByPk: async (id) => ({ id, isActived: true, getRole: async () => ({ type: ROL_POR_ID[id] }) }),
  },
}));
jest.mock('../../src/services/activityLog.service', () => ({
  createActivityLog: jest.fn(),
}));

const jwt = require('jsonwebtoken');
const clientRouter = require('../../src/routes/client.route');

const ID_POR_ROL = { admin: 1, company: 2, distributor: 3, normal: 4 };
const tokenDe = (type) => jwt.sign({ id: ID_POR_ROL[type], type }, process.env.JWT_SECRET);

// Devuelve el primer middleware (el authMiddleware) de la ruta indicada.
const authDeRuta = (metodo, ruta) => {
  const capa = clientRouter.stack.find(
    (l) => l.route && l.route.path === ruta && l.route.methods[metodo]
  );
  if (!capa) {
    throw new Error(`No existe la ruta ${metodo.toUpperCase()} ${ruta}`);
  }
  return capa.route.stack[0].handle;
};

const pasarPor = async (middleware, type) => {
  const next = jest.fn();
  const req = { headers: { authorization: `Bearer ${tokenDe(type)}` }, body: {} };
  await middleware(req, {}, next);
  return next.mock.calls[0][0];
};

let silenciarConsola;

beforeAll(() => {
  // `decodeToken` escribe en consola en cada llamada.
  silenciarConsola = jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  silenciarConsola.mockRestore();
});

const RUTAS_DE_LA_CUENTA = [
  ['put', '/clients/:id/edit'],
  ['delete', '/clients/:id/delete'],
];

describe.each(RUTAS_DE_LA_CUENTA)('cuenta del cliente: %s %s', (metodo, ruta) => {
  const middleware = authDeRuta(metodo, ruta);

  it.each(['admin', 'company'])('dejar pasar al rol %s', async (rol) => {
    expect(await pasarPor(middleware, rol)).toBeUndefined();
  });

  it.each(['normal', 'distributor'])('rechazar al rol %s', async (rol) => {
    const error = await pasarPor(middleware, rol);

    expect(error.statusCode).toBe(401);
    expect(error.message).toBe('Recurso no autorizado.');
  });
});

const RUTAS_DE_POZOS = [
  ['get', '/clients'],
  ['get', '/clients/:id/wells'],
  ['get', '/clients/:id/wells/:code'],
  ['get', '/clients/:id/wells/:code/data'],
  ['post', '/clients/:id/wells/create'],
  ['post', '/clients/:id/wells/:code/add'],
  ['delete', '/clients/:id/wells/:code/delete'],
  ['put', '/clients/:id/wells/:code/edit'],
];

describe.each(RUTAS_DE_POZOS)('sin cambios: %s %s', (metodo, ruta) => {
  const middleware = authDeRuta(metodo, ruta);

  it.each(['admin', 'company', 'normal'])('dejar pasar al rol %s', async (rol) => {
    expect(await pasarPor(middleware, rol)).toBeUndefined();
  });

  it('rechazar al rol distributor', async () => {
    const error = await pasarPor(middleware, 'distributor');

    expect(error.statusCode).toBe(401);
  });
});

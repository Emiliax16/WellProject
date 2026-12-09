// cabeceras.test.js
//
// La API no anuncia con qué está hecha. Express agrega `X-Powered-By: Express`
// a cada respuesta salvo que se desactive, y esa cabecera no le sirve al portal
// ni a los dataloggers.
//
// Se levanta la aplicación completa en un puerto local efímero y se hace una
// petición real, para comprobar la respuesta tal como sale de Express. Los
// modelos van mockeados y la ruta consultada no existe, así que no se toca la
// base. El logger de peticiones escribe en consola y se silencia.

jest.mock('../../models', () => new Proxy({}, { get: () => ({}) }));

const http = require('http');
const app = require('../../src/app');

let servidor;
let puerto;

beforeAll((listo) => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  servidor = app.listen(0, '127.0.0.1', () => {
    puerto = servidor.address().port;
    listo();
  });
});

afterAll((listo) => {
  console.log.mockRestore();
  servidor.close(listo);
});

const pedir = (ruta) =>
  new Promise((resolver, rechazar) => {
    http
      .get({ host: '127.0.0.1', port: puerto, path: ruta }, (res) => {
        res.resume();
        res.on('end', () => resolver(res));
      })
      .on('error', rechazar);
  });

describe('cabeceras de las respuestas', () => {
  test('omitir X-Powered-By', async () => {
    const res = await pedir('/ruta-que-no-existe');

    expect(res.statusCode).toBe(404);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

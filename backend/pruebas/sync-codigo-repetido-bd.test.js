// Sincronización computadora → nube cuando dos productos INTERCAMBIAN su código de barras,
// con la regla nueva (código único solo entre ACTIVOS de la MISMA sucursal, migración 028).
// Necesita una base VACÍA de pruebas (se borra todo lo que tenga):
//   TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5432/prueba" npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const URL_BD = process.env.TEST_DATABASE_URL;
if (!URL_BD) {
  test('sync con códigos intercambiados: omitidas (falta TEST_DATABASE_URL)', { skip: 'define TEST_DATABASE_URL para correrlas' }, () => {});
  return;
}

process.env.DATABASE_URL = URL_BD;
process.env.DB_SSL = 'false';
process.env.JWT_SECRET = 'prueba-sync-codigo-0123456789abcdef';
process.env.PORT = '0';
process.env.HOST = '127.0.0.1';
process.env.SYNC_KEY = 'clave-de-sincronizacion-de-prueba-123';
delete process.env.COMPOINT_ID_EQUIPO;
delete process.env.COMPOINT_MARCAS;
delete process.env.FRONTEND_DIR;

const pool = require('../db');
let base, servidor, sucursalId;

async function aplicar(lote) {
  const r = await fetch(base + '/api/sync/aplicar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Key': process.env.SYNC_KEY },
    body: JSON.stringify({ lote })
  });
  return { status: r.status, json: await r.json() };
}
const fila = async (id) => (await pool.query('SELECT * FROM productos WHERE id = $1', [id])).rows[0];

test.before(async () => {
  await pool.query('DROP SCHEMA public CASCADE');
  await pool.query('CREATE SCHEMA public');
  await pool.query(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'schema.sql'), 'utf8'));
  const app = require('../server');
  servidor = app.server;
  if (!servidor.listening) await new Promise((ok) => servidor.once('listening', ok));
  base = 'http://127.0.0.1:' + servidor.address().port;
  for (let i = 0; i < 100; i++) {
    const r = await pool.query("SELECT 1 FROM schema_migrations WHERE nombre LIKE '028%'").catch(() => ({ rows: [] }));
    if (r.rows.length) break;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  sucursalId = (await pool.query("INSERT INTO sucursales (nombre, activo) VALUES ('Matriz', true) RETURNING id")).rows[0].id;
});

test.after(async () => {
  await new Promise((ok) => { servidor.close(() => ok()); setTimeout(ok, 2000); });
  await pool.end().catch(() => {});
});

test('la migración 028 deja el código único solo por sucursal y entre activos', async () => {
  const otra = (await pool.query("INSERT INTO sucursales (nombre, activo) VALUES ('Norte', true) RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO productos (sucursal_id, nombre, precio, codigo_barras, activo) VALUES ($1, 'Borrado', 10, '111', false)", [sucursalId]);
  await pool.query("INSERT INTO productos (sucursal_id, nombre, precio, codigo_barras) VALUES ($1, 'Nuevo', 10, '111')", [sucursalId]);
  await pool.query("INSERT INTO productos (sucursal_id, nombre, precio, codigo_barras) VALUES ($1, 'En otra sucursal', 10, '111')", [otra]);
  await assert.rejects(
    pool.query("INSERT INTO productos (sucursal_id, nombre, precio, codigo_barras) VALUES ($1, 'Repetido', 10, '111')", [sucursalId]),
    (e) => e.code === '23505'
  );
});

test('dos productos que intercambian su código en la computadora se suben bien a la nube', async () => {
  const a = (await pool.query("INSERT INTO productos (sucursal_id, nombre, precio, codigo_barras) VALUES ($1, 'A', 10, 'X-1') RETURNING *", [sucursalId])).rows[0];
  const b = (await pool.query("INSERT INTO productos (sucursal_id, nombre, precio, codigo_barras) VALUES ($1, 'B', 20, 'Y-2') RETURNING *", [sucursalId])).rows[0];
  const r = await aplicar([
    { t: 'productos', pk: a.id, fila: { ...a, codigo_barras: 'Y-2' } },
    { t: 'productos', pk: b.id, fila: { ...b, codigo_barras: 'X-1' } }
  ]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.fallidos, []);
  assert.equal((await fila(a.id)).codigo_barras, 'Y-2');
  assert.equal((await fila(b.id)).codigo_barras, 'X-1');
});

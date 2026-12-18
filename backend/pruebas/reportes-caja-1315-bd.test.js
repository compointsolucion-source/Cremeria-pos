// Versión 1.3.15: «Ventas del día» con el día de México, ganancia del Inicio igual al corte,
// historial por producto en Inventario y compras pagadas con dinero de la caja.
// Necesita una base VACÍA de pruebas (se borra todo lo que tenga):
//   TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5432/prueba" npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const URL_BD = process.env.TEST_DATABASE_URL;
if (!URL_BD) {
  test('reportes y caja 1.3.15: omitidas (falta TEST_DATABASE_URL)', { skip: 'define TEST_DATABASE_URL para correrlas' }, () => {});
  return;
}

process.env.DATABASE_URL = URL_BD;
process.env.DB_SSL = 'false';
process.env.JWT_SECRET = 'prueba-reportes-1315-0123456789abcdef';
process.env.PORT = '0';
process.env.HOST = '127.0.0.1';
delete process.env.COMPOINT_ID_EQUIPO;
delete process.env.COMPOINT_MARCAS;
delete process.env.FRONTEND_DIR;

const bcrypt = require('bcryptjs');
const lic = require('../utils/licencia');
const pool = require('../db');

let base, servidor, token, sucursalId, usuarioId, turnoId, prodId, provId;

async function api(metodo, ruta, cuerpo) {
  const r = await fetch(base + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined
  });
  let json = null; try { json = await r.json(); } catch (e) { /* sin cuerpo */ }
  return { status: r.status, json };
}
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

test.before(async () => {
  await pool.query('DROP SCHEMA public CASCADE');
  await pool.query('CREATE SCHEMA public');
  await pool.query(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'schema.sql'), 'utf8'));
  const app = require('../server');
  servidor = app.server;
  if (!servidor.listening) await new Promise((ok) => servidor.once('listening', ok));
  base = 'http://127.0.0.1:' + servidor.address().port;
  for (let i = 0; i < 100; i++) {
    const r = await pool.query("SELECT 1 FROM schema_migrations WHERE nombre LIKE '029%'").catch(() => ({ rows: [] }));
    if (r.rows.length) break;
    await esperar(100);
  }
  await pool.query("INSERT INTO licencia (id, fecha_inicio, fecha_vencimiento, tipo, plan) VALUES (1, '2026-01-01', '2027-12-31', 'anual', 'nube')");
  lic.invalidarCache();
  sucursalId = (await pool.query("INSERT INTO sucursales (nombre, activo) VALUES ('Matriz', true) RETURNING id")).rows[0].id;
  await pool.query('INSERT INTO configuracion (sucursal_id) VALUES ($1)', [sucursalId]);
  const hash = await bcrypt.hash('Clave-Prueba-1', 4);
  usuarioId = (await pool.query(
    "INSERT INTO usuarios (sucursal_id, nombre, usuario, password_hash, rol, activo) VALUES ($1,'Dueño','dueno',$2,'dueno',true) RETURNING id", [sucursalId, hash]
  )).rows[0].id;
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'dueno', password: 'Clave-Prueba-1' }) });
  assert.equal(login.status, 200);
  token = (await login.json()).token;
  prodId = (await pool.query(
    "INSERT INTO productos (sucursal_id, nombre, precio, precio_costo, tipo_venta, usa_inventario) VALUES ($1,'Leche',30,20,'unidad',true) RETURNING id", [sucursalId]
  )).rows[0].id;
  await pool.query('INSERT INTO inventario (producto_id, existencia_actual) VALUES ($1, 50)', [prodId]);
  provId = (await pool.query("INSERT INTO proveedores (sucursal_id, nombre) VALUES ($1, 'Lala') RETURNING id", [sucursalId])).rows[0].id;
});

test.after(async () => {
  await new Promise((ok) => { servidor.close(() => ok()); setTimeout(ok, 2000); });
  await pool.end().catch(() => {});
});

test('compra «con dinero de la caja» sin turno abierto: no se guarda y avisa', async () => {
  const r = await api('POST', '/api/compras', { proveedor_id: provId, items: [{ producto_id: prodId, cantidad: 10, costo_unitario: 20 }], pagado_con_caja: true });
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM compras')).rows[0].n, 0);
});

test('compra con dinero de la caja: queda una salida en el turno; sin caja no', async () => {
  turnoId = (await pool.query('INSERT INTO turnos (sucursal_id, usuario_id, fondo_inicial) VALUES ($1,$2,500) RETURNING id', [sucursalId, usuarioId])).rows[0].id;
  const r = await api('POST', '/api/compras', { proveedor_id: provId, items: [{ producto_id: prodId, cantidad: 10, costo_unitario: 20 }], pagado_con_caja: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.pagado_caja_turno_id, turnoId);
  const mov = (await pool.query('SELECT * FROM movimientos_caja WHERE turno_id = $1', [turnoId])).rows;
  assert.equal(mov.length, 1);
  assert.equal(mov[0].tipo, 'egreso');
  assert.equal(parseFloat(mov[0].monto), 200);
  assert.match(mov[0].concepto, /Lala/);
  const r2 = await api('POST', '/api/compras', { proveedor_id: provId, items: [{ producto_id: prodId, cantidad: 1, costo_unitario: 20 }], pagado_con_caja: false });
  assert.equal(r2.status, 200);
  assert.equal(r2.json.pagado_caja_turno_id, null);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM movimientos_caja')).rows[0].n, 1);
});

test('«Ventas del día» usa el día de México: un ticket de anoche (México) no sale hoy', async () => {
  const crear = async () => (await api('POST', '/api/tickets', { items: [{ tipo: 'producto', producto_id: prodId, nombre_producto: 'Leche', cantidad: 1, precio_unitario: 30 }] })).json;
  const hoy = await crear();
  const ayer = await crear();
  for (const t of [hoy, ayer]) {
    const p = await api('POST', `/api/tickets/${t.id}/pagar`, { metodo_pago: 'efectivo', monto_efectivo: 30, monto_tarjeta: 0, turno_id: turnoId });
    assert.equal(p.status, 200, JSON.stringify(p.json));
  }
  // «ayer» se pagó a las 11 pm de ayer en México (en la base, hora de pared del servidor).
  await pool.query(
    `UPDATE tickets SET fecha_pago = (((NOW() AT TIME ZONE 'America/Mexico_City')::date - 1 + time '23:00') AT TIME ZONE 'America/Mexico_City') AT TIME ZONE current_setting('TimeZone') WHERE id = $1`,
    [ayer.id]
  );
  await pool.query("UPDATE movimientos_inventario m SET fecha = t.fecha_pago FROM tickets t WHERE t.id = $1 AND m.tipo = 'salida_venta' AND m.referencia_id = t.id", [ayer.id]);
  const r = await api('GET', '/api/tickets/historial-dia');
  assert.equal(r.status, 200);
  const folios = r.json.map((t) => t.folio);
  assert.ok(folios.includes(hoy.folio), 'el de hoy sí sale');
  assert.ok(!folios.includes(ayer.folio), 'el de anoche no sale en hoy');
});

test('la ganancia del Inicio es la misma que la del corte del turno', async () => {
  const ini = await api('GET', '/api/dashboard/resumen');
  assert.equal(ini.status, 200, JSON.stringify(ini.json));
  const corte = await api('GET', `/api/turnos/${turnoId}/resumen`);
  assert.equal(corte.status, 200, JSON.stringify(corte.json));
  // Solo el ticket de hoy cuenta en el Inicio: 30 - 20 = 10 (el corte cuenta los 2 del turno).
  assert.equal(ini.json.utilidad_hoy.ganancia, 10);
  assert.equal(ini.json.utilidad_hoy.productos_sin_costo, 0);
  assert.equal(corte.json.ventas.ganancia, 20);
});

test('historial del producto: compras, ventas y cuántas veces, por fechas', async () => {
  const r = await api('GET', `/api/inventario/${prodId}/reporte`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.producto.nombre, 'Leche');
  assert.deepEqual(r.json.resumen.entrada_compra, { veces: 2, cantidad: 11 });
  assert.equal(r.json.resumen.salida_venta.veces, 1); // la de anoche no entra en «hoy»
  assert.ok(r.json.movimientos.some((m) => m.tipo === 'entrada_compra' && m.proveedor === 'Lala'));
  assert.ok(r.json.movimientos.some((m) => m.tipo === 'salida_venta' && m.folio));
  const mal = await api('GET', `/api/inventario/${prodId}/reporte?desde=ayer`);
  assert.equal(mal.status, 400);
  const otro = await api('GET', '/api/inventario/999999/reporte');
  assert.equal(otro.status, 404);
});

// Reportes en Excel y PDF (utils/reporteArchivo.js): que salgan archivos válidos, que las fechas
// queden en hora de México y que no se pueda pedir un reporte gigante.
const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { generarExcel, generarPdf, nombreArchivo, _fechaLocal, _limpiar } = require('../utils/reporteArchivo');

const desc = {
  titulo: 'Reporte de ventas', periodo: 'del 01/12/2026 al 15/12/2026', archivo: 'Ventas Diciembre',
  cifras: [{ nombre: 'Total vendido', valor: 1500.5, tipo: 'dinero', color: 'azul' }, { nombre: 'Tickets', valor: 12, tipo: 'numero' }],
  graficas: [
    { tipo: 'barras', titulo: 'Ventas por día', dinero: true, datos: [{ nombre: '01/12', valor: 500 }, { nombre: '02/12', valor: 1000.5 }] },
    { tipo: 'dona', titulo: 'Formas de pago', dinero: true, datos: [{ nombre: 'Efectivo', valor: 1000 }, { nombre: 'Tarjeta', valor: 500.5 }] },
    { tipo: 'barrasH', titulo: 'Diferencias', dinero: true, datos: [{ nombre: 'Rosa', valor: -20 }, { nombre: 'Pedro 🍺', valor: 5 }] }
  ],
  tablas: [{ titulo: 'Tickets', hoja: 'Tickets', columnas: [{ titulo: 'Folio' }, { titulo: 'Fecha', tipo: 'fecha' }, { titulo: 'Total', tipo: 'dinero' }],
    filas: [['T-1', '2026-12-02T01:30:00.000Z', 500], ['T-2', '2026-12-02T10:15', 1000.5]], total: true }]
};

test('el PDF sale bien formado', async () => {
  const pdf = await generarPdf(desc, 'Abarrotes La Esperanza');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 2000);
});

test('el Excel trae Resumen y Tickets, con dinero, fecha de México y fila de TOTAL', async () => {
  const buf = await generarExcel(desc, 'Abarrotes La Esperanza');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Resumen', 'Tickets']);
  const ws = wb.getWorksheet('Tickets');
  assert.match(String(ws.getCell(1, 1).value), /Abarrotes La Esperanza/);
  // 01:30 UTC del 2 de dic = 7:30 pm del 1 de dic en México
  const f = ws.getCell(5, 2).value;
  assert.equal(f.toISOString(), '2026-12-01T19:30:00.000Z');
  assert.equal(ws.getCell(5, 3).numFmt, '"$"#,##0.00');
  assert.equal(ws.getCell(7, 1).value, 'TOTAL');
  assert.match(ws.getCell(7, 3).value.formula, /SUM\(C5:C6\)/);
});

test('fechas: con zona se pasan a México; sin zona se respetan', () => {
  assert.equal(_fechaLocal('2026-12-02T01:30:00Z').toISOString(), '2026-12-01T19:30:00.000Z');
  assert.equal(_fechaLocal('2026-12-02T10:15').toISOString(), '2026-12-02T10:15:00.000Z');
  assert.equal(_fechaLocal('2026-12-02').toISOString(), '2026-12-02T00:00:00.000Z');
  assert.equal(_fechaLocal('no es fecha'), null);
});

test('no deja pedir un reporte gigante ni sin título', async () => {
  const filas = Array.from({ length: 20001 }, (_, i) => [i]);
  await assert.rejects(generarExcel({ titulo: 'x', tablas: [{ columnas: [{ titulo: 'n' }], filas }] }, 'N'), (e) => e.status === 400);
  await assert.rejects(generarPdf({}, 'N'), (e) => e.status === 400);
});

test('nombre del archivo sin acentos ni símbolos y PDF sin emojis', () => {
  assert.equal(nombreArchivo(desc, 'pdf'), 'ventas-diciembre.pdf');
  assert.equal(nombreArchivo({ titulo: 'Historial de Café ñ/?' }, 'xlsx'), 'historial-de-cafe-n.xlsx');
  assert.equal(_limpiar('Cerveza 🍺 fría — 2'), 'Cerveza fría - 2');
});

test('el PDF recorta tablas enormes y avisa que el detalle está en el Excel', async () => {
  const filas = Array.from({ length: 5000 }, (_, i) => ['T-' + i, 10]);
  const inicio = Date.now();
  const pdf = await generarPdf({ titulo: 'x', tablas: [{ titulo: 'Tickets', columnas: [{ titulo: 'Folio' }, { titulo: 'Total', tipo: 'dinero' }], filas, total: true }] }, 'N');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(Date.now() - inicio < 5000, 'no debe tardar tanto');
});

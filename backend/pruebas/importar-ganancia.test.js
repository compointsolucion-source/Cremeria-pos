const { test } = require('node:test');
const assert = require('node:assert');
const { gananciaDeImportacion } = require('../routes/productos');

test('importar: calcula el % de ganancia sobre el costo', () => {
  assert.strictEqual(gananciaDeImportacion(18, 24), 33.33);
  assert.strictEqual(gananciaDeImportacion(179, 255), 42.46);
  assert.strictEqual(gananciaDeImportacion('231', '337.26'), 46);
});

test('importar: sin costo, sin precio o fuera de rango no guarda %', () => {
  assert.strictEqual(gananciaDeImportacion(0, 85), null);       // «STIC»: costo 0
  assert.strictEqual(gananciaDeImportacion(null, 85), null);
  assert.strictEqual(gananciaDeImportacion(10, null), null);
  assert.strictEqual(gananciaDeImportacion(0.01, 85), null);     // 849,900 %: no cabe en la columna
});

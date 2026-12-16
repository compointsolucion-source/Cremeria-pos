// Columna "Escalones" del Excel de importación (la llena el programa Eleventa-a-Compoint).
const test = require('node:test');
const assert = require('node:assert/strict');
const { leerEscalonesTexto } = require('../routes/productos');

test('lee escalones separados por punto y coma, ordenados por cantidad', () => {
  assert.deepEqual(leerEscalonesTexto('6:40.00; 2:45.00'), [{ desde: 2, precio: 45 }, { desde: 6, precio: 40 }]);
});

test('acepta "=", "|", signo de pesos, coma decimal y cantidades a granel', () => {
  assert.deepEqual(leerEscalonesTexto('1,5 = $90 | 3=$170,50'), [{ desde: 1.5, precio: 90 }, { desde: 3, precio: 170.5 }]);
});

test('ignora lo que no entiende, ceros y vacíos; si se repite la cantidad gana la última', () => {
  assert.deepEqual(leerEscalonesTexto('hola; 0:10; 2:0; 2:50; 2:48'), [{ desde: 2, precio: 48 }]);
  assert.deepEqual(leerEscalonesTexto(''), []);
  assert.deepEqual(leerEscalonesTexto(undefined), []);
  assert.deepEqual(leerEscalonesTexto(null), []);
});

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { copiarDllsVisualCpp, DLLS } = require('../scripts/dll-visual-cpp');

test('copia los 3 archivos de Visual C++ junto a la base de datos', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vcpp-'));
  const origen = path.join(base, 'System32'); const destino = path.join(base, 'bin');
  fs.mkdirSync(origen); fs.mkdirSync(destino);
  for (const d of DLLS) fs.writeFileSync(path.join(origen, d), 'x' + d);
  const r = copiarDllsVisualCpp({ origen, destino });
  assert.deepStrictEqual(r.copiados, DLLS);
  for (const d of DLLS) assert.strictEqual(fs.readFileSync(path.join(destino, d), 'utf8'), 'x' + d);
});

test('si falta uno, falla (para no armar un instalador que no arranca)', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vcpp-'));
  const origen = path.join(base, 'System32'); const destino = path.join(base, 'bin');
  fs.mkdirSync(origen); fs.mkdirSync(destino);
  fs.writeFileSync(path.join(origen, 'vcruntime140.dll'), 'x');
  assert.throws(() => copiarDllsVisualCpp({ origen, destino }), /Falta vcruntime140_1\.dll/);
});

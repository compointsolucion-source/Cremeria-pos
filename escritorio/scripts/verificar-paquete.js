// Revisa que al programa ya armado (carpeta win-unpacked/resources/app) no le falte ninguna pieza.
// Por qué: en la 1.3.17 electron-builder dejó fuera «call-bind-apply-helpers» (lo confundió con «call-bind»)
// y el programa no abría en las computadoras de los clientes ("Cannot find module ...").
// Uso: node scripts/verificar-paquete.js <carpeta resources/app>   → sale con error si falta algo.
const fs = require('fs');
const path = require('path');

const app = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(path.join(app, 'package.json'))) {
  console.error('verificar-paquete: no encontré el programa armado en', app);
  process.exit(1);
}

const faltantes = [];
const esFaltante = (e) => e && (e.code === 'MODULE_NOT_FOUND' || /Cannot find module|ERR_REQUIRE_ESM/.test(String(e.message)));

// 1) Cada dependencia del programa (menos electron, que lo pone Electron mismo)
const deps = Object.keys(require(path.join(app, 'package.json')).dependencies || {});
for (const m of deps) {
  try { require(require.resolve(m, { paths: [app] })); } catch (e) {
    if (esFaltante(e) && !String(e.message).startsWith("Cannot find module 'electron'")) faltantes.push(`${m}: ${String(e.message).split('\n')[0]}`);
  }
}
// 2) Cada archivo del servidor (rutas y utilidades), que es lo que carga el programa al abrir
for (const dir of ['servidor/backend/routes', 'servidor/backend/utils', 'servidor/backend/middleware']) {
  const d = path.join(app, dir);
  if (!fs.existsSync(d)) { faltantes.push(`falta la carpeta ${dir}`); continue; }
  for (const f of fs.readdirSync(d)) {
    if (!f.endsWith('.js')) continue;
    try { require(path.join(d, f)); } catch (e) {
      if (esFaltante(e)) faltantes.push(`${dir}/${f}: ${String(e.message).split('\n')[0]}`);
    }
  }
}

if (faltantes.length) {
  console.error(`\n✖ Al programa armado le faltan piezas (${faltantes.length}). NO se publica:`);
  for (const x of faltantes) console.error('  -', x);
  process.exit(1);
}
console.log(`✔ Programa armado completo: ${deps.length} dependencias y el servidor cargan bien.`);
process.exit(0);

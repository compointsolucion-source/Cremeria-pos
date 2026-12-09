// Arma el instalador para Mac (.dmg) con electron-builder. Se ejecuta en una Mac (el flujo
// «Instalador para Mac» de GitHub usa una Mac en la nube). No publica nada: los programas de
// Windows de los clientes no se enteran.
//   node scripts/construir-mac.js arm64   → Mac con chip Apple (M1, M2, M3, M4…)
//   node scripts/construir-mac.js x64     → Mac con procesador Intel
// Sin cuenta de Apple Developer el programa va con firma «ad-hoc» (ver firmar-mac.js): la Mac lo abre
// después de permitirlo una vez en Configuración del Sistema → Privacidad y seguridad → «Abrir de todas formas».
const { spawnSync } = require('child_process');
const path = require('path');
const arch = process.argv[2] === 'x64' ? 'x64' : 'arm64';
if (process.platform !== 'darwin') { console.error('El instalador para Mac solo se puede armar en una Mac.'); process.exit(1); }
const { archivo } = require('./generar-config');
const prep = spawnSync(process.execPath, [path.join(__dirname, 'preparar-servidor.js')], { stdio: 'inherit' });
if (prep.status !== 0) process.exit(prep.status || 1);
const bin = path.join(__dirname, '..', 'node_modules', '.bin', 'electron-builder');
const r = spawnSync(bin, ['--mac', 'dmg', '--' + arch, '--publish', 'never'], {
  stdio: 'inherit', env: { ...process.env, CLIENTE_ARCHIVO: archivo, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }
});
process.exit(r.status === null ? 1 : r.status);

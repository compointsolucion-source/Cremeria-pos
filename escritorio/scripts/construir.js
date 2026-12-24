// Genera la config del cliente y arma el instalador con electron-builder.
// Con PUBLICAR_ACTUALIZACION=1 (lo hace el flujo "Publicar actualización" de GitHub) también sube la versión
// a GitHub Releases, que es de donde los programas instalados bajan sus actualizaciones.
const { spawnSync } = require('child_process');
const path = require('path');
const { archivo } = require('./generar-config');
const prep = spawnSync(process.execPath, [path.join(__dirname, 'preparar-servidor.js')], { stdio: 'inherit' });
if (prep.status !== 0) process.exit(prep.status || 1);
// Los archivos de Visual C++ que necesita la base de datos (si no, en algunas PC sale el error 3221225781).
if (process.platform === 'win32') require('./dll-visual-cpp').copiarDllsVisualCpp();
const bin = path.join(__dirname, '..', 'node_modules', '.bin', process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder');
// Antes de publicar se arma el programa SIN instalador y se revisa que no le falte ninguna pieza
// (en la 1.3.17 electron-builder dejó fuera un módulo y el programa no abría). Si falta algo, NO se publica.
if (process.env.PUBLICAR_ACTUALIZACION === '1' || process.env.VERIFICAR_PAQUETE === '1') {
  const salida = path.join(__dirname, '..', 'verificar-paquete');
  const armado = spawnSync(bin, ['--win', 'dir', '--x64', '--publish', 'never', `--config.directories.output=${salida}`], {
    stdio: 'inherit', shell: process.platform === 'win32',
    env: { ...process.env, CLIENTE_ARCHIVO: archivo }
  });
  if (armado.status !== 0) process.exit(armado.status || 1);
  const revision = spawnSync(process.execPath, [path.join(__dirname, 'verificar-paquete.js'), path.join(salida, 'win-unpacked', 'resources', 'app')], { stdio: 'inherit' });
  if (revision.status !== 0) process.exit(revision.status || 1);
}
const r = spawnSync(bin, ['--win', 'nsis', '--x64', '--publish', process.env.PUBLICAR_ACTUALIZACION === '1' ? 'always' : 'never'], {
  stdio: 'inherit', shell: process.platform === 'win32',
  env: { ...process.env, CLIENTE_ARCHIVO: archivo }
});
process.exit(r.status === null ? 1 : r.status);

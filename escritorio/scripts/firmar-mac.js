// Después de armar el programa para Mac (y antes de meterlo al .dmg) se le pone una firma «ad-hoc»
// (sin cuenta de Apple). Sin ninguna firma, las Mac con chip Apple dicen que el programa «está dañado»
// y no dejan abrirlo; con la firma ad-hoc solo avisan «no se puede verificar» y se abre con
// «Abrir de todas formas». Firma también lo de adentro (la base de datos, el lector de báscula…).
// En Windows no hace nada.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function firmarMac(contexto) {
  if (contexto.electronPlatformName !== 'darwin') return;
  const app = path.join(contexto.appOutDir, `${contexto.packager.appInfo.productFilename}.app`);
  console.log('Firma ad-hoc:', app);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
};

// La base de datos del negocio (PostgreSQL para Windows) necesita 3 archivos de «Microsoft Visual C++»
// (vcruntime140.dll, vcruntime140_1.dll y msvcp140.dll). Muchas computadoras ya los traen, pero otras no:
// entonces el servidor no arranca y sale «Postgres init script failed (code: 3221225781)» (= falta un .dll).
// Aquí se copian junto a la base de datos dentro del programa (Microsoft permite repartirlos así, junto al
// programa que los usa), para que funcione en cualquier Windows sin instalar nada aparte. Las computadoras
// que ya tienen el programa los reciben con la siguiente actualización.
// Se ejecuta al armar el instalador de Windows (construir.js). En otros sistemas no hace nada.
const fs = require('fs');
const path = require('path');

const DLLS = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll'];

function copiarDllsVisualCpp({ origen, destino } = {}) {
  if (process.platform !== 'win32' && !origen) return { copiados: [], omitido: 'no es Windows' };
  origen = origen || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  destino = destino || path.join(__dirname, '..', 'node_modules', '@embedded-postgres', 'windows-x64', 'native', 'bin');
  if (!fs.existsSync(destino)) throw new Error('No se encontró la base de datos para Windows en ' + destino);
  const copiados = [];
  for (const dll of DLLS) {
    const de = path.join(origen, dll);
    if (!fs.existsSync(de)) throw new Error(`Falta ${dll} en ${origen}: sin él el servidor no arranca en algunas computadoras`);
    fs.copyFileSync(de, path.join(destino, dll));
    copiados.push(dll);
  }
  console.log('Visual C++ junto a la base de datos:', copiados.join(', '));
  return { copiados };
}

module.exports = { copiarDllsVisualCpp, DLLS };
if (require.main === module) copiarDllsVisualCpp();

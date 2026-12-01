// Código de rescate: para el dueño (o Jefe general) que olvidó su contraseña y no tiene correo guardado.
//
// Compoint lo genera en su panel (compoint.com.mx → Licencias Punto → ☁ Nube → 🔑 Código de rescate) para UN
// cliente y UN usuario, y se lo manda por WhatsApp. El cliente lo pega en «¿Olvidaste tu contraseña?» →
// «Tengo un código de rescate» y pone su contraseña nueva. Nadie de Compoint ve ni escribe la contraseña.
//
// Formato:  RES1-XXXXX-XXXXX-XXXXX-XXXXX-XXX   (base32 Crockford, se pega; no importan guiones ni mayúsculas)
//   bytes (14):  0-3   vence: segundos desde 2024-01-01 UTC (uint32 big-endian; dos códigos nunca salen iguales)
//                4-13  primeros 10 bytes de HMAC-SHA256(token, "CPRES1|" + usuario en minúsculas + "|" + vence)
//   token = el COMPOINT_LICENCIA_TOKEN de la nube de ESE cliente (lo puso el panel al crearla; el panel lo
//   guarda en licencias_nube.token). Por eso el código solo sirve en ese negocio y para ese usuario.
//   El panel (admin/licencias_punto.php, lp_codigo_rescate) arma exactamente los mismos bytes.
//
// Dónde se comprueba:
//   - En la nube del cliente (tiene el token): ahí mismo.
//   - En el servidor local del negocio (la computadora principal, que no tiene el token): le pregunta a SU nube
//     (POST /api/sync/rescate con la clave de sincronización) y, si la nube dice que sí, cambia la contraseña
//     en la computadora; la sincronización la sube sola a la nube.
// Un solo uso (la nube guarda la huella en rescate_usados) y vence en 60 minutos.
const crypto = require('crypto');

const PREFIJO = 'RES1';
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford: sin I, L, O, U
const SEGUNDO_CERO = Date.UTC(2024, 0, 1) / 1000;
const LARGO = 14;
const TOKEN_RE = /^[0-9a-f]{48}$/;
const TIEMPO_MAX_MS = 12000;
const MINUTOS_VIGENCIA = 60;

const ERROR_CODIGO = 'El código de rescate no es correcto, ya se usó o ya venció. Pide otro a Compoint por WhatsApp.';

function aBase32(buf) {
  let bits = 0, valor = 0, salida = '';
  for (const b of buf) {
    valor = (valor << 8) | b; bits += 8;
    while (bits >= 5) { salida += ALFABETO[(valor >>> (bits - 5)) & 31]; bits -= 5; }
    valor &= (1 << bits) - 1;
  }
  if (bits > 0) salida += ALFABETO[(valor << (5 - bits)) & 31];
  return salida;
}
function deBase32(texto) {
  let bits = 0, valor = 0;
  const bytes = [];
  for (const c of texto) {
    const v = ALFABETO.indexOf(c);
    if (v < 0) return null;
    valor = (valor << 5) | v; bits += 5;
    if (bits >= 8) { bytes.push((valor >>> (bits - 8)) & 255); bits -= 8; }
    valor &= (1 << bits) - 1;
  }
  return Buffer.from(bytes);
}

const tokenDeEstaNube = () => {
  const t = String(process.env.COMPOINT_LICENCIA_TOKEN || '').trim().toLowerCase();
  return TOKEN_RE.test(t) ? t : '';
};
const firma = (token, usuario, vence) =>
  crypto.createHmac('sha256', token).update(`CPRES1|${String(usuario).trim().toLowerCase()}|${vence}`).digest().subarray(0, 10);

// Arma un código (lo usan las pruebas; el de verdad lo arma el panel con la misma receta).
function generar(token, usuario, { minutos = MINUTOS_VIGENCIA, ahora = Date.now() } = {}) {
  const vence = Math.floor(ahora / 1000 - SEGUNDO_CERO) + minutos * 60;
  const b = Buffer.alloc(LARGO);
  b.writeUInt32BE(vence, 0);
  firma(token, usuario, vence).copy(b, 4);
  const t = aBase32(b);
  return PREFIJO + '-' + t.match(/.{1,5}/g).join('-');
}

// Quita guiones/espacios, pasa a mayúsculas y corrige letras que se confunden (O→0, I/L→1).
function limpiar(texto) {
  let t = String(texto || '').toUpperCase().replace(/[\s-]/g, '');
  if (!t.startsWith(PREFIJO)) return null;
  t = t.slice(PREFIJO.length).replace(/O/g, '0').replace(/[IL]/g, '1');
  return t;
}

// Comprueba el código con el token de esta nube. Regresa { ok, huella } o { ok:false }.
// No lo gasta (eso lo hace quien lo usa, con la huella).
function comprobar(token, usuario, codigo, ahora = Date.now()) {
  const t = limpiar(codigo);
  if (!t || !token || !usuario) return { ok: false };
  const b = deBase32(t);
  if (!b || b.length !== LARGO) return { ok: false };
  const vence = b.readUInt32BE(0);
  const segundoAhora = ahora / 1000 - SEGUNDO_CERO;
  if (vence < segundoAhora || vence > segundoAhora + 24 * 3600) return { ok: false }; // vencido o fecha imposible
  const esperado = firma(token, usuario, vence);
  if (!crypto.timingSafeEqual(esperado, b.subarray(4))) return { ok: false };
  return { ok: true, huella: crypto.createHash('sha256').update(b).digest('hex') };
}

// Lo gasta: la huella solo se puede guardar una vez.
async function gastar(db, huella) {
  const r = await db.query('INSERT INTO rescate_usados (huella) VALUES ($1) ON CONFLICT (huella) DO NOTHING RETURNING huella', [huella]);
  return r.rows.length === 1;
}

// En la nube: comprueba y gasta. Regresa true/false.
async function comprobarYGastarEnNube(db, usuario, codigo) {
  const r = comprobar(tokenDeEstaNube(), usuario, codigo);
  if (!r.ok) return false;
  return gastar(db, r.huella);
}

// Nube de la que es copia este servidor local (si es el servidor del negocio y está vinculado).
// El programa de escritorio la pone en global.compointNubeDelLocal (se lee al momento: puede cambiar).
function nubeDelLocal() {
  try {
    if (typeof global.compointNubeDelLocal === 'function') {
      const n = global.compointNubeDelLocal();
      if (n && n.api && n.clave) return n;
    }
  } catch (e) { /* sin nube */ }
  if (process.env.COMPOINT_NUBE_API && process.env.COMPOINT_NUBE_CLAVE) {
    return { api: process.env.COMPOINT_NUBE_API, clave: process.env.COMPOINT_NUBE_CLAVE };
  }
  return null;
}

// Decide dónde se comprueba y lo comprueba. Regresa { ok:true } o { ok:false, status, error }.
async function validar(db, usuario, codigo) {
  if (tokenDeEstaNube()) {
    return (await comprobarYGastarEnNube(db, usuario, codigo)) ? { ok: true } : { ok: false, status: 400, error: ERROR_CODIGO };
  }
  const nube = nubeDelLocal();
  if (!nube) {
    return { ok: false, status: 400, error: 'Este sistema no puede usar códigos de rescate (no está conectado a su nube de Compoint). Escríbenos por WhatsApp.' };
  }
  let resp;
  try {
    resp = await fetch(nube.api + '/sync/rescate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sync-Key': nube.clave },
      body: JSON.stringify({ usuario, codigo }),
      signal: AbortSignal.timeout(TIEMPO_MAX_MS)
    });
  } catch (e) {
    return { ok: false, status: 502, error: 'Para usar el código de rescate se necesita internet. Revisa la conexión e intenta de nuevo.' };
  }
  let cuerpo = null;
  try { cuerpo = await resp.json(); } catch (e) { cuerpo = null; }
  if (resp.ok && cuerpo && cuerpo.ok === true) return { ok: true };
  if (resp.status === 400) return { ok: false, status: 400, error: ERROR_CODIGO };
  return { ok: false, status: 502, error: 'Tu nube de Compoint no pudo revisar el código ahorita. Intenta de nuevo en unos minutos o escríbenos por WhatsApp.' };
}

module.exports = { generar, comprobar, comprobarYGastarEnNube, validar, limpiar, tokenDeEstaNube, ERROR_CODIGO, MINUTOS_VIGENCIA, PREFIJO };

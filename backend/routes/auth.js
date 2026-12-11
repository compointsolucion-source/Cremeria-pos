const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { verificarToken, firmarSesion: firmarSesionBase } = require('../middleware/auth');
const { registrarBitacora } = require('../utils/bitacora');
const recuperacion = require('../utils/recuperacion');
const rescate = require('../utils/rescate');
const licencia = require('../utils/licencia');

// Máximo 8 intentos de login por IP cada 15 minutos. Suficiente para que una
// persona real que se equivoca de contraseña no se quede bloqueada, pero
// frena un ataque de fuerza bruta automatizado contra el usuario Admin.
const limitadorLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de inicio de sesión. Espera unos minutos e intenta de nuevo.' }
});

// Además, por USUARIO: cada contraseña equivocada hace que la siguiente respuesta para ese usuario tarde
// un poco más (hasta 5 segundos), aunque el ataque cambie de dirección de internet. No se bloquea a nadie
// (así un atacante no puede dejar al dueño sin entrar), solo se vuelve muy lento adivinar.
const _fallosLogin = new Map();
const VENTANA_FALLOS_MS = 15 * 60 * 1000;
function claveUsuario(u) { return String(u || '').trim().toLowerCase().slice(0, 60); }
function fallosDe(u) {
  const f = _fallosLogin.get(claveUsuario(u));
  if (!f || Date.now() - f.t > VENTANA_FALLOS_MS) return 0;
  return f.n;
}
function anotarFallo(u) {
  const k = claveUsuario(u);
  _fallosLogin.set(k, { n: fallosDe(u) + 1, t: Date.now() });
  if (_fallosLogin.size > 5000) _fallosLogin.clear();
}
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function frenarSiHaceFalta(u) {
  const n = fallosDe(u);
  if (n > 3) await pausa(Math.min(5000, (n - 3) * 500));
}

// Huella falsa para comparar cuando el usuario no existe: así la respuesta tarda lo mismo
// y no se puede adivinar qué usuarios existen midiendo el tiempo.
const HASH_FALSO = bcrypt.hashSync('compoint-usuario-inexistente', 10);

// Crea la sesión (token) de un usuario. "tv" es su versión de sesión (ver middleware/auth.js).
// La sesión no se vence mientras trabajan (se renueva sola cada día, ver middleware/auth.js); se termina al dar
// «Salir», si el dueño desactiva al usuario, si cambia su contraseña, tras 30 días sin usarla o tras 90 días sin
// volver a escribir la contraseña.
function firmarSesion(user) {
  return firmarSesionBase({
    id: user.id,
    nombre: user.nombre,
    usuario: user.usuario,
    rol: user.rol,
    sucursal_id: user.sucursal_id,
    permisos: user.permisos,
    tv: Number(user.token_version) || 0
  });
}

router.post('/login', limitadorLogin, async (req, res) => {
  try {
    const { usuario, password } = req.body;
    if (!usuario || !password || typeof usuario !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Usuario y contraseña son requeridos' });
    }
    if (usuario.length > 60 || password.length > 200) {
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    }
    await frenarSiHaceFalta(usuario);

    const result = await pool.query(
      'SELECT * FROM usuarios WHERE usuario = $1 AND activo = true',
      [usuario]
    );

    if (result.rows.length === 0) {
      await bcrypt.compare(password, HASH_FALSO);
      anotarFallo(usuario);
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    }

    const user = result.rows[0];
    const passwordValida = await bcrypt.compare(password, user.password_hash);

    if (!passwordValida) {
      anotarFallo(usuario);
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    }
    _fallosLogin.delete(claveUsuario(usuario));

    // jefe_general no pertenece a una sola sucursal (sucursal_id NULL) — para
    // el resto, si la sucursal a la que pertenecen quedó desactivada, no
    // dejamos entrar (su cuenta y su historial siguen intactos, solo no
    // pueden operar mientras esa sucursal esté pausada).
    if (user.sucursal_id) {
      const sucursal = await pool.query('SELECT activo FROM sucursales WHERE id = $1', [user.sucursal_id]);
      if (sucursal.rows.length > 0 && !sucursal.rows[0].activo) {
        return res.status(403).json({ error: 'Tu sucursal está desactivada actualmente. Contacta al dueño del negocio.' });
      }
    }

    const token = firmarSesion(user);

    await registrarBitacora(pool, {
      usuario_id: user.id,
      accion: 'login',
      modulo: 'usuarios',
      referencia_id: user.id
    });

    res.json({
      token,
      usuario: {
        id: user.id,
        nombre: user.nombre,
        rol: user.rol,
        sucursal_id: user.sucursal_id,
        nombre_mostrador: user.nombre_mostrador || null,
        // Gerente con permiso de ver todas las sucursales (lo da el Jefe general en Equipo)
        multi_sucursal: user.rol === 'gerente' && !!(user.permisos && user.permisos.MULTI_SUCURSAL === true)
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error en el servidor' });
  }
});

// Cambiar la propia contraseña: exige la contraseña actual para evitar que
// alguien con una sesión abierta y desatendida la cambie sin autorización.
router.put('/cambiar-password', verificarToken, async (req, res) => {
  try {
    const { password_actual, password_nueva } = req.body;
    if (!password_actual || !password_nueva) {
      return res.status(400).json({ error: 'La contraseña actual y la nueva son requeridas' });
    }
    if (password_nueva.length < 6) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres' });
    }

    const result = await pool.query('SELECT * FROM usuarios WHERE id = $1', [req.usuario.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Usuario no encontrado' });

    const passwordValida = await bcrypt.compare(password_actual, result.rows[0].password_hash);
    if (!passwordValida) return res.status(400).json({ error: 'La contraseña actual es incorrecta' });

    if (password_nueva.length > 100) return res.status(400).json({ error: 'La contraseña es demasiado larga' });
    const nuevoHash = await bcrypt.hash(password_nueva, 10);
    // Sube la versión de sesión: se cierran las sesiones abiertas en otros equipos.
    const act = await pool.query(
      'UPDATE usuarios SET password_hash = $1, token_version = COALESCE(token_version, 0) + 1 WHERE id = $2 RETURNING *', [nuevoHash, req.usuario.id]);
    require('../middleware/auth')._limpiarMemoriaActivos();
    await registrarBitacora(pool, { usuario_id: req.usuario.id, accion: 'cambiar_password', modulo: 'usuarios', referencia_id: req.usuario.id });

    // Esta misma pantalla sigue trabajando con una sesión nueva.
    res.json({ ok: true, token: firmarSesion(act.rows[0]) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cambiar la contraseña' });
  }
});

// Registra el cierre de sesión en la bitácora. El JWT sigue siendo válido
// hasta que expire (es stateless), esto solo deja constancia de la acción.
router.post('/logout', verificarToken, async (req, res) => {
  await registrarBitacora(pool, {
    usuario_id: req.usuario.id,
    accion: 'logout',
    modulo: 'usuarios',
    referencia_id: req.usuario.id
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Información pública para la pantalla de entrada (sin iniciar sesión):
// nombre del negocio, sucursal (si solo hay una) y estado de la licencia.
// No devuelve nada sensible (ni serial, ni usuarios).
// ---------------------------------------------------------------------------
const limitadorInfo = rateLimit({
  windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Demasiadas consultas. Espera un momento.' }
});

router.get('/info-login', limitadorInfo, async (req, res) => {
  const info = { negocio: null, sucursal: null, licencia: null, version: process.env.COMPOINT_VERSION || require('../package.json').version };
  try {
    const sucs = await pool.query('SELECT id, nombre FROM sucursales WHERE activo = true ORDER BY id ASC');
    if (sucs.rows.length === 1) info.sucursal = sucs.rows[0].nombre || null;
    const cfg = await pool.query(
      `SELECT nombre_negocio FROM configuracion WHERE nombre_negocio IS NOT NULL AND nombre_negocio <> ''
       ORDER BY (sucursal_id = $1) DESC NULLS LAST, id ASC LIMIT 1`,
      [sucs.rows.length ? sucs.rows[0].id : null]
    );
    if (cfg.rows.length) info.negocio = cfg.rows[0].nombre_negocio;
  } catch (err) { /* sin datos del negocio: la pantalla muestra solo lo demás */ }
  try {
    const est = await licencia.estado();
    if (est && est.control) info.licencia = { estado: est.estado, tipo: est.tipo || null, dias: est.dias == null ? null : est.dias };
  } catch (err) { /* sin licencia: no se muestra */ }
  res.json(info);
});

// ---------------------------------------------------------------------------
// Recuperar contraseña con un código que llega al correo del usuario.
//   1) solicitar  -> manda el código (15 min, 5 intentos)
//   2) verificar  -> comprueba el código (no lo gasta)
//   3) restablecer-> pone la contraseña nueva (gasta el código)
// Las respuestas de "solicitar" son iguales si el usuario no existe o no tiene
// correo, para que nadie pueda averiguar qué usuarios existen.
// ---------------------------------------------------------------------------
const limitadorPedirCodigo = rateLimit({
  windowMs: 15 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Pediste demasiados códigos. Espera unos minutos e intenta de nuevo.' }
});
const limitadorCodigo = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos e intenta de nuevo.' }
});

const ERROR_CODIGO = 'El código no es correcto o ya venció. Pide uno nuevo.';
// Quién es «dueño» para recuperar su contraseña: el dueño de la sucursal y el «Jefe general» (dueño de todas).
// Antes solo contaba 'dueno' y un negocio cuyo usuario principal es Jefe general no tenía forma de recuperarla.
const ROLES_DUENO = "('dueno','jefe_general')";
const esRolDueno = (rol) => rol === 'dueno' || rol === 'jefe_general';

router.post('/recuperar/solicitar', limitadorPedirCodigo, async (req, res) => {
  try {
    const usuario = String((req.body && req.body.usuario) || '').trim();
    if (!usuario || usuario.length > 50) return res.status(400).json({ error: 'Escribe tu usuario' });

    const r = await pool.query(
      `SELECT id, nombre, correo FROM usuarios WHERE usuario = $1 AND rol IN ${ROLES_DUENO} AND activo = true AND eliminado_en IS NULL`, [usuario]);
    const u = r.rows[0];
    // La respuesta es SIEMPRE la misma (exista o no el usuario, sea o no dueño, tenga o no correo, o si ya se le
    // mandó uno hace un momento): así nadie puede averiguar qué usuarios son dueños probando nombres.
    // El código solo se manda de verdad al dueño con correo registrado.
    const respuestaIgual = { ok: true, enviado: true, minutos: recuperacion.MINUTOS_VIGENCIA };
    if (!u || !u.correo || !recuperacion.correoValido(u.correo)) return res.json(respuestaIgual);

    // Un código nuevo como máximo cada minuto por usuario (el anterior sigue sirviendo).
    const reciente = await pool.query(
      `SELECT 1 FROM recuperacion_codigos WHERE usuario_id = $1 AND creado_en > NOW() - ($2 || ' seconds')::interval LIMIT 1`,
      [u.id, String(recuperacion.ESPERA_ENTRE_ENVIOS_SEG)]);
    if (reciente.rows.length) return res.json(respuestaIgual);

    const codigo = recuperacion.generarCodigo();
    await pool.query('UPDATE recuperacion_codigos SET usado = true WHERE usuario_id = $1 AND usado = false', [u.id]);
    const ins = await pool.query(
      `INSERT INTO recuperacion_codigos (usuario_id, codigo_hash, expira_en)
       VALUES ($1, $2, NOW() + ($3 || ' minutes')::interval) RETURNING id`,
      [u.id, recuperacion.huella(codigo, u.id), String(recuperacion.MINUTOS_VIGENCIA)]);

    let negocio = '';
    try {
      const c = await pool.query(`SELECT nombre_negocio FROM configuracion WHERE nombre_negocio IS NOT NULL AND nombre_negocio <> '' ORDER BY id ASC LIMIT 1`);
      if (c.rows.length) negocio = c.rows[0].nombre_negocio;
    } catch (e) { /* sin nombre de negocio */ }

    const envio = await recuperacion.enviarCodigo({ correo: u.correo, codigo, nombre: u.nombre, negocio });
    if (!envio.ok) {
      await pool.query('UPDATE recuperacion_codigos SET usado = true WHERE id = $1', [ins.rows[0].id]);
      return res.status(502).json({ error: envio.error });
    }
    res.json(respuestaIgual);
  } catch (err) {
    console.error('Recuperar contraseña (solicitar):', err.message);
    res.status(500).json({ error: 'No se pudo enviar el código. Intenta de nuevo.' });
  }
});

// Revisa el código contra el más reciente vigente. Cuenta el intento; a los 5 fallos se anula.
// Devuelve { fila, usuario } si es correcto, o null.
async function comprobarCodigo(usuario, codigo) {
  const u = (await pool.query(
    `SELECT id FROM usuarios WHERE usuario = $1 AND rol IN ${ROLES_DUENO} AND activo = true AND eliminado_en IS NULL`, [usuario])).rows[0];
  if (!u || !/^\d{6}$/.test(String(codigo || '').trim())) return null;
  const fila = (await pool.query(
    `SELECT * FROM recuperacion_codigos WHERE usuario_id = $1 AND usado = false AND expira_en > NOW()
     ORDER BY creado_en DESC LIMIT 1`, [u.id])).rows[0];
  if (!fila) return null;
  // El intento se cuenta ANTES de comparar y de forma atómica: aunque lleguen muchos intentos al
  // mismo tiempo, nunca pasan más de MAX_INTENTOS.
  const turno = await pool.query(
    `UPDATE recuperacion_codigos SET intentos = intentos + 1, usado = (intentos + 1 >= $2)
      WHERE id = $1 AND usado = false AND intentos < $2 RETURNING intentos`,
    [fila.id, recuperacion.MAX_INTENTOS]);
  if (!turno.rows.length) return null;
  if (!recuperacion.huellaCoincide(fila.codigo_hash, codigo, u.id)) return null;
  // Código correcto: el intento no cuenta (así "verificar" y luego "cambiar contraseña" siempre funcionan).
  await pool.query('UPDATE recuperacion_codigos SET intentos = GREATEST(intentos - 1, 0), usado = false WHERE id = $1', [fila.id]);
  return { fila, usuarioId: u.id };
}

router.post('/recuperar/verificar', limitadorCodigo, async (req, res) => {
  try {
    const usuario = String((req.body && req.body.usuario) || '').trim();
    const ok = await comprobarCodigo(usuario, req.body && req.body.codigo);
    if (!ok) return res.status(400).json({ error: ERROR_CODIGO });
    res.json({ ok: true });
  } catch (err) {
    console.error('Recuperar contraseña (verificar):', err.message);
    res.status(500).json({ error: 'No se pudo comprobar el código. Intenta de nuevo.' });
  }
});

router.post('/recuperar/restablecer', limitadorCodigo, async (req, res) => {
  try {
    const usuario = String((req.body && req.body.usuario) || '').trim();
    const nueva = String((req.body && req.body.password_nueva) || '');
    if (nueva.length < 6) return res.status(400).json({ error: 'La contraseña nueva debe tener al menos 6 caracteres' });
    if (nueva.length > 100) return res.status(400).json({ error: 'La contraseña es demasiado larga' });

    const ok = await comprobarCodigo(usuario, req.body && req.body.codigo);
    if (!ok) return res.status(400).json({ error: ERROR_CODIGO });

    const hash = await bcrypt.hash(nueva, 10);
    await pool.query('UPDATE usuarios SET password_hash = $1, token_version = COALESCE(token_version, 0) + 1 WHERE id = $2', [hash, ok.usuarioId]);
    require('../middleware/auth')._limpiarMemoriaActivos();
    await pool.query('UPDATE recuperacion_codigos SET usado = true WHERE usuario_id = $1', [ok.usuarioId]);
    await registrarBitacora(pool, { usuario_id: ok.usuarioId, accion: 'recuperar_password', modulo: 'usuarios', referencia_id: ok.usuarioId });
    res.json({ ok: true });
  } catch (err) {
    console.error('Recuperar contraseña (restablecer):', err.message);
    res.status(500).json({ error: 'No se pudo cambiar la contraseña. Intenta de nuevo.' });
  }
});

// Código de rescate (utils/rescate.js): el dueño o Jefe general que olvidó su contraseña y no tiene correo
// guardado pide a Compoint un código por WhatsApp, lo pega aquí y pone su contraseña nueva.
router.post('/rescate/restablecer', limitadorCodigo, async (req, res) => {
  try {
    const usuario = String((req.body && req.body.usuario) || '').trim();
    const codigo = String((req.body && req.body.codigo) || '');
    const nueva = String((req.body && req.body.password_nueva) || '');
    if (!usuario || usuario.length > 50) return res.status(400).json({ error: 'Escribe tu usuario' });
    if (!codigo.trim() || codigo.length > 80) return res.status(400).json({ error: 'Pega el código de rescate que te mandó Compoint' });
    if (nueva.length < 6) return res.status(400).json({ error: 'La contraseña nueva debe tener al menos 6 caracteres' });
    if (nueva.length > 100) return res.status(400).json({ error: 'La contraseña es demasiado larga' });

    const u = (await pool.query(
      `SELECT id FROM usuarios WHERE usuario = $1 AND rol IN ${ROLES_DUENO} AND activo = true AND eliminado_en IS NULL`, [usuario])).rows[0];
    // El código se revisa (y se gasta) solo si el usuario es el dueño: así uno equivocado no se desperdicia.
    if (!u) return res.status(400).json({ error: rescate.ERROR_CODIGO });
    const v = await rescate.validar(pool, usuario, codigo);
    if (!v.ok) return res.status(v.status || 400).json({ error: v.error });

    const hash = await bcrypt.hash(nueva, 10);
    await pool.query('UPDATE usuarios SET password_hash = $1, token_version = COALESCE(token_version, 0) + 1 WHERE id = $2', [hash, u.id]);
    require('../middleware/auth')._limpiarMemoriaActivos();
    await registrarBitacora(pool, { usuario_id: u.id, accion: 'rescate_password', modulo: 'usuarios', referencia_id: u.id });
    res.json({ ok: true });
  } catch (err) {
    console.error('Código de rescate:', err.message);
    res.status(500).json({ error: 'No se pudo cambiar la contraseña. Intenta de nuevo.' });
  }
});

// Correo para recuperar la contraseña: SOLO el dueño (o Jefe general) lo tiene (pide la contraseña actual para cambiarlo).
const soloDueno = (req, res, next) => (req.usuario && esRolDueno(req.usuario.rol))
  ? next()
  : res.status(403).json({ error: 'Solo el dueño puede recuperar su contraseña por correo. Si olvidaste la tuya, pídele al dueño que te la cambie en Equipo.' });

router.get('/mi-correo', verificarToken, soloDueno, async (req, res) => {
  try {
    const r = await pool.query('SELECT correo FROM usuarios WHERE id = $1', [req.usuario.id]);
    res.json({ correo: (r.rows[0] && r.rows[0].correo) || '' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo consultar tu correo' });
  }
});

router.put('/mi-correo', verificarToken, soloDueno, async (req, res) => {
  try {
    const { password_actual } = req.body || {};
    const correo = String((req.body && req.body.correo) || '').trim().toLowerCase();
    if (!password_actual) return res.status(400).json({ error: 'Escribe tu contraseña actual para guardar el correo' });
    if (correo && !recuperacion.correoValido(correo)) return res.status(400).json({ error: 'Ese correo no parece válido. Revísalo (ejemplo: nombre@correo.com).' });
    const r = await pool.query('SELECT password_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'Usuario no encontrado' });
    if (!(await bcrypt.compare(password_actual, r.rows[0].password_hash))) return res.status(400).json({ error: 'La contraseña actual es incorrecta' });
    await pool.query('UPDATE usuarios SET correo = $1 WHERE id = $2', [correo || null, req.usuario.id]);
    await registrarBitacora(pool, { usuario_id: req.usuario.id, accion: 'cambiar_correo_recuperacion', modulo: 'usuarios', referencia_id: req.usuario.id });
    res.json({ ok: true, correo });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo guardar el correo' });
  }
});

module.exports = router;

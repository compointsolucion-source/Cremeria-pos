const jwt = require('jsonwebtoken');
const pool = require('../db');

// En cada solicitud se lee del usuario lo que manda HOY (no lo que decía la sesión al entrar):
// si sigue activo, su rol, sus permisos, su sucursal y su "versión de sesión".
// Así, si el dueño lo desactiva, le cambia el rol o le quita un permiso, aplica de inmediato
// (máx. 30 s por la memoria rápida), y si cambia su contraseña, sus sesiones viejas dejan de servir.
const _activos = new Map();
const VIGENCIA_CONSULTA_MS = 30 * 1000;
async function datosActuales(id) {
  const hoy = Date.now();
  const previo = _activos.get(id);
  if (previo && hoy - previo.t < VIGENCIA_CONSULTA_MS) return previo.datos;
  try {
    let r;
    try {
      r = await pool.query('SELECT activo, rol, permisos, sucursal_id, token_version FROM usuarios WHERE id = $1', [id]);
    } catch (e) {
      if (e.code !== '42703') throw e; // base sin la columna nueva todavía (se agrega sola al arrancar)
      r = await pool.query('SELECT activo, rol, permisos, sucursal_id, 0 AS token_version FROM usuarios WHERE id = $1', [id]);
    }
    const f = r.rows[0];
    const datos = f ? { activo: f.activo !== false, rol: f.rol, permisos: f.permisos, sucursal_id: f.sucursal_id, tv: Number(f.token_version) || 0 } : { activo: false };
    _activos.set(id, { datos, t: hoy });
    if (_activos.size > 500) _activos.clear();
    return datos;
  } catch (e) {
    return null; // si la base no responde un instante, no se saca a nadie de su venta (se usan los datos de la sesión)
  }
}
async function usuarioSigueActivo(id) {
  const d = await datosActuales(id);
  return d ? d.activo : true;
}

// El repartidor SOLO puede usar su propio módulo (sus entregas y su corte) y lo
// básico de la sesión (cambiar su contraseña, cerrar sesión). Se corta aquí, en un
// solo lugar, para que ninguna ruta del sistema (clientes, ventas, reportes...) le
// responda aunque alguien intente llamarla a mano con su sesión.
const PREFIJOS_REPARTIDOR = ['/api/pedidos/repartidor', '/api/auth'];
function rutaPermitidaParaRepartidor(url) {
  const ruta = String(url || '').split('?')[0];
  if (ruta.includes('..') || ruta.includes('//')) return false;
  return PREFIJOS_REPARTIDOR.some((p) => ruta === p || ruta.startsWith(p + '/'));
}

// La sesión dura 30 días SIN USO. Mientras se trabaja se renueva sola (una vez al día manda una sesión
// nueva en el encabezado X-Sesion-Nueva y la página la guarda), así que nadie se sale a media venta;
// pero una sesión olvidada o robada deja de servir en un mes (antes duraba un año).
// "ini" guarda cuándo se escribió la contraseña: no cambia al renovar. Después de 90 días ya no se renueva
// (hay que volver a entrar) y lo delicado (vincular la nube) sigue pidiendo una entrada reciente.
const DURACION_SESION = '30d';
const RENOVAR_DESPUES_SEG = 24 * 60 * 60;
const MAXIMO_SIN_CONTRASENA_SEG = 90 * 24 * 60 * 60;
function firmarSesion(datos) {
  const { iat, exp, nbf, ...resto } = datos || {};
  if (!resto.ini) resto.ini = Math.floor(Date.now() / 1000);
  return jwt.sign(resto, process.env.JWT_SECRET, { expiresIn: DURACION_SESION, algorithm: 'HS256' });
}
const inicioDeSesion = (u) => Number(u && (u.ini || u.iat)) || 0;

function verificarToken(req, res, next) {
  const header = req.headers['authorization'];
  const token = header && header.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token requerido' });

  jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }, (err, usuario) => {
    if (err) return res.status(401).json({ error: 'Token inválido o expirado' });
    const original = usuario;
    datosActuales(usuario.id).then((d) => {
      if (d) {
        if (!d.activo) return res.status(401).json({ error: 'Tu usuario ya no está activo' });
        if ((Number(usuario.tv) || 0) !== d.tv) return res.status(401).json({ error: 'Tu sesión se cerró (cambió la contraseña). Vuelve a entrar.' });
        usuario = { ...usuario, rol: d.rol, permisos: d.permisos, sucursal_id: d.sucursal_id };
      }
      if (usuario.rol === 'repartidor' && !rutaPermitidaParaRepartidor(req.originalUrl)) {
        return res.status(403).json({ error: 'Tu usuario de repartidor solo puede usar el módulo de entregas' });
      }
      req.usuario = usuario;
      const ahora = Date.now() / 1000;
      if (d && ahora - (Number(original.iat) || 0) > RENOVAR_DESPUES_SEG && ahora - inicioDeSesion(original) < MAXIMO_SIN_CONTRASENA_SEG) {
        try {
          res.set('X-Sesion-Nueva', firmarSesion({ ...original, ini: inicioDeSesion(original), rol: d.rol, sucursal_id: d.sucursal_id, permisos: d.permisos }));
        } catch (e) { /* sin renovar: la sesión actual sigue sirviendo */ }
      }
      next();
    });
  });
}

function requiereRol(...rolesPermitidos) {
  return (req, res, next) => {
    if (!rolesPermitidos.includes(req.usuario.rol)) {
      return res.status(403).json({ error: 'No tienes permiso para esta acción' });
    }
    next();
  };
}

// Resuelve CON QUÉ sucursal trabaja esta solicitud y lo deja en req.sucursalId.
// - Para casi todos los usuarios (dueño de una sucursal, gerente, cajero,
//   mostrador), su sucursal viene fija en el token — es la de siempre.
// - Para "jefe_general" (sucursal_id NULL en su usuario: ve/opera TODAS las
//   sucursales), la solicitud debe indicar con cuál quiere trabajar en ese
//   momento, vía ?sucursal_id=N o el header X-Sucursal-Id — así puede cambiar
//   de sucursal sin cerrar sesión. Si no la indica, se corta aquí con un
//   error claro en vez de dejar pasar una consulta sin filtro de sucursal.
// «Gerente de sucursales»: un gerente al que el Jefe general le dio el permiso MULTI_SUCURSAL. Tiene su
// sucursal de siempre, pero puede trabajar cualquier otra sucursal activa indicándola igual que el jefe general
// (X-Sucursal-Id). Sus permisos son los de gerente (sin licencia, sin crear sucursales, sin tocar al dueño).
function esGerenteMultiSucursal(usuario) {
  return !!usuario && usuario.rol === 'gerente' && !!(usuario.permisos && usuario.permisos.MULTI_SUCURSAL === true);
}
const _sucursalesActivas = { ids: null, t: 0 };
async function sucursalActivaExiste(id) {
  if (!_sucursalesActivas.ids || Date.now() - _sucursalesActivas.t > 30000) {
    const r = await pool.query('SELECT id FROM sucursales WHERE activo IS NOT FALSE');
    _sucursalesActivas.ids = new Set(r.rows.map((f) => Number(f.id)));
    _sucursalesActivas.t = Date.now();
  }
  return _sucursalesActivas.ids.has(Number(id));
}

function requiereSucursalId(req, res, next) {
  if (esGerenteMultiSucursal(req.usuario)) {
    const elegida = parseInt(req.query.sucursal_id || req.headers['x-sucursal-id'], 10);
    if (!elegida || elegida === Number(req.usuario.sucursal_id)) {
      req.sucursalId = req.usuario.sucursal_id;
      return next();
    }
    return sucursalActivaExiste(elegida).then((ok) => {
      if (!ok) return res.status(403).json({ error: 'Esa sucursal no existe o está desactivada' });
      req.sucursalId = elegida;
      next();
    }).catch(() => res.status(500).json({ error: 'No se pudo revisar la sucursal' }));
  }
  if (req.usuario.sucursal_id) {
    req.sucursalId = req.usuario.sucursal_id;
    return next();
  }
  // Solo el jefe general (dueño de varias sucursales) elige con cuál trabaja.
  if (req.usuario.rol !== 'jefe_general') {
    return res.status(403).json({ error: 'Tu usuario no tiene sucursal asignada. Pide al dueño que la revise en Equipo.' });
  }

  const idIndicado = parseInt(req.query.sucursal_id || req.headers['x-sucursal-id'], 10);
  if (!idIndicado) {
    return res.status(400).json({ error: 'Selecciona una sucursal para continuar (falta sucursal_id)' });
  }
  req.sucursalId = idIndicado;
  next();
}

// Permisos base que cada rol ya tiene SIN que el dueño configure nada — así
// no se le quita a nadie una capacidad que ya usaba. El dueño/gerente puede
// después REVOCAR alguno explícitamente (permisos[clave] = false) o AGREGAR
// uno extra que no venga por defecto (permisos[clave] = true).
const PERMISOS_BASE_POR_ROL = {
  cajero: [
    'VENTAS_CREAR', 'VENTAS_CANCELAR', 'VENTAS_DEVOLVER',
    'CAJA_ABRIR', 'CAJA_CERRAR', 'CAJA_MOVIMIENTO',
    'INVENTARIO_VER', 'REPORTES_VER',
    'CLIENTES_CREAR', 'CREDITO_ABONO', 'RECARGAS_VENDER'
  ],
  mostrador: ['VENTAS_CREAR']
};

const TODOS_LOS_PERMISOS = [
  'VENTAS_CREAR', 'VENTAS_CANCELAR', 'VENTAS_DEVOLVER', 'DESCUENTO_APLICAR',
  'INVENTARIO_VER', 'INVENTARIO_AJUSTAR', 'INVENTARIO_MERMA',
  'CAJA_ABRIR', 'CAJA_CERRAR', 'CAJA_MOVIMIENTO',
  'REPORTES_VER',
  'PRODUCTOS_CREAR', 'PRODUCTOS_EDITAR', 'PRODUCTOS_PRECIO',
  'CLIENTES_CREAR', 'CREDITO_ABONO',
  'RECARGAS_VENDER'
  // USUARIOS_ADMIN queda fuera a propósito: gestión de equipo sigue siendo
  // exclusiva de dueño/gerente, nunca delegable a cajero/mostrador.
];

// Revisa si un usuario tiene un permiso: dueño/gerente siempre lo tienen;
// para los demás, se respeta primero cualquier override explícito
// (true=otorgado, false=revocado) y si no hay override, el permiso base de su rol.
function tienePermiso(usuario, permiso) {
  if (usuario.rol === 'jefe_general' || usuario.rol === 'dueno' || usuario.rol === 'gerente') return true;
  const permisos = usuario.permisos || {};
  if (permisos[permiso] === true) return true;
  if (permisos[permiso] === false) return false;
  return (PERMISOS_BASE_POR_ROL[usuario.rol] || []).includes(permiso);
}

function requierePermiso(permiso) {
  return (req, res, next) => {
    if (tienePermiso(req.usuario, permiso)) return next();
    return res.status(403).json({ error: `No tienes el permiso "${permiso}" para esta acción. Pide a tu gerente que te lo asigne en Equipo.` });
  };
}

module.exports = {
  esGerenteMultiSucursal, firmarSesion, inicioDeSesion, DURACION_SESION, datosActuales, _limpiarMemoriaActivos: () => _activos.clear(), verificarToken, requiereRol, requiereSucursalId, requierePermiso, tienePermiso, PERMISOS_BASE_POR_ROL, TODOS_LOS_PERMISOS };

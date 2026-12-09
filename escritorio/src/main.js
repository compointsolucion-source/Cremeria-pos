// Compoint Punto para escritorio (Windows 10/11).
// Abre el sistema web del negocio en su propia ventana, arranca con Windows,
// vive junto al reloj (bandeja) e incluye el intermediario de impresión por red.
const { app, BrowserWindow, Tray, Menu, dialog, ipcMain, session, shell, safeStorage, net, nativeImage, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const intermediario = require('./intermediario');
const instalacion = require('./instalacion');
const { dibujarBarras, MEDIR_BARRAS } = require('./barras');
const { COMANDO_CAJON, resolverImpresoraCajon } = require('./cajon');
const { rutasPrevistas } = require('./servidor/rutas');
const actualizador = require('./actualizador');
const configCliente = require('./config-cliente');

const PUERTO_INTERMEDIARIO = 3500;

// Permitir que la página del sistema (https) le hable al intermediario de OTRA computadora de la red
// (http://IP:3500): sin esto Chrome lo bloquea por ser "contenido no seguro" dentro de una página https.
// (Para http://localhost:3500 no hace falta.) La ventana solo puede abrir páginas del sistema (ver protegerNavegacion).
// Los avisos de "red privada" de Chrome ya NO se apagan: el intermediario los contesta bien.
app.commandLine.appendSwitch('allow-running-insecure-content');
app.commandLine.appendSwitch('enable-web-bluetooth');
app.setAppUserModelId('mx.com.compoint.punto');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let ventana = null, ventanaConfig = null, tray = null;
// Identifica ESTA vez que se abrió el programa. El sistema lo usa para no conservar la sesión de la vez anterior
// (si se fue la luz o alguien cerró el programa, al abrirlo se elige quién entra y se pone su contraseña).
const ARRANQUE_ID = require('crypto').randomUUID();
let saliendo = false, avisoBandejaMostrado = false, autoLoginPendiente = true;
// Modo servidor del negocio (base de datos + sistema dentro de esta app)
let servidorLocal = null, ventanaPanel = null, ventanaAlta = null, ventanaEstado = null;
let cierreListo = false, cerrandoServidor = false, resolverAlta = null;

// ------------------------------------------------------------ configuración
const archivoUsuario = () => path.join(app.getPath('userData'), 'config.json');
const archivoCliente = () => app.isPackaged
  ? path.join(process.resourcesPath, 'config-cliente.json')
  : path.join(__dirname, '..', 'config-cliente.json');

function leerJson(ruta) { try { return JSON.parse(fs.readFileSync(ruta, 'utf8')); } catch (e) { return {}; } }
function configuracion() {
  // La dirección y el nombre de ESTE cliente se guardan aparte la primera vez (conservarConfigCliente): así una
  // actualización automática, que trae el archivo genérico, no le quita su sistema.
  const c = configCliente.combinar({ nombre: 'Compoint Punto', intermediario: true, iniciarConWindows: true }, leerJson(archivoCliente()), leerJson(archivoUsuario()));
  if (c.modo === 'servidor') c.url = servidorLocal ? servidorLocal.urlLocal + '/login.html' : '';
  return c;
}
function guardarUsuario(cambios) {
  const actual = leerJson(archivoUsuario());
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(archivoUsuario(), JSON.stringify({ ...actual, ...cambios }, null, 2));
}
// Guarda la dirección del cliente que venía dentro del instalador (si trae una distinta a la ya guardada).
function conservarConfigCliente() {
  try {
    const cambios = configCliente.cambiosAConservar(leerJson(archivoCliente()), leerJson(archivoUsuario()));
    if (cambios) guardarUsuario(cambios);
  } catch (e) { log('No se pudo guardar la dirección del cliente: ' + e.message); }
}
function log(texto) {
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'log.txt'), new Date().toISOString() + ' ' + texto + '\n'); } catch (e) { /* sin log */ }
}

// Un error que nadie atrapó NO debe enseñarle a la cajera una ventana técnica ni dejar el programa a medias.
// Los de conexión con la base (se detuvo PostgreSQL, se cambió a la nube, se fue la luz) solo se anotan:
// la siguiente operación vuelve a conectar sola. Los demás se anotan y se avisa con un mensaje sencillo.
const ES_ERROR_DE_CONEXION = /ECONNREFUSED|ECONNRESET|EPIPE|ETIMEDOUT|terminat(ed|ing) connection|Connection terminated|57P0[123]|server closed the connection/i;
process.on('uncaughtException', (err) => {
  const texto = String((err && (err.stack || err.message)) || err);
  log('Error no atrapado: ' + texto);
  if (ES_ERROR_DE_CONEXION.test(texto) || (err && /^57P0/.test(String(err.code || '')))) return;
  try {
    dialog.showErrorBox('Compoint Punto', 'Ocurrió un problema inesperado, pero tu información está a salvo.\n\nSi algo no responde, cierra y vuelve a abrir el programa. Si se repite, avisa a Compoint.');
  } catch (e) { /* sin ventana */ }
});
process.on('unhandledRejection', (razon) => {
  log('Promesa rechazada sin manejar: ' + String((razon && (razon.stack || razon.message)) || razon));
});

// Carpetas elegidas en el instalador (modo servidor): información del negocio, respaldos y copia extra.
function carpetasElegidas() {
  const c = configuracion();
  return { datos: c.carpetaDatos || '', respaldos: c.carpetaRespaldos || '', copiaExtra: c.copiaExtra || '' };
}

// Lo que se eligió en el instalador llega en un archivo; la primera vez que abre la app se aplica.
const archivoInstalacion = () => process.env.COMPOINT_INSTALACION
  || path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'CompointPunto', 'instalacion.json');
function aplicarInstalacion() {
  try {
    const actual = leerJson(archivoUsuario());
    instalacion.aplicar({
      archivo: archivoInstalacion(),
      guardar: guardarUsuario,
      datosActuales: [actual.carpetaDatos, rutasPrevistas({}).datos],
      log
    });
  } catch (e) { log('No se pudieron leer las opciones del instalador: ' + e.message); }
}

const origenConfigurado = () => { try { return new URL(configuracion().url).origin; } catch (e) { return null; } };
// En modo servidor la ventana puede abrirse por localhost, por el nombre del equipo o por su IP: todas son "el sistema".
function origenEsDelSistema(origen) {
  try {
    const u = new URL(origen);
    if (u.origin === origenConfigurado()) return true;
    if (configuracion().modo === 'servidor' && servidorLocal) {
      const puerto = new URL(servidorLocal.urlLocal).port;
      if (u.port !== puerto) return false;
      const h = u.hostname.toLowerCase();
      if (h === 'localhost' || h === '127.0.0.1' || h === require('os').hostname().toLowerCase()) return true;
      return Object.values(require('os').networkInterfaces()).some((l) => (l || []).some((i) => i.address === h));
    }
  } catch (e) { /* no es del sistema */ }
  return false;
}
const esLocal = (evento) => { try { return String(evento.senderFrame.url).startsWith('file://'); } catch (e) { return false; } };

// ¿Es una dirección de la red local? (IP 10.x, 172.16-31.x, 192.168.x, o un nombre de equipo sin puntos / .local)
function hostDeRedLocal(h) {
  const t = String(h || '').toLowerCase();
  if (intermediario.ipPrivada(t)) return true;
  return /^[a-z0-9-]+$/.test(t) || /^[a-z0-9-]+\.local$/.test(t);
}
// Páginas que pueden usar el intermediario de impresión de esta computadora (además de localhost):
// el sistema configurado aquí, el mismo servidor del negocio abierto por IP o por nombre, y la nube
// con la que este servidor sincroniza (las cajas que trabajan en la nube también imprimen por aquí).
function origenPuedeImprimir(origen) {
  if (origenEsDelSistema(origen)) return true;
  try {
    const u = new URL(origen);
    // El servidor del negocio en la red local puede abrirse por IP o por nombre: mismo puerto = mismo sistema.
    const base = configuracion().modo === 'servidor' && servidorLocal ? new URL(servidorLocal.urlLocal) : new URL(configuracion().url);
    if (base.protocol === 'http:' && u.protocol === 'http:' && hostDeRedLocal(base.hostname) && hostDeRedLocal(u.hostname) && u.port === base.port) return true;
    if (configuracion().modo === 'servidor' && servidorLocal) {
      const s = (servidorLocal.configuracion() || {}).sync || {};
      for (const d of [s.texto, s.api]) {
        if (!d) continue;
        try { if (new URL(/^https?:\/\//i.test(d) ? d : 'https://' + d).origin === u.origin) return true; } catch (e) { /* dirección rara */ }
      }
    }
  } catch (e) { /* no se puede */ }
  return false;
}

// Páginas propias del programa (setup.html, sin-conexion.html, …).
const esArchivoPropio = (url) => {
  try {
    if (!String(url).startsWith('file:')) return false;
    const ruta = path.resolve(require('url').fileURLToPath(String(url).split(/[?#]/)[0])).toLowerCase();
    const base = path.resolve(__dirname).toLowerCase();
    return ruta === base || ruta.startsWith(base + path.sep);
  } catch (e) { return false; }
};
// La ventana solo puede ir a páginas del sistema (o a las propias del programa). Cualquier otro enlace
// (WhatsApp, Mercado Pago, ayuda externa…) se abre en el navegador normal de Windows.
function protegerNavegacion(wc, { soloArchivos = false } = {}) {
  const permitida = (url) => esArchivoPropio(url) || (!soloArchivos && origenEsDelSistema(url));
  const bloquear = (e, url, porRedireccion) => {
    if (permitida(url)) return;
    // Al abrir el sistema, http → https del mismo nombre (lo hace el hospedaje) sí se deja pasar.
    if (porRedireccion && !soloArchivos) {
      try { const a = new URL(url), c = new URL(configuracion().url); if (a.protocol === 'https:' && c.protocol === 'http:' && a.host === c.host) return; } catch (er) { /* no */ }
    }
    e.preventDefault();
    log('Navegación bloqueada hacia ' + String(url).slice(0, 200));
    // Enlaces web, correo y teléfono se abren con el programa normal de Windows.
    try { if (/^(https?|mailto|tel):$/.test(new URL(url).protocol) && !porRedireccion) shell.openExternal(url); } catch (er) { /* ignorar */ }
  };
  wc.on('will-navigate', (e, url) => bloquear(e, url, false));
  // Solo la página principal: los cuadros internos (iframes) pueden redirigir a donde necesiten.
  wc.on('will-redirect', (e, url, enSuLugar, esPrincipal) => { if (esPrincipal !== false) bloquear(e, url, true); });
}

// ------------------------------------------------------------ ventanas
function iconoApp() { return path.join(__dirname, 'icono.png'); }

function abrirConfig() {
  if (ventanaConfig && !ventanaConfig.isDestroyed()) { ventanaConfig.focus(); return; }
  ventanaConfig = new BrowserWindow({
    width: 920, height: 680, useContentSize: true, resizable: false, autoHideMenuBar: true, icon: iconoApp(),
    title: 'Configurar Compoint Punto',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  ventanaConfig.setMenu(null);
  protegerNavegacion(ventanaConfig.webContents, { soloArchivos: true });
  ventanaConfig.loadFile(path.join(__dirname, 'setup.html'));
  ventanaConfig.on('closed', () => { ventanaConfig = null; if (!ventana) { saliendo = true; app.quit(); } });
}

function crearVentana() {
  const cfg = configuracion();
  if (!cfg.url) { abrirConfig(); return; }
  if (ventana && !ventana.isDestroyed()) { ventana.show(); ventana.focus(); return; }

  ventana = new BrowserWindow({
    width: 1366, height: 800, minWidth: 800, minHeight: 600, show: false, icon: iconoApp(),
    title: cfg.nombre, backgroundColor: '#f4f6f8', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  ventana.maximize();
  ventana.once('ready-to-show', () => ventana.show());
  const wc = ventana.webContents;

  wc.on('page-title-updated', (e) => { e.preventDefault(); });
  wc.on('did-fail-load', (e, codigo, descripcion, urlFallida, esPrincipal) => {
    if (!esPrincipal || codigo === -3) return;
    log(`No cargó ${urlFallida}: ${descripcion} (${codigo})`);
    ventana.loadFile(path.join(__dirname, 'sin-conexion.html'));
  });
  wc.on('did-finish-load', () => intentarAutoLogin());
  protegerNavegacion(wc);
  // Las ventanitas que abre el sistema (impresión) tampoco pueden irse a otras páginas.
  wc.on('did-create-window', (hija) => protegerNavegacion(hija.webContents));

  // Ventanas nuevas: las de impresión del propio sistema sí; enlaces externos al navegador.
  wc.setWindowOpenHandler(({ url }) => {
    try {
      const destino = new URL(url);
      if (url === 'about:blank' || origenEsDelSistema(destino.origin)) {
        return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 520, height: 760, icon: iconoApp() } };
      }
      if (/^https?:$/.test(destino.protocol)) shell.openExternal(url);
    } catch (e) { /* ignorar */ }
    return { action: 'deny' };
  });

  // Selector de impresora Bluetooth (Web Bluetooth)
  let temporizadorBT = null, pendienteBT = null;
  wc.on('select-bluetooth-device', (evento, dispositivos, callback) => {
    evento.preventDefault();
    pendienteBT = { dispositivos, callback };
    if (temporizadorBT) return;
    temporizadorBT = setTimeout(async () => {
      const { dispositivos: lista, callback: cb } = pendienteBT;
      temporizadorBT = null; pendienteBT = null;
      const validos = lista.filter(d => d.deviceName).slice(0, 8);
      if (!validos.length) { cb(''); return; }
      const r = await dialog.showMessageBox(ventana, {
        type: 'question', title: 'Impresora Bluetooth', message: 'Elige la impresora Bluetooth',
        buttons: validos.map(d => d.deviceName).concat('Cancelar'), cancelId: validos.length, defaultId: 0
      });
      cb(r.response < validos.length ? validos[r.response].deviceId : '');
    }, 2500);
  });

  // Atajos (la ventana no tiene menú)
  wc.on('before-input-event', (evento, i) => {
    if (i.type !== 'keyDown') return;
    const ctrl = i.control || i.meta;
    const k = i.key;
    if (k === 'F11') { ventana.setFullScreen(!ventana.isFullScreen()); evento.preventDefault(); }
    else if (k === 'F5' || (ctrl && !i.shift && k.toLowerCase() === 'r')) { wc.reload(); evento.preventDefault(); }
    else if (ctrl && i.shift && k.toLowerCase() === 'r') { wc.reloadIgnoringCache(); evento.preventDefault(); }
    else if (ctrl && (k === '+' || k === '=')) { wc.setZoomLevel(wc.getZoomLevel() + 0.5); evento.preventDefault(); }
    else if (ctrl && (k === '-' || k === '_')) { wc.setZoomLevel(wc.getZoomLevel() - 0.5); evento.preventDefault(); }
    else if (ctrl && k === '0') { wc.setZoomLevel(0); evento.preventDefault(); }
    else if (ctrl && i.alt && k.toLowerCase() === 'c' && configuracion().modo !== 'servidor') { abrirConfig(); evento.preventDefault(); }
    else if (ctrl && i.alt && k.toLowerCase() === 's' && configuracion().modo === 'servidor') { abrirPanel(); evento.preventDefault(); }
    else if (k === 'Escape' && ventana.isFullScreen()) { ventana.setFullScreen(false); }
  });

  // Cerrar la ventana = seguir en segundo plano (el intermediario de impresión sigue activo)
  ventana.on('close', (e) => {
    if (saliendo) return;
    e.preventDefault();
    ventana.hide();
    if (!avisoBandejaMostrado && tray) {
      avisoBandejaMostrado = true;
      try { tray.displayBalloon({ title: 'Compoint Punto sigue activo', content: 'Se quedó en segundo plano junto al reloj. Para cerrarlo del todo: clic derecho en el icono → Salir.', iconType: 'info' }); } catch (e2) { /* ignorar */ }
    }
  });
  ventana.on('closed', () => { ventana = null; });

  wc.loadURL(cfg.url);
}

// ------------------------------------------------------------ entrar automático (opcional)
function credenciales() {
  const c = configuracion();
  if (!c.usuario || !c.passwordCifrada || !safeStorage.isEncryptionAvailable()) return null;
  try { return { usuario: c.usuario, password: safeStorage.decryptString(Buffer.from(c.passwordCifrada, 'base64')) }; } catch (e) { return null; }
}

async function intentarAutoLogin() {
  if (!autoLoginPendiente || !ventana || ventana.isDestroyed()) return;
  // La contraseña guardada SOLO se escribe en la página del sistema configurado (nunca en otra página).
  const marco = ventana.webContents.mainFrame;
  let origenActual = null;
  try { origenActual = new URL(marco.url).origin; } catch (e) { return; }
  if (!origenActual || origenActual === 'null' || !origenEsDelSistema(origenActual)) return;
  const cred = credenciales();
  if (!cred) { autoLoginPendiente = false; return; }
  const script = `(function(u,p){var a=document.getElementById('usuario'),b=document.getElementById('password');if(!a||!b||typeof login!=='function')return false;a.value=u;b.value=p;login();return true;})(${JSON.stringify(cred.usuario)},${JSON.stringify(cred.password)})`;
  try {
    // Se vuelve a revisar justo antes, por si la página cambió mientras tanto.
    if (marco.detached || new URL(marco.url).origin !== origenActual) return;
    const hecho = await marco.executeJavaScript(script);
    if (hecho) autoLoginPendiente = false; // una sola vez por arranque: si cierras sesión, entra otra persona
  } catch (e) { log('Auto-login falló: ' + e.message); }
}

// ------------------------------------------------------------ bandeja
function aplicarInicioConWindows() {
  const activo = configuracion().iniciarConWindows !== false;
  try { app.setLoginItemSettings({ openAtLogin: activo, path: process.execPath }); } catch (e) { log('Inicio con Windows: ' + e.message); }
}

let menuBandeja = null;
function crearBandeja() {
  tray = new Tray(nativeImage.createFromPath(iconoApp()).resize({ width: 16, height: 16 }));
  tray.setToolTip(configuracion().nombre);
  menuBandeja = () => Menu.buildFromTemplate([
    { label: 'Abrir ' + configuracion().nombre, click: () => crearVentana() },
    { label: 'Pantalla completa (F11)', click: () => { crearVentana(); if (ventana) ventana.setFullScreen(!ventana.isFullScreen()); } },
    { label: 'Recargar', click: () => ventana && ventana.webContents.reloadIgnoringCache() },
    { type: 'separator' },
    { label: 'Iniciar con Windows', type: 'checkbox', checked: configuracion().iniciarConWindows !== false,
      click: (item) => { guardarUsuario({ iniciarConWindows: item.checked }); aplicarInicioConWindows(); } },
    ...(configuracion().modo === 'servidor' ? [
      { label: 'Panel del servidor y respaldos…', click: () => abrirPanel() },
      { label: 'Respaldar ahora', click: () => respaldarAhora() }
    ] : [{ label: 'Cambiar dirección o usuario…', click: () => abrirConfig() }]),
    { label: 'Buscar actualizaciones (versión ' + app.getVersion() + ')', click: () => buscarActualizaciones() },
    { label: 'Ayuda y soporte', click: () => { crearVentana(); try { const u = new URL('/admin/ayuda.html', configuracion().url); if (ventana) ventana.loadURL(u.href); } catch (e) {} } },
    { type: 'separator' },
    { label: 'Salir por completo (guarda un respaldo)', click: () => salirPorCompleto() }
  ]);
  tray.setContextMenu(menuBandeja());
  tray.on('click', () => crearVentana());
}

// Salir por completo: si quien está usando el sistema tiene un turno de caja abierto, el propio sistema pregunta
// si cierra caja o deja el turno abierto (preguntarSalidaPrograma, en js/api.js). Si no hay ventana, sesión o respuesta, sale como siempre.
async function salirPorCompleto() {
  try {
    if (ventana && !ventana.isDestroyed() && !ventana.webContents.isLoading() && origenEsDelSistema(new URL(ventana.webContents.getURL()).origin)) {
      if (!ventana.isVisible()) ventana.show();
      if (ventana.isMinimized()) ventana.restore();
      ventana.focus();
      const r = await ventana.webContents.executeJavaScript("typeof preguntarSalidaPrograma === 'function' ? preguntarSalidaPrograma() : 'salir'");
      if (r === 'cancelar') return;
    }
  } catch (e) { log('Aviso de turno al salir: ' + e.message); }
  saliendo = true; app.quit();
}

// ------------------------------------------------------------ permisos y dispositivos
function configurarPermisos() {
  const ses = session.defaultSession;
  const permitidos = new Set(['media', 'fullscreen', 'clipboard-sanitized-write', 'usb', 'bluetooth', 'serial', 'notifications']);
  const origenOk = (url) => origenEsDelSistema(url);
  ses.setPermissionRequestHandler((wc, permiso, cb) => cb(permitidos.has(permiso) && origenOk(wc.getURL())));
  ses.setPermissionCheckHandler((wc, permiso, origen) => permitidos.has(permiso) && origenOk(origen));
  // Una vez que se elige una impresora USB, se recuerda: reconecta sola sin volver a preguntar.
  ses.setDevicePermissionHandler((detalles) => origenOk(detalles.origin) && ['usb', 'bluetooth', 'serial'].includes(detalles.deviceType));
  ses.on('select-usb-device', async (evento, detalles, callback) => {
    evento.preventDefault();
    const lista = detalles.deviceList;
    if (!lista.length) { callback(''); return; }
    const nombre = (d) => (d.productName || 'Dispositivo USB') + ` (${d.vendorId.toString(16)}:${d.productId.toString(16)})`;
    const r = await dialog.showMessageBox(ventana || undefined, {
      type: 'question', title: 'Impresora USB', message: 'Elige la impresora USB',
      buttons: lista.slice(0, 8).map(nombre).concat('Cancelar'), cancelId: Math.min(lista.length, 8), defaultId: 0
    });
    callback(r.response < Math.min(lista.length, 8) ? lista[r.response].deviceId : '');
  });
  // Báscula por USB / puerto COM: la persona elige el puerto (antes se tomaba el primero, que casi siempre es COM1).
  ses.on('select-serial-port', async (evento, puertos, wc, callback) => {
    evento.preventDefault();
    const padre = BrowserWindow.fromWebContents(wc) || ventana || undefined;
    if (!puertos.length) {
      await dialog.showMessageBox(padre, {
        type: 'warning', title: 'Báscula', message: 'No se encontró ningún puerto COM',
        detail: 'Revisa que la báscula esté prendida y el cable conectado. Si usas un cable USB a serie, instala su controlador (driver) y vuelve a intentar.',
        buttons: ['Entendido']
      });
      callback(''); return;
    }
    const nombre = (p) => {
      const com = p.portName || 'Puerto';
      const desc = p.displayName && p.displayName !== com ? ' — ' + p.displayName : '';
      return (com + desc).slice(0, 70);
    };
    const lista = puertos.slice(0, 10);
    const r = await dialog.showMessageBox(padre, {
      type: 'question', title: 'Báscula', message: 'Elige el puerto COM de la báscula',
      detail: 'Si no sabes cuál es: desconecta el cable de la báscula, vuelve a abrir esta lista y fíjate cuál desaparece.',
      buttons: lista.map(nombre).concat('Cancelar'), cancelId: lista.length, defaultId: 0, noLink: true
    });
    callback(r.response < lista.length ? lista[r.response].portId : '');
  });
}

// ------------------------------------------------------------ comunicación con setup.html / sin-conexion.html
ipcMain.handle('leer-config', (e) => {
  if (!esLocal(e)) return {};
  const c = configuracion();
  return { url: c.url || '', nombre: c.nombre, usuario: c.usuario || '', configurado: !!c.url, modo: c.modo || '', version: app.getVersion() };
});

// Busca servidores del negocio en la red local (puerto 3000) y prueba una dirección escrita a mano.
function consultarServidor(host, puerto, ms) {
  return new Promise((ok) => {
    const req = require('http').get({ host, port: puerto, path: '/health', timeout: ms }, (res) => {
      let t = ''; res.on('data', (d) => { if (t.length < 2000) t += d; });
      res.on('end', () => { try { const j = JSON.parse(t); ok(j && j.servidor === 'ok' ? { host, puerto, equipo: j.equipo || '' } : null); } catch (er) { ok(null); } });
    });
    req.on('timeout', () => { req.destroy(); ok(null); });
    req.on('error', () => ok(null));
  });
}
ipcMain.handle('buscar-servidores', async (e) => {
  if (!esLocal(e)) return [];
  const os = require('os'); const ips = [];
  for (const lista of Object.values(os.networkInterfaces())) for (const i of lista || []) {
    if (i.family === 'IPv4' && !i.internal) { const p = i.address.split('.'); for (let n = 1; n < 255; n++) ips.push(`${p[0]}.${p[1]}.${p[2]}.${n}`); }
  }
  const unicas = [...new Set(ips)]; const hallados = [];
  for (let k = 0; k < unicas.length; k += 64) {
    const r = await Promise.all(unicas.slice(k, k + 64).map((ip) => consultarServidor(ip, 3000, 700)));
    r.forEach((x) => { if (x) hallados.push(x); });
  }
  return hallados.map((h) => ({ url: `http://${h.host}:${h.puerto}`, equipo: h.equipo }));
});
ipcMain.handle('probar-servidor', async (e, u) => {
  if (!esLocal(e)) return { ok: false };
  try {
    const url = new URL(String(u));
    const r = await consultarServidor(url.hostname, Number(url.port) || 80, 3000);
    return { ok: !!r, equipo: r ? r.equipo : '' };
  } catch (er) { return { ok: false }; }
});

ipcMain.handle('guardar-config', (e, datos) => {
  if (!esLocal(e)) return { error: 'No permitido' };
  try {
    const url = new URL(String(datos.url || '').trim());
    if (!/^https?:$/.test(url.protocol)) throw new Error('x');
  } catch (err) { return { error: 'La dirección no es válida. Ejemplo: https://cp1000.compoint.com.mx' }; }

  const cambios = { url: String(datos.url).trim(), modo: 'cliente' };
  if (datos.nombre) cambios.nombre = String(datos.nombre).trim();
  const usuario = String(datos.usuario || '').trim();
  if (usuario) {
    cambios.usuario = usuario;
    if (datos.password) {
      if (!safeStorage.isEncryptionAvailable()) return { error: 'Este equipo no permite guardar la contraseña de forma segura.' };
      cambios.passwordCifrada = safeStorage.encryptString(String(datos.password)).toString('base64');
    }
  } else { cambios.usuario = ''; cambios.passwordCifrada = ''; }
  guardarUsuario(cambios);
  autoLoginPendiente = true;
  if (tray) tray.setToolTip(configuracion().nombre);
  if (ventana && !ventana.isDestroyed()) { ventana.webContents.loadURL(cambios.url); ventana.show(); } else crearVentana();
  if (ventanaConfig) { const v = ventanaConfig; ventanaConfig = null; v.destroy(); }
  return { ok: true };
});

ipcMain.handle('cerrar-ventana-config', (e) => { if (esLocal(e) && ventanaConfig) ventanaConfig.close(); });

ipcMain.handle('reintentar', async (e) => {
  if (!esLocal(e) || !ventana) return;
  try {
    const r = await net.fetch(configuracion().url, { method: 'HEAD' });
    if (r) ventana.webContents.loadURL(configuracion().url);
  } catch (err) { /* sigue sin conexión */ }
});

// ------------------------------------------------------------ impresoras instaladas en Windows
// Solo las páginas del sistema configurado pueden listar impresoras e imprimir.
const esDelSistema = (evento) => {
  try { if (origenEsDelSistema(evento.senderFrame.url)) return true; log('Pedido rechazado desde ' + evento.senderFrame.url + ' (esperado ' + origenConfigurado() + ')'); } catch (e) { /* sin origen */ }
  return false;
};

// El sistema pide salir del programa cuando termina de hacer el corte de caja.
ipcMain.on('arranque-id', (e) => { e.returnValue = ARRANQUE_ID; });
ipcMain.handle('salir-programa', (e) => { if (!esDelSistema(e)) return false; saliendo = true; app.quit(); return true; });
// Versión del programa y actualización pendiente (para «¿Sabías que…?» y el botón «Actualizar ahora»).
ipcMain.on('app-version', (e) => { e.returnValue = app.getVersion(); });
ipcMain.handle('act-estado', (e) => {
  if (!esDelSistema(e)) return null;
  return actualizaciones ? actualizaciones.estado() : { actual: app.getVersion(), nueva: null, descargada: false, progreso: 0, notas: '' };
});
ipcMain.handle('act-instalar', async (e) => {
  if (!esDelSistema(e) || !actualizaciones) return false;
  if (!actualizaciones.estado().descargada) { actualizaciones.buscarAhora(); return false; }
  await actualizaciones.reiniciar();
  return true;
});

ipcMain.handle('listar-impresoras', async (e) => {
  if (!esDelSistema(e)) return [];
  const lista = await e.sender.getPrintersAsync();
  return lista.map(p => ({ nombre: p.name, predeterminada: !!p.isDefault, descripcion: p.description || '' }));
});

// Imprime un HTML directo en una impresora instalada, sin diálogo.
// opciones: { impresora: 'nombre exacto' | '' (predeterminada), anchoMM: 58 | 80 }
// ---- Impresión RAW (ESC/POS) por el spooler de Windows: no pasa por el "dibujo" del driver,
// que es lo que hacía salir todo en negro en algunas térmicas de 80 mm.
const PS_RAW = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class RawPrn {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
  public class DOCINFOA { [MarshalAs(UnmanagedType.LPStr)] public string pDocName; [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPStr)] public string pDataType; }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi)] public static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.Drv", SetLastError=true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi)] public static extern bool StartDocPrinter(IntPtr h, int l, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA d);
  [DllImport("winspool.Drv", SetLastError=true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.Drv", SetLastError=true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.Drv", SetLastError=true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.Drv", SetLastError=true)] public static extern bool WritePrinter(IntPtr h, IntPtr b, int c, out int w);
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("No se pudo abrir la impresora (" + Marshal.GetLastWin32Error() + ")");
    try {
      DOCINFOA di = new DOCINFOA(); di.pDocName = "Compoint Punto"; di.pDataType = "RAW";
      if (!StartDocPrinter(h, 1, di)) throw new Exception("StartDoc fallo (" + Marshal.GetLastWin32Error() + ")");
      try {
        StartPagePrinter(h);
        IntPtr p = Marshal.AllocCoTaskMem(data.Length);
        try { Marshal.Copy(data, 0, p, data.Length); int w; if (!WritePrinter(h, p, data.Length, out w) || w != data.Length) throw new Exception("WritePrinter fallo (" + Marshal.GetLastWin32Error() + ")"); }
        finally { Marshal.FreeCoTaskMem(p); }
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
'@
[RawPrn]::Send($env:COMPOINT_PRN, [System.IO.File]::ReadAllBytes($env:COMPOINT_FILE))
`;

function enviarRaw(nombreImpresora, bytes) {
  return new Promise((resolver, rechazar) => {
    if (process.platform !== 'win32') return rechazar(new Error('La impresión RAW solo existe en Windows'));
    const base = path.join(app.getPath('temp'), 'compoint-raw-' + Date.now());
    const archivoBin = base + '.bin', archivoPs = base + '.ps1';
    fs.writeFileSync(archivoBin, bytes);
    fs.writeFileSync(archivoPs, '﻿' + PS_RAW, 'utf8');
    const { execFile } = require('child_process');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', archivoPs],
      { env: { ...process.env, COMPOINT_PRN: nombreImpresora, COMPOINT_FILE: archivoBin }, windowsHide: true, timeout: 30000 },
      (err, _out, errOut) => {
        try { fs.unlinkSync(archivoBin); fs.unlinkSync(archivoPs); } catch (_) {}
        if (err) rechazar(new Error((String(errOut || '').trim() || err.message).split('\n')[0])); else resolver();
      });
  });
}

// Convierte el bitmap BGRA (ya en blanco/negro) a comandos ESC/POS de imagen + avance + corte.
function bitmapAEscPos(buf, ancho, alto) {
  const bytesFila = Math.ceil(ancho / 8);
  const partes = [Buffer.from([0x1B, 0x40])]; // ESC @ (reiniciar)
  const BANDA = 128;
  for (let y0 = 0; y0 < alto; y0 += BANDA) {
    const filas = Math.min(BANDA, alto - y0);
    const datos = Buffer.alloc(bytesFila * filas);
    for (let y = 0; y < filas; y++) {
      for (let x = 0; x < ancho; x++) {
        if (buf[((y0 + y) * ancho + x) * 4] === 0) datos[y * bytesFila + (x >> 3)] |= (0x80 >> (x & 7));
      }
    }
    partes.push(Buffer.from([0x1D, 0x76, 0x30, 0x00, bytesFila & 0xFF, bytesFila >> 8, filas & 0xFF, filas >> 8]), datos);
  }
  partes.push(Buffer.from([0x1B, 0x64, 0x04]));       // avanzar 4 líneas
  partes.push(Buffer.from([0x1D, 0x56, 0x42, 0x00])); // corte parcial (si la impresora lo tiene)
  return Buffer.concat(partes);
}

// Abre el cajón de dinero con la impresora de Windows (sin imprimir nada).
// opciones: { impresora: 'nombre exacto' | '' (la predeterminada de Windows) }
ipcMain.handle('abrir-cajon', async (e, opciones = {}) => {
  if (!esDelSistema(e)) throw new Error('No permitido');
  const r = resolverImpresoraCajon(await e.sender.getPrintersAsync(), opciones && opciones.impresora);
  if (r.error) throw new Error(r.error);
  await enviarRaw(r.destino, COMANDO_CAJON);
  return { ok: true };
});

// ------------------------------------------------------------ báscula por puerto COM directo (Automático / Manual)
// Ve todos los COM de Windows (aunque la lista de Chrome no los muestre) y abre uno por su nombre.
let basculaNativa = null;
function bascula() {
  if (!basculaNativa) {
    try { basculaNativa = require('./bascula-nativa').crearBasculaNativa(); } catch (err) {
      log('Pieza de puertos COM no disponible: ' + err.message);
      throw new Error('La conexión directa a puertos COM no está disponible en esta computadora.');
    }
  }
  return basculaNativa;
}
// Los puertos de una pantalla se sueltan al cambiar de página o cerrar la ventana.
const ventanasVigiladas = new WeakSet();
function vigilarPuertos(wc) {
  if (ventanasVigiladas.has(wc)) return;
  ventanasVigiladas.add(wc);
  const soltar = () => { if (basculaNativa) basculaNativa.cerrarDe(wc.id).catch(() => {}); };
  wc.once('destroyed', soltar);
  wc.on('did-start-navigation', (ev, url, enLugar, principal) => {
    const esPrincipal = ev && typeof ev.isMainFrame === 'boolean' ? ev.isMainFrame : principal;
    const mismaPagina = ev && typeof ev.isSameDocument === 'boolean' ? ev.isSameDocument : enLugar;
    if (esPrincipal && !mismaPagina) soltar();
  });
}
const enviarA = (wc, canal, ...datos) => { try { if (!wc.isDestroyed()) wc.send(canal, ...datos); } catch (e) { /* ventana cerrada */ } };
ipcMain.handle('bascula-listar', async (e) => {
  if (!esDelSistema(e)) throw new Error('No permitido');
  return bascula().listar();
});
ipcMain.handle('bascula-buscar', async (e, rutas) => {
  if (!esDelSistema(e)) throw new Error('No permitido');
  const wc = e.sender;
  vigilarPuertos(wc);
  const r = await bascula().buscar((p) => enviarA(wc, 'bascula-progreso', p), Array.isArray(rutas) ? rutas.slice(0, 32) : undefined);
  log('Búsqueda de báscula: ' + (r.encontrada ? `${r.encontrada.ruta} ${r.encontrada.baudRate} ${r.encontrada.formato} ${r.encontrada.comando}` : 'no encontrada') +
    ' — ' + r.revisados.map((x) => `${x.ruta}:${x.resultado}`).join(', '));
  return r;
});
ipcMain.handle('bascula-cancelar', (e) => {
  if (!esDelSistema(e) || !basculaNativa) return false;
  basculaNativa.cancelarBusqueda();
  return true;
});
ipcMain.handle('bascula-abrir', async (e, ruta, opciones) => {
  if (!esDelSistema(e)) throw new Error('No permitido');
  const wc = e.sender;
  vigilarPuertos(wc);
  return bascula().abrir(ruta, opciones || {}, wc.id, (id, datos) => enviarA(wc, 'bascula-datos', id, datos), (id) => enviarA(wc, 'bascula-cerrado', id));
});
ipcMain.handle('bascula-escribir', async (e, id, bytes) => {
  if (!esDelSistema(e) || !basculaNativa) return false;
  return basculaNativa.escribir(id, Array.isArray(bytes) ? bytes : []);
});
ipcMain.handle('bascula-cerrar', async (e, id) => {
  if (!esDelSistema(e) || !basculaNativa) return false;
  return basculaNativa.cerrar(id);
});

ipcMain.handle('imprimir-html', async (e, html, opciones = {}) => {
  if (!esDelSistema(e)) throw new Error('No permitido');
  const anchoMM = parseInt(opciones.anchoMM, 10) === 58 ? 58 : 80;
  const nombre = String(opciones.impresora || '');
  if (nombre) {
    const instaladas = await e.sender.getPrintersAsync();
    if (!instaladas.some(p => p.name === nombre)) throw new Error(`La impresora "${nombre}" no está instalada en esta computadora.`);
  }
  // Se quitan los scripts: el que trae el HTML llamaría al diálogo de impresión.
  let limpio = String(html).replace(/<script[\s\S]*?<\/script>/gi, '');
  // Fondo blanco explícito: algunas impresoras térmicas (sobre todo en 80 mm) imprimen
  // en negro todo lo que es "transparente".
  const cssBlanco = '<style>html,body{background:#fff !important;color:#000 !important;-webkit-print-color-adjust:economy;}</style>';
  limpio = /<\/head>/i.test(limpio) ? limpio.replace(/<\/head>/i, cssBlanco + '</head>') : cssBlanco + limpio;
  const anchoPx = Math.round(anchoMM * 96 / 25.4);
  const puntos = anchoMM === 58 ? 384 : 576; // puntos reales de la cabeza térmica (203 dpi)
  const zoom = puntos / anchoPx;
  const oculta = new BrowserWindow({
    show: false, width: anchoPx, height: 50, useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  let ventanaImg = null;
  const imprimir = (win, altoPx) => new Promise((resolver, rechazar) => {
    const alturaMicrones = Math.max(30000, Math.ceil(altoPx * 264.583) + 4000); // rollo: alto = contenido
    win.webContents.print({
      silent: true, deviceName: nombre, printBackground: true, color: false,
      margins: { marginType: 'none' },
      pageSize: { width: anchoMM * 1000, height: alturaMicrones }
    }, (exito, motivo) => exito ? resolver() : rechazar(new Error(motivo || 'No se pudo imprimir')));
  });
  try {
    await oculta.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(limpio));
    const altoPx = await oculta.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)');

    // Método principal: se convierte el ticket en una imagen en blanco y negro puro y se imprime
    // esa imagen. Así el driver de la impresora no puede "interpretar" el color y sacarlo en negro.
    let png = null, bitmapBN = null;
    try {
      oculta.webContents.setZoomFactor(zoom);
      oculta.setContentSize(puntos, Math.ceil(altoPx * zoom) + 2);
      await new Promise(r => setTimeout(r, 250));
      const cap = await oculta.webContents.capturePage();
      const tam = cap.getSize();
      if (tam.width > 0 && tam.height > 0) {
        const img = tam.width === puntos ? cap : cap.resize({ width: puntos, quality: 'best' });
        const t = img.getSize();
        const buf = Buffer.from(img.toBitmap()); // BGRA
        for (let p = 0; p < buf.length; p += 4) {
          const a = buf[p + 3] / 255;
          // se compone sobre blanco y se pasa a blanco/negro
          const lum = 0.114 * buf[p] + 0.587 * buf[p + 1] + 0.299 * buf[p + 2];
          const v = (lum * a + 255 * (1 - a)) < 160 ? 0 : 255;
          buf[p] = buf[p + 1] = buf[p + 2] = v; buf[p + 3] = 255;
        }
        // Los códigos de barras se redibujan con barras exactas (ver barras.js): al achicar/estirar
        // la imagen quedaban de grosor desigual y el lector no los leía.
        try {
          const medida = await oculta.webContents.executeJavaScript(MEDIR_BARRAS);
          const escala = medida && medida.anchoPagina > 0 ? t.width / medida.anchoPagina : 0;
          // Solo si las medidas cuadran con lo esperado (si no, se deja la imagen como está).
          if (medida && medida.barras.length && Math.abs(escala / zoom - 1) < 0.03) {
            dibujarBarras(buf, t.width, t.height, medida.barras, escala);
          }
        } catch (err) { log('No se pudo redibujar el código de barras: ' + err.message); }
        bitmapBN = { buf, ancho: t.width, alto: t.height };
        png = nativeImage.createFromBitmap(buf, { width: t.width, height: t.height }).toPNG();
        var altoImgPx = Math.ceil(t.height / zoom);
      }
    } catch (err) { log('No se pudo convertir a imagen, se imprime directo: ' + err.message); png = null; }

    // 1.º intento: RAW ESC/POS (lo más compatible con térmicas). Si falla, se imprime la imagen por el driver.
    let hechoRaw = false;
    if (bitmapBN && opciones.raw !== false && process.platform === 'win32') {
      try {
        let destino = nombre;
        if (!destino) { const lista = await e.sender.getPrintersAsync(); const d = lista.find(p => p.isDefault); destino = d ? d.name : ''; }
        if (!destino) throw new Error('No hay impresora predeterminada');
        await enviarRaw(destino, bitmapAEscPos(bitmapBN.buf, bitmapBN.ancho, bitmapBN.alto));
        hechoRaw = true;
      } catch (err) { log('Impresión RAW falló, se usa el driver: ' + err.message); }
    }
    if (hechoRaw) {
      // listo
    } else if (png) {
      ventanaImg = new BrowserWindow({ show: false, width: anchoPx, height: 400, useContentSize: true,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      const pagina = '<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:0}html,body{margin:0;padding:0;background:#fff}img{display:block;width:' + anchoMM + 'mm;height:auto}</style></head><body><img src="data:image/png;base64,' + png.toString('base64') + '"></body></html>';
      await ventanaImg.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(pagina));
      await imprimir(ventanaImg, altoImgPx);
    } else {
      await imprimir(oculta, altoPx);
    }
  } finally {
    if (ventanaImg && !ventanaImg.isDestroyed()) ventanaImg.destroy();
    if (!oculta.isDestroyed()) oculta.destroy();
  }
  return { ok: true };
});

// ------------------------------------------------------------ MODO SERVIDOR DEL NEGOCIO
// Esta computadora guarda la información (base de datos propia) y entrega el sistema a las demás
// cajas por red local. Funciona sin internet y respalda automáticamente.
function dirServidor() {
  const empaquetado = path.join(__dirname, '..', 'servidor');
  if (fs.existsSync(path.join(empaquetado, 'backend', 'server.js'))) return empaquetado;
  return path.join(__dirname, '..', '..'); // desarrollo: carpeta del proyecto (backend/ y frontend/)
}
const secretos = {
  cifrar: (t) => (safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(String(t)).toString('base64') : 'raw:' + t),
  descifrar: (t) => (String(t).startsWith('enc:') ? safeStorage.decryptString(Buffer.from(String(t).slice(4), 'base64')) : String(t).replace(/^raw:/, ''))
};

function mostrarEstado(texto) {
  if (!ventanaEstado || ventanaEstado.isDestroyed()) {
    ventanaEstado = new BrowserWindow({ width: 460, height: 320, useContentSize: true, resizable: false, minimizable: false, closable: false, autoHideMenuBar: true, icon: iconoApp(), title: 'Compoint Punto',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    ventanaEstado.setMenu(null);
  }
  ventanaEstado.loadFile(path.join(__dirname, 'estado.html'), { query: { t: String(texto) } });
}
function cerrarEstado() { if (ventanaEstado && !ventanaEstado.isDestroyed()) { ventanaEstado.setClosable(true); ventanaEstado.destroy(); } ventanaEstado = null; }

function pedirDatosNegocio() {
  return new Promise((resolver) => {
    cerrarEstado();
    resolverAlta = resolver;
    ventanaAlta = new BrowserWindow({
      width: 920, height: 680, useContentSize: true, resizable: false, autoHideMenuBar: true, icon: iconoApp(), title: 'Preparar el servidor del negocio',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    ventanaAlta.setMenu(null);
    protegerNavegacion(ventanaAlta.webContents, { soloArchivos: true });
    ventanaAlta.loadFile(path.join(__dirname, 'servidor-alta.html'));
    ventanaAlta.on('closed', () => { ventanaAlta = null; sesionNube = null; if (resolverAlta) { const r = resolverAlta; resolverAlta = null; r(null); } });
  });
}

async function iniciarModoServidor() {
  mostrarEstado('Encendiendo el servidor del negocio… (la primera vez tarda un poco más)');
  try {
    const { crearServidor } = require('./servidor');
    servidorLocal = await crearServidor({ app, dirServidor: dirServidor(), avisar: mostrarEstado, pedirDatosNegocio, secretos, carpetas: carpetasElegidas() });
  } catch (err) {
    cerrarEstado();
    log('No se pudo iniciar el servidor: ' + (err && err.stack || err));
    if (String(err && err.message) === 'CANCELADO') { guardarUsuario({ modo: '' }); saliendo = true; app.quit(); return; }
    dialog.showErrorBox('No se pudo iniciar el servidor del negocio', String(err && err.message || err) + '\n\nSi el problema continúa, avisa a Compoint. Detalle guardado en ' + path.join(app.getPath('userData'), 'log.txt'));
    saliendo = true; app.quit(); return;
  }
  cerrarEstado();
  log('Servidor del negocio listo: ' + servidorLocal.urlLocal + ' | red: ' + servidorLocal.direcciones().join(', '));
  if (tray) tray.setContextMenu(menuBandeja());
  programarRespaldos();
  crearVentana();
}

function abrirPanel() {
  if (!servidorLocal) return;
  if (ventanaPanel && !ventanaPanel.isDestroyed()) { ventanaPanel.focus(); return; }
  ventanaPanel = new BrowserWindow({
    width: 700, height: 800, autoHideMenuBar: true, icon: iconoApp(), title: 'Panel del servidor',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  ventanaPanel.setMenu(null);
  protegerNavegacion(ventanaPanel.webContents, { soloArchivos: true });
  ventanaPanel.loadFile(path.join(__dirname, 'servidor-panel.html'));
  ventanaPanel.on('closed', () => { ventanaPanel = null; sesionNube = null; });
}

async function respaldarAhora() {
  if (!servidorLocal) return { ok: false, error: 'El servidor no está encendido.' };
  const r = await servidorLocal.respaldos.hacerRespaldo('manual');
  try { if (tray) tray.displayBalloon({ title: r.ok ? 'Respaldo listo' : 'No se pudo respaldar', content: r.ok ? 'Guardado en ' + path.dirname(r.ruta) + (r.extra && r.extra.estado === 'ok' ? ' y copia extra en ' + r.extra.ruta : (r.extra && r.extra.estado === 'error' ? '. La copia extra no se pudo guardar (¿está conectada la unidad?).' : '')) : String(r.error), iconType: r.ok ? 'info' : 'error' }); } catch (e) { /* ignorar */ }
  return r;
}

// Respaldo automático: al salir del sistema y, por si la PC se apaga sin cerrarlo, cada 12 h.
let ultimoAvisoRespaldo = 0;
function programarRespaldos() {
  const revisar = async () => {
    if (!servidorLocal || cerrandoServidor) return;
    try {
      if (servidorLocal.respaldos.tocaRespaldo(12)) {
        const r = await servidorLocal.respaldos.hacerRespaldo('automatico');
        // Si el respaldo automático falla, el dueño TIENE que enterarse (no solo queda en el log).
        // Se avisa junto al reloj, como máximo una vez cada 6 horas para no estorbar.
        if (r && !r.ok && Date.now() - ultimoAvisoRespaldo > 6 * 60 * 60 * 1000) {
          ultimoAvisoRespaldo = Date.now();
          try {
            if (tray) tray.displayBalloon({ title: 'No se pudo guardar el respaldo', content: 'El respaldo automático falló: ' + String(r.error || '').slice(0, 120) + '. Abre "Panel del servidor y respaldos" o avisa a Compoint.', iconType: 'error' });
          } catch (e2) { /* ignorar */ }
        }
      } else await servidorLocal.respaldos.reintentarNube();
      servidorLocal.respaldos.reintentarExtra();
    } catch (e) { log('Revisión de respaldos: ' + e.message); }
  };
  setTimeout(revisar, 2 * 60 * 1000);
  setInterval(revisar, 30 * 60 * 1000);
}

async function cerrarServidorConRespaldo() {
  const sv = servidorLocal;
  try {
    mostrarEstado('Guardando el respaldo del negocio… no apagues la computadora');
    const r = await Promise.race([sv.respaldos.hacerRespaldo('cierre'), new Promise((ok) => setTimeout(() => ok({ ok: false, error: 'tiempo agotado' }), 90000))]);
    if (!r.ok) log('Respaldo al cerrar: ' + r.error);
    try { await sv.sync.ultimoEnvio(12000); } catch (e) { log('Último envío a la nube: ' + e.message); }
    mostrarEstado('Cerrando…');
    await Promise.race([sv.detener(), new Promise((ok) => setTimeout(ok, 40000))]);
  } catch (e) { log('Cierre del servidor: ' + e.message); }
  cerrarEstado();
}

ipcMain.handle('srv-elegir-modo', (e) => {
  if (!esLocal(e)) return;
  guardarUsuario({ modo: 'servidor' });
  if (ventanaConfig) { const v = ventanaConfig; ventanaConfig = null; v.destroy(); }
  iniciarModoServidor();
});

// Conectar con el sistema en la nube del cliente (dirección + usuario y contraseña del dueño) para TRAER su información.
// Es un paso aparte para poder mostrar qué hay en la nube antes de bajarlo. La contraseña no se guarda; la sesión queda
// solo en memoria hasta que se baje la información o se cierre la ventana.
let sesionNube = null;
ipcMain.handle('srv-nube-revisar', async (e, d) => {
  if (!esLocal(e)) return { error: 'No permitido' };
  const { abrirSesionNube, mensajeAmable } = require('./servidor/traer');
  try {
    sesionNube = await abrirSesionNube({ texto: d && d.direccion, usuario: d && d.usuario, password: d && d.password });
  } catch (err) {
    sesionNube = null;
    log('Conectar con la nube para traer información: ' + (err && err.message));
    return { error: mensajeAmable(err) };
  }
  const l = sesionNube.licencia || {};
  // conCodigo: solo una licencia con código firmado se toma sola en esta computadora.
  return { ok: true, resumen: sesionNube.resumen, licencia: { control: l.control !== false, cliente: l.cliente || '', tipo: l.tipo || '', vence: l.vence || '', estado: l.estado || '', conCodigo: !!l.codigo } };
});

ipcMain.handle('srv-alta-guardar', async (e, datos) => {
  if (!esLocal(e) || !resolverAlta) return { error: 'No permitido' };
  if (datos && datos.modo === 'nube') {
    if (!sesionNube) return { error: 'Primero conecta con tu sistema en la nube.' };
    const sesion = sesionNube; sesionNube = null;
    const r = resolverAlta; resolverAlta = null;
    r({ modo: 'nube', sesion });
    if (ventanaAlta) { const v = ventanaAlta; ventanaAlta = null; v.destroy(); }
    mostrarEstado('Bajando tu información de la nube… (puede tardar unos minutos)');
    return { ok: true };
  }
  const { validar } = require('./servidor/negocio');
  const errores = validar(datos);
  if (errores.length) return { error: errores.join(' ') };
  const r = resolverAlta; resolverAlta = null;
  r(datos);
  if (ventanaAlta) { const v = ventanaAlta; ventanaAlta = null; v.destroy(); }
  mostrarEstado('Creando el negocio…');
  return { ok: true };
});
ipcMain.handle('srv-alta-cancelar', (e) => { if (esLocal(e) && ventanaAlta) { sesionNube = null; ventanaAlta.close(); } });

ipcMain.handle('srv-estado', async (e) => {
  if (!esLocal(e) || !servidorLocal) return null;
  let sincro = null;
  try { sincro = await servidorLocal.sync.estado(); } catch (err) { sincro = { configurado: false }; }
  const c = servidorLocal.configuracion();
  const n = servidorLocal.nube();
  return {
    negocio: c.negocio || '', urlLocal: servidorLocal.urlLocal, direcciones: servidorLocal.direcciones(),
    carpeta: servidorLocal.rutas.respaldos, estado: servidorLocal.respaldos.estado(), locales: servidorLocal.respaldos.listarLocales(),
    rutas: { datos: servidorLocal.rutas.datos, respaldos: servidorLocal.rutas.respaldos, copiaExtra: servidorLocal.rutas.copiaExtra || '', base: servidorLocal.rutas.base, avisos: servidorLocal.rutas.avisos || [] },
    nube: { cloud_name: n.cloud_name, api_key: n.api_key, tieneSecreto: !!n.api_secret },
    sync: sincro,
    version: app.getVersion()
  };
});
ipcMain.handle('srv-respaldar', async (e) => { if (!esLocal(e)) return { ok: false, error: 'No permitido' }; return respaldarAhora(); });
ipcMain.handle('srv-abrir-carpeta', (e) => { if (esLocal(e) && servidorLocal) shell.openPath(servidorLocal.rutas.respaldos); });
// Dónde se guardará todo (para mostrarlo en pantalla antes y después de crear el negocio).
ipcMain.handle('srv-rutas-previstas', (e) => {
  if (!esLocal(e)) return null;
  const r = servidorLocal ? servidorLocal.rutas : rutasPrevistas(carpetasElegidas());
  return { datos: r.datos, respaldos: r.respaldos, copiaExtra: r.copiaExtra || '' };
});
// Copia extra de los respaldos (otra unidad, USB o carpeta de red): se puede cambiar desde el panel.
ipcMain.handle('srv-copia-extra-elegir', async (e) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  const sel = await dialog.showOpenDialog(ventanaPanel || undefined, {
    title: 'Elige la carpeta para la copia extra de los respaldos', defaultPath: servidorLocal.rutas.copiaExtra || undefined,
    properties: ['openDirectory', 'createDirectory']
  });
  if (sel.canceled || !sel.filePaths.length) return { ok: false };
  const ruta = sel.filePaths[0];
  const { limpiaRuta, usable } = require('./servidor/rutas');
  if (!limpiaRuta(ruta) || !usable(ruta)) return { error: 'No se puede guardar en esa carpeta. Elige otra.' };
  const actuales = [servidorLocal.rutas.datos, servidorLocal.rutas.respaldos].map((x) => String(x).toLowerCase().replace(/[\\/]+$/, ''));
  if (actuales.includes(ruta.toLowerCase().replace(/[\\/]+$/, ''))) return { error: 'Elige una carpeta distinta a la de los respaldos y a la de los datos.' };
  guardarUsuario({ copiaExtra: ruta });
  servidorLocal.rutas.copiaExtra = ruta;
  const r = servidorLocal.respaldos.reintentarExtra();
  return { ok: true, ruta, copia: r ? r.estado : 'sin-respaldos' };
});
ipcMain.handle('srv-copia-extra-quitar', async (e) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  guardarUsuario({ copiaExtra: '' });
  servidorLocal.rutas.copiaExtra = '';
  return { ok: true };
});
ipcMain.handle('srv-guardar-nube', (e, d) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  if (!String(d.cloud_name || '').trim() || !String(d.api_key || '').trim()) return { error: 'Escribe el Cloud name y la API key.' };
  if (!String(d.api_secret || '').trim() && !servidorLocal.nube().api_secret) return { error: 'Escribe el API secret.' };
  servidorLocal.guardarNube(d);
  return { ok: true };
});
ipcMain.handle('srv-probar-nube', async (e) => {
  if (!esLocal(e) || !servidorLocal) return { ok: false, error: 'No permitido' };
  try { await require('./servidor/respaldos').probarNube(servidorLocal.nube()); return { ok: true }; }
  catch (err) { return { ok: false, error: String(err && (err.message || (err.error && err.error.message)) || err).slice(0, 200) }; }
});
ipcMain.handle('srv-quitar-nube', async (e) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  const conf = await dialog.showMessageBox(ventanaPanel || undefined, {
    type: 'question', buttons: ['Quitar', 'Cancelar'], defaultId: 1, cancelId: 1, title: 'Quitar copia en la nube',
    message: '¿Quitar la configuración de Cloudinary?',
    detail: 'Dejarán de subirse copias a la nube. Las copias que ya están en tu cuenta de Cloudinary no se borran. Los respaldos en esta computadora siguen igual.'
  });
  if (conf.response !== 0) return { ok: false };
  servidorLocal.quitarNube();
  return { ok: true };
});

// Sincronización con la nube (el negocio sigue sin internet y todo se sube al regresar).
ipcMain.handle('srv-sync-guardar', async (e, d) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  const yaHay = !!(await servidorLocal.sync.estado()).configurado;
  const { abrirSesionNube } = require('./servidor/traer');
  const conf = require('./servidor/confirmaciones');
  const clave = String((d && d.clave) || '').trim();
  const usuario = String((d && d.usuario) || '').trim();
  const password = d && d.password;
  try {
    // Con usuario y contraseña, primero se entra a la nube para poder mostrar cuánta información tiene antes de preguntar.
    let sesion = null;
    if (!clave && usuario && password) {
      try { sesion = await abrirSesionNube({ texto: d.texto, usuario, password }); }
      catch (err) { if (!(err && err.sinActualizar)) throw err; /* nube sin la actualización: se sigue sin esos números */ }
    }
    const aqui = await servidorLocal.resumenLocal();
    const bloqueo = sesion && conf.bloqueoNubeConDatos(aqui, sesion.resumen);
    if (bloqueo) return { error: bloqueo };
    const acepto = await conf.confirmarEnDosPasos(dialog, ventanaPanel, conf.textosSubir({ aqui, nube: sesion && sesion.resumen, yaConectada: yaHay }));
    if (!acepto) return { ok: false };
    await servidorLocal.guardarSync({ texto: d && d.texto, clave, usuario, password, sesion });
    return { ok: true };
  } catch (err) {
    const msg = String(err && err.message || err);
    log('Sync guardar: ' + msg);
    return { error: err && err.http ? msg : (/fetch failed|abort|timeout|ENOTFOUND|ECONN/i.test(msg) ? 'No hay conexión con la nube (revisa el internet y la dirección). Si usas el plan gratis de Render puede tardar ~1 minuto en despertar: intenta de nuevo.' : msg) };
  }
});
// Traer a esta computadora (que ya es servidor) la información de la nube: reemplaza lo que haya aquí.
// Si llegan dirección, usuario y contraseña, aquí mismo se entra a la nube; si no, se usa la sesión que dejó «srv-nube-revisar».
ipcMain.handle('srv-traer-nube', async (e, d) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  const { abrirSesionNube, mensajeAmable } = require('./servidor/traer');
  const conf = require('./servidor/confirmaciones');
  let sesion = null;
  if (d && (d.direccion || d.usuario || d.password)) {
    try { sesion = await abrirSesionNube({ texto: d.direccion, usuario: d.usuario, password: d.password }); }
    catch (err) { log('Bajar de la nube: ' + (err && err.message)); return { error: mensajeAmable(err) }; }
  } else { sesion = sesionNube; }
  if (!sesion) return { error: 'Primero conecta con tu sistema en la nube.' };
  const aqui = await servidorLocal.resumenLocal();
  const bloqueo = conf.bloqueoPcConDatos(aqui, sesion.resumen);
  if (bloqueo) { sesionNube = null; return { error: bloqueo }; }
  const acepto = await conf.confirmarEnDosPasos(dialog, ventanaPanel, conf.textosBajar({ aqui, nube: sesion.resumen }));
  if (!acepto) { sesionNube = null; return { ok: false }; }
  sesionNube = null;
  try {
    mostrarEstado('Bajando tu información de la nube… no apagues la computadora');
    const previo = await servidorLocal.respaldos.hacerRespaldo('antes-de-traer-nube');
    if (!previo.ok) throw new Error('No se pudo guardar el respaldo de seguridad previo: ' + previo.error);
    await servidorLocal.reemplazarConNube(sesion);
    log('Información traída de la nube; el programa se reinicia.');
    cierreListo = true; servidorLocal = null;
    intermediario.detener();
    app.relaunch(); app.exit(0);
  } catch (err) {
    cerrarEstado();
    log('Traer de la nube falló: ' + (err && err.stack || err));
    dialog.showErrorBox('No se pudo traer la información', mensajeAmable(err) + '\n\nTu información de esta computadora quedó como estaba. El programa se reiniciará.');
    app.relaunch(); app.exit(1);
  }
  return { ok: true };
});
ipcMain.handle('srv-licencia-revisar', async (e) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  try { return { ok: true, ...(await servidorLocal.revisarLicencia()) }; } catch (err) { return { error: String(err && err.message || err) }; }
});
ipcMain.handle('srv-sync-ahora', async (e) => { if (!esLocal(e) || !servidorLocal) return { ok: false, error: 'No permitido' }; return servidorLocal.sync.ahora(false); });
ipcMain.handle('srv-sync-completo', async (e) => {
  if (!esLocal(e) || !servidorLocal) return { ok: false, error: 'No permitido' };
  const conf = require('./servidor/confirmaciones');
  let aqui = null;
  try { aqui = await servidorLocal.resumenLocal(); } catch (err) { /* se pregunta igual, sin números */ }
  const acepto = await conf.confirmarEnDosPasos(dialog, ventanaPanel, conf.textosCompleto({ aqui }));
  if (!acepto) return { ok: false };
  return servidorLocal.sync.ahora(true);
});
ipcMain.handle('srv-sync-quitar', async (e) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  const conf = await dialog.showMessageBox(ventanaPanel || undefined, {
    type: 'question', buttons: ['Quitar', 'Cancelar'], defaultId: 1, cancelId: 1, title: 'Dejar de sincronizar',
    message: '¿Dejar de sincronizar con la nube?', detail: 'Lo que ya está en la nube se queda como está, pero ya no se actualizará. Esta computadora sigue funcionando igual.'
  });
  if (conf.response !== 0) return { ok: false };
  await servidorLocal.quitarSync();
  return { ok: true };
});

// Pasa esta computadora de servidor a caja conectada a un sistema en la nube.
ipcMain.handle('srv-cambiar-a-cliente', async (e, urlTexto) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  let url;
  try {
    let t = String(urlTexto || '').trim();
    if (t && !/^https?:\/\//i.test(t)) t = 'https://' + t;
    url = new URL(t);
    if (!/^https?:$/.test(url.protocol)) throw new Error('x');
  } catch (err) { return { error: 'La dirección no es válida. Ejemplo: https://cp1000.compoint.com.mx' }; }
  const conf = await dialog.showMessageBox(ventanaPanel || undefined, {
    type: 'warning', buttons: ['Cambiar a la nube', 'Cancelar'], defaultId: 1, cancelId: 1, title: 'Dejar de ser servidor',
    message: 'Esta computadora dejará de ser el servidor del negocio.',
    detail: 'Se guarda un respaldo y el programa se reinicia conectado a:\n' + url.href + '\n\nLas demás cajas que usan este servidor dejarán de conectar. Tu información local se conserva en ' + servidorLocal.rutas.datos + ' y puedes volver al modo servidor desde "Cambiar dirección o usuario".'
  });
  if (conf.response !== 0) return { ok: false };
  try {
    await cerrarServidorConRespaldo();
    cierreListo = true; servidorLocal = null;
    guardarUsuario({ url: url.href, modo: 'cliente' });
    intermediario.detener();
    app.relaunch(); app.exit(0);
  } catch (err) {
    cerrarEstado();
    log('Cambio a nube falló: ' + (err && err.stack || err));
    return { error: String(err && err.message || err) };
  }
  return { ok: true };
});

ipcMain.handle('srv-restaurar', async (e) => {
  if (!esLocal(e) || !servidorLocal) return { error: 'No permitido' };
  const sel = await dialog.showOpenDialog(ventanaPanel || undefined, {
    title: 'Elige el respaldo a restaurar', defaultPath: servidorLocal.rutas.respaldos,
    filters: [{ name: 'Respaldo de Compoint Punto', extensions: ['gz'] }], properties: ['openFile']
  });
  if (sel.canceled || !sel.filePaths.length) return { ok: false };
  const archivo = sel.filePaths[0];
  const conf = await dialog.showMessageBox(ventanaPanel || undefined, {
    type: 'warning', buttons: ['Restaurar', 'Cancelar'], defaultId: 1, cancelId: 1, title: 'Restaurar respaldo',
    message: 'Se reemplazará TODA la información actual por la de este respaldo.',
    detail: path.basename(archivo) + '\n\nAntes de restaurar se guarda un respaldo de seguridad de lo que hay ahora. El programa se reiniciará.'
  });
  if (conf.response !== 0) return { ok: false };
  try {
    mostrarEstado('Restaurando el respaldo… no apagues la computadora');
    const previo = await servidorLocal.respaldos.hacerRespaldo('antes-de-restaurar');
    if (!previo.ok) throw new Error('No se pudo guardar el respaldo de seguridad previo: ' + previo.error);
    await servidorLocal.restaurar(archivo);
    log('Respaldo restaurado: ' + archivo);
    cierreListo = true; servidorLocal = null;
    intermediario.detener();
    app.relaunch(); app.exit(0);
  } catch (err) {
    cerrarEstado();
    log('Restauración falló: ' + (err && err.stack || err));
    dialog.showErrorBox('No se pudo restaurar', String(err && err.message || err) + '\n\nReinicia el programa; tu información anterior no se perdió si el error ocurrió antes de restaurar.');
    app.relaunch(); app.exit(1);
  }
  return { ok: true };
});

// ------------------------------------------------------------ actualizaciones automáticas
let actualizaciones = null;
function iniciarActualizaciones() {
  if (!app.isPackaged || process.env.COMPOINT_SIN_ACTUALIZAR === '1') return; // en desarrollo no hay de dónde bajar
  if (process.platform === 'darwin') return; // Mac: sin cuenta de Apple no se puede actualizar solo; se instala el .dmg nuevo a mano
  try {
    const { autoUpdater } = require('electron-updater');
    actualizaciones = actualizador.crear({
      autoUpdater, dialog, app, log,
      ventana: () => ventana,
      alCambiar: (estado) => {
        BrowserWindow.getAllWindows().forEach((w) => { try { if (!w.isDestroyed()) w.webContents.send('act-cambio', estado); } catch (e) { /* ventana cerrándose */ } });
      },
      segundosInactivo: () => { try { return powerMonitor.getSystemIdleTime(); } catch (e) { return 0; } },
      prepararSalida: async () => {
        // Modo servidor: la base de datos se cierra con respaldo antes de que el instalador cambie los archivos.
        if (servidorLocal && !cierreListo) { cerrandoServidor = true; await cerrarServidorConRespaldo(); cierreListo = true; }
        intermediario.detener();
        saliendo = true;
      }
    });
    actualizaciones.iniciar();
  } catch (e) { log('No se pudo iniciar el actualizador: ' + e.message); }
}
function buscarActualizaciones() {
  if (!actualizaciones) { dialog.showMessageBox({ type: 'info', message: 'Las actualizaciones automáticas solo funcionan en el programa instalado.', buttons: ['Aceptar'] }); return; }
  actualizaciones.buscarAhora();
}

// ------------------------------------------------------------ arranque
app.on('second-instance', () => { if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.show(); ventana.focus(); } else crearVentana(); });
// Mac: al darle clic al ícono del Dock, vuelve a mostrar la ventana (en Mac el programa sigue abierto sin ventanas).
app.on('activate', () => { if (!app.isReady()) return; if (ventana && !ventana.isDestroyed()) { if (ventana.isMinimized()) ventana.restore(); ventana.show(); ventana.focus(); } });
app.on('before-quit', (e) => {
  saliendo = true;
  if (servidorLocal && !cierreListo) {
    e.preventDefault();
    if (cerrandoServidor) return;
    cerrandoServidor = true;
    cerrarServidorConRespaldo().finally(() => { cierreListo = true; intermediario.detener(); app.quit(); });
    return;
  }
  intermediario.detener();
});
app.on('window-all-closed', () => { /* se queda en la bandeja */ });

app.whenReady().then(async () => {
  conservarConfigCliente();
  aplicarInstalacion();
  configurarPermisos();
  crearBandeja();
  aplicarInicioConWindows();
  iniciarActualizaciones();
  if (configuracion().intermediario !== false) intermediario.iniciar(PUERTO_INTERMEDIARIO, log, { origenPermitido: origenPuedeImprimir });
  if (configuracion().modo === 'servidor') { await iniciarModoServidor(); return; }
  crearVentana();
});

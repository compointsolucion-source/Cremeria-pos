// Service Worker de Compoint Punto — guarda copia de Mostrador, Caja y Caja
// Avanzada para que abran incluso sin internet. Las llamadas a la API
// NUNCA se interceptan aquí (siempre van a la red) — la sincronización de
// datos offline se maneja en las tandas siguientes, no en este archivo.
//
// Estrategia "red primero": mientras haya internet, siempre se sirve la
// versión más nueva (y se actualiza la copia de respaldo de paso) — la
// copia guardada solo se usa cuando de verdad no hay conexión. Esto evita
// quedarse con una versión vieja por olvidar subir CACHE_VERSION.
const CACHE_VERSION = 'compoint-punto-v111';

const ARCHIVOS_A_GUARDAR = [
  '/mostrador.html',
  '/caja.html',
  '/caja-avanzada.html',
  '/css/app-theme.css',
  '/css/sidebar.css',
  '/js/config.js',
  '/js/api.js',
  '/js/estado-conexion.js',
  '/js/ui-components.js',
  '/js/exportar-reportes.js',
  '/js/ojito-password.js',
  '/js/tema.js',
  '/js/lector-fisico.js',
  '/js/impresora-termica.js',
  '/js/turno-caja.js',
  '/js/offline-db.js',
  '/js/ventas-offline.js',
  '/js/granel.js',
  '/js/anticipo-cobro.js',
  '/js/vendor/JsBarcode.all.min.js',
  '/js/vendor/qrcode.min.js',
  '/js/vendor/socket.io.min.js',
  '/js/vendor/html5-qrcode.min.js',
  '/kiosco-fichas.html',
  '/pantalla-turnos.html',
  '/js/caja-avanzada-mostrador.js',
  '/js/caja-avanzada-pedidos.js',
  '/js/sidebar-nav.js',
  '/js/mostrador.js',
  '/js/mostrador-pedidos.js',
  '/css/pedidos.css',
  '/js/ubicacion.js',
  '/js/pedido-domicilio.js',
  '/pedidos.html',
  '/js/pedidos.js',
  '/js/pedidos-extra.js',
  '/repartidor.html',
  '/js/repartidor.js',
  '/js/caja.js',
  '/js/recargas.js',
  '/js/novedades.js',
  '/js/iconos-compoint.js',
  '/css/tema-compoint.css',
  '/fuentes/archivo-latin.woff2',
  '/fuentes/archivo-latin-ext.woff2',
  '/manifest.json',
  '/iconos/icono-192.png',
  '/iconos/icono-512.png',
  '/iconos/icono-maskable-512.png'
];

self.addEventListener('install', (evento) => {
  // No espera a que se cierren las pestañas viejas para activarse — así
  // una actualización se aplica lo antes posible.
  self.skipWaiting();
  evento.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(ARCHIVOS_A_GUARDAR))
  );
});

self.addEventListener('activate', (evento) => {
  // Borra copias de versiones anteriores para no acumular archivos viejos
  // ni arriesgarse a servir algo desactualizado por error.
  evento.waitUntil(
    caches.keys()
      .then((nombresGuardados) =>
        Promise.all(nombresGuardados.filter((n) => n !== CACHE_VERSION).map((n) => caches.delete(n)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (evento) => {
  const url = new URL(evento.request.url);

  // Las llamadas a la API (nuestro backend) siempre van directo a la red.
  // Nunca se cachean aquí — evita servir datos de ventas/inventario
  // desactualizados sin que la app se dé cuenta.
  if (url.pathname.startsWith('/api/')) return;

  // /health tampoco: es la pregunta «¿el servidor contesta?». Si se contestara con una copia
  // guardada, un servidor caído o dormido parecería estar bien.
  if (url.pathname === '/health') return;

  // Solo nos interesa cachear archivos de nuestro propio sitio (no CDNs
  // externos como jsQR o JsBarcode — esos se piden normal a la red).
  if (url.origin !== self.location.origin) return;

  // "Red primero, copia guardada como respaldo": mientras haya internet,
  // SIEMPRE se usa la versión más nueva del servidor (y de paso se
  // actualiza la copia guardada) — la copia solo se usa cuando de verdad
  // no hay conexión. Esto evita quedarse pegado en una versión vieja por
  // olvidar subir CACHE_VERSION en alguna actualización futura.
  evento.respondWith(
    fetch(evento.request)
      .then((respuestaDeRed) => {
        const copia = respuestaDeRed.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(evento.request, copia));
        return respuestaDeRed;
      })
      .catch(() => caches.match(evento.request))
  );
});

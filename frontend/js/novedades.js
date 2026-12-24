// Novedades de cada versión, consejos «¿Sabías que…?» y aviso de actualización.
//  - Pantalla de entrada: consejos que cambian (sin repetirse seguido) y, si el programa de Windows ya bajó
//    una versión nueva, el cuadro «Actualizar ahora» con lo que trae.
//  - Menú (todas las pantallas): la versión arriba, el botón de actualizar y, una sola vez por versión,
//    la tarjeta «Lo nuevo en la versión X».
// PARA CADA VERSIÓN NUEVA: agregar su entrada ARRIBA en NOVEDADES (y la misma lista en escritorio/build/novedades.md).
(function () {
  if (window.CompointNovedades) return;

  const NOVEDADES = [
    {
      version: '1.3.18', fecha: '2026-12-24',
      puntos: [
        '🛠️ Se corrigió el programa de Windows: la versión anterior no abría en algunas computadoras («Cannot find module»).'
      ]
    },
    {
      version: '1.3.17', fecha: '2026-12-24',
      puntos: [
        '📊 <b>Reportes nuevos en Excel y PDF:</b> todos los reportes (ventas, compras, clientes, pérdidas, cortes, inventario, historial de producto y facturas) se bajan en un Excel bien acomodado o en un PDF con gráficas, listo para ver o imprimir.'
      ]
    },
    {
      version: '1.3.16', fecha: '2026-12-23',
      puntos: [
        '🔑 <b>«¿Olvidaste tu contraseña?» ya funciona solo:</b> el sistema toma el correo que diste al contratar con Compoint, sin que tengas que guardarlo.'
      ]
    },
    {
      version: '1.3.15', fecha: '2026-12-18',
      puntos: [
        '🧾 <b>Ya no se quedan tickets abiertos:</b> en Caja Avanzada el ticket se guarda solo cuando se confirma el pago. Y si se cobra un ticket de otro día, se avisa antes.',
        '📅 «Ventas del día» ya respeta el horario de México (antes salían ventas de la noche anterior).',
        '📈 La utilidad del Inicio ya es la misma cuenta que el corte de caja, y avisa qué productos no tienen costo.',
        '📊 <b>Historial por producto</b> en Inventario: cuánto entró, cuántas veces se vendió, mermas y devoluciones, por fechas.',
        '🛒 Al registrar una compra se pregunta si se pagó con dinero de la caja; si sí, sale de la caja y cuadra el corte.',
        '🖥️ Nueva opción en Configuración → Formas de pago: «Cobrar solo en Caja Avanzada» (esconde Caja y Mostrador).',
        '🏷️ Descuentos también en la vista Clásica de Caja Avanzada, y botón «Cobrar sin ticket» en Caja.'
      ]
    },
    {
      version: '1.3.14', fecha: '2026-12-17',
      puntos: [
        '⚡ <b>Cobrar es mucho más rápido:</b> al confirmar el pago la caja queda lista al instante para el siguiente cliente; el ticket se imprime y el cajón se abre solos, sin hacer esperar.',
        '⚡ En Mostrador, al dar ticket la pantalla se limpia de inmediato. Si la impresora falla, el ticket ya quedó guardado y se avisa (se puede reimprimir).'
      ]
    },
    {
      version: '1.3.13', fecha: '2026-12-17',
      puntos: [
        '⚡ <b>Caja más rápida:</b> en Caja Mostrador agregar productos es hasta 9 veces más rápido en negocios con muchos productos, y las fotos solo se cargan cuando se ven en pantalla (también en Mostrador).'
      ]
    },
    {
      version: '1.3.12', fecha: '2026-12-16',
      puntos: [
        '🔄 <b>La caja se actualiza sola:</b> si cambias un precio o una promoción en Productos, Caja Avanzada y Mostrador lo toman al volver a su ventana, sin cerrarlas.',
        '🏷️ Si guardas una promoción con la misma cantidad que otra, la nueva reemplaza a la anterior (ya no se repiten).',
        '📥 <b>Importar de Excel / Eleventa:</b> dos productos con el mismo nombre pero distinto código ya se crean por separado (antes uno se encimaba en el otro y «faltaban» productos).',
        '📥 El Excel de importación acepta la columna <b>Escalones</b> (ej. «2:45.00; 6:40.00») para cargar precios por cantidad. El programa Eleventa-a-Compoint ya los pasa, junto con las existencias.'
      ]
    },
    {
      version: '1.3.11', fecha: '2026-12-15',
      puntos: [
        '🏷️ <b>Promociones más fáciles:</b> en Productos → 🏷️ ya puedes escribir la promoción como la anuncias, por ejemplo «2 por $90». También puedes poner el precio de cada pieza. Antes de guardar te dice cómo va a quedar.'
      ]
    },
    {
      version: '1.3.10', fecha: '2026-12-13',
      puntos: [
        '🔄 <b>Sincronización más segura:</b> si en la computadora cambias el código de barras entre dos productos, ahora se sube bien a la nube.',
        '📦 <b>Pedidos:</b> si no se pueden cargar los pedidos, ahora sale el aviso en vez de quedarse sin mostrar nada.'
      ]
    },
    {
      version: '1.3.9', fecha: '2026-12-13',
      puntos: [
        '🔧 <b>Código de barras «ya está en uso»:</b> ya puedes dar de alta un producto con un código que antes era de un producto borrado, o el mismo producto en otra sucursal. Si el código sí lo tiene otro producto, ahora te dice cuál.',
        '📷 Si la computadora no tiene cámara, ahora lo dice claro en español.'
      ]
    },
    {
      version: '1.3.8', fecha: '2026-12-11',
      puntos: [
        '🧹 <b>Caja Avanzada más ordenada:</b> en <b>Caja Mostrador</b> los botones quedan en una sola fila (Varios, Art. común, Borrar, Precios, Cambiar, Pendiente) y lo demás está en <b>⋯ Más</b>. En la vista Clásica los botones quedan parejos, todos del mismo tamaño.',
        '🏷️ <b>Precio escalonado en Caja Avanzada:</b> si un producto tiene precio por cantidad (ej. 3 o más a $37.80), Caja Avanzada ya lo cobra solo al llegar a esa cantidad, y en la tarjeta del producto se ve la promoción.'
      ]
    },
    {
      version: '1.3.7', fecha: '2026-12-11',
      puntos: [
        '👥 <b>Cambiar de usuario sin cerrar el programa:</b> al picar <b>Salir</b> ahora puedes elegir «Cambiar de usuario» (entra otra persona y el programa sigue abierto) o «Cerrar el programa».'
      ]
    },
    {
      version: '1.3.6', fecha: '2026-12-10',
      puntos: [
        '🏬 <b>Gerente de sucursales:</b> el Jefe general, en <b>Equipo</b>, puede prender «Ver todas las sucursales» a un gerente. Ese gerente se cambia de una sucursal a otra (clic arriba en el nombre de la sucursal) y trabaja en cualquiera, sin tocar licencia, sucursales ni al dueño.'
      ]
    },
    {
      version: '1.3.4', fecha: '2026-12-10',
      puntos: [
        '🏬 <b>Varias sucursales:</b> si tu licencia permite 2 o más, en <b>Admin → Licencia</b> aparece «Activar varias sucursales». Tu usuario pasa a Jefe general para crear sucursales y cambiarte de una a otra.',
        '📥 <b>Importar productos de Excel:</b> ahora calcula solo el <b>% de ganancia</b> de cada producto con su costo y su precio.',
        '📷 <b>Caja Avanzada: escanear con la cámara.</b> Junto al buscador hay un botón 📷: en el celular o la tablet abre la cámara y lee el código de barras o QR del producto (o el folio de un ticket de Mostrador) y lo agrega solo.'
      ]
    },
    {
      version: '1.3.3', fecha: '2026-12-09',
      puntos: [
        '📌 <b>Caja Avanzada: los tickets en espera ya no se pierden.</b> Se quedan guardados en la computadora aunque recargues la pantalla, salgas, cambies de usuario o cierres y abras turno. Quien abra la caja después los encuentra arriba, en las pestañas, y los cobra en <b>su</b> turno.'
      ]
    },
    {
      version: '1.3.2', fecha: '2026-11-24',
      puntos: [
        '🛵 <b>Caja Avanzada ya toma pedidos</b>: arriba eliges <b>Venta · A domicilio · Para recoger</b> (o con la tecla <b>F10</b>). En pedido, el botón Cobrar se pone naranja y dice <b>Tomar pedido</b>: abre la misma ventana de Mostrador.',
        '📦 En Caja Avanzada también está <b>Pedidos por preparar</b>, para los negocios que no usan Mostrador. Al terminar un pedido la caja regresa sola a «Venta».',
        '⌨️ Caja Avanzada: las teclas <b>F5 a F11</b> e <b>INS</b> ya funcionan aunque el cursor esté en la barra de código, y <b>F5 ya no recarga la página</b> (no se pierden las pestañas). <b>Esc</b> cierra las ventanitas de escribir.',
        '📊 <b>Reportes y «ventas de hoy»</b>: cada día va de medianoche a medianoche. Antes las ventas después de las 6 pm salían en el día siguiente.',
        '🛟 <b>¿Olvidaste tu contraseña?</b> El usuario «Jefe general» ya la puede recuperar por correo igual que el dueño (guarda tu correo en <b>Mi contraseña</b>). Y si no tienes correo, Compoint te manda un <b>código de rescate</b> por WhatsApp.'
      ]
    },
    {
      version: '1.3.1', fecha: '2026-11-24',
      puntos: [
        '⚖️ <b>Báscula: Automático o Manual</b> (programa de Windows). En Automático el programa busca sola la báscula en todos los puertos COM; en Manual eliges el puerto de la lista o lo escribes tú (COM3, COM5…).',
        '🔌 La lista de puertos ahora sale directo de Windows: aparecen todos, aunque Chrome no los mostraba.',
        '🏪 <b>Tienda en línea</b>: tus clientes escogen <b>A domicilio</b> o <b>Paso a recoger</b> (sin envío) y pueden cambiar cuando quieran.',
        '🏠 Tus clientes guardan <b>varias direcciones</b>: Casa, Oficina u Otro (ej. «Casa de mi mamá»). El repartidor ve cuál es.'
      ]
    },
    {
      version: '1.3.0', fecha: '2026-11-20',
      puntos: [
        '🌐 Nueva <b>Tienda en línea</b>: tus clientes piden desde su celular con tu enlace o tu código QR, y el pedido llega a <b>Pedidos → Por confirmar</b>.',
        '🎨 Escoge cómo se ve tu tienda: <b>10 estilos</b> (abarrotes, cremería, farmacia, panadería, ferretería…) o <b>tus propios colores</b>.',
        '✅ Escoge qué productos se venden por internet <b>por departamento</b>, con búsqueda y recuadros.',
        '📍 <b>Próximamente</b>: aparece en el mapa de la app <b>Compoint Pedidos</b>. Ve a Tienda en línea y pon dónde está tu tienda.'
      ]
    },
    {
      version: '1.2.1', fecha: '2026-11-05',
      puntos: [
        '🔎 El corte te dice <b>por qué no cuadra</b>: si falta dinero de verdad o solo no se escribió la tarjeta o la transferencia.',
        '⚖️ <b>Báscula</b>: eliges el puerto COM, el peso se escribe solo en Mostrador y también sale en Caja Avanzada.',
        '🔒 <b>Corte de Caja</b> renovado: abre tu turno y ve cómo va el día en un solo lugar.',
        '📚 Nuevo <b>Historial de cortes</b>: por turno, día o mes, y el botón <b>Solo con diferencia</b>.',
        '🧮 Cada corte muestra cuánto <b>debía haber</b>, cuánto <b>se contó</b> y la diferencia.',
        '🧭 Menú más sencillo: una sola opción de cortes.',
        '🎨 Tema nuevo <b>Compoint</b>: íconos de línea, letra más clara y el total grande como display. Escógelo en Configuración → Temas completos.',
        '🧾 <b>Facturación</b>: copia los datos con un clic, sube el PDF y el XML, y avísale a tu cliente por WhatsApp para que la descargue.',
        '🚧 <b>Recargas y pago de servicios: en construcción.</b> Ya puedes ver y practicar la pantalla (con Paquetes); estamos cerrando la conexión con el proveedor para activarlas con saldo real.'
      ]
    },
    {
      version: '1.2.0', fecha: '2026-10-28',
      puntos: [
        '🚧 Nuevo botón <b>Recargas y servicios</b> en Caja (en construcción: por ahora solo para practicar).',
        '💡 Al entrar ves <b>¿Sabías que…?</b> con novedades y trucos.',
        '🔢 Tu <b>versión</b> se ve arriba, en el menú.',
        '⬆️ Aviso de actualización con botón <b>Actualizar ahora</b>.'
      ]
    },
    {
      version: '1.1.5', fecha: '2026-10-28',
      puntos: [
        '📦 Paquetes <b>Básico, Negocio y Pro</b>: el sistema respeta lo que contrataste.',
        '🔒 Revisión completa de <b>seguridad</b> en cobros, caja y accesos.',
        '🔔 El programa avisa cuando hay una <b>actualización</b>.'
      ]
    }
  ];

  const CONSEJOS = [
    'En <b>Reportes</b> usa los botones <b>📕 PDF</b> y <b>📗 Excel</b>: el PDF trae gráficas y el Excel viene ordenado por hojas, con totales.',
    'En <b>Inventario</b>, el botón <b>📊 Historial</b> de cada producto te dice cuánto compraste, cuántas veces se vendió y las mermas, por fechas.',
    'Al registrar una <b>compra</b> con dinero de la caja, elige «Con dinero de la caja» y el corte cuadra solo.',
    'Si en tu negocio todo se cobra en <b>Caja Avanzada</b>, en Configuración → Formas de pago activa «Cobrar solo en Caja Avanzada».',
    'En <b>Tienda en línea</b> imprimes un <b>cartel con tu QR</b> para pegarlo en el mostrador: tus clientes lo escanean y piden desde casa.',
    'En <b>Tienda en línea → ¿Cómo se ve tu tienda?</b> cambias el estilo de tu página y tus clientes lo ven al momento.',
    'En <b>Caja</b>, <b>F4</b> cobra el ticket que tienes abierto y <b>F2</b> abre la cámara para escanear.',
    'En <b>Mostrador</b>, <b>F1</b> te lleva directo al buscador de productos y <b>F4</b> genera el ticket.',
    'En <b>Caja Avanzada</b>: <b>Insert</b> = varios, <b>Supr</b> borra el artículo, <b>F11</b> pone precio de mayoreo.',
    'En <b>Caja Avanzada</b>, <b>F6</b> deja una venta pendiente y <b>F5</b> cambia entre ventas abiertas.',
    'En <b>Caja Avanzada</b>, <b>F7</b> registra una entrada de dinero, <b>F8</b> una salida y <b>F9</b> abre el verificador de precios.',
    'Si se va el <b>internet</b>, sigues vendiendo: todo se sincroniza solo al volver.',
    'En <b>Catálogo → Kits/Combos</b> armas paquetes de varios productos con un solo precio (ej. «Kit desayuno»).',
    'En <b>Reporte Inventario → Importar Excel</b> subes muchos productos de golpe, sin capturarlos uno por uno.',
    'En <b>Clientes/Créditos → Importar Excel</b> subes tu lista de clientes completa.',
    'En <b>Reportes → Exportar</b> bajas tus ventas para abrirlas en Excel.',
    'En <b>Administración → Backups</b> puedes guardar una copia de toda tu información cuando quieras.',
    'En <b>Equipo</b> cada empleado tiene su usuario, y tú decides qué puede hacer cada uno.',
    'Al cerrar el turno, declara lo que hay en caja: el sistema te dice al momento si <b>sobra o falta</b>.',
    'En <b>Historial de cortes → Por día</b> ves el corte de todos los cajeros sumado en uno solo.',
    'Si capturas el <b>costo</b> de tus productos, el corte te muestra cuánto <b>ganaste</b>.',
    'Cada producto puede tener <b>precio de mayoreo</b>; en Caja Avanzada se aplica con <b>F11</b>.',
    'En <b>Clientes/Créditos</b> llevas el fiado: cuánto debe cada cliente y sus abonos.',
    'En <b>Pedidos a domicilio</b> puedes pedir anticipo y mandar el pedido al repartidor por WhatsApp.',
    'La <b>Pantalla de Turnos</b> puede mostrar tus promociones mientras los clientes esperan (Configuración → Anuncios).',
    'Con la <b>báscula</b> conectada, el peso aparece solo al pesar (Configuración → Báscula y etiquetas).',
    'Cambia los <b>colores</b> o pon el <b>modo oscuro</b> en Configuración → Dispositivo y color.',
    '¿Se acabó el papel? En Caja, <b>Reimprimir último</b> vuelve a sacar el ticket.',
    'En Caja, <b>Historial / Devoluciones</b> te deja devolver productos de un ticket ya cobrado.',
    'En <b>Bitácora</b> ves quién hizo cada cambio y a qué hora.',
    'El botón de la flechita en el menú lo deja <b>compacto</b>, solo con iconos, para tener más espacio.',
    'Con el celular también puedes escanear: toca 📷 y apunta al código de barras.',
    '🚧 Muy pronto: <b>recargas y pago de luz, agua y teléfono</b> desde tu caja. Estamos terminando la conexión con el proveedor; mientras, puedes practicar en Caja → Recargas.',
    'Tu comisión por cobrar recibos la cambias en <b>Configuración → Recargas y servicios</b>.',
    'En <b>Kiosco de Fichas</b> el cliente toma su turno solo, y la Pantalla de Turnos lo llama.',
    'Cambia tu contraseña cuando quieras en <b>Administración → Cambiar contraseña</b>.'
  ];

  const leer = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };
  const esEscritorio = !!(window.compointDesktop && window.compointDesktop.esEscritorio);
  const comparar = (a, b) => {
    const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); }
    return 0;
  };

  // Versión que se le muestra a la persona: la del programa de Windows (lo que se actualiza) o la del sistema.
  let versionServidor = null;
  async function version() {
    if (esEscritorio && window.compointDesktop.version) return window.compointDesktop.version;
    if (versionServidor) return versionServidor;
    try {
      const base = typeof API_URL !== 'undefined' ? API_URL : '/api';
      const r = await fetch(base + '/auth/info-login', { signal: AbortSignal.timeout(8000) });
      versionServidor = (await r.json()).version || null;
    } catch (e) { /* sin conexión */ }
    return versionServidor;
  }

  // Consejos en orden revuelto que no se repite hasta pasar por todos (se recuerda entre una vez y otra).
  function siguienteConsejo() {
    let cola = [];
    try { cola = JSON.parse(leer('consejos_cola') || '[]'); } catch (e) { cola = []; }
    cola = cola.filter((i) => Number.isInteger(i) && i >= 0 && i < CONSEJOS.length);
    if (!cola.length) {
      cola = CONSEJOS.map((_, i) => i);
      for (let i = cola.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cola[i], cola[j]] = [cola[j], cola[i]]; }
    }
    const i = cola.shift();
    guardar('consejos_cola', JSON.stringify(cola));
    return CONSEJOS[i];
  }

  // Novedades que esta persona no ha visto (de la versión actual hacia atrás, hasta la última que vio).
  function novedadesDe(v) { return NOVEDADES.find((n) => n.version === v) || null; }

  // ---------- Actualización (solo programa de Windows) ----------
  let estadoAct = null;
  const oyentes = [];
  function alCambiarActualizacion(fn) { oyentes.push(fn); if (estadoAct) fn(estadoAct); }
  function avisar(e) { estadoAct = e; oyentes.forEach((f) => { try { f(e); } catch (err) { /* pantalla */ } }); }
  if (esEscritorio && window.compointDesktop.actualizacion) {
    window.compointDesktop.actualizacion().then((e) => { if (e) avisar(e); }).catch(() => {});
    if (window.compointDesktop.alCambiarActualizacion) window.compointDesktop.alCambiarActualizacion(avisar);
  }
  const hayActualizacion = (e) => !!(e && e.nueva && e.descargada && comparar(e.nueva, e.actual) > 0);
  async function instalar() {
    if (!esEscritorio || !window.compointDesktop.instalarActualizacion) return;
    const msg = 'Se va a cerrar el programa unos segundos para instalar la versión nueva y se vuelve a abrir solo. ¿Continuar?';
    const ok = typeof confirmarAccion === 'function' ? await confirmarAccion(msg) : window.confirm(msg);
    if (ok) window.compointDesktop.instalarActualizacion();
  }
  // Texto simple de las notas (vienen como líneas) → lista HTML segura.
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function notasHTML(e) {
    const lineas = String((e && e.notas) || '').split('\n').filter(Boolean).slice(0, 4);
    return lineas.length ? '<ul>' + lineas.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '';
  }

  // ---------- Menú: versión arriba, botón de actualizar y «Lo nuevo» una vez por versión ----------
  function estilosMenu() {
    if (document.getElementById('novEstilos')) return;
    const s = document.createElement('style'); s.id = 'novEstilos';
    s.textContent = `
      .sidebar-version { display:block; font-size:11px; font-weight:600; color:var(--sidebar-texto-tenue,#9AA0AA); line-height:1.1; margin-top:1px; }
      .sidebar-marca .sb-txt { display:flex; flex-direction:column; }
      body.sidebar-compacto .sidebar-version { display:none; }
      .sb-actualizar { margin:8px 12px 0; padding:8px 10px; border:0; border-radius:9px; background:#E8F5E1; color:#2E6B1E; font-weight:700; font-size:13px; cursor:pointer; text-align:left; display:none; }
      .sb-actualizar.visible { display:block; }
      [data-tema="oscuro"] .sb-actualizar { background:rgba(95,174,70,.18); color:#B6F19E; }
      body.sidebar-compacto .sb-actualizar { margin:8px 8px 0; padding:8px 4px; text-align:center; font-size:0; }
      body.sidebar-compacto .sb-actualizar::before { content:'⬆️'; font-size:16px; }
      .nov-tarjeta { position:fixed; right:16px; bottom:16px; z-index:950; width:min(360px, calc(100vw - 32px)); background:var(--surface,#fff); color:var(--text,#1F2023);
        border:1px solid var(--border,#E4E6E9); border-radius:14px; box-shadow:0 12px 40px rgba(0,0,0,.18); padding:16px; animation:novEntra .35s ease; }
      .nov-tarjeta h4 { margin:0 0 8px; font-size:16px; }
      .nov-tarjeta ul { margin:0 0 12px; padding-left:18px; font-size:14px; line-height:1.45; }
      .nov-tarjeta li { margin-bottom:4px; }
      .nov-tarjeta .nov-pie { display:flex; justify-content:flex-end; }
      @media (max-width: 600px) {
        .nov-tarjeta { left: 10px; right: 10px; bottom: 10px; width: auto; max-height: 46vh; overflow: auto; padding: 12px 14px; border-radius: 12px; }
        .nov-tarjeta h4 { font-size: 15px; margin-bottom: 6px; }
        .nov-tarjeta ul { font-size: 13px; line-height: 1.35; margin-bottom: 8px; }
        .nov-tarjeta .nov-pie { position: sticky; bottom: 0; background: var(--surface,#fff); padding-top: 6px; }
      }
      @keyframes novEntra { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:none; } }
      @media (prefers-reduced-motion: reduce) { .nov-tarjeta { animation:none; } }`;
    document.head.appendChild(s);
  }

  async function mejorarMenu() {
    const marca = document.querySelector('#sidebarPrincipal .sidebar-marca');
    if (!marca) return;
    estilosMenu();
    const v = await version();
    const texto = marca.querySelector('.sidebar-texto');
    if (v && texto && !document.getElementById('sbVersion')) {
      const caja = document.createElement('span'); caja.className = 'sb-txt';
      texto.replaceWith(caja); caja.appendChild(texto);
      const sv = document.createElement('small'); sv.className = 'sidebar-version'; sv.id = 'sbVersion'; sv.textContent = 'Versión ' + v;
      caja.appendChild(sv);
      marca.title = 'Compoint Punto · versión ' + v;
    }
    // Botón «Actualizar» (solo cuando el programa ya bajó una versión nueva).
    const enc = document.querySelector('#sidebarPrincipal .sidebar-encabezado');
    if (enc && esEscritorio && !document.getElementById('sbActualizar')) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sb-actualizar'; b.id = 'sbActualizar';
      b.onclick = instalar; enc.insertAdjacentElement('afterend', b);
      alCambiarActualizacion((e) => {
        const si = hayActualizacion(e);
        b.classList.toggle('visible', si);
        if (si) { b.textContent = '⬆️ Actualizar a la ' + e.nueva; b.title = (e.notas || '').split('\n').join(' · '); }
      });
    }
    tarjetaNovedades(v);
  }

  // Una sola vez por versión: «Lo nuevo en la versión X».
  function tarjetaNovedades(v) {
    if (!v || document.querySelector('.nov-tarjeta')) return;
    const n = novedadesDe(v);
    if (!n || leer('novedades_vistas') === v) return;
    const t = document.createElement('div'); t.className = 'nov-tarjeta'; t.setAttribute('role', 'status');
    t.innerHTML = `<h4>🎉 Lo nuevo en la versión ${esc(v)}</h4><ul>${n.puntos.map((p) => '<li>' + p + '</li>').join('')}</ul>
      <div class="nov-pie"><button type="button" class="btn btn-primary">Entendido</button></div>`;
    t.querySelector('button').onclick = () => { guardar('novedades_vistas', v); t.remove(); };
    document.body.appendChild(t);
  }

  window.CompointNovedades = { NOVEDADES, CONSEJOS, version, siguienteConsejo, novedadesDe, alCambiarActualizacion, hayActualizacion, instalar, notasHTML, mejorarMenu, comparar };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mejorarMenu);
  else mejorarMenu();
})();

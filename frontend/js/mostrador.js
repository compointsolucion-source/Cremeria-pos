requiereLogin();

// Imagen de respaldo (sin internet o liga rota): un cuadro gris con una caja, sin archivos externos.
const IMAGEN_RESPALDO = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="#eceff1"/><path d="M60 28l32 16v32L60 92 28 76V44z" fill="none" stroke="#90a4ae" stroke-width="5" stroke-linejoin="round"/><path d="M28 44l32 16 32-16M60 60v32" fill="none" stroke="#90a4ae" stroke-width="5" stroke-linejoin="round"/></svg>');

let productos = [];
let kits = [];
let categorias = [];
let categoriaActiva = null; // null=todos, 'kits'=kits, número=categoría
let carrito = [];
let productoSeleccionado = null;
// Modal de granel: qué campo se está capturando ('cantidad' o 'importe'), lo tecleado en él, y si la
// siguiente tecla debe reemplazarlo (después de un botón rápido, de la báscula o de cambiar de campo).
let granelCampo = 'cantidad';
let granelTexto = '';
let granelFresco = false;
let cantidadUnidad = 1;
let unidadFresca = false; // piezas: si el siguiente número tecleado reemplaza a la cantidad (igual que "granelFresco")
let ultimaTeclaModal = 0;
let scannerActivo = false;
let html5QrCode;

async function cargarDatos() {
  try {
    productos = await apiFetch('/productos');
    kits = await apiFetch('/kits');
    categorias = await apiFetch('/productos/categorias');
    guardarCatalogoLocal(productos, kits, categorias); // respaldo para cuando no haya internet
    renderCategorias();
    renderProductos();
  } catch (err) {
    if (esErrorDeConexion(err)) {
      const local = await obtenerCatalogoLocal();
      if (local.productos.length > 0) {
        productos = local.productos;
        kits = local.kits;
        categorias = local.categorias;
        renderCategorias();
        renderProductos();
        window.__catalogoLocalEnUso = true; // al despertar la nube se vuelve a cargar el catálogo al día
        const fecha = local.fecha_guardado ? new Date(local.fecha_guardado).toLocaleString() : 'fecha desconocida';
        mostrarToast(`Sin conexión — usando el catálogo guardado del ${fecha}`, 'error');
        return;
      }
    }
    mostrarToast('Error al cargar productos: ' + err.message, 'error');
  }
}

// Catálogo al día sin cerrar el Mostrador: si en Productos cambian un precio o una promoción,
// se toma solo al volver a esta ventana (máximo cada 20 s) y cada 2 minutos. Sin avisos.
let ultimoRefrescoCatalogo = Date.now();
async function refrescarCatalogoMostrador() {
  if (window.__catalogoLocalEnUso || document.hidden) return;
  if (Date.now() - ultimoRefrescoCatalogo < 20000) return;
  ultimoRefrescoCatalogo = Date.now();
  try {
    const [prods, ks] = await Promise.all([apiFetch('/productos'), apiFetch('/kits')]);
    productos = prods; kits = ks;
    guardarCatalogoLocal(productos, kits, categorias);
    renderProductos();
  } catch (e) { /* sin conexión: se queda el catálogo que ya tenía */ }
}
window.addEventListener('focus', refrescarCatalogoMostrador);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refrescarCatalogoMostrador(); });
setInterval(() => { ultimoRefrescoCatalogo = 0; refrescarCatalogoMostrador(); }, 120000);

function renderCategorias() {
  const cont = document.getElementById('categorias');
  cont.innerHTML = '';
  const todas = document.createElement('div');
  todas.className = 'categoria-tab' + (categoriaActiva === null ? ' activa' : '');
  todas.textContent = 'Todos';
  todas.onclick = () => { categoriaActiva = null; renderCategorias(); renderProductos(); };
  cont.appendChild(todas);

  categorias.forEach(cat => {
    const tab = document.createElement('div');
    tab.className = 'categoria-tab' + (categoriaActiva === cat.id ? ' activa' : '');
    tab.textContent = cat.nombre;
    tab.onclick = () => { categoriaActiva = cat.id; renderCategorias(); renderProductos(); };
    cont.appendChild(tab);
  });

  if (kits.length > 0) {
    const tabKits = document.createElement('div');
    tabKits.className = 'categoria-tab kits' + (categoriaActiva === 'kits' ? ' activa' : '');
    tabKits.textContent = '📦 Kits/Combos';
    tabKits.onclick = () => { categoriaActiva = 'kits'; renderCategorias(); renderProductos(); };
    cont.appendChild(tabKits);
  }
}

function renderProductos() {
  const grid = document.getElementById('gridProductos');
  grid.innerHTML = '';

  const textoBusqueda = document.getElementById('buscadorProductos').value.trim().toLowerCase();

  // Si hay texto en el buscador, ignora las categorías y busca en todo
  // (incluyendo kits), por nombre.
  if (textoBusqueda) {
    const productosFiltrados = productos.filter(p =>
      p.nombre.toLowerCase().includes(textoBusqueda) ||
      (p.codigo_barras && p.codigo_barras.toLowerCase().includes(textoBusqueda))
    );
    const kitsFiltrados = kits.filter(k => k.nombre.toLowerCase().includes(textoBusqueda));

    kitsFiltrados.forEach(k => {
      const card = document.createElement('div');
      card.className = 'producto-card';
      card.innerHTML = `
        <span class="badge-tipo badge-kit">KIT</span>
        <img src="${escHtml(k.imagen_url || IMAGEN_RESPALDO)}" alt="${escHtml(k.nombre)}" loading="lazy" decoding="async">
        <div class="nombre">${escHtml(k.nombre)}</div>
        <div class="precio">$${parseFloat(k.precio_kit).toFixed(2)}</div>
      `;
      card.onclick = () => agregarKit(k);
      grid.appendChild(card);
    });

    productosFiltrados.forEach(p => {
      const card = document.createElement('div');
      card.className = 'producto-card';
      const badge = p.tipo_venta === 'unidad' ? '<span class="badge-tipo badge-unidad">PZA</span>' : '<span class="badge-tipo badge-peso">KG</span>';
      const precioLabel = p.tipo_venta === 'unidad' ? `$${parseFloat(p.precio).toFixed(2)}/pza` : `$${parseFloat(p.precio).toFixed(2)}/kg`;
      card.innerHTML = `${badge}<img src="${escHtml(p.imagen_url || IMAGEN_RESPALDO)}" alt="${escHtml(p.nombre)}" loading="lazy" decoding="async"><div class="nombre">${escHtml(p.nombre)}</div><div class="precio">${precioLabel}</div>`;
      card.onclick = () => seleccionarProducto(p);
      grid.appendChild(card);
    });

    if (productosFiltrados.length === 0 && kitsFiltrados.length === 0) {
      grid.innerHTML = '<p style="color:#888; padding:20px;">Sin resultados para esa búsqueda</p>';
    }
    return;
  }

  if (categoriaActiva === 'kits') {
    kits.forEach(k => {
      const card = document.createElement('div');
      card.className = 'producto-card';
      card.innerHTML = `
        <span class="badge-tipo badge-kit">KIT</span>
        <img src="${escHtml(k.imagen_url || IMAGEN_RESPALDO)}" alt="${escHtml(k.nombre)}" loading="lazy" decoding="async">
        <div class="nombre">${escHtml(k.nombre)}</div>
        <div class="precio">$${parseFloat(k.precio_kit).toFixed(2)}</div>
      `;
      card.onclick = () => agregarKit(k);
      grid.appendChild(card);
    });
    return;
  }

  const lista = categoriaActiva ? productos.filter(p => p.categoria_id === categoriaActiva) : productos;

  // Dentro de un departamento específico, los primeros 15 favoritos van
  // arriba de todo (uso rápido), separados visualmente del resto del
  // catálogo de ese departamento. En "Todos" no aplica este límite —
  // ahí ya se ve el catálogo completo por búsqueda/categoría.
  const LIMITE_FAVORITOS_RAPIDOS = 15;
  let favoritosRapidos = [];
  let restoDeLista = lista;

  if (categoriaActiva) {
    favoritosRapidos = lista.filter(p => p.favorito).slice(0, LIMITE_FAVORITOS_RAPIDOS);
    const idsFavoritosMostrados = new Set(favoritosRapidos.map(p => p.id));
    restoDeLista = lista.filter(p => !idsFavoritosMostrados.has(p.id));
  }

  function tarjetaProducto(p) {
    const card = document.createElement('div');
    card.className = 'producto-card';
    const badge = p.tipo_venta === 'unidad'
      ? '<span class="badge-tipo badge-unidad">PZA</span>'
      : '<span class="badge-tipo badge-peso">KG</span>';
    const precioLabel = p.tipo_venta === 'unidad' ? `$${parseFloat(p.precio).toFixed(2)}/pza` : `$${parseFloat(p.precio).toFixed(2)}/kg`;
    const tienePromo = p.promociones && p.promociones.length > 0;
    const avisoPromo = tienePromo ? `<div style="font-size:10px; color:#F9A825; font-weight:700;">🏷️ ${escHtml(p.promociones[0].cantidad_minima)}+ = $${parseFloat(p.promociones[0].precio_promocional).toFixed(2)}</div>` : '';
    card.innerHTML = `
      ${badge}
      <img src="${escHtml(p.imagen_url || IMAGEN_RESPALDO)}" alt="${escHtml(p.nombre)}" loading="lazy" decoding="async">
      <div class="nombre">${escHtml(p.nombre)}</div>
      <div class="precio">${precioLabel}</div>
      ${avisoPromo}
    `;
    card.onclick = () => seleccionarProducto(p);
    return card;
  }

  if (favoritosRapidos.length > 0) {
    const tituloFavoritos = document.createElement('div');
    tituloFavoritos.className = 'titulo-seccion-grid';
    tituloFavoritos.style.cssText = 'grid-column:1/-1; font-weight:700; font-size:13px; color:#666; margin:4px 0;';
    tituloFavoritos.textContent = `⭐ Favoritos rápidos (${favoritosRapidos.length})`;
    grid.appendChild(tituloFavoritos);

    favoritosRapidos.forEach(p => grid.appendChild(tarjetaProducto(p)));

    const tituloResto = document.createElement('div');
    tituloResto.className = 'titulo-seccion-grid';
    tituloResto.style.cssText = 'grid-column:1/-1; font-weight:700; font-size:13px; color:#666; margin:14px 0 4px;';
    tituloResto.textContent = 'Todos los productos';
    grid.appendChild(tituloResto);
  }

  restoDeLista.forEach(p => grid.appendChild(tarjetaProducto(p)));
}

function seleccionarProducto(producto) {
  if (producto.tipo_venta === 'unidad') abrirModalUnidad(producto);
  else abrirModalPeso(producto);
}

// ---------- Modal de PESO (a granel) ----------
// Calcula el precio real a cobrar según las promociones por cantidad del
// producto (si tiene): usa el escalón más alto que la cantidad alcance a
// cubrir. Si no tiene promociones o no alcanza ningún escalón, es el precio normal.
function precioEfectivo(producto, cantidad) {
  if (!producto.promociones || producto.promociones.length === 0) return parseFloat(producto.precio);
  let mejorPrecio = parseFloat(producto.precio);
  producto.promociones.forEach(promo => {
    if (cantidad >= parseFloat(promo.cantidad_minima)) mejorPrecio = parseFloat(promo.precio_promocional);
  });
  return mejorPrecio;
}

// Suscripción activa a la báscula mientras el modal de peso está abierto —
// se cancela al cerrar el modal (con cerrarModal('modalPeso') o al
// confirmar) para no seguir actualizando un panel que ya no se ve.
let cancelarSuscripcionPesoModal = null;
let granelTecleoAMano = false; // true en cuanto se teclea o se usa un botón rápido: la báscula ya no escribe

function abrirModalPeso(producto) {
  productoSeleccionado = producto;
  // Siempre abre capturando la CANTIDAD (como siempre); un botón "$100" o tocar "Importe" cambia al importe.
  granelCampo = 'cantidad';
  granelTexto = '';
  granelFresco = false;
  document.getElementById('modalProductoNombre').textContent = producto.nombre;
  actualizarDisplayPeso();
  document.getElementById('modalPeso').classList.add('abierto');

  // Muestra el panel de "peso en vivo" solo si hay báscula conectada en
  // este dispositivo y el usuario no desactivó su uso en Configuración —
  // si no hay báscula, el teclado numérico sigue funcionando igual que
  // siempre, sin ningún cambio visible.
  const panelBascula = document.getElementById('basculaEnVivo');
  const usarBascula = localStorage.getItem('bascula_usar_en_mostrador') !== '0';
  if (panelBascula && usarBascula && typeof basculaConectada === 'function' && basculaConectada()) {
    panelBascula.style.display = 'block';
    const valorTexto = document.getElementById('basculaPesoLive');
    const ultimo = ultimoPesoBascula();
    if (ultimo !== null) valorTexto.textContent = ultimo.toFixed(3);
    const quitarVista = suscribirsePeso((peso) => {
      valorTexto.textContent = peso.toFixed(3);
    });
    // El peso se escribe solo en Cantidad mientras no se teclee nada a mano.
    granelTecleoAMano = false;
    const quitarLlenado = llenarConBascula((peso) => {
      if (granelCampo !== 'cantidad') return;
      granelTexto = peso.toFixed(3); granelFresco = true; actualizarDisplayPeso();
    }, () => granelTecleoAMano || granelCampo !== 'cantidad');
    cancelarSuscripcionPesoModal = () => { quitarVista(); quitarLlenado(); };
  } else if (panelBascula) {
    panelBascula.style.display = 'none';
  }
}

// Toma la última lectura de la báscula y la coloca como si se hubiera
// tecleado a mano — el usuario todavía puede corregirla con el teclado
// antes de confirmar.
function usarPesoBascula() {
  const peso = ultimoPesoBascula();
  if (peso === null || peso === undefined) {
    mostrarToast('Aún no hay una lectura de la báscula', 'error');
    return;
  }
  granelCampo = 'cantidad';
  granelTexto = peso.toFixed(3);
  granelFresco = true;
  actualizarDisplayPeso();
}

// Cuenta del modal con lo que se lleva tecleado: null si todavía no hay nada, { error } si no se puede.
function granelCalcular() {
  const valor = parseFloat(granelTexto || '0');
  if (!productoSeleccionado || !(valor > 0)) return null;
  return granelCampo === 'importe'
    ? GRANEL.porImporte(productoSeleccionado, valor)
    : GRANEL.porCantidad(productoSeleccionado, valor);
}

// Pasa a capturar el otro campo; arranca con el valor que ya se había calculado (se puede corregir).
function granelActivar(campo) {
  if (campo === granelCampo) return;
  const calc = granelCalcular();
  granelCampo = campo;
  granelTexto = (calc && !calc.error) ? String(campo === 'importe' ? calc.importe : calc.cantidad) : '';
  granelFresco = true;
  actualizarDisplayPeso();
}

// Botones rápidos: "$100" o "½ kg".
function granelRapido(campo, valor) {
  granelTecleoAMano = true;
  granelCampo = campo;
  granelTexto = String(valor);
  granelFresco = true;
  actualizarDisplayPeso();
}

function teclear(valor) {
  granelTecleoAMano = true;
  if (granelFresco) { granelTexto = ''; granelFresco = false; }
  if (valor === '.') {
    if (granelTexto.includes('.')) return;
    if (!granelTexto) granelTexto = '0';
  } else if (granelTexto === '0') {
    granelTexto = '';
  }
  const maxDecimales = granelCampo === 'importe' ? 2 : 3;
  const [entero, decimales] = (granelTexto + valor).split('.');
  if (entero.length > 6 || (decimales !== undefined && decimales.length > maxDecimales)) return;
  granelTexto += valor;
  actualizarDisplayPeso();
}

function borrarUltimo() {
  granelTecleoAMano = true;
  if (granelFresco) { granelTexto = ''; granelFresco = false; }
  else granelTexto = granelTexto.slice(0, -1);
  actualizarDisplayPeso();
}

function actualizarDisplayPeso() {
  const calc = granelCalcular();
  const ok = !!(calc && !calc.error);
  const campoCantidad = document.getElementById('granelCampoCantidad');
  const campoImporte = document.getElementById('granelCampoImporte');
  const porImporte = granelCampo === 'importe';

  document.getElementById('displayPeso').textContent = porImporte ? (ok ? calc.cantidad.toFixed(3) : '0.000') : (granelTexto || '0');
  document.getElementById('displayImporte').textContent = porImporte ? (granelTexto || '0') : (ok ? calc.importe.toFixed(2) : '0.00');
  campoCantidad.classList.toggle('activo', !porImporte);
  campoImporte.classList.toggle('activo', porImporte);
  document.getElementById('granelSubCantidad').textContent = porImporte ? 'se calcula sola' : 'lo que estás capturando';
  document.getElementById('granelSubImporte').textContent = porImporte ? 'el cliente pidió este importe' : 'se calcula solo';

  const precioBase = parseFloat(productoSeleccionado.precio) || 0;
  const precioMostrado = ok ? calc.precio_unitario : precioBase;
  document.getElementById('granelPrecio').textContent = `Precio unitario = $${precioMostrado.toFixed(2)} / kg`;

  const avisoPromo = document.getElementById('granelAvisoPromo');
  const avisoExacto = document.getElementById('granelAvisoExacto');
  const avisoError = document.getElementById('granelAvisoError');
  [avisoPromo, avisoExacto, avisoError].forEach(a => { a.className = 'granel-aviso'; a.textContent = ''; });
  if (calc && calc.error) {
    avisoError.className = 'granel-aviso error';
    avisoError.textContent = calc.error === 'sin_precio'
      ? 'Este producto no tiene precio. Captura la cantidad.'
      : 'Ese importe es menor a un gramo: sube el importe.';
  } else if (ok) {
    if (calc.promo) {
      avisoPromo.className = 'granel-aviso promo';
      avisoPromo.textContent = `🏷️ Precio por volumen aplicado: $${calc.precio_unitario.toFixed(2)} / kg`;
    }
    const porPrecio = GRANEL.r2(calc.cantidad * calc.precio_unitario);
    if (calc.por_importe && Math.abs(porPrecio - calc.importe) >= 0.005) {
      avisoExacto.className = 'granel-aviso exacto';
      avisoExacto.textContent = `✔ Importe exacto: el ticket cobra $${calc.importe.toFixed(2)} aunque ${calc.cantidad.toFixed(3)} kg × $${calc.precio_unitario.toFixed(2)} sea $${porPrecio.toFixed(2)}.`;
    }
  }

  const actual = parseFloat(granelTexto || '0');
  document.querySelectorAll('#modalPeso .granel-chip').forEach(chip => {
    chip.classList.toggle('on', chip.dataset.campo === granelCampo && actual > 0 && actual === parseFloat(chip.dataset.valor));
  });
}

function confirmarPeso() {
  const calc = granelCalcular();
  if (!calc) { mostrarToast('Ingresa un peso o un importe válido', 'error'); return; }
  if (calc.error) {
    mostrarToast(calc.error === 'sin_precio' ? 'Este producto no tiene precio: captura la cantidad' : 'El importe es muy pequeño', 'error');
    return;
  }

  const peso = calc.cantidad;
  const precioUnitario = calc.precio_unitario;
  carrito.push(GRANEL.renglon(productoSeleccionado, calc));

  renderCarrito();
  cerrarModal('modalPeso');

  // Etiqueta final de bolsa: solo si el negocio eligió que Compoint la
  // genere ("sistema") — si eligieron "auto" (la propia báscula imprime su
  // etiqueta, o no usan etiqueta), no se hace nada aquí. No bloquea la
  // venta si falla (ej. impresora de etiquetas sin conectar): se avisa con
  // un toast, pero el producto ya quedó agregado al carrito.
  if (configuracionNegocio && configuracionNegocio.etiqueta_modo === 'sistema' && typeof imprimirEtiquetaPeso === 'function') {
    imprimirEtiquetaPeso({
      nombreProducto: productoSeleccionado.nombre,
      peso,
      precioUnitario,
      subtotal: calc.importe,
      codigo: productoSeleccionado.codigo_barras || productoSeleccionado.id,
      ancho_etiqueta: configuracionNegocio.ancho_etiqueta || '50mm'
    }).catch(err => mostrarToast('No se pudo imprimir la etiqueta: ' + err.message, 'error'));
  }
}

// ---------- Modal de UNIDAD (piezas) ----------
function abrirModalUnidad(producto) {
  productoSeleccionado = producto;
  cantidadUnidad = 1;
  unidadFresca = true;
  document.getElementById('modalUnidadNombre').textContent = producto.nombre;
  actualizarDisplayUnidad();
  document.getElementById('modalUnidad').classList.add('abierto');
}

function cambiarCantidadUnidad(delta) {
  cantidadUnidad = Math.max(1, cantidadUnidad + delta);
  unidadFresca = true; // el siguiente número que se teclee reemplaza a este
  actualizarDisplayUnidad();
}

function actualizarDisplayUnidad() {
  document.getElementById('cantidadUnidadNum').textContent = cantidadUnidad;
  const precioAplicado = precioEfectivo(productoSeleccionado, cantidadUnidad);
  const subtotal = cantidadUnidad * precioAplicado;
  const textoPromo = precioAplicado < parseFloat(productoSeleccionado.precio) ? ' 🏷️ Precio promocional aplicado' : '';
  document.getElementById('subtotalUnidadPreview').textContent = `Subtotal: $${subtotal.toFixed(2)}${textoPromo}`;
}

function confirmarUnidad() {
  carrito.push({
    tipo: 'producto',
    producto_id: productoSeleccionado.id,
    nombre_producto: productoSeleccionado.nombre,
    cantidad: cantidadUnidad,
    precio_unitario: precioEfectivo(productoSeleccionado, cantidadUnidad)
  });

  renderCarrito();
  cerrarModal('modalUnidad');
}

// ---------- Kits ----------
function agregarKit(kit) {
  carrito.push({
    tipo: 'kit',
    kit_id: kit.id,
    nombre_producto: '📦 ' + kit.nombre,
    cantidad: 1,
    precio_unitario: parseFloat(kit.precio_kit)
  });
  renderCarrito();
}

function cerrarModal(id) {
  document.getElementById(id).classList.remove('abierto');
  if (id === 'modalPeso' && cancelarSuscripcionPesoModal) {
    cancelarSuscripcionPesoModal();
    cancelarSuscripcionPesoModal = null;
  }
}

// ---------- Escáner de código de barras ----------
function toggleScannerProducto() {
  const contenedor = document.getElementById('scannerProducto');
  const boton = document.getElementById('btnActivarCamaraMostrador');

  if (scannerActivo) {
    html5QrCode.stop().catch(() => {});
    scannerActivo = false;
    contenedor.style.display = 'none';
    boton.textContent = '📷';
    return;
  }

  contenedor.style.display = 'block';
  html5QrCode = new Html5Qrcode("scannerProducto");
  html5QrCode.start(
    { facingMode: "environment" },
    { fps: 10, qrbox: { width: 280, height: 160 } },
    async (codigo) => {
      html5QrCode.stop().catch(() => {});
      scannerActivo = false;
      contenedor.style.display = 'none';
      boton.textContent = '📷';
      await buscarPorCodigo(codigo);
    }
  ).then(() => {
    scannerActivo = true;
    boton.textContent = '✖';
  }).catch((err) => {
    contenedor.style.display = 'none';
    mostrarToast(mensajeErrorCamara(err), 'error');
  });
}

async function buscarPorCodigo(codigo) {
  // Antes que nada, revisa si es una etiqueta que la báscula ya imprimió por
  // su cuenta (PLU + peso/precio embebido) — si lo es, el producto ya viene
  // pesado y se agrega directo al carrito, sin abrir el teclado de peso.
  const tipoDatoBascula = (configuracionNegocio && configuracionNegocio.bascula_tipo_dato) || 'peso';
  const decodificado = decodificarCodigoBascula(codigo, tipoDatoBascula);
  if (decodificado) {
    await agregarProductoPesadoPorEtiqueta(decodificado);
    return;
  }

  try {
    const producto = await apiFetch(`/productos/codigo/${encodeURIComponent(codigo)}`);
    seleccionarProducto(producto);
  } catch (err) {
    try {
      const kit = await apiFetch(`/kits/codigo/${encodeURIComponent(codigo)}`);
      agregarKit(kit);
    } catch (err2) {
      mostrarToast('No se encontró ningún producto o kit con ese código: ' + codigo, 'error');
    }
  }
}

// Agrega directo al carrito un producto ya pesado en la báscula (viene de
// una etiqueta con PLU + peso/precio embebido, escaneada en vez de pesarlo
// de nuevo en pantalla). Si el PLU no corresponde a ningún producto, avisa
// con el PLU exacto para poder revisar el catálogo.
async function agregarProductoPesadoPorEtiqueta({ plu, valor, tipoDato }) {
  let producto;
  try {
    producto = await apiFetch(`/productos/codigo/${plu}`);
  } catch (err) {
    mostrarToast(`La etiqueta trae el código de producto "${plu}", pero ningún producto tiene ese código de barras registrado.`, 'error');
    return;
  }

  // La etiqueta de la báscula trae el PRECIO ya calculado: se cobra ese importe exacto
  // (sin promociones por volumen, igual que antes) o, si trae el peso, se calcula el importe.
  let calculo;
  if (tipoDato === 'precio') {
    calculo = GRANEL.porImporte(producto, valor, { promos: false });
    if (!calculo || calculo.error) {
      mostrarToast(`La etiqueta de "${producto.nombre}" no se pudo leer: revisa el precio del producto.`, 'error');
      return;
    }
  } else {
    calculo = GRANEL.porCantidad(producto, valor);
    if (!calculo) {
      mostrarToast('La etiqueta de la báscula trae un peso de cero.', 'error');
      return;
    }
  }
  const peso = calculo.cantidad;

  carrito.push(GRANEL.renglon(producto, calculo));
  renderCarrito();
  mostrarToast(`${producto.nombre}: ${peso.toFixed(3)} kg agregado desde la etiqueta de báscula`, 'exito');
}

// ---------- Carrito ----------
function renderCarrito() {
  const cont = document.getElementById('carritoItems');
  cont.innerHTML = '';
  let total = 0;

  carrito.forEach((item, idx) => {
    const subtotal = GRANEL.subtotal(item);
    total = GRANEL.r2(total + subtotal);
    const detalle = GRANEL.detalle(item, '×');
    const div = document.createElement('div');
    div.className = 'carrito-item';
    div.innerHTML = `
      <span>${escHtml(item.nombre_producto)}<br><small>${escHtml(detalle)}</small></span>
      <span>$${subtotal.toFixed(2)} <button onclick="quitarItem(${idx})">✕</button></span>
    `;
    cont.appendChild(div);
  });

  document.getElementById('totalTicket').textContent = total.toFixed(2);
  const totalPeek = document.getElementById('totalTicketPeek');
  if (totalPeek) totalPeek.textContent = total.toFixed(2);

  // Badge de la pestaña "Ticket" en móvil, para ver de un vistazo cuántos
  // artículos lleva sin tener que cambiar de pestaña.
  const badge = document.getElementById('badgeTicketMovil');
  if (badge) {
    badge.textContent = carrito.length;
    badge.style.display = carrito.length > 0 ? 'inline-block' : 'none';
  }
}

// ---------- Acomodo de Mostrador (Pestañas / Deslizable / Dividido) ----------
// Se aplica solo por debajo de 1024px (celulares y tablets) — en escritorio
// el layout de siempre (lado a lado) nunca cambia, sin importar esta
// preferencia. La elección es por dispositivo (localStorage), con "auto"
// como opción que detecta el tamaño de pantalla y elige un modo razonable.
function detectarTipoDispositivoMostrador() {
  const ancho = window.innerWidth;
  if (ancho < 600) return 'celular';
  if (ancho < 1024) return 'tablet';
  return 'pc';
}

function resolverModoLayoutMostrador() {
  const preferencia = localStorage.getItem('layout_mostrador_preferencia') || 'auto';
  if (preferencia !== 'auto') return preferencia;

  const tipo = detectarTipoDispositivoMostrador();
  if (tipo === 'celular') return 'pestanas';
  if (tipo === 'tablet') return 'dividido';
  return 'dividido'; // no debería aplicarse en pc (media query >1024px lo ignora), valor de respaldo
}

function aplicarLayoutMostrador() {
  const layout = document.querySelector('.layout');
  const barraTabs = document.getElementById('pestanasMovilMostrador');
  if (!layout) return;

  layout.classList.remove('layout-modo-pestanas', 'layout-modo-deslizable', 'layout-modo-dividido', 'ver-ticket-movil', 'expandido-cajon');

  const modo = resolverModoLayoutMostrador();
  layout.classList.add('layout-modo-' + modo);

  // La barra de pestañas de arriba solo tiene sentido en el modo Pestañas —
  // en Deslizable y Dividido se controla todo con el propio panel.
  if (barraTabs) barraTabs.style.display = (modo === 'pestanas' && window.innerWidth <= 1024) ? 'flex' : 'none';

  const carrito = document.getElementById('panelCarritoMostrador');
  if (carrito) carrito.classList.remove('expandido');
}

// Vuelve a evaluar el acomodo si la pantalla cambia de tamaño (ej. se gira
// el celular) — con un pequeño retraso para no recalcular en cada pixel
// mientras se arrastra la ventana.
let temporizadorResizeMostrador;
window.addEventListener('resize', () => {
  clearTimeout(temporizadorResizeMostrador);
  temporizadorResizeMostrador = setTimeout(aplicarLayoutMostrador, 200);
});

// En el modo Deslizable, tocar el encabezado del ticket lo expande/contrae
// — en los otros 2 modos este clic no tiene ningún efecto visual (la regla
// CSS solo existe dentro de .layout-modo-deslizable).
function toggleCarritoDeslizable() {
  const layout = document.querySelector('.layout');
  if (!layout || !layout.classList.contains('layout-modo-deslizable')) return;
  document.getElementById('panelCarritoMostrador').classList.toggle('expandido');
  layout.classList.toggle('expandido-cajon');
}

// Alterna entre ver Productos o Ticket a pantalla completa en celulares —
// evita el problema de ambos paneles aplastados uno junto al otro. Usa una
// clase en .layout (no estilo inline) para que la regla responsiva en CSS
// siga mandando sin importar el tamaño de pantalla — así, si algún día se
// gira el celular o se cambia de tamaño de ventana, no queda una pantalla
// rota con un panel escondido a la fuerza en modo escritorio.
function cambiarPestanaMovil(pestana) {
  const layout = document.querySelector('.layout');
  const btnProductos = document.getElementById('pestanaProductosBtn');
  const btnTicket = document.getElementById('pestanaTicketBtn');

  layout.classList.toggle('ver-ticket-movil', pestana === 'ticket');
  btnProductos.classList.toggle('activa', pestana !== 'ticket');
  btnTicket.classList.toggle('activa', pestana === 'ticket');
}

function quitarItem(idx) {
  carrito.splice(idx, 1);
  renderCarrito();
}

let configuracionNegocio = null;

async function cargarConfiguracionNegocio() {
  try {
    configuracionNegocio = await apiFetch('/configuracion');
  } catch (err) {
    configuracionNegocio = { ancho_ticket: '80mm' };
  }
}

function actualizarBannerImpresora() {
  const modoImpresion = localStorage.getItem('modo_impresion') || 'directo';
  document.getElementById('bannerImpresora').style.display = (modoImpresion === 'sistema' || impresoraConectada()) ? 'none' : 'block';
}

async function conectarImpresoraMostrador() {
  try {
    await conectarImpresora();
    actualizarBannerImpresora();
  } catch (err) {
    mostrarToast(err.message, 'error');
  }
}

async function conectarImpresoraMostradorUSB() {
  try {
    await conectarImpresoraUSB();
    actualizarBannerImpresora();
  } catch (err) {
    mostrarToast(err.message, 'error');
  }
}

async function generarTicket() {
  if (carrito.length === 0) { mostrarToast('Agrega al menos un producto', 'error'); return; }
  // En modo "A domicilio" / "Para recoger" se abre la ventana de pedido (js/pedido-domicilio.js).
  if (window.PedidoDom && PedidoDom.modo !== 'mostrador') { PedidoDom.abrir(); return; }

  try {
    const ticket = await apiFetch('/tickets', {
      method: 'POST',
      body: JSON.stringify({ items: carrito })
    });
    // El servidor devuelve los renglones en el mismo orden: se les pega si fueron a granel (para el ticket impreso).
    ticket.items = (ticket.items || []).map((it, n) => ({ ...it, tipo_venta: (carrito[n] && carrito[n].tipo_venta) || it.tipo_venta }));

    // El ticket YA quedó guardado: se limpia la pantalla para el siguiente cliente sin esperar a la impresora.
    // (Si la impresora falla, el ticket no se vuelve a crear; se puede reimprimir.)
    carrito = [];
    renderCarrito();
    mostrarToast(`Ticket ${ticket.folio} generado`, 'exito');
    imprimirTicket(ticket).catch((e) => mostrarToast(`El ticket ${ticket.folio} se guardó, pero no se pudo imprimir: ${e.message}`, 'error'));
  } catch (err) {
    if (esErrorDeConexion(err) && typeof guardarVentaOffline === 'function') {
      await generarTicketSinInternet();
      return;
    }
    mostrarToast('Error al generar el ticket: ' + err.message, 'error');
  }
}

// Sin internet: el ticket se guarda en esta computadora, se imprime con su folio y se sube solo
// al regresar la conexión (entonces aparece en la bandeja de caja).
async function generarTicketSinInternet() {
  const items = carrito.map(i => ({
    tipo: i.tipo === 'kit' ? 'kit' : 'producto',
    producto_id: i.producto_id || null,
    kit_id: i.kit_id || null,
    nombre_producto: i.nombre_producto,
    tipo_venta: i.tipo_venta,
    cantidad: i.cantidad,
    precio_unitario: i.precio_unitario,
    importe: i.importe
  }));
  const folio = generarFolioOffline();
  const total = GRANEL.r2(items.reduce((s, i) => s + GRANEL.subtotal(i), 0));
  const fecha = new Date().toISOString();
  try {
    await guardarVentaOffline({ folio, fecha, items }, 'tickets');
  } catch (e) {
    mostrarToast('No se pudo guardar el ticket en esta computadora: ' + e.message, 'error');
    return;
  }
  const ticket = {
    folio, total,
    items: items.map(i => ({ ...i, subtotal: GRANEL.subtotal(i) }))
  };
  try { await imprimirTicket(ticket); } catch (e) { /* ya quedó guardado; se puede reimprimir */ }
  carrito = [];
  renderCarrito();
  if (typeof pintarAvisoVentasOffline === 'function') pintarAvisoVentasOffline();
  mostrarToast(`Sin internet: ticket ${folio} guardado. Caja lo verá cuando regrese la conexión.`, 'exito', 7000);
}

document.addEventListener('error', (e) => {
  const el = e.target;
  if (el && el.tagName === 'IMG' && el.src !== IMAGEN_RESPALDO && !el.dataset.respaldo) {
    el.dataset.respaldo = '1';
    el.src = IMAGEN_RESPALDO;
  }
}, true);

async function imprimirTicket(ticket) {
  const config = configuracionNegocio || {};
  const datosTicket = {
    ancho_ticket: obtenerAnchoTicketDispositivo(config),
    negocio: {
      nombre: 'Compoint Punto de Soluciones',
      direccion: config.direccion,
      telefono: config.telefono
    },
    folio: ticket.folio,
    fecha: new Date().toLocaleString(),
    items: ticket.items.map(i => ({
      nombre_producto: i.nombre_producto,
      detalle: i.detalle !== undefined ? i.detalle : GRANEL.detalle(i),
      cantidad_texto: i.cantidad_texto, // pedidos: "1.500 kg" (se usa cuando no se imprime el precio de cada producto)
      subtotal: parseFloat(i.subtotal).toFixed(2)
    })),
    total: parseFloat(ticket.total).toFixed(2),
    piePagina: ticket.pie_pagina || 'Presenta este ticket en caja para pagar',
    lineasSuperiores: config.lineas_superiores || 0,
    lineasInferiores: config.lineas_inferiores !== undefined ? config.lineas_inferiores : 3,
    incluirPrecioUnitario: config.incluir_precio_unitario !== false,
    descripcionCompleta: config.descripcion_completa !== false,
    tipoCodigoEscaneo: config.tipo_codigo_escaneo || 'qr',
    // El logo y el QR de promoción solo salen aquí si se activaron en Configuración.
    ...estiloTicketDesdeConfig(config, false)
  };
  // Ticket de un pedido que ya quedó listo (js/mostrador-pedidos.js): lleva los datos del cliente en letra
  // grande y, al final, el código de BARRAS del folio para que Caja lo escanee.
  // Lo que el dueño eligió en Configuración → Ticket de domicilio (letra, qué se imprime, espacios) viene en ticket.ajustes.
  if (ticket.pedido) {
    if (typeof MostradorPedidos !== 'undefined' && MostradorPedidos.aplicarAjustesPedido) {
      MostradorPedidos.aplicarAjustesPedido(datosTicket, ticket);
    } else {
      datosTicket.pedido = ticket.pedido;
      datosTicket.codigoAlFinal = true;
      datosTicket.tipoCodigoEscaneo = 'barras';
    }
  }

  const modoImpresion = localStorage.getItem('modo_impresion') || 'directo';
  if (modoImpresion === 'sistema') {
    await imprimirConDialogoDelSistema(datosTicket);
    return;
  }

  try {
    await imprimirTicketBLE(datosTicket);
    mostrarToast('Ticket impreso correctamente', 'exito');
  } catch (err) {
    actualizarBannerImpresora();
    mostrarToast(`No se pudo imprimir: ${err.message}`, 'error');
    const usarRespaldo = await confirmarAccion(`Ticket generado: ${ticket.folio} — Total: $${ticket.total}. No se pudo imprimir por Bluetooth/USB. ¿Imprimir con una impresora ya instalada en esta computadora (Windows)?`);
    if (usarRespaldo) await imprimirConDialogoDelSistema(datosTicket);
  }
}

cargarConfiguracionNegocio();
setTimeout(actualizarBannerImpresora, 500);

// Atajos de teclado: F1 buscar (ahora sí existe el buscador), F2 escanear,
// F3 nueva venta (vaciar carrito), F4 generar ticket, ESC cerrar modal abierto.
// DELETE sigue sin aplicar: no hay un ítem "seleccionado" en el carrito.
// Teclado de la computadora dentro de las ventanas de cantidad (kilos o piezas): antes solo se podía
// con los botones de la pantalla. Devuelve true si la tecla se usó aquí.
//   Kilos:  0-9 y . o ,  escriben · Retroceso borra · Supr limpia · Tab (o ←/→) cambia Cantidad/Importe · Enter agrega
//   Piezas: 0-9 escriben la cantidad · + / − (o ↑/↓) suben y bajan · Retroceso borra · Enter agrega
function teclaEnVentanaDeCantidad(e, esPeso) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const a = GRANEL.accionTecla(e.key);
  if (!a) return false;
  // Un lector de código de barras "teclea" muy rápido: esos números no son para la cantidad.
  const ahora = Date.now();
  const muyRapido = ahora - ultimaTeclaModal < 30;
  ultimaTeclaModal = ahora;
  if (muyRapido && ['digito', 'punto', 'confirmar'].includes(a.accion)) return false;

  if (esPeso) {
    if (!['digito', 'punto', 'borrar', 'limpiar', 'cambiar', 'confirmar'].includes(a.accion)) return false;
    e.preventDefault(); // también evita que Enter o Tab "pulsen" un botón que haya quedado enfocado
    if (a.accion === 'digito') teclear(a.valor);
    else if (a.accion === 'punto') teclear('.');
    else if (a.accion === 'borrar') borrarUltimo();
    else if (a.accion === 'limpiar') { granelTexto = ''; granelFresco = false; actualizarDisplayPeso(); }
    else if (a.accion === 'cambiar') granelActivar(granelCampo === 'cantidad' ? 'importe' : 'cantidad');
    else confirmarPeso();
    return true;
  }

  if (!['digito', 'borrar', 'mas', 'menos', 'confirmar'].includes(a.accion)) return false;
  e.preventDefault();
  if (a.accion === 'digito') { cantidadUnidad = GRANEL.cantidadUnidadTecleada(cantidadUnidad, a.valor, unidadFresca); unidadFresca = false; actualizarDisplayUnidad(); }
  else if (a.accion === 'borrar') { cantidadUnidad = Math.max(1, Math.floor(cantidadUnidad / 10)); unidadFresca = false; actualizarDisplayUnidad(); }
  else if (a.accion === 'mas') cambiarCantidadUnidad(1);
  else if (a.accion === 'menos') cambiarCantidadUnidad(-1);
  else confirmarUnidad();
  return true;
}

document.addEventListener('keydown', async (e) => {
  const enCampoDeTexto = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);

  if (e.key === 'Escape') {
    cerrarModal('modalPeso');
    cerrarModal('modalUnidad');
    document.getElementById('buscadorProductos').blur();
    return;
  }
  const ventanaPeso = document.getElementById('modalPeso').classList.contains('abierto');
  const ventanaUnidad = document.getElementById('modalUnidad').classList.contains('abierto');
  if ((ventanaPeso || ventanaUnidad) && teclaEnVentanaDeCantidad(e, ventanaPeso)) return;
  if (e.key === 'F1') { e.preventDefault(); document.getElementById('buscadorProductos').focus(); return; }
  if (enCampoDeTexto) return; // no interferir con lo que el usuario esté escribiendo

  if (e.key === 'F2') { e.preventDefault(); toggleScannerProducto(); }
  else if (e.key === 'F3') {
    e.preventDefault();
    if (carrito.length === 0) return;
    const confirmado = await confirmarAccion('¿Vaciar el ticket actual y empezar una venta nueva?');
    if (confirmado) { carrito = []; renderCarrito(); }
  }
  else if (e.key === 'F4') { e.preventDefault(); generarTicket(); }
});

function filtrarProductosPorTexto() {
  renderProductos();
}

// Lector de código de barras físico: escanea y agrega el producto/kit
// automáticamente, igual que si se hubiera escaneado con la cámara.
activarLectorFisico(buscarPorCodigo);

// ---------- Fichas / Turnos ----------
// El mostrador se identifica primero por el EMPLEADO que inició sesión
// (asignado por el dueño/gerente en Equipo) — así no importa en qué
// computadora entre, el sistema ya sabe cuál es. Si el empleado no tiene
// uno asignado todavía, se usa el configurado por dispositivo (el método
// anterior), como respaldo mientras se hace la asignación por usuario.
function obtenerNombreMostrador() {
  const usuario = getUsuario();
  if (usuario && usuario.nombre_mostrador) return usuario.nombre_mostrador;
  return localStorage.getItem('nombre_mostrador') || 'Mostrador';
}

async function generarFicha() {
  try {
    const ficha = await apiFetch('/fichas', { method: 'POST' });
    const anchoTicket = obtenerAnchoTicketDispositivo(configuracionNegocio);
    const modoImpresion = localStorage.getItem('modo_impresion') || 'directo';

    if (modoImpresion === 'sistema') {
      imprimirFichaConDialogoDelSistema(ficha.numero, anchoTicket);
    } else {
      try {
        await imprimirFicha(ficha.numero, anchoTicket);
      } catch (err) {
        mostrarToast(`Ficha #${String(ficha.numero).padStart(3,'0')} generada, pero no se pudo imprimir: ${err.message}`, 'error');
        actualizarContadorFichas();
        return;
      }
    }
    mostrarToast(`Ficha #${String(ficha.numero).padStart(3,'0')} generada`, 'exito');
    actualizarContadorFichas();
  } catch (err) {
    mostrarToast(err.message, 'error');
  }
}

async function llamarSiguienteTurno() {
  const nombreMostrador = obtenerNombreMostrador();
  try {
    const ficha = await apiFetch('/fichas/llamar-siguiente', {
      method: 'POST',
      body: JSON.stringify({ mostrador: nombreMostrador })
    });
    mostrarToast(`Llamando turno #${String(ficha.numero).padStart(3,'0')} → ${nombreMostrador}`, 'exito');
    actualizarContadorFichas();
    actualizarFichaActual();
  } catch (err) {
    mostrarToast(err.message, 'error');
  }
}

// Muestra en el panel cuál ficha está siendo atendida ahora mismo en ESTE
// mostrador específico (no la de otro mostrador, si hay varios activos).
async function actualizarFichaActual() {
  try {
    const nombreMostrador = obtenerNombreMostrador();
    const ficha = await apiFetch(`/fichas/actual?mostrador=${encodeURIComponent(nombreMostrador)}`);
    const panel = document.getElementById('panelFichaActual');
    if (ficha) {
      panel.style.display = 'flex';
      document.getElementById('numeroFichaActual').textContent = `#${String(ficha.numero).padStart(3, '0')}`;
      document.getElementById('nombreMostradorFichaActual').textContent = nombreMostrador;
      fichaActualParaCampanita = ficha.numero;
    } else {
      panel.style.display = 'none';
      fichaActualParaCampanita = null;
    }
  } catch (err) {
    console.error(err);
  }
}

let fichaActualParaCampanita = null;

// Anuncia la ficha en voz alta 3 veces (para conectar bocinas en el
// local) usando la síntesis de voz del propio navegador — no necesita
// ningún archivo de audio ni servicio externo. Dice también a qué
// mostrador ir, para que la persona sepa a dónde dirigirse.
function sonarCampanitaFicha() {
  if (!fichaActualParaCampanita) { mostrarToast('No hay ninguna ficha siendo atendida en este momento', 'error'); return; }
  if (!('speechSynthesis' in window)) { mostrarToast('Este navegador no soporta el anuncio por voz', 'error'); return; }

  const numeroTexto = String(fichaActualParaCampanita);
  const nombreMostrador = obtenerNombreMostrador();
  const frase = `Ficha número ${numeroTexto}, pasar a ${nombreMostrador}. Ficha número ${numeroTexto}, pasar a ${nombreMostrador}. Ficha número ${numeroTexto}, pasar a ${nombreMostrador}.`;
  const anuncio = new SpeechSynthesisUtterance(frase);
  anuncio.lang = 'es-MX';
  anuncio.rate = 0.9;
  speechSynthesis.cancel(); // por si había un anuncio anterior a medias
  speechSynthesis.speak(anuncio);
}

async function reimprimirUltimaFicha() {
  try {
    const ficha = await apiFetch('/fichas/ultima');
    const anchoTicket = obtenerAnchoTicketDispositivo(configuracionNegocio);
    const modoImpresion = localStorage.getItem('modo_impresion') || 'directo';

    if (modoImpresion === 'sistema') {
      imprimirFichaConDialogoDelSistema(ficha.numero, anchoTicket);
    } else {
      await imprimirFicha(ficha.numero, anchoTicket);
    }
    mostrarToast(`Reimprimiendo ficha #${String(ficha.numero).padStart(3,'0')}`, 'exito');
  } catch (err) {
    mostrarToast(err.message, 'error');
  }
}

async function actualizarContadorFichas() {
  try {
    const data = await apiFetch('/fichas/pendientes-count');
    document.getElementById('contadorFichasPendientes').textContent = `${data.total} en espera`;
  } catch (err) {
    console.error(err);
  }
}

actualizarContadorFichas();
actualizarFichaActual();
setInterval(actualizarContadorFichas, 15000);
setInterval(actualizarFichaActual, 15000);

cargarDatos();
// Si se estuvo trabajando con el catálogo guardado (nube dormida o sin internet), al despertar se carga el catálogo al día.
window.addEventListener('nube-despierta', () => {
  if (window.__catalogoLocalEnUso) { window.__catalogoLocalEnUso = false; cargarDatos(); }
});
aplicarLayoutMostrador();

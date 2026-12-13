// Componentes de UI compartidos: Toast (notificaciones) y Modal de confirmación.
// Reemplazan alert()/confirm() nativos del navegador por una experiencia más
// profesional y consistente en todo el sistema.

// Traduce los errores típicos al activar la cámara (getUserMedia) a un
// mensaje que la persona SÍ puede accionar, en vez del texto técnico crudo
// del navegador (ej. "NotAllowedError: Permission denied") que no dice qué
// hacer. Se usa en los 3 lugares que activan la cámara para escanear
// (Productos, Mostrador, Caja).
function mensajeErrorCamara(err) {
  // El lector de códigos a veces devuelve el error como TEXTO ("Error getting userMedia, error = NotFoundError: Requested device not found").
  const texto = String((err && err.message) || err || '');
  const nombre = (err && err.name) || (texto.match(/(NotAllowedError|PermissionDeniedError|NotFoundError|DevicesNotFoundError|NotReadableError|TrackStartError|OverconstrainedError)/) || [])[1]
    || (/device not found/i.test(texto) ? 'NotFoundError' : undefined);
  if (nombre === 'NotAllowedError' || nombre === 'PermissionDeniedError') {
    return 'No diste permiso de cámara a este sitio. Toca el candado 🔒 junto a la dirección (o revisa los permisos de Cámara del navegador/app en los ajustes del dispositivo), actívala y vuelve a intentar.';
  }
  if (nombre === 'NotFoundError' || nombre === 'DevicesNotFoundError') {
    return 'No se encontró ninguna cámara en esta computadora. Usa el lector de código de barras o escribe el código a mano.';
  }
  if (nombre === 'NotReadableError' || nombre === 'TrackStartError') {
    return 'La cámara ya está siendo usada por otra aplicación. Ciérrala e intenta de nuevo.';
  }
  if (nombre === 'OverconstrainedError') {
    return 'No se pudo usar la cámara trasera de este dispositivo.';
  }
  return 'No se pudo activar la cámara: ' + (err && err.message ? err.message : err);
}

// ---- Menú «⋯ Más» (lista desplegable de botones secundarios) ----
// Uso: <div class="menu-mas"><button onclick="alternarMenuMas(this)">⋯ Más</button>
//        <div class="menu-mas-lista">…botones .menu-mas-item…</div></div>
function cerrarMenusMas() {
  document.querySelectorAll('.menu-mas.abierto').forEach((m) => {
    m.classList.remove('abierto');
    const b = m.querySelector('button[aria-expanded]');
    if (b) b.setAttribute('aria-expanded', 'false');
  });
}
function alternarMenuMas(boton) {
  const menu = boton.closest('.menu-mas');
  const estabaAbierto = menu.classList.contains('abierto');
  cerrarMenusMas();
  if (estabaAbierto) return;
  const lista = menu.querySelector('.menu-mas-lista');
  lista.style.left = ''; lista.style.right = '';
  menu.classList.add('abierto');
  boton.setAttribute('aria-expanded', 'true');
  // Si la lista se sale de la pantalla (pasa en celular, donde el botón queda a la izquierda), se acomoda.
  let r = lista.getBoundingClientRect();
  if (r.left < 8) {
    lista.style.right = 'auto'; lista.style.left = '0';
    r = lista.getBoundingClientRect();
    if (r.right > window.innerWidth - 8) lista.style.left = (window.innerWidth - 8 - r.right) + 'px';
  }
}
document.addEventListener('click', (e) => { if (!e.target.closest('.menu-mas')) cerrarMenusMas(); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarMenusMas(); });

function asegurarContenedorToast() {
  let cont = document.getElementById('toastContainer');
  if (!cont) {
    cont = document.createElement('div');
    cont.id = 'toastContainer';
    cont.className = 'toast-container';
    document.body.appendChild(cont);
  }
  return cont;
}

// tipo: 'info' (default), 'exito', 'error'
function mostrarToast(mensaje, tipo = 'info', duracionMs = 3500) {
  const cont = asegurarContenedorToast();
  const toast = document.createElement('div');
  toast.className = `toast ${tipo}`;
  toast.textContent = mensaje;
  cont.appendChild(toast);

  // Forzar reflow para que la transición de entrada se vea
  requestAnimationFrame(() => toast.classList.add('visible'));

  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 250);
  }, duracionMs);
}

function asegurarModalConfirmacion() {
  let overlay = document.getElementById('modalConfirmGlobal');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'modalConfirmGlobal';
    overlay.className = 'modal-confirm-overlay';
    overlay.innerHTML = `
      <div class="modal-confirm-caja">
        <p id="modalConfirmMensaje"></p>
        <div class="modal-confirm-botones">
          <button class="btn btn-secondary" id="modalConfirmCancelar">Cancelar</button>
          <button class="btn btn-danger" id="modalConfirmAceptar">Confirmar</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
  }
  return overlay;
}

function asegurarModalInput() {
  let overlay = document.getElementById('modalInputGlobal');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'modalInputGlobal';
    overlay.className = 'modal-confirm-overlay';
    overlay.innerHTML = `
      <div class="modal-confirm-caja">
        <p id="modalInputMensaje"></p>
        <input type="text" id="modalInputCampo" style="margin-bottom:14px;">
        <div class="modal-confirm-botones">
          <button class="btn btn-secondary" id="modalInputCancelar">Cancelar</button>
          <button class="btn btn-primary" id="modalInputAceptar">Aceptar</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
  }
  return overlay;
}

// Reemplaza prompt(): devuelve una Promise<string|null>. Uso: const valor = await solicitarTexto('Mensaje', 'valor inicial');
function solicitarTexto(mensaje, valorInicial = '') {
  return new Promise((resolve) => {
    const overlay = asegurarModalInput();
    document.getElementById('modalInputMensaje').textContent = mensaje;
    const campo = document.getElementById('modalInputCampo');
    campo.value = valorInicial;
    overlay.classList.add('abierto');
    campo.focus();

    const limpiar = (resultado) => {
      overlay.classList.remove('abierto');
      botonAceptar.removeEventListener('click', onAceptar);
      botonCancelar.removeEventListener('click', onCancelar);
      campo.removeEventListener('keyup', onEnter);
      campo.removeEventListener('keydown', onEsc);
      resolve(resultado);
    };
    const botonAceptar = document.getElementById('modalInputAceptar');
    const botonCancelar = document.getElementById('modalInputCancelar');
    const onAceptar = () => limpiar(campo.value);
    const onCancelar = () => limpiar(null);
    const onEnter = (e) => { if (e.key === 'Enter') limpiar(campo.value); };
    // Esc = Cancelar. Se detiene aquí para que no cierre también la ventana de atrás (ej. la de un pedido).
    const onEsc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); limpiar(null); } };
    botonAceptar.addEventListener('click', onAceptar);
    botonCancelar.addEventListener('click', onCancelar);
    campo.addEventListener('keyup', onEnter);
    campo.addEventListener('keydown', onEsc);
  });
}
// Reemplaza confirm(): devuelve una Promise<boolean>. Uso: if (await confirmarAccion('¿Seguro?')) { ... }
function confirmarAccion(mensaje) {
  return new Promise((resolve) => {
    const overlay = asegurarModalConfirmacion();
    document.getElementById('modalConfirmMensaje').textContent = mensaje;
    overlay.classList.add('abierto');

    const limpiar = (resultado) => {
      overlay.classList.remove('abierto');
      botonAceptar.removeEventListener('click', onAceptar);
      botonCancelar.removeEventListener('click', onCancelar);
      resolve(resultado);
    };
    const botonAceptar = document.getElementById('modalConfirmAceptar');
    const botonCancelar = document.getElementById('modalConfirmCancelar');
    const onAceptar = () => limpiar(true);
    const onCancelar = () => limpiar(false);
    botonAceptar.addEventListener('click', onAceptar);
    botonCancelar.addEventListener('click', onCancelar);
  });
}

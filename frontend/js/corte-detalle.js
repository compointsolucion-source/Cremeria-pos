// Corte de caja desglosado (como el "Corte" de Eleventa): ventas totales, ganancia, dinero en caja, formas de pago,
// entradas y salidas, departamentos, pagos de créditos y clientes. Lo usan "corte-detalle.html" (un turno o el día
// completo) y "cortes.html" (historial). Recibe el mismo resumen que devuelve /turnos/:id/resumen o /turnos/dia.

(function () {
  const estilo = document.createElement('style');
  estilo.textContent = `
  .cd{display:grid;gap:12px}
  .cd-cab{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 18px}
  .cd-cab h2{font-size:20px;margin:0}
  .cd-cab .sub{color:var(--muted,#7A7D83);font-size:13.5px;margin-top:2px}
  .cd-cab .acc{display:flex;gap:8px;flex-wrap:wrap}
  .chip-ok,.chip-av,.chip-mal{display:inline-block;border-radius:99px;padding:3px 11px;font-weight:700;font-size:12.5px;margin-left:8px;vertical-align:middle}
  .chip-ok{background:#E3F2E0;color:#2E6B22}.chip-av{background:#FFF1D6;color:#8A5200}.chip-mal{background:#FDE3E3;color:#B71C1C}
  [data-tema="oscuro"] .chip-ok{background:#24402A;color:#9BE08A}
  [data-tema="oscuro"] .chip-av{background:#44371A;color:#F3CF7A}
  [data-tema="oscuro"] .chip-mal{background:#4A2323;color:#F2A0A0}
  .cd-cols{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:start}
  .cd-col{display:grid;gap:12px;min-width:0}
  .cd-bloque{padding:14px 18px}
  .cd-bloque h3{font-size:15.5px;margin:0 0 8px;display:flex;align-items:center;gap:8px;color:var(--text)}
  .cd-bloque h3 .em{font-size:19px}
  .cd-big{display:flex;justify-content:space-between;align-items:baseline;padding:14px 18px;gap:10px}
  .cd-big .t{font-size:17px;font-weight:700;display:flex;gap:8px;align-items:center}
  .cd-big .v{font-size:28px;font-weight:800;font-variant-numeric:tabular-nums}
  .cd-big .v.azul{color:#1565C0}.cd-big .v.verde{color:var(--primary-dark,#4C9439)}
  [data-tema="oscuro"] .cd-big .v.azul{color:#6FB2F2}
  .cd-nota{color:var(--muted,#7A7D83);font-size:12.5px;padding:0 18px 12px;margin-top:-8px}
  .cd-t{width:100%;border-collapse:collapse;font-size:14.5px;font-variant-numeric:tabular-nums}
  .cd-t td{padding:6px 8px}.cd-t td:last-child{text-align:right;font-weight:600;white-space:nowrap}
  .cd-t tr:nth-child(odd){background:var(--tabla-cab,#F5F7F8)}
  .cd-t .mas{color:#2E7D32}.cd-t .menos{color:#C62828}
  [data-tema="oscuro"] .cd-t .mas{color:#7FD27A}[data-tema="oscuro"] .cd-t .menos{color:#F28B8B}
  .cd-t tr.total td{border-top:2px solid var(--border,#E4E6E9);font-weight:800;font-size:16px;background:transparent}
  .cd-t small{color:var(--muted,#7A7D83);font-weight:500}
  .cd-vacio{background:var(--tabla-cab,#F5F7F8);border-radius:10px;padding:9px;text-align:center;color:var(--muted,#7A7D83);font-size:13.5px}
  .cd-barra{height:7px;border-radius:4px;background:var(--border,#E4E6E9);margin-top:3px;overflow:hidden}
  .cd-barra i{display:block;height:100%;background:var(--primary,#5FAE46)}
  .cd-dep{display:flex;justify-content:space-between;gap:10px;font-size:14.5px;padding-top:6px}
  .cd-dif{display:flex;justify-content:space-between;padding:8px;font-size:14.5px}
  .cd-dif b{font-variant-numeric:tabular-nums}
  .cd-ok,.cd-av,.cd-mal{border-radius:10px;padding:9px;text-align:center;font-weight:700;margin-top:8px}
  .cd-ok{background:#E3F2E0;color:#2E6B22}.cd-av{background:#FFF1D6;color:#8A5200}.cd-mal{background:#FDE3E3;color:#B71C1C}
  [data-tema="oscuro"] .cd-ok{background:#24402A;color:#9BE08A}
  [data-tema="oscuro"] .cd-av{background:#44371A;color:#F3CF7A}
  [data-tema="oscuro"] .cd-mal{background:#4A2323;color:#F2A0A0}
  .cd-exp{padding:14px 18px;border-left:5px solid #E0A100}
  .cd-exp.ok{border-left-color:#5FAE46}
  .cd-exp h3{font-size:16px;margin:0 0 4px;display:flex;gap:8px;align-items:center}
  .cd-exp .res{font-size:14.5px;margin:2px 0 10px;line-height:1.45}
  .cd-exp ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
  .cd-exp li{display:flex;gap:10px;align-items:flex-start;font-size:14.5px;line-height:1.4;background:var(--tabla-cab,#F5F7F8);border-radius:10px;padding:9px 12px}
  .cd-exp li .i{font-size:18px;line-height:1.2}
  .cd-exp li b{font-variant-numeric:tabular-nums}
  .cd-exp .que{margin-top:10px;font-size:13.5px;color:var(--muted,#7A7D83)}
  @media (max-width: 900px){.cd-cols{grid-template-columns:1fr}.cd-big .v{font-size:24px}}
  /* Cortes por día */
  .cdd-fil{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 18px}
  .cdd-fil .cp{border:1px solid var(--border,#E4E6E9);border-radius:99px;padding:6px 14px;font-weight:700;font-size:13.5px;background:var(--surface,#fff);color:inherit;cursor:pointer;font-family:inherit}
  .cdd-fil .cp.on{background:var(--primary,#5FAE46);color:#fff;border-color:var(--primary,#5FAE46)}
  .cdd-fil input[type=date]{width:auto;min-width:170px;flex:0 0 auto;border:1.5px solid var(--primary,#5FAE46);border-radius:10px;padding:7px 12px;font-weight:700;font-family:inherit;background:var(--surface,#fff);color:inherit}
  .cdd-fil .btn{width:auto;flex:0 0 auto}
  .cdd-fil label{flex:0 0 auto}
  .cdd-banner{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;padding:14px 18px}
  .cdd-banner .tot{display:flex;gap:26px;flex-wrap:wrap}
  .cdd-banner small{display:block;color:var(--muted,#7A7D83);font-size:12px}
  .cdd-banner b.g{font-size:21px;font-variant-numeric:tabular-nums}
  .cdd-tb{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
  .cdd-tb th{text-align:left;font-size:11.5px;text-transform:uppercase;letter-spacing:.03em;color:var(--muted,#7A7D83);background:var(--tabla-cab,#F5F7F8);padding:9px 10px}
  .cdd-tb td{padding:11px 10px;border-bottom:1px solid var(--border,#E4E6E9)}
  .cdd-tb td.n,.cdd-tb th.n{text-align:right}
  .cdd-tb .bt{display:inline-flex;gap:6px}
  .cdd-tb .bt button{border:1px solid var(--border,#E4E6E9);background:var(--surface,#fff);color:inherit;border-radius:8px;padding:6px 10px;font:inherit;font-weight:700;font-size:13px;cursor:pointer}
  .cdd-tb .ok{color:#2E7D32;font-weight:700}.cdd-tb .mal{color:#C62828;font-weight:700}
  .cdd-tb .ab{color:var(--muted,#7A7D83)}
  .cdd-scroll{overflow-x:auto}
  `;
  document.head.appendChild(estilo);
})();

const cdEsc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cdDin = (n) => { const v = Number(n) || 0; return (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const cdRed = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const cdHora = (f) => new Date(f).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
function cdFechaLarga(f) {
  const d = typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) ? new Date(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10)) : new Date(f);
  const t = d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function cdEsSupervisor() { const u = getUsuario(); return !!u && ['jefe_general', 'dueno', 'gerente'].includes(u.rol); }

// Total de ventas del corte (lo cobrado por cualquier forma de pago menos devoluciones).
function cdVentasTotales(c) { return cdRed((c.total_formas || 0) - ((c.ventas && c.ventas.devoluciones) || 0)); }

// ===== ¿Por qué no cuadra? — explicación automática, sin IA y sin costo =====
// Revisa las causas más comunes comparando lo que vendió el sistema contra lo que escribió la cajera.
// Devuelve { cuadra, resumen, puntos: [{ i, t, tipo }] } o null si todavía no hay declaración.
const CD_NOMBRE_FORMA = { tarjeta: 'tarjeta', transferencia: 'transferencia', vales: 'vales de despensa', dolares: 'dólares', cheque: 'cheque' };
const CD_DONDE = { tarjeta: 'en la terminal (corte de la terminal)', transferencia: 'en el banco', vales: 'en los vales guardados', dolares: 'en los dólares guardados', cheque: 'en los cheques guardados' };
function explicarCorte(c) {
  const d = c && c.declaracion;
  if (!d || !d.esperado || !d.importes) return null;
  const caja = c.caja || {};
  const esp = d.esperado, imp = d.importes;
  const dif = (k) => cdRed((Number(imp[k]) || 0) - (Number(esp[k]) || 0));
  const cerca = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;
  const puntos = [];
  let soloNoEscrito = 0, faltaReal = 0, sobraReal = 0;

  // 1) Otras formas de pago (tarjeta, transferencia…): casi siempre es que no se escribieron.
  const otras = Object.keys(esp).filter((k) => k !== 'efectivo');
  const difEf = dif('efectivo');
  let cruzada = null;
  otras.forEach((k) => {
    const e = Number(esp[k]) || 0, x = Number(imp[k]) || 0, df = dif(k);
    if (Math.abs(df) < 0.005) return;
    const nombre = CD_NOMBRE_FORMA[k] || cdEsc(k);
    if (e > 0 && x === 0) {
      soloNoEscrito += e;
      puntos.push({ i: '📝', tipo: 'olvido', t: `No se escribió lo cobrado con <b>${nombre}</b>: <b>${cdDin(e)}</b>. Ese dinero no falta: está ${CD_DONDE[k] || 'guardado'}.` });
    } else if (cerca(df, -difEf, 1) && Math.abs(difEf) > 0.5) {
      cruzada = k;
      puntos.push({ i: '🔀', tipo: 'cruce', t: `Lo que ${df < 0 ? 'falta' : 'sobra'} en ${nombre} (<b>${cdDin(Math.abs(df))}</b>) es casi lo mismo que ${difEf > 0 ? 'sobra' : 'falta'} en efectivo. Probablemente <b>se cobró con una forma y se registró con otra</b> (efectivo ↔ ${nombre}). El dinero está completo.` });
    } else if (df < 0) {
      faltaReal += -df;
      puntos.push({ i: '💳', tipo: 'falta', t: `En <b>${nombre}</b> se escribió ${cdDin(x)} pero el sistema registró ${cdDin(e)} (faltan <b>${cdDin(-df)}</b>). Revisa el corte ${CD_DONDE[k] || ''}: puede faltar un comprobante o haber un cobro con otra forma.` });
    } else {
      sobraReal += df;
      puntos.push({ i: '💳', tipo: 'sobra', t: `En <b>${nombre}</b> se escribió ${cdDin(x)} y el sistema registró ${cdDin(e)} (sobran <b>${cdDin(df)}</b>). Puede que un cobro con ${nombre} se haya marcado como efectivo.` });
    }
  });

  // 2) Efectivo.
  const espEf = Number(esp.efectivo) || 0, impEf = Number(imp.efectivo) || 0;
  const fondo = Number(caja.fondo_inicial) || 0;
  if (!cruzada) {
    if (Math.abs(difEf) < 0.005) {
      puntos.unshift({ i: '✅', tipo: 'ok', t: `El <b>efectivo está completo</b>: había ${cdDin(espEf)} y se contó ${cdDin(impEf)}.` });
    } else if (impEf === 0 && espEf > 0) {
      soloNoEscrito += espEf;
      puntos.unshift({ i: '📝', tipo: 'olvido', t: `<b>No se escribió el efectivo</b> (debía haber ${cdDin(espEf)}). Hay que contarlo y corregir el corte.` });
    } else if (fondo > 0 && cerca(impEf, fondo) && espEf > fondo + 1) {
      faltaReal += -difEf;
      puntos.unshift({ i: '💵', tipo: 'retiro', t: `Solo se contó el <b>fondo de ${cdDin(fondo)}</b>. Falta lo de las ventas en efectivo (<b>${cdDin(-difEf)}</b>). Lo más probable: <b>se sacó ese dinero antes de cerrar</b> (por ejemplo, para entregarlo) <b>sin registrar una Salida</b>. Pregúntale a la cajera.` });
    } else if (difEf < 0) {
      faltaReal += -difEf;
      const f = -difEf;
      const redondo = f >= 50 && (cerca(f % 100, 0, 0.01) || cerca(f % 50, 0, 0.01));
      puntos.unshift({ i: '💵', tipo: 'falta', t: f < 20
        ? `Faltan <b>${cdDin(f)}</b> en efectivo. Es poco: casi siempre es <b>cambio mal dado</b>.`
        : redondo
          ? `Faltan <b>${cdDin(f)}</b> en efectivo, una cantidad redonda: suele ser <b>dinero que se sacó sin registrar la Salida</b> (pago a proveedor, gasto, entrega).`
          : `Faltan <b>${cdDin(f)}</b> en efectivo. Revisa: ¿se sacó dinero sin registrar la Salida? ¿se dio cambio de más? ¿hubo una devolución en efectivo sin registrar?` });
    } else {
      sobraReal += difEf;
      puntos.unshift({ i: '💵', tipo: 'sobra', t: difEf < 20
        ? `Sobran <b>${cdDin(difEf)}</b> en efectivo: casi siempre es <b>cambio que no se dio</b> o se dio de menos.`
        : `Sobran <b>${cdDin(difEf)}</b> en efectivo. Puede ser un cobro con tarjeta registrado como efectivo, una <b>Entrada sin registrar</b> o una venta que no se capturó.` });
    }
  }
  if ((Number(caja.devoluciones_efectivo) || 0) > 0 && Math.abs(difEf) > 0.004) {
    puntos.push({ i: '↩️', tipo: 'info', t: `En este turno hubo devoluciones en efectivo por ${cdDin(caja.devoluciones_efectivo)} (ya están restadas). Si se devolvió dinero sin registrarlo en el sistema, eso también descuadra.` });
  }

  const total = cdRed(d.diferencia);
  const cuadra = Math.abs(total) < 0.005;
  let resumen;
  if (cuadra) resumen = 'Todo cuadra: lo que se contó es igual a lo que vendió el sistema.';
  else if (faltaReal < 0.005 && sobraReal < 0.005) resumen = `El sistema marca ${total < 0 ? 'faltante' : 'sobrante'} de ${cdDin(Math.abs(total))}, pero <b>no falta dinero</b>: solo no se escribió todo al cerrar.`;
  else resumen = `${total < 0 ? 'Faltante' : 'Sobrante'} marcado: ${cdDin(Math.abs(total))}. ${faltaReal > 0.004 ? `<b>Lo que hay que aclarar: ${cdDin(faltaReal)}</b>` : ''}${sobraReal > 0.004 ? `${faltaReal > 0.004 ? ' · ' : ''}<b>Sobra de verdad: ${cdDin(sobraReal)}</b>` : ''}${soloNoEscrito > 0.004 ? `. Lo demás (${cdDin(soloNoEscrito)}) solo no se escribió.` : '.'}`;
  return { cuadra, resumen, puntos, faltaReal: cdRed(faltaReal), soloNoEscrito: cdRed(soloNoEscrito) };
}

function explicacionCorteHTML(c) {
  const x = explicarCorte(c);
  if (!x || c.turno.estado !== 'cerrado' || (c.turno && c.turno.dia)) return '';
  if (x.cuadra) return `<div class="caja cd-exp ok"><h3>✅ La caja cuadra</h3><div class="res">${x.resumen}</div></div>`;
  return `<div class="caja cd-exp"><h3>🔎 ¿Por qué no cuadra?</h3><div class="res">${x.resumen}</div>
    <ul>${x.puntos.map((p) => `<li><span class="i">${p.i}</span><span>${p.t}</span></li>`).join('')}</ul>
    <div class="que">💡 Para que no vuelva a pasar: al cerrar, escribe también lo de <b>tarjeta</b> y <b>transferencia</b>, y registra como <b>Salida</b> todo el dinero que saques de la caja.</div></div>`;
}

function corteDetalleHTML(c, { ganancia = false } = {}) {
  const caja = c.caja || {};
  const dev = (c.ventas && c.ventas.devoluciones) || 0;
  const esDia = !!(c.turno && c.turno.dia);
  const salidas = caja.salidas !== undefined ? caja.salidas : caja.retiros;
  const entradas = (c.movimientos || []).filter((m) => m.tipo === 'ingreso');
  const salidasLista = (c.movimientos || []).filter((m) => m.tipo === 'egreso' && !m.es_devolucion);
  const pagos = c.pagos_creditos || [];
  const cerrado = c.turno.estado === 'cerrado';
  const d = c.declaracion;

  // Estado de la caja según lo declarado por el cajero
  let chip = cerrado ? '' : '<span class="chip-av">Turno abierto (corte parcial)</span>', bloqueDecl = '';
  if (d) {
    const dif = cdRed(d.diferencia);
    const cls = Math.abs(dif) < 0.005 ? ['ok', 'chip-ok', '✔ Caja cuadrada'] : dif > 0 ? ['av', 'chip-av', `Sobrante ${cdDin(dif)}`] : ['mal', 'chip-mal', `Faltante ${cdDin(Math.abs(dif))}`];
    chip = `<span class="${cls[1]}">${esDia ? 'Todos cerrados · ' : ''}${cls[2]}</span>`;
    const decEf = d.importes && d.importes.efectivo !== undefined ? d.importes.efectivo : null;
    const difEf = d.diferencias && d.diferencias.efectivo !== undefined ? d.diferencias.efectivo : null;
    const otras = Object.keys(d.diferencias || {}).filter((k) => k !== 'efectivo' && Math.abs(d.diferencias[k]) > 0.004);
    bloqueDecl = `${decEf !== null ? `<div class="cd-dif"><span>Contado por ${esDia ? 'los cajeros' : 'el cajero'} (efectivo)</span><b>${cdDin(decEf)}</b></div>` : ''}
      <div class="cd-dif"><span>Diferencia${decEf !== null ? ' en efectivo' : ''}</span><b>${cdDin(difEf !== null ? difEf : dif)}</b></div>
      ${otras.map((k) => `<div class="cd-dif"><span>Diferencia en ${cdEsc(k)}</span><b>${cdDin(d.diferencias[k])}</b></div>`).join('')}
      <div class="cd-${cls[0]}">${cls[2]}${cls[0] === 'ok' ? '' : ' en el total'}</div>`;
  } else if (!esDia) {
    bloqueDecl = '<div class="cd-vacio" style="margin-top:8px">Corte parcial: el cajero aún no declara el dinero.</div>';
  }

  const filaMov = (m) => `<tr><td>${cdHora(m.fecha)} · ${cdEsc(m.concepto || (m.tipo === 'ingreso' ? 'Ingreso' : 'Egreso'))}${m.cajero ? ` <small>(${cdEsc(m.cajero)})</small>` : ''}</td><td>${cdDin(m.monto)}</td></tr>`;
  const lista = (arr, vacio) => arr.length ? `<table class="cd-t">${arr.map(filaMov).join('')}</table>` : `<div class="cd-vacio">${vacio}</div>`;

  const formas = c.formas || {};
  const filasFormas = [['En efectivo', formas.efectivo, true], ['Con tarjeta', formas.tarjeta, true], ['Con transferencia', formas.transferencia],
    ['A crédito (fiado)', formas.credito, true], ['Con vales de despensa', formas.vales, true], ['En dólares', formas.dolares], ['Con cheque', formas.cheque]]
    .filter((x) => x[2] || x[1] > 0);

  const deptos = (c.ventas && c.ventas.por_departamento) || [];
  const sumaDep = deptos.reduce((x, y) => x + y.monto, 0) || 1;

  const titulo = esDia ? `Corte del día · ${cdEsc(cdFechaLarga(c.turno.dia))}` : `Corte de ${cdEsc(c.turno.cajero || '')}`;
  const horario = esDia
    ? `${c.turno.turnos} turno${c.turno.turnos === 1 ? '' : 's'} · ${cdEsc(c.turno.cajero)}`
    : `${cdEsc(cdFechaLarga(c.turno.fecha_apertura))} · de las ${cdHora(c.turno.fecha_apertura)}${c.turno.fecha_cierre ? ' a las ' + cdHora(c.turno.fecha_cierre) : ' (sigue abierto)'} · Turno #${cdEsc(c.turno.id)}`;
  const cu = c.cuentas || {};

  return `<div class="cd">
  <div class="caja cd-cab"><div><h2>${titulo}${chip}</h2>
    <div class="sub">${horario} · ${cu.normales || 0} venta${cu.normales === 1 ? '' : 's'}${cu.folio_inicial ? ` · folios ${cdEsc(cu.folio_inicial)} al ${cdEsc(cu.folio_final)}` : ''}</div></div>
    <div class="acc" id="cdAcciones"></div></div>
  ${explicacionCorteHTML(c)}
  <div class="cd-cols">
   <div class="cd-col">
    <div class="caja cd-big"><span class="t">💲 Ventas totales</span><span class="v azul">${cdDin(cdVentasTotales(c))}</span></div>
    <div class="caja cd-bloque"><h3><span class="em">🧮</span> Dinero en caja</h3>
      <table class="cd-t"><tr><td>Fondo de caja</td><td>${cdDin(caja.fondo_inicial)}</td></tr>
        <tr><td>Ventas en efectivo</td><td class="mas">+ ${cdDin(caja.efectivo_ventas)}</td></tr>
        <tr><td>Abonos en efectivo</td><td class="mas">+ ${cdDin(caja.abonos_efectivo || 0)}</td></tr>
        ${caja.recargas_efectivo ? `<tr><td>Recargas y servicios</td><td class="mas">+ ${cdDin(caja.recargas_efectivo)}</td></tr>` : ''}
        <tr><td>Entradas</td><td class="mas">+ ${cdDin(caja.depositos)}</td></tr>
        <tr><td>Salidas</td><td class="menos">− ${cdDin(salidas)}</td></tr>
        <tr><td>Devoluciones en efectivo</td><td class="menos">− ${cdDin(caja.devoluciones_efectivo || 0)}</td></tr>
        <tr class="total"><td>${cerrado ? 'Total en caja' : 'Debe haber en caja'}</td><td>${cdDin(caja.saldo_efectivo)}</td></tr></table>
      ${bloqueDecl}</div>
    <div class="caja cd-bloque"><h3><span class="em">⬇️</span> Entradas de efectivo</h3>${lista(entradas, 'No hubo entradas de efectivo')}</div>
    <div class="caja cd-bloque"><h3><span class="em">⬆️</span> Salidas de efectivo</h3>${lista(salidasLista, 'No hubo salidas de efectivo')}</div>
    ${c.recargas && c.recargas.cantidad ? `<div class="caja cd-bloque"><h3><span class="em">📱</span> Recargas y servicios</h3>
      <table class="cd-t"><tr><td>Tiempo aire</td><td>${cdDin(c.recargas.recargas)}</td></tr>
        <tr><td>Pago de servicios</td><td>${cdDin(c.recargas.servicios)}</td></tr>
        <tr><td>Comisiones cobradas</td><td class="mas">+ ${cdDin(c.recargas.cargos)}</td></tr>
        ${c.recargas.tarjeta ? `<tr><td>Cobrado con tarjeta</td><td>${cdDin(c.recargas.tarjeta)}</td></tr>` : ''}
        <tr class="total"><td>${c.recargas.cantidad} operación${c.recargas.cantidad === 1 ? '' : 'es'}</td><td>${cdDin(c.recargas.total)}</td></tr></table></div>` : ''}
    <div class="caja cd-bloque"><h3><span class="em">👥</span> Pagos de créditos</h3>${pagos.length
      ? `<table class="cd-t">${pagos.map((p) => `<tr><td>${cdEsc(p.cliente)} · ${cdEsc(p.metodo)}${p.cajero ? ` <small>(${cdEsc(p.cajero)})</small>` : ''}</td><td>${cdDin(p.monto)}</td></tr>`).join('')}</table>`
      : '<div class="cd-vacio">No se recibieron pagos de créditos</div>'}</div>
   </div>
   <div class="cd-col">
    ${ganancia ? `<div class="caja cd-big"><span class="t">📈 Ganancia</span><span class="v verde">${cdDin(c.ventas.ganancia)}</span></div>
      ${c.ventas.ganancia_sin_costo ? `<div class="caja cd-nota" style="padding-top:10px">⚠️ ${c.ventas.ganancia_sin_costo} renglón${c.ventas.ganancia_sin_costo === 1 ? '' : 'es'} vendido${c.ventas.ganancia_sin_costo === 1 ? '' : 's'} sin costo capturado no suma${c.ventas.ganancia_sin_costo === 1 ? '' : 'n'} ganancia.</div>` : ''}` : ''}
    <div class="caja cd-bloque"><h3><span class="em">🛒</span> Ventas por forma de pago</h3>
      <table class="cd-t">${filasFormas.map((x) => `<tr><td>${x[0]}</td><td class="mas">+ ${cdDin(x[1])}</td></tr>`).join('')}
        <tr><td>Devoluciones de ventas</td><td class="menos">− ${cdDin(dev)}</td></tr>
        <tr class="total"><td>Total</td><td>${cdDin(cdVentasTotales(c))}</td></tr></table></div>
    <div class="caja cd-bloque"><h3><span class="em">🗂️</span> Ventas por departamento</h3>${deptos.length
      ? deptos.map((x) => `<div class="cd-dep"><span>${cdEsc(x.nombre)}</span><b>${cdDin(x.monto)}</b></div><div class="cd-barra"><i style="width:${Math.max(2, Math.round((x.monto / sumaDep) * 100))}%"></i></div>`).join('')
      : '<div class="cd-vacio">No se registró ninguna venta</div>'}</div>
    <div class="caja cd-bloque"><h3><span class="em">🏆</span> Clientes con más ventas</h3>${(c.clientes_top || []).length
      ? `<table class="cd-t">${c.clientes_top.map((x) => `<tr><td>${cdEsc(x.nombre)} · ${x.ventas} venta${x.ventas === 1 ? '' : 's'}</td><td>${cdDin(x.monto)}</td></tr>`).join('')}</table>
         <div style="color:var(--muted,#7A7D83);font-size:12px;margin-top:6px">Las ventas de mostrador sin cliente no se cuentan aquí.</div>`
      : '<div class="cd-vacio">No hubo ventas a clientes registrados</div>'}</div>
   </div>
  </div></div>`;
}

// Descarga el corte en Excel o PDF (lo arma el servidor: js/exportar-reportes.js).
function exportarCorteDetalle(formato, c, { ganancia = false } = {}) {
  const caja = c.caja || {}, dev = (c.ventas && c.ventas.devoluciones) || 0;
  const esDia = !!(c.turno && c.turno.dia);
  const n = (v) => Number(v || 0);
  const salidas = caja.salidas !== undefined ? caja.salidas : caja.retiros;
  const deptos = (c.ventas && c.ventas.por_departamento) || [];
  const mayus = (t) => String(t || '').charAt(0).toUpperCase() + String(t || '').slice(1);
  const formas = Object.entries(c.formas || {}).map(([k, v]) => [mayus(k), v]);
  const movs = c.movimientos || [];
  const cifras = [
    { nombre: 'Ventas totales', valor: cdVentasTotales(c), tipo: 'dinero', color: 'azul' },
    { nombre: c.turno.estado === 'cerrado' ? 'Total en caja' : 'Debe haber en caja', valor: n(caja.saldo_efectivo), tipo: 'dinero' }
  ];
  if (ganancia) cifras.push({ nombre: 'Ganancia', valor: n(c.ventas.ganancia), tipo: 'dinero', color: 'verde' });
  if (c.declaracion) cifras.push({ nombre: n(c.declaracion.diferencia) < 0 ? 'Faltante' : 'Diferencia', valor: n(c.declaracion.diferencia), tipo: 'dinero', color: n(c.declaracion.diferencia) < 0 ? 'rojo' : 'verde' });
  const titulo = esDia ? 'Corte del día' : `Corte de caja · turno ${c.turno.id}`;
  exportarReporte(formato, {
    titulo,
    periodo: esDia ? fechaMxReporte(c.turno.dia) : [c.turno.cajero, c.turno.estado === 'cerrado' ? 'cerrado' : 'abierto'].filter(Boolean).join(' · '),
    archivo: esDia ? `corte-dia-${c.turno.dia}` : `corte-turno-${c.turno.id}`,
    cifras,
    graficas: [
      { tipo: 'dona', titulo: 'Ventas por forma de pago', dinero: true, etiqueta: 'Forma de pago', datos: formas.map(([k, v]) => ({ nombre: k, valor: n(v) })) },
      { tipo: 'barrasH', titulo: 'Ventas por departamento', dinero: true, etiqueta: 'Departamento', color: 'verde', datos: deptos.map((x) => ({ nombre: x.nombre, valor: n(x.monto) })) }
    ],
    tablas: [
      { titulo: 'Datos del corte', columnas: [{ titulo: 'Dato', ancho: 18 }, { titulo: 'Valor', ancho: 26 }], filas: [
        [esDia ? 'Día' : 'Turno', esDia ? fechaMxReporte(c.turno.dia) : String(c.turno.id)], ['Estado', c.turno.estado || ''], ['Cajero', c.turno.cajero || ''],
        ['Apertura', c.turno.fecha_apertura ? new Date(c.turno.fecha_apertura).toLocaleString('es-MX') : ''],
        ['Cierre', c.turno.fecha_cierre ? new Date(c.turno.fecha_cierre).toLocaleString('es-MX') : '—']] },
      { titulo: 'Dinero en caja', columnas: [{ titulo: 'Concepto', ancho: 30 }, { titulo: 'Importe', tipo: 'dinero' }], filas: [
        ['Fondo de caja', n(caja.fondo_inicial)], ['+ Ventas en efectivo', n(caja.efectivo_ventas)], ['+ Abonos en efectivo', n(caja.abonos_efectivo)],
        ['+ Recargas y servicios', n(caja.recargas_efectivo)], ['+ Entradas', n(caja.depositos)], ['- Salidas', -n(salidas)],
        ['- Devoluciones en efectivo', -n(caja.devoluciones_efectivo)]], total: ['TOTAL EN CAJA', n(caja.saldo_efectivo)] },
      { titulo: 'Ventas por forma de pago', columnas: [{ titulo: 'Forma de pago', ancho: 30 }, { titulo: 'Importe', tipo: 'dinero' }],
        filas: [...formas.map(([k, v]) => [k, n(v)]), ['Devoluciones de ventas', -n(dev)]], total: ['TOTAL', cdVentasTotales(c)] },
      ...(c.declaracion ? [{ titulo: 'Declaración del cajero', columnas: [{ titulo: 'Concepto', ancho: 30 }, { titulo: 'Importe', tipo: 'dinero' }], filas: [
        ['Total declarado', n(c.declaracion.total_declarado)], ['Total esperado', n(c.declaracion.total_esperado)], ['Diferencia', n(c.declaracion.diferencia)]] }] : []),
      { titulo: 'Movimientos de efectivo', hoja: 'Movimientos', columnas: [{ titulo: 'Hora', ancho: 12 }, { titulo: 'Tipo', ancho: 10 }, { titulo: 'Concepto', ancho: 34 }, { titulo: 'Importe', tipo: 'dinero' }],
        filas: movs.filter((m) => m.tipo === 'ingreso' || (m.tipo === 'egreso' && !m.es_devolucion)).map((m) => [m.fecha || '', m.tipo === 'ingreso' ? 'Entrada' : 'Salida', m.concepto || '', m.tipo === 'ingreso' ? n(m.monto) : -n(m.monto)]) },
      ...((c.pagos_creditos || []).length ? [{ titulo: 'Pagos de créditos', hoja: 'Pagos de créditos', columnas: [{ titulo: 'Cliente', ancho: 26 }, { titulo: 'Forma de pago', ancho: 14 }, { titulo: 'Cajero', ancho: 14 }, { titulo: 'Importe', tipo: 'dinero' }],
        filas: c.pagos_creditos.map((p) => [p.cliente, p.metodo, p.cajero || '', n(p.monto)]), total: true }] : []),
      ...((c.clientes_top || []).length ? [{ titulo: 'Clientes con más ventas', hoja: 'Clientes', columnas: [{ titulo: 'Cliente', ancho: 26 }, { titulo: 'Ventas', tipo: 'numero' }, { titulo: 'Importe', tipo: 'dinero' }],
        filas: c.clientes_top.map((x) => [x.nombre, x.ventas, n(x.monto)]), total: true }] : [])
    ]
  });
}

// Arma reportes en Excel (bien acomodado) y en PDF (con gráficas) a partir de una DESCRIPCIÓN del reporte.
// Cada pantalla de reportes manda esa descripción a POST /api/exportar y recibe el archivo.
//
// Descripción (todo opcional salvo titulo):
// {
//   titulo: 'Reporte de ventas', periodo: 'del 01/12/2026 al 15/12/2026', archivo: 'ventas-2026-12-15',
//   cifras:   [{ nombre: 'Ventas totales', valor: 1234.5, tipo: 'dinero'|'numero'|'texto', color: 'verde'|'rojo'|'azul' }],
//   graficas: [{ tipo: 'barras'|'dona'|'barrasH', titulo: 'Ventas por día', dinero: true, datos: [{ nombre, valor }] }],
//   tablas:   [{ titulo, hoja: 'Tickets' (va en su propia hoja de Excel; sin hoja va en «Resumen»),
//                columnas: [{ titulo, tipo: 'texto'|'dinero'|'numero'|'fecha'|'fechaCorta'|'porc', ancho }],
//                filas: [[...]], total: true | ['TOTAL', ...] }]
// }
// Fechas: ISO (con Z u horario) se pasan a la hora de México; '2026-12-01T13:17' se toma tal cual.
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

const TZ = process.env.TZ_NEGOCIO || 'America/Mexico_City';
const LIMITE_FILAS = 20000;     // Excel: más que esto tarda demasiado y frena la caja
const LIMITE_FILAS_PDF = 3000;  // PDF: el detalle completo va en el Excel
const COLORES = { verde: '2E7D32', rojo: 'C62828', azul: '2E75B6', naranja: 'E67E22' };
const PALETA = ['#2E75B6', '#2E7D32', '#E67E22', '#8E44AD', '#C0392B', '#16A085', '#7F8C8D', '#D4AC0D', '#5D6D7E', '#A93226'];
const C = { azul: '#1F4E79', azul2: '#2E75B6', verde: '#2E7D32', gris: '#F4F6F9', borde: '#D0D7E2', texto: '#1F2023', tenue: '#6B7280' };

// ---------------- Validación ----------------
function texto(v, max = 200) { return v == null ? '' : String(v).slice(0, max); }
function validar(d) {
  if (!d || typeof d !== 'object' || !d.titulo) throw Object.assign(new Error('Falta el título del reporte'), { status: 400 });
  const tablas = Array.isArray(d.tablas) ? d.tablas.slice(0, 12) : [];
  let filas = 0;
  for (const t of tablas) {
    if (!Array.isArray(t.columnas) || !t.columnas.length || t.columnas.length > 30) throw Object.assign(new Error('Tabla sin columnas válidas'), { status: 400 });
    if (!Array.isArray(t.filas)) t.filas = [];
    filas += t.filas.length;
  }
  if (filas > LIMITE_FILAS) throw Object.assign(new Error(`El reporte es muy grande (más de ${LIMITE_FILAS.toLocaleString('es-MX')} renglones). Elige menos días.`), { status: 400 });
  return {
    titulo: texto(d.titulo, 120), periodo: texto(d.periodo, 160),
    cifras: (Array.isArray(d.cifras) ? d.cifras : []).slice(0, 8),
    graficas: (Array.isArray(d.graficas) ? d.graficas : []).slice(0, 6).map((g) => ({ ...g, datos: (Array.isArray(g.datos) ? g.datos : []).slice(0, 40) })),
    tablas
  };
}

// En el PDF las tablas muy largas se recortan (armarlo frenaría al servidor y nadie imprime 200 hojas).
function recortarParaPdf(tablas) {
  let quedan = LIMITE_FILAS_PDF;
  return tablas.map((t) => {
    if (t.filas.length <= quedan) { quedan -= t.filas.length; return t; }
    const muestra = t.filas.slice(0, Math.max(quedan, 0));
    const faltan = t.filas.length - muestra.length;
    quedan = 0;
    return { ...t, filas: muestra, total: false, nota: `Se muestran ${muestra.length.toLocaleString('es-MX')} de ${t.filas.length.toLocaleString('es-MX')} renglones. El detalle completo está en el Excel.`, faltan };
  });
}

// '2026-12-01T19:17:00.000Z' → Date cuya hora «de reloj» es la de México (así Excel y el PDF la muestran bien).
function fechaLocal(v) {
  if (v == null || v === '') return null;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const [a, m, d] = s.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)); }
  const sinZona = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s);
  const f = new Date(sinZona ? s.replace(' ', 'T') + 'Z' : s);
  if (isNaN(f)) return null;
  if (sinZona) return f;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(f).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second));
}
const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? n : null; };
const ahoraTexto = () => new Date().toLocaleString('es-MX', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function valorCelda(v, tipo) {
  if (v == null || v === '') return null;
  if (tipo === 'dinero' || tipo === 'numero' || tipo === 'porc') { const n = num(v); return n == null ? String(v) : n; }
  if (tipo === 'fecha' || tipo === 'fechaCorta') return fechaLocal(v) || String(v);
  return String(v);
}

// ---------------- EXCEL ----------------
const AZUL = 'FF1F4E79', AZUL_CLARO = 'FFDCE8F5', GRIS = 'FFF4F6F9', BORDE = 'FFD0D7E2';
const DINERO = '"$"#,##0.00';
const bordeFino = { style: 'thin', color: { argb: BORDE } };
const bordes = { top: bordeFino, left: bordeFino, bottom: bordeFino, right: bordeFino };
const relleno = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const FORMATO = { dinero: DINERO, numero: '#,##0.###', porc: '0.0%', fecha: 'dd/mm/yyyy hh:mm', fechaCorta: 'dd/mm/yyyy' };

function encabezadoHoja(ws, negocio, d, columnas, subtitulo) {
  const n = Math.max(columnas, 6);
  ws.mergeCells(1, 1, 1, n);
  const t = ws.getCell(1, 1);
  t.value = `${negocio}  ·  ${subtitulo || d.titulo}`;
  t.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
  t.fill = relleno(AZUL);
  t.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 28;
  ws.mergeCells(2, 1, 2, n);
  const s = ws.getCell(2, 1);
  s.value = [d.periodo ? `Periodo: ${d.periodo}` : '', `Generado: ${ahoraTexto()}`, 'Compoint Punto'].filter(Boolean).join('     ·     ');
  s.font = { size: 10, color: { argb: 'FF555555' } };
  s.alignment = { indent: 1 };
}

function tablaExcel(ws, filaInicio, t) {
  let f = filaInicio;
  const cols = t.columnas;
  if (t.tituloEnHoja !== false && t.titulo) {
    const c = ws.getCell(f, 1);
    c.value = texto(t.titulo, 120);
    c.font = { bold: true, size: 12, color: { argb: AZUL } };
    f++;
  }
  const cab = ws.getRow(f);
  cols.forEach((col, i) => {
    const c = cab.getCell(i + 1);
    c.value = texto(col.titulo, 60);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = relleno(AZUL);
    c.alignment = { horizontal: ['dinero', 'numero', 'porc'].includes(col.tipo) ? 'right' : 'left', vertical: 'middle', wrapText: true };
    c.border = bordes;
  });
  cab.height = 20;
  const filaCab = f, primera = f + 1;
  t.filas.forEach((fila, k) => {
    const r = ws.getRow(++f);
    cols.forEach((col, i) => {
      const c = r.getCell(i + 1);
      c.value = valorCelda(Array.isArray(fila) ? fila[i] : null, col.tipo);
      if (FORMATO[col.tipo]) c.numFmt = FORMATO[col.tipo];
      c.border = bordes;
      if (k % 2 === 1) c.fill = relleno(GRIS);
    });
  });
  if (t.total && t.filas.length) {
    const r = ws.getRow(++f);
    cols.forEach((col, i) => {
      const c = r.getCell(i + 1);
      const letra = ws.getColumn(i + 1).letter;
      if (Array.isArray(t.total)) c.value = valorCelda(t.total[i], i === 0 ? 'texto' : col.tipo);
      else if (i === 0) c.value = 'TOTAL';
      else if (col.tipo === 'dinero' || (col.tipo === 'numero' && col.sumar !== false)) c.value = { formula: `SUM(${letra}${primera}:${letra}${f - 1})` };
      if (FORMATO[col.tipo] && i > 0) c.numFmt = FORMATO[col.tipo];
      c.font = { bold: true };
      c.fill = relleno(AZUL_CLARO);
      c.border = bordes;
    });
  }
  return { fin: f, filaCab };
}

function anchoColumnas(ws, cols, filas) {
  cols.forEach((col, i) => {
    let w = col.ancho;
    if (!w) {
      const largo = Math.max(String(col.titulo || '').length, ...filas.slice(0, 300).map((f) => {
        const v = Array.isArray(f) ? f[i] : '';
        if (col.tipo === 'dinero') return 13;
        if (col.tipo === 'fecha') return 16;
        if (col.tipo === 'fechaCorta') return 11;
        return v == null ? 0 : String(v).length;
      }));
      w = Math.min(Math.max(largo + 2, 9), 48);
    }
    const c = ws.getColumn(i + 1);
    c.width = Math.max(c.width || 0, w);
  });
}

async function generarExcel(desc, negocio) {
  const d = validar(desc);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Compoint Punto';
  const ajustePagina = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };

  const enResumen = d.tablas.filter((t) => !t.hoja);
  const hayResumen = d.cifras.length || d.graficas.length || enResumen.length;
  if (hayResumen) {
    const ws = wb.addWorksheet('Resumen', { views: [{ showGridLines: false }] });
    ws.pageSetup = ajustePagina;
    ws.getColumn(1).width = 32; ws.getColumn(2).width = 18;
    let f = 3;
    if (d.cifras.length) {
      f++;
      ws.getCell(f, 1).value = 'Resumen'; ws.getCell(f, 1).font = { bold: true, size: 12, color: { argb: AZUL } };
      for (const c of d.cifras) {
        f++;
        const a = ws.getCell(f, 1), b = ws.getCell(f, 2);
        a.value = texto(c.nombre, 80); a.border = bordes; a.fill = relleno(GRIS);
        b.value = c.tipo === 'texto' ? texto(c.valor) : num(c.valor);
        b.numFmt = c.tipo === 'dinero' ? DINERO : '#,##0.##';
        b.font = { bold: true, size: 13, color: { argb: 'FF' + (COLORES[c.color] || '1F2023') } };
        b.alignment = { horizontal: 'right' }; b.border = bordes; b.fill = relleno(GRIS);
      }
    }
    // Las gráficas del PDF van en Excel como tablitas con su porcentaje.
    for (const g of d.graficas.filter((x) => x.datos.length)) {
      const total = g.datos.reduce((s, x) => s + (num(x.valor) || 0), 0);
      const t = {
        titulo: g.titulo,
        columnas: [{ titulo: g.etiqueta || 'Concepto' }, { titulo: g.nombreValor || 'Total', tipo: g.dinero ? 'dinero' : 'numero' }, { titulo: '% del total', tipo: 'porc' }],
        filas: g.datos.map((x) => [x.nombre, num(x.valor), total ? (num(x.valor) || 0) / total : null]),
        total: g.tipo === 'dona'
      };
      anchoColumnas(ws, t.columnas, t.filas);
      f = tablaExcel(ws, f + 2, t).fin;
    }
    for (const t of enResumen) { anchoColumnas(ws, t.columnas, t.filas); f = tablaExcel(ws, f + 2, t).fin; }
    const maxCols = Math.max(4, ...enResumen.map((t) => t.columnas.length), d.graficas.length ? 3 : 2);
    encabezadoHoja(ws, negocio, d, maxCols);
  }

  const usados = new Set(['Resumen']);
  for (const t of d.tablas.filter((x) => x.hoja)) {
    let nombre = texto(t.hoja, 28).replace(/[\\/?*[\]:]/g, ' ').trim() || 'Datos';
    for (let k = 2; usados.has(nombre); k++) nombre = `${nombre.slice(0, 25)} ${k}`;
    usados.add(nombre);
    const ws = wb.addWorksheet(nombre, { views: [{ showGridLines: false }] });
    encabezadoHoja(ws, negocio, d, t.columnas.length, t.titulo || d.titulo);
    anchoColumnas(ws, t.columnas, t.filas);
    const r = tablaExcel(ws, 4, { ...t, tituloEnHoja: false });
    ws.views = [{ state: 'frozen', ySplit: r.filaCab, showGridLines: false }];
    if (t.filas.length) ws.autoFilter = { from: { row: r.filaCab, column: 1 }, to: { row: r.filaCab, column: t.columnas.length } };
    ws.pageSetup = { ...ajustePagina, orientation: t.columnas.length > 7 ? 'landscape' : 'portrait', printTitlesRow: `${r.filaCab}:${r.filaCab}` };
  }
  if (!wb.worksheets.length) wb.addWorksheet('Resumen');
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------------- PDF ----------------
// Las letras estándar del PDF no traen emojis ni algunos símbolos: se quitan para que no salgan cuadritos.
const limpiar = (v) => String(v == null ? '' : v)
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u2212/g, '-')
  .replace(/[^\x20-\x7E\xA0-\xFF\n·•€]/g, '').replace(/\s{2,}/g, ' ').trim();
const dinero = (n) => { const v = Number(n || 0); return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const dineroCorto = (n) => { const a = Math.abs(n), s = n < 0 ? '-$' : '$'; return a >= 1000000 ? s + (a / 1000000).toFixed(1) + ' M' : (a >= 1000 ? s + (a / 1000).toFixed(1) + ' mil' : dinero(n)); };
const numeroTxt = (n) => Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 3 });

function textoCelda(v, tipo) {
  if (v == null || v === '') return '—';
  if (tipo === 'dinero') { const n = num(v); return n == null ? limpiar(v) : dinero(n); }
  if (tipo === 'numero') { const n = num(v); return n == null ? limpiar(v) : numeroTxt(n); }
  if (tipo === 'porc') { const n = num(v); return n == null ? limpiar(v) : (n * 100).toFixed(1) + '%'; }
  if (tipo === 'fecha' || tipo === 'fechaCorta') {
    const f = fechaLocal(v);
    if (!f) return limpiar(v);
    const p = (x) => String(x).padStart(2, '0');
    const base = `${p(f.getUTCDate())}/${p(f.getUTCMonth() + 1)}/${f.getUTCFullYear()}`;
    return tipo === 'fecha' ? `${base} ${p(f.getUTCHours())}:${p(f.getUTCMinutes())}` : base;
  }
  return limpiar(v);
}

async function generarPdf(desc, negocio) {
  const d = validar(desc);
  d.tablas = recortarParaPdf(d.tablas);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 40, bufferPages: true, info: { Title: limpiar(d.titulo), Author: 'Compoint Punto' } });
    const partes = [];
    doc.on('data', (b) => partes.push(b));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    const X0 = 40, W = doc.page.width - 80, ABAJO = () => doc.page.height - 60;

    const cabecera = () => {
      doc.rect(0, 0, doc.page.width, 66).fill(C.azul);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(17).text(limpiar(negocio), X0, 16, { width: W - 110, lineBreak: false, ellipsis: true });
      doc.font('Helvetica').fontSize(10.5).text(limpiar([d.titulo, d.periodo].filter(Boolean).join('  ·  ')), X0, 40, { width: W, lineBreak: false, ellipsis: true });
      doc.fontSize(9).text('Compoint Punto', X0, 20, { width: W, align: 'right' });
      doc.fillColor(C.texto);
      doc.y = 84;
    };
    const asegurar = (alto) => { if (doc.y + alto > ABAJO()) { doc.addPage(); cabecera(); } };
    const tituloSeccion = (t) => {
      asegurar(40);
      doc.moveDown(0.5);
      doc.font('Helvetica-Bold').fontSize(12).fillColor(C.azul).text(limpiar(t), X0, doc.y, { width: W });
      doc.moveTo(X0, doc.y + 2).lineTo(X0 + W, doc.y + 2).lineWidth(1).strokeColor(C.borde).stroke();
      doc.y += 8; doc.fillColor(C.texto);
    };

    const tarjetas = (lista) => {
      const porFila = Math.min(4, lista.length), gap = 10, w = (W - gap * (porFila - 1)) / porFila, h = 56;
      for (let i = 0; i < lista.length; i += porFila) {
        asegurar(h + 8);
        const y = doc.y;
        lista.slice(i, i + porFila).forEach((c, k) => {
          const x = X0 + k * (w + gap), color = c.color ? '#' + (COLORES[c.color] || '2E75B6') : C.azul2;
          doc.roundedRect(x, y, w, h, 6).fill(C.gris);
          doc.rect(x, y, 4, h).fill(color);
          const nombre = limpiar(c.nombre);
          doc.fillColor(C.tenue).font('Helvetica').fontSize(nombre.length > 24 ? 7.5 : 9).text(nombre, x + 12, y + 9, { width: w - 18, height: 11, lineBreak: false, ellipsis: true });
          const valor = c.tipo === 'dinero' ? dinero(num(c.valor)) : (c.tipo === 'texto' ? limpiar(c.valor) : numeroTxt(num(c.valor)));
          doc.fillColor(c.color ? color : C.texto).font('Helvetica-Bold').fontSize(valor.length > 14 ? 12 : 15).text(valor, x + 12, y + 26, { width: w - 18, lineBreak: false, ellipsis: true });
        });
        doc.y = y + h + 8;
      }
      doc.fillColor(C.texto);
    };

    const barras = (g) => {
      const datos = g.datos.map((x) => ({ nombre: limpiar(x.nombre), valor: num(x.valor) || 0 }));
      if (!datos.length) return;
      const h = 140; asegurar(h + 30);
      const y0 = doc.y + 4, ejeX = X0 + 50, ancho = W - 54;
      const max = Math.max(...datos.map((x) => x.valor), 0) * 1.1 || 1;
      const fmt = g.dinero ? dineroCorto : numeroTxt;
      doc.font('Helvetica').fontSize(7).fillColor(C.tenue);
      for (let k = 0; k <= 4; k++) {
        const y = y0 + h - (h * k) / 4;
        doc.moveTo(ejeX, y).lineTo(ejeX + ancho, y).lineWidth(0.5).strokeColor('#E5E7EB').stroke();
        doc.text(fmt((max / 4) * k), X0, y - 3, { width: 46, align: 'right' });
      }
      const paso = ancho / datos.length, bw = Math.max(2, paso * 0.62);
      const cadaCuanto = Math.ceil(datos.length / 16);
      datos.forEach((x, i) => {
        const bh = (Math.max(x.valor, 0) / max) * h, xx = ejeX + i * paso + (paso - bw) / 2;
        doc.rect(xx, y0 + h - bh, bw, bh).fill(C.azul2);
        if (i % cadaCuanto === 0) doc.fillColor(C.tenue).fontSize(7).text(x.nombre, xx - 10, y0 + h + 4, { width: bw + 20, align: 'center', lineBreak: false, ellipsis: true });
      });
      doc.fillColor(C.texto); doc.y = y0 + h + 18;
    };

    const dona = (g, x, y, r) => {
      const datos = g.datos.map((v) => ({ nombre: limpiar(v.nombre), valor: Math.max(num(v.valor) || 0, 0) })).filter((v) => v.valor > 0).slice(0, 7);
      const total = datos.reduce((s, v) => s + v.valor, 0);
      if (!total) return y;
      let ang = -Math.PI / 2;
      datos.forEach((v, i) => {
        const a2 = ang + (v.valor / total) * Math.PI * 2;
        doc.save().moveTo(x, y);
        for (let k = 0; k <= 40; k++) { const a = ang + ((a2 - ang) * k) / 40; doc.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)); }
        doc.closePath().fill(PALETA[i % PALETA.length]).restore();
        ang = a2;
      });
      doc.circle(x, y, r * 0.58).fill('#FFFFFF');
      doc.fillColor(C.texto).font('Helvetica-Bold').fontSize(9.5).text(g.dinero ? dineroCorto(total) : numeroTxt(total), x - r, y - 5, { width: r * 2, align: 'center' });
      let ly = y - r + 2;
      datos.forEach((v, i) => {
        doc.rect(x + r + 14, ly, 9, 9).fill(PALETA[i % PALETA.length]);
        doc.fillColor(C.texto).font('Helvetica').fontSize(8.5).text(v.nombre, x + r + 28, ly, { width: 120, lineBreak: false, ellipsis: true });
        doc.font('Helvetica-Bold').text(`${((v.valor / total) * 100).toFixed(0)}%  ·  ${g.dinero ? dinero(v.valor) : numeroTxt(v.valor)}`, x + r + 28, ly + 10, { width: 140, lineBreak: false });
        ly += 26;
      });
      return Math.max(y + r, ly);
    };

    const barrasH = (g, x, y, w) => {
      const datos = g.datos.map((v) => ({ nombre: limpiar(v.nombre), valor: num(v.valor) || 0 })).slice(0, 10);
      const max = Math.max(...datos.map((v) => Math.abs(v.valor)), 0) || 1, etiqueta = Math.min(130, w * 0.42);
      datos.forEach((v, i) => {
        const yy = y + i * 18, bw = Math.max(1, ((w - etiqueta - 58) * Math.abs(v.valor)) / max);
        doc.fillColor(C.texto).font('Helvetica').fontSize(8).text(v.nombre, x, yy + 2, { width: etiqueta - 6, lineBreak: false, ellipsis: true });
        // Los negativos (ej. faltantes de caja) van en rojo.
        doc.rect(x + etiqueta, yy, bw, 11).fill(v.valor < 0 ? '#C62828' : (g.color ? '#' + (COLORES[g.color] || '2E75B6') : PALETA[0]));
        doc.fillColor(C.texto).font('Helvetica-Bold').fontSize(8).text(g.dinero ? dineroCorto(v.valor) : numeroTxt(v.valor), x + etiqueta + bw + 4, yy + 2, { lineBreak: false });
      });
      return y + datos.length * 18;
    };

    const tablaPdf = (t) => {
      const cols = t.columnas;
      const pesos = cols.map((c) => c.ancho || ({ fecha: 16, fechaCorta: 11, dinero: 13, numero: 10, porc: 9 }[c.tipo] || 18));
      const suma = pesos.reduce((s, p) => s + p, 0), anchos = pesos.map((p) => (p / suma) * W);
      const tam = cols.length > 8 ? 7 : 8.5, h = cols.length > 8 ? 15 : 17;
      const der = (c) => ['dinero', 'numero', 'porc'].includes(c.tipo);
      const fila = (valores, estilo) => {
        if (doc.y + h > ABAJO()) { doc.addPage(); cabecera(); if (estilo !== 'cab') fila(cols.map((c) => limpiar(c.titulo)), 'cab'); }
        const y = doc.y;
        if (estilo === 'cab') doc.rect(X0, y, W, h).fill(C.azul);
        else if (estilo === 'total') doc.rect(X0, y, W, h).fill('#DCE8F5');
        else if (estilo === 'par') doc.rect(X0, y, W, h).fill(C.gris);
        let x = X0;
        valores.forEach((v, i) => {
          doc.fillColor(estilo === 'cab' ? '#FFFFFF' : C.texto).font(estilo === 'cab' || estilo === 'total' ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam)
            .text(String(v), x + 4, y + (h - tam) / 2, { width: anchos[i] - 8, align: der(cols[i]) ? 'right' : 'left', lineBreak: false, ellipsis: true });
          x += anchos[i];
        });
        doc.y = y + h;
      };
      asegurar(h * 4 + 40); // que el título no se quede solo al final de la hoja
      if (t.titulo) tituloSeccion(t.titulo);
      fila(cols.map((c) => limpiar(c.titulo)), 'cab');
      if (!t.filas.length) { doc.font('Helvetica').fontSize(9).fillColor(C.tenue).text('Sin datos en este periodo', X0 + 4, doc.y + 4); doc.y += 18; return; }
      t.filas.forEach((f, k) => fila(cols.map((c, i) => textoCelda(Array.isArray(f) ? f[i] : null, c.tipo)), k % 2 ? 'par' : ''));
      if (t.total) {
        const tot = Array.isArray(t.total)
          ? cols.map((c, i) => (i === 0 ? limpiar(t.total[0] || 'TOTAL') : (t.total[i] == null || t.total[i] === '' ? '' : textoCelda(t.total[i], c.tipo))))
          : cols.map((c, i) => {
            if (i === 0) return 'TOTAL';
            if (c.tipo === 'dinero' || (c.tipo === 'numero' && c.sumar !== false)) return textoCelda(t.filas.reduce((s, f) => s + (num(f[i]) || 0), 0), c.tipo);
            return '';
          });
        fila(tot, 'total');
      }
      if (t.nota) { doc.font('Helvetica-Oblique').fontSize(8.5).fillColor(C.tenue).text(limpiar(t.nota), X0, doc.y + 4, { width: W }); doc.y += 6; }
      doc.fillColor(C.texto);
    };

    // ---- Armado ----
    cabecera();
    if (d.cifras.length) tarjetas(d.cifras);
    // Gráficas: las de barras van a todo lo ancho; dona y barrasH se acomodan de dos en dos.
    // Una gráfica sin nada (todo en cero) no se dibuja: solo ocupa lugar.
    const conDatos = (g) => g.datos.some((x) => Math.abs(num(x.valor) || 0) > 0);
    const anchas = d.graficas.filter((g) => g.tipo === 'barras' && conDatos(g));
    const chicas = d.graficas.filter((g) => g.tipo !== 'barras' && conDatos(g));
    for (const g of anchas) { tituloSeccion(g.titulo || ''); barras(g); }
    for (let i = 0; i < chicas.length; i += 2) {
      const par = chicas.slice(i, i + 2);
      asegurar(210);
      doc.moveDown(0.5);
      const yT = doc.y, mitad = (W - 20) / 2;
      par.forEach((g, k) => {
        doc.font('Helvetica-Bold').fontSize(12).fillColor(C.azul).text(limpiar(g.titulo || ''), X0 + k * (mitad + 20), yT, { width: mitad, lineBreak: false, ellipsis: true });
      });
      doc.moveTo(X0, yT + 16).lineTo(X0 + W, yT + 16).lineWidth(1).strokeColor(C.borde).stroke();
      const y = yT + 26;
      let fin = y;
      par.forEach((g, k) => {
        const x = X0 + k * (mitad + 20);
        fin = Math.max(fin, g.tipo === 'dona' ? dona(g, x + 58, y + 58, 54) + 4 : barrasH(g, x, y, mitad));
      });
      doc.y = fin + 6; doc.fillColor(C.texto);
    }
    for (const t of d.tablas) {
      if (t.paginaNueva && doc.y > 120) { doc.addPage(); cabecera(); }
      tablaPdf(t);
    }

    const paginas = doc.bufferedPageRange();
    const generado = ahoraTexto();
    for (let i = 0; i < paginas.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // el pie va abajo del margen: sin esto pdfkit abriría hojas en blanco
      doc.font('Helvetica').fontSize(8).fillColor(C.tenue)
        .text(`Generado el ${generado}  ·  Compoint Punto  ·  Página ${i + 1} de ${paginas.count}`, X0, doc.page.height - 30, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

function nombreArchivo(desc, ext) {
  const base = String((desc && desc.archivo) || (desc && desc.titulo) || 'reporte')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'reporte';
  return `${base}.${ext}`;
}

module.exports = { generarExcel, generarPdf, nombreArchivo, _fechaLocal: fechaLocal, _limpiar: limpiar };

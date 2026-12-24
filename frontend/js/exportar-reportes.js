// Descarga de reportes en Excel (.xlsx bien acomodado) y PDF (con gráficas).
// Cada pantalla arma la DESCRIPCIÓN de su reporte (lo que ya muestra) y llama exportarReporte('xlsx'|'pdf', descripcion).
// El archivo lo arma el servidor (backend/routes/exportar.js), igual en la nube y en el programa de Windows.
// Formato de la descripción: ver backend/utils/reporteArchivo.js.

let exportandoReporte = false;

async function exportarReporte(formato, descripcion) {
  if (exportandoReporte) return;
  if (!descripcion) return;
  exportandoReporte = true;
  const aviso = typeof mostrarToast === 'function' ? mostrarToast : () => {};
  aviso(formato === 'pdf' ? 'Armando el PDF…' : 'Armando el Excel…', 'info');
  try {
    const usuario = typeof getUsuario === 'function' ? getUsuario() : null;
    const suc = typeof sucursalSeleccionada === 'function' ? sucursalSeleccionada() : null;
    const resp = await fetch(`${API_URL}/exportar/${formato}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`,
        ...(usuario && (usuario.rol === 'jefe_general' || usuario.multi_sucursal) && suc ? { 'X-Sucursal-Id': suc } : {})
      },
      body: JSON.stringify(descripcion)
    });
    if (!resp.ok) {
      let msg = 'No se pudo armar el archivo';
      try { msg = (await resp.json()).error || msg; } catch (e) { /* sin detalle */ }
      throw new Error(msg);
    }
    const blob = await resp.blob();
    const nombre = (/filename="([^"]+)"/.exec(resp.headers.get('content-disposition') || '') || [])[1] || `reporte.${formato}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    aviso(formato === 'pdf' ? 'PDF descargado' : 'Excel descargado', 'exito');
  } catch (err) {
    aviso(err.message === 'Failed to fetch' ? 'Sin conexión: no se pudo armar el archivo' : err.message, 'error');
  } finally {
    exportandoReporte = false;
  }
}

// 'AAAA-MM-DD' → 'DD/MM/AAAA'
function fechaMxReporte(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
}
function periodoReporte(desde, hasta) {
  if (!desde && !hasta) return '';
  if (!hasta || desde === hasta) return fechaMxReporte(desde || hasta);
  return `del ${fechaMxReporte(desde)} al ${fechaMxReporte(hasta)}`;
}
// Nombre de archivo: «ventas-2026-12-01-al-2026-12-15»
function archivoReporte(base, desde, hasta) {
  return [base, desde, hasta && hasta !== desde ? `al-${hasta}` : ''].filter(Boolean).join('-');
}

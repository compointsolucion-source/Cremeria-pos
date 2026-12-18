const express = require('express');
const router = express.Router();
const pool = require('../db');
const { verificarToken, requiereRol, requiereSucursalId, tienePermiso } = require('../middleware/auth');
// «Hoy» es el día del negocio (de medianoche a medianoche en México), no el del servidor: ver utils/diaNegocio.js.
const { TZ_NEGOCIO, sqlHoraLocal, rangoDelNegocio } = require('../utils/diaNegocio');

// Dashboard consolidado, solo para jefe_general: suma todas las sucursales
// ACTIVAS en un solo vistazo, sin tener que entrar una por una. Se define
// ANTES del router.use(...) de abajo (y trae su propio verificarToken) a
// propósito: esta ruta no debe exigir una sucursal seleccionada — es
// justo lo contrario, ve todas a la vez.
router.get('/general', verificarToken, requiereRol('jefe_general'), async (req, res) => {
  try {
    const { desde: inicioHoy, hasta: finHoy } = await rangoDelNegocio();

    const porSucursal = await pool.query(
      `SELECT
         s.id, s.nombre,
         COALESCE(v.total, 0) AS ventas_hoy,
         COALESCE(v.num_tickets, 0) AS tickets_hoy,
         COALESCE(f.total, 0) AS fiado_total,
         COALESCE(b.bajos, 0) AS stock_bajo_count,
         COALESCE(b.agotados, 0) AS agotados_count
       FROM sucursales s
       LEFT JOIN (
         SELECT sucursal_id, SUM(total) AS total, COUNT(*) AS num_tickets
         FROM tickets
         WHERE estado = 'pagado' AND fecha_pago BETWEEN $1 AND $2
         GROUP BY sucursal_id
       ) v ON v.sucursal_id = s.id
       LEFT JOIN (
         SELECT sucursal_id, SUM(saldo_actual) AS total
         FROM clientes WHERE activo = true
         GROUP BY sucursal_id
       ) f ON f.sucursal_id = s.id
       LEFT JOIN (
         SELECT p.sucursal_id,
           COUNT(*) FILTER (WHERE i.existencia_actual <= i.stock_minimo AND i.existencia_actual > 0) AS bajos,
           COUNT(*) FILTER (WHERE i.existencia_actual <= 0) AS agotados
         FROM inventario i JOIN productos p ON i.producto_id = p.id
         WHERE p.activo = true
         GROUP BY p.sucursal_id
       ) b ON b.sucursal_id = s.id
       WHERE s.activo = true
       ORDER BY s.nombre ASC`,
      [inicioHoy, finHoy]
    );

    const totales = porSucursal.rows.reduce((acc, fila) => {
      acc.ventas_hoy += parseFloat(fila.ventas_hoy);
      acc.tickets_hoy += parseInt(fila.tickets_hoy, 10);
      acc.fiado_total += parseFloat(fila.fiado_total);
      acc.stock_bajo_count += parseInt(fila.stock_bajo_count, 10);
      acc.agotados_count += parseInt(fila.agotados_count, 10);
      return acc;
    }, { ventas_hoy: 0, tickets_hoy: 0, fiado_total: 0, stock_bajo_count: 0, agotados_count: 0 });

    res.json({ sucursales: porSucursal.rows, totales });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al generar el dashboard general' });
  }
});

// Toda ruta DE AQUÍ EN ADELANTE ya filtra por sucursal — se resuelve una
// sola vez aquí (req.sucursalId) en vez de repetirlo en cada endpoint.
router.use(verificarToken, requiereSucursalId);

// Resumen del Inicio. Utilidad, costos, fiado y quién debe son datos del negocio: solo los ve
// quien tiene permiso de reportes (dueño, gerente y jefe general siempre). A los demás se les
// manda la MISMA forma de respuesta pero con esos datos vacíos, para que la pantalla no truene.
router.get('/resumen', verificarToken, async (req, res) => {
  try {
    const sucursalId = req.sucursalId;
    const veDatosSensibles = tienePermiso(req.usuario, 'REPORTES_VER');
    const { desde: inicioHoy, hasta: finHoy } = await rangoDelNegocio();

    // Ventas de hoy + utilidad estimada
    const ventasHoy = await pool.query(
      `SELECT COALESCE(SUM(total),0) AS total, COUNT(*) AS num_tickets
       FROM tickets WHERE estado = 'pagado' AND sucursal_id = $1 AND fecha_pago BETWEEN $2 AND $3`,
      [sucursalId, inicioHoy, finHoy]
    );

    // Ganancia de hoy con la MISMA cuenta que el corte de caja (routes/turnos.js): lo vendido menos el
    // costo capturado en cada producto, menos descuentos del ticket y lo perdido en devoluciones.
    // Antes se usaba el promedio de las compras y no cuadraba con el corte.
    const gananciaHoy = !veDatosSensibles ? null : await pool.query(
      `SELECT
         (SELECT COALESCE(SUM(td.subtotal - COALESCE(td.descuento_monto,0)),0)
            FROM ticket_detalle td JOIN tickets t ON td.ticket_id = t.id
           WHERE t.estado = 'pagado' AND t.sucursal_id = $1 AND t.fecha_pago BETWEEN $2 AND $3) AS ventas_productos,
         (SELECT COALESCE(SUM(CASE WHEN p.precio_costo > 0 THEN (td.subtotal - COALESCE(td.descuento_monto,0)) - p.precio_costo * td.cantidad ELSE 0 END),0)
            FROM ticket_detalle td JOIN tickets t ON td.ticket_id = t.id LEFT JOIN productos p ON p.id = td.producto_id
           WHERE t.estado = 'pagado' AND t.sucursal_id = $1 AND t.fecha_pago BETWEEN $2 AND $3) AS ganancia_renglones,
         (SELECT COUNT(DISTINCT COALESCE(td.producto_id::text, td.nombre_producto))
            FROM ticket_detalle td JOIN tickets t ON td.ticket_id = t.id LEFT JOIN productos p ON p.id = td.producto_id
           WHERE t.estado = 'pagado' AND t.sucursal_id = $1 AND t.fecha_pago BETWEEN $2 AND $3
             AND td.tipo <> 'kit' AND (p.precio_costo IS NULL OR p.precio_costo <= 0)) AS sin_costo,
         (SELECT COALESCE(SUM(descuento_monto),0) FROM tickets
           WHERE estado = 'pagado' AND sucursal_id = $1 AND fecha_pago BETWEEN $2 AND $3) AS desc_tickets,
         (SELECT COALESCE(SUM(dd.monto_devuelto - CASE WHEN p.precio_costo > 0 THEN p.precio_costo * dd.cantidad_devuelta ELSE dd.monto_devuelto END),0)
            FROM devolucion_detalle dd JOIN devoluciones dv ON dv.id = dd.devolucion_id
            JOIN ticket_detalle d ON d.id = dd.ticket_detalle_id JOIN tickets t ON t.id = d.ticket_id
            LEFT JOIN productos p ON p.id = d.producto_id
           WHERE t.sucursal_id = $1 AND dv.fecha BETWEEN $2 AND $3) AS perdida_devoluciones`,
      [sucursalId, inicioHoy, finHoy]
    );

    // Ventas por hora de hoy (para la barra visual)
    const ventasPorHora = await pool.query(
      `SELECT EXTRACT(HOUR FROM ${sqlHoraLocal('fecha_pago', '$4')}) AS hora, COALESCE(SUM(total),0) AS total
       FROM tickets WHERE estado = 'pagado' AND sucursal_id = $1 AND fecha_pago BETWEEN $2 AND $3
       GROUP BY hora ORDER BY hora`,
      [sucursalId, inicioHoy, finHoy, TZ_NEGOCIO]
    );

    // Fiado total pendiente
    const fiadoTotal = !veDatosSensibles ? null : await pool.query(
      `SELECT COALESCE(SUM(saldo_actual),0) AS total FROM clientes WHERE sucursal_id = $1 AND activo = true`,
      [sucursalId]
    );

    // Stock bajo y agotados
    const stockBajo = await pool.query(
      `SELECT p.nombre, i.existencia_actual, i.stock_minimo
       FROM inventario i JOIN productos p ON i.producto_id = p.id
       WHERE p.sucursal_id = $1 AND p.activo = true AND i.existencia_actual <= i.stock_minimo AND i.existencia_actual > 0
       ORDER BY i.existencia_actual ASC LIMIT 10`,
      [sucursalId]
    );
    const agotados = await pool.query(
      `SELECT p.nombre, i.existencia_actual
       FROM inventario i JOIN productos p ON i.producto_id = p.id
       WHERE p.sucursal_id = $1 AND p.activo = true AND i.existencia_actual <= 0
       ORDER BY p.nombre ASC LIMIT 10`,
      [sucursalId]
    );

    // Créditos cercanos al límite (90% o más de su límite usado)
    const creditosCercaLimite = !veDatosSensibles ? null : await pool.query(
      `SELECT nombre, saldo_actual, limite_credito
       FROM clientes
       WHERE sucursal_id = $1 AND activo = true AND limite_credito > 0 AND saldo_actual >= (limite_credito * 0.9)
       ORDER BY (saldo_actual / NULLIF(limite_credito,0)) DESC LIMIT 10`,
      [sucursalId]
    );

    // Actividad reciente combinada: ventas, compras, abonos, ajustes de inventario
    const actividadReciente = await pool.query(
      `(
        SELECT 'venta' AS tipo, folio AS referencia, total AS monto, fecha_pago AS fecha
        FROM tickets WHERE estado = 'pagado' AND sucursal_id = $1
        ORDER BY fecha_pago DESC LIMIT 8
      )
      UNION ALL
      (
        SELECT 'compra' AS tipo, pr.nombre AS referencia, c.total AS monto, c.fecha
        FROM compras c JOIN proveedores pr ON c.proveedor_id = pr.id
        WHERE c.sucursal_id = $1 AND $2::boolean
        ORDER BY c.fecha DESC LIMIT 5
      )
      UNION ALL
      (
        SELECT 'abono' AS tipo, cl.nombre AS referencia, ca.monto, ca.fecha
        FROM creditos_abono ca JOIN clientes cl ON ca.cliente_id = cl.id
        WHERE cl.sucursal_id = $1 AND $2::boolean
        ORDER BY ca.fecha DESC LIMIT 5
      )
      UNION ALL
      (
        SELECT mi.tipo AS tipo, p.nombre AS referencia, mi.cantidad AS monto, mi.fecha
        FROM movimientos_inventario mi JOIN productos p ON mi.producto_id = p.id
        WHERE p.sucursal_id = $1 AND mi.tipo IN ('merma','ajuste_manual')
        ORDER BY mi.fecha DESC LIMIT 5
      )
      ORDER BY fecha DESC LIMIT 15`,
      [sucursalId, veDatosSensibles]
    );

    let utilidad = { ventas_productos: null, costo_estimado: null, ganancia: null };
    if (veDatosSensibles) {
      const g = gananciaHoy.rows[0];
      const r2 = (n) => Math.round(n * 100) / 100;
      const ventasProductos = r2(parseFloat(g.ventas_productos) - parseFloat(g.desc_tickets));
      const ganancia = r2(parseFloat(g.ganancia_renglones) - parseFloat(g.desc_tickets) - parseFloat(g.perdida_devoluciones));
      utilidad = {
        ventas_productos: ventasProductos, costo_estimado: r2(ventasProductos - ganancia), ganancia,
        productos_sin_costo: parseInt(g.sin_costo, 10) || 0 // estos no suman ganancia: falta capturar su costo
      };
    }

    res.json({
      ventas_hoy: ventasHoy.rows[0],
      utilidad_hoy: utilidad,
      ventas_por_hora: ventasPorHora.rows,
      fiado_total: veDatosSensibles ? parseFloat(fiadoTotal.rows[0].total) : null,
      stock_bajo: stockBajo.rows,
      agotados: agotados.rows,
      creditos_cerca_limite: veDatosSensibles ? creditosCercaLimite.rows : [],
      actividad_reciente: actividadReciente.rows,
      datos_restringidos: !veDatosSensibles
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al generar el resumen del dashboard' });
  }
});

module.exports = router;

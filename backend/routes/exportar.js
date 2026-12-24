// POST /api/exportar/xlsx  y  POST /api/exportar/pdf
// La pantalla manda la descripción del reporte (lo que ya está viendo) y aquí se arma el archivo bonito.
// No consulta ventas ni datos: solo da formato a lo que el usuario ya tiene en pantalla.
const express = require('express');
const router = express.Router();
const pool = require('../db');
const rateLimit = require('express-rate-limit');
const { verificarToken, requiereSucursalId } = require('../middleware/auth');
const { generarExcel, generarPdf, nombreArchivo } = require('../utils/reporteArchivo');

// Armar un archivo ocupa al servidor unos segundos: máximo 15 por minuto por usuario.
const limitador = rateLimit({
  windowMs: 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `u${req.usuario && req.usuario.id}`,
  message: { error: 'Estás bajando muchos reportes seguidos. Espera un minuto y vuelve a intentar.' }
});

router.post('/:formato', verificarToken, requiereSucursalId, limitador, async (req, res) => {
  const formato = req.params.formato;
  if (formato !== 'xlsx' && formato !== 'pdf') return res.status(404).json({ error: 'Formato no válido' });
  try {
    let negocio = 'Compoint Punto';
    const suc = Number(req.sucursalId) || null; // la sucursal que está viendo (jefe general / gerente de varias)
    try {
      const r = await pool.query(
        `SELECT COALESCE(NULLIF(TRIM(c.nombre_negocio), ''), s.nombre) AS nombre
           FROM sucursales s LEFT JOIN configuracion c ON c.sucursal_id = s.id
          WHERE ($1::int IS NULL OR s.id = $1) ORDER BY s.id LIMIT 1`,
        [suc]
      );
      if (r.rows[0] && r.rows[0].nombre) negocio = String(r.rows[0].nombre).slice(0, 80);
    } catch (e) { /* sin nombre: se usa «Compoint Punto» */ }

    const archivo = formato === 'xlsx' ? await generarExcel(req.body, negocio) : await generarPdf(req.body, negocio);
    res.setHeader('Content-Type', formato === 'xlsx'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo(req.body, formato)}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(archivo);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error('Exportar reporte:', err);
    res.status(500).json({ error: 'No se pudo armar el archivo del reporte' });
  }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const pool = require('../db');
const { verificarToken, requiereRol, esGerenteMultiSucursal } = require('../middleware/auth');
const { registrarBitacora } = require('../utils/bitacora');

// Tope de sucursales de ESTA instalación. No está fijo en el código: lo da la
// licencia (el código de activación lleva cuántas sucursales se vendieron) y,
// si la licencia no lo indica, la variable de entorno MAX_SUCURSALES.
const { limiteSucursales } = require('../utils/licencia');

// Listar todas las sucursales — solo jefe_general tiene por qué ver esto
// (el resto del personal ya opera fijo en la suya).
// También la ve el «Gerente de sucursales» (solo para elegir con cuál trabajar; no crea ni edita).
router.get('/', verificarToken, (req, res, next) => (req.usuario.rol === 'jefe_general' || esGerenteMultiSucursal(req.usuario)) ? next() : res.status(403).json({ error: 'No tienes permiso para esta acción' }), async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM sucursales ORDER BY id ASC');
    res.json({ sucursales: result.rows, tope: await limiteSucursales() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener las sucursales' });
  }
});

// Dar de alta una sucursal nueva, respetando el tope de la instalación.
router.post('/', verificarToken, requiereRol('jefe_general'), async (req, res) => {
  try {
    const { nombre, direccion, telefono } = req.body;
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ error: 'El nombre de la sucursal es requerido' });
    }

    const tope = await limiteSucursales();
    const conteo = await pool.query('SELECT COUNT(*) FROM sucursales');
    if (parseInt(conteo.rows[0].count, 10) >= tope) {
      return res.status(400).json({ error: `Ya alcanzaste el máximo de ${tope} sucursales para esta licencia. Para agregar más, comunícate con Compoint.` });
    }

    const result = await pool.query(
      `INSERT INTO sucursales (nombre, direccion, telefono, activo)
       VALUES ($1, $2, $3, true) RETURNING *`,
      [nombre.trim(), direccion || null, telefono || null]
    );

    await registrarBitacora(pool, {
      usuario_id: req.usuario.id,
      accion: 'crear_sucursal',
      modulo: 'sucursales',
      referencia_id: result.rows[0].id,
      valor_nuevo: { nombre, direccion, telefono }
    });

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear la sucursal' });
  }
});

// Editar nombre/dirección/teléfono/estatus de una sucursal existente.
// Desactivar (activo=false) NO borra nada — solo la saca del selector y de
// los reportes consolidados, para poder "pausar" una sucursal sin perder su
// historial ni liberar su lugar en el tope a propósito.
router.put('/:id', verificarToken, requiereRol('jefe_general'), async (req, res) => {
  try {
    const { nombre, direccion, telefono, activo } = req.body;
    const campos = [];
    const valores = [];
    let i = 1;

    if (nombre !== undefined) { campos.push(`nombre = $${i++}`); valores.push(nombre.trim()); }
    if (direccion !== undefined) { campos.push(`direccion = $${i++}`); valores.push(direccion); }
    if (telefono !== undefined) { campos.push(`telefono = $${i++}`); valores.push(telefono); }
    if (activo !== undefined) { campos.push(`activo = $${i++}`); valores.push(!!activo); }

    if (campos.length === 0) {
      return res.status(400).json({ error: 'No hay nada que actualizar' });
    }

    valores.push(req.params.id);
    const result = await pool.query(
      `UPDATE sucursales SET ${campos.join(', ')} WHERE id = $${i} RETURNING *`,
      valores
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Sucursal no encontrada' });

    await registrarBitacora(pool, {
      usuario_id: req.usuario.id,
      accion: 'editar_sucursal',
      modulo: 'sucursales',
      referencia_id: req.params.id,
      valor_nuevo: req.body
    });

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al editar la sucursal' });
  }
});

module.exports = router;

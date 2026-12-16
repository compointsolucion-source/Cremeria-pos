const express = require('express');
const router = express.Router();
const pool = require('../db');
const { verificarToken, requiereRol, requierePermiso, tienePermiso, requiereSucursalId } = require('../middleware/auth');
const { registrarBitacora } = require('../utils/bitacora');

// Un código de barras para buscar en Open Food Facts: solo números, de 8 a 14 dígitos
// (EAN-8, UPC, EAN-13, GTIN-14). Así nunca se arma una dirección rara con lo que escriban.
const codigoBarrasPublico = (c) => (/^\d{8,14}$/.test(String(c || '').trim()) ? String(c).trim() : null);

// Toda ruta de este archivo ya filtra por sucursal — se resuelve una sola
// vez aquí (req.sucursalId) en vez de repetirlo en cada endpoint.
router.use(verificarToken, requiereSucursalId);

// Listar productos activos (para mostrador y admin). Soporta paginación
// opcional con ?limit=&offset= — si no se pasan, devuelve todo (compatibilidad
// con el Mostrador, que necesita el catálogo completo de una vez).
router.get('/', verificarToken, async (req, res) => {
  try {
    const { limit, offset } = req.query;
    let query = `SELECT p.*, c.nombre AS categoria_nombre,
         COALESCE(
           (SELECT json_agg(json_build_object('cantidad_minima', pr.cantidad_minima, 'precio_promocional', pr.precio_promocional) ORDER BY pr.cantidad_minima ASC)
            FROM promociones pr WHERE pr.producto_id = p.id AND pr.activo = true),
           '[]'::json
         ) AS promociones
       FROM productos p
       LEFT JOIN categorias c ON p.categoria_id = c.id
       WHERE p.sucursal_id = $1 AND p.activo = true
       ORDER BY p.favorito DESC, p.orden ASC, p.nombre ASC`;
    const valores = [req.sucursalId];

    if (limit) {
      valores.push(parseInt(limit));
      query += ` LIMIT $${valores.length}`;
      if (offset) {
        valores.push(parseInt(offset));
        query += ` OFFSET $${valores.length}`;
      }
    }

    const result = await pool.query(query, valores);

    if (limit) {
      const totalResult = await pool.query(
        'SELECT COUNT(*) FROM productos WHERE sucursal_id = $1 AND activo = true',
        [req.sucursalId]
      );
      res.json({ productos: result.rows, total: parseInt(totalResult.rows[0].count) });
    } else {
      res.json(result.rows);
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener productos' });
  }
});

// Listar categorías
router.get('/categorias', verificarToken, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM categorias ORDER BY orden ASC, nombre ASC');
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener categorías' });
  }
});

// Importación masiva desde Excel (formato: Código, Producto, P. Costo,
// P. Venta, P. Mayoreo, Existencia, Inv. Mínimo, Inv. Máximo, Departamento
// y, opcional, Tipo de venta e Imagen URL).
// El navegador ya convirtió el archivo a un arreglo de objetos — aquí solo
// se procesa: si el código de barras (o si no hay código, el nombre) ya
// existe, se ACTUALIZA; si no, se CREA. Los departamentos que no existan
// se crean solos. Filas sin nombre de producto se omiten (no hay nada que
// dar de alta) y se reportan como omitidas, no se inventan datos.
// Seguridad:
//  - Precios (venta, costo, mayoreo) de productos que YA existen solo se cambian si el
//    usuario tiene el permiso PRODUCTOS_PRECIO; si no, se ignoran esas columnas.
//  - La existencia de productos que YA existen solo se cambia si el usuario tiene
//    INVENTARIO_AJUSTAR y la fila trae la columna Existencia; la diferencia queda anotada
//    en el historial de movimientos de inventario. Si no, la existencia no se toca.
// % de ganancia sobre el costo, como lo muestra la ficha del producto: (precio − costo) / costo × 100.
// Sin costo o sin precio no hay %. La columna aguanta hasta 999.99 (costos de centavos darían más): ahí no se guarda.
function gananciaDeImportacion(costo, precio) {
  const c = Number(costo), p = Number(precio);
  if (!(c > 0) || !(p > 0)) return null;
  const g = Math.round(((p - c) / c) * 10000) / 100;
  return Number.isFinite(g) && g > -1000 && g < 1000 ? g : null;
}

router.post('/importar', verificarToken, requierePermiso('PRODUCTOS_CREAR'), async (req, res) => {
  try {
    const { productos } = req.body;
    if (!Array.isArray(productos) || productos.length === 0) {
      return res.status(400).json({ error: 'No se recibieron productos para importar' });
    }

    // Precarga TODO lo que ya existe en memoria de una sola vez, en vez de
    // consultar por cada fila (con 781 filas, la versión anterior hacía
    // miles de consultas una por una dentro de una sola transacción gigante
    // — muy lento, y si se cortaba a la mitad se perdía todo el progreso
    // por ser todo-o-nada). Con esto son solo 2 consultas de precarga.
    const categoriasExistentes = await pool.query('SELECT id, LOWER(nombre) AS nombre_lower FROM categorias');
    const categoriasCache = {};
    categoriasExistentes.rows.forEach(c => { categoriasCache[c.nombre_lower] = c.id; });

    const productosExistentes = await pool.query('SELECT id, codigo_barras, LOWER(nombre) AS nombre_lower FROM productos WHERE sucursal_id = $1 AND activo = true', [req.sucursalId]);
    const porCodigo = {}, porNombre = {};
    productosExistentes.rows.forEach(p => {
      if (p.codigo_barras) porCodigo[p.codigo_barras] = p.id;
      porNombre[p.nombre_lower] = { id: p.id, codigo: p.codigo_barras || null };
    });

    const puedePrecios = tienePermiso(req.usuario, 'PRODUCTOS_PRECIO');
    const puedeAjustarStock = tienePermiso(req.usuario, 'INVENTARIO_AJUSTAR');
    let creados = 0, actualizados = 0, omitidos = 0, escalonesGuardados = 0, escalonesOmitidos = 0;
    const errores = [];
    const TAMANO_LOTE = 100;

    // Se procesa por lotes de 100 filas, con su propio BEGIN/COMMIT cada
    // uno — así, si algo falla o se corta a mitad del archivo, los lotes
    // ya confirmados NO se pierden (solo se perdería el lote en curso).
    for (let inicio = 0; inicio < productos.length; inicio += TAMANO_LOTE) {
      const lote = productos.slice(inicio, inicio + TAMANO_LOTE);
      const conexion = await pool.connect();
      try {
        await conexion.query('BEGIN');

        for (const fila of lote) {
          const nombre = (fila.nombre || '').trim();
          if (!nombre) { omitidos++; continue; }

          const codigo_barras = (fila.codigo_barras || '').trim() || null;
          const precio_costo = fila.precio_costo || null;
          const precio = fila.precio || null;
          const precio_mayoreo = fila.precio_mayoreo || null;
          // ¿La fila trae una existencia válida (número de 0 en adelante)? Si no, se toma 0 para los nuevos.
          const existenciaNum = Number(fila.existencia);
          const traeExistencia = fila.existencia !== undefined && fila.existencia !== null && fila.existencia !== ''
            && Number.isFinite(existenciaNum) && existenciaNum >= 0;
          const existencia = traeExistencia ? existenciaNum : 0;
          const stock_minimo = fila.stock_minimo || 0;
          const stock_maximo = fila.stock_maximo || null;
          const departamentoNombre = (fila.departamento || '').trim();
          const imagen_url = (fila.imagen_url || '').trim() || null;
          // Columna opcional "Tipo de venta" del Excel: 'unidad' (por pieza) o
          // 'peso' (a granel). Si viene vacía o con otra cosa, a los productos
          // NUEVOS se les pone 'peso' como siempre y a los que ya existen no se
          // les toca (así un Excel viejo, sin esa columna, no cambia nada).
          const tipoVentaExcel = ['peso', 'unidad'].includes(fila.tipo_venta) ? fila.tipo_venta : null;
          const nombreLower = nombre.toLowerCase();

          let categoria_id = null;
          if (departamentoNombre && departamentoNombre !== '- Sin Departamento -') {
            const claveDepto = departamentoNombre.toLowerCase();
            if (categoriasCache[claveDepto]) {
              categoria_id = categoriasCache[claveDepto];
            } else {
              const nueva = await conexion.query('INSERT INTO categorias (nombre) VALUES ($1) RETURNING id', [departamentoNombre]);
              categoria_id = nueva.rows[0].id;
              categoriasCache[claveDepto] = categoria_id;
            }
          }

          // Búsqueda en memoria (ya no en la base de datos) por código, y
          // si no, por nombre exacto.
          // Por nombre SOLO si no chocan los códigos: dos productos con el mismo nombre pero
          // código distinto (ej. dos «CABLE CAL 12» de marcas distintas) son productos diferentes.
          let productoId = (codigo_barras && porCodigo[codigo_barras]) || null;
          let ponerCodigo = null;
          if (!productoId && porNombre[nombreLower]) {
            const mismoNombre = porNombre[nombreLower];
            if (!codigo_barras || !mismoNombre.codigo) {
              productoId = mismoNombre.id;
              if (codigo_barras && !mismoNombre.codigo) ponerCodigo = codigo_barras; // le faltaba código: se le pone el del Excel
            }
          }

          const yaExistia = !!productoId;
          if (productoId) {
            await conexion.query(
              `UPDATE productos SET
                precio = COALESCE($1, precio), precio_costo = COALESCE($2, precio_costo),
                precio_mayoreo = COALESCE($3, precio_mayoreo), categoria_id = COALESCE($4, categoria_id),
                imagen_url = CASE WHEN (imagen_url IS NULL OR imagen_url = '') THEN COALESCE($6, imagen_url) ELSE imagen_url END,
                tipo_venta = COALESCE($7, tipo_venta),
                ganancia_porcentaje = COALESCE($8, ganancia_porcentaje),
                codigo_barras = COALESCE(codigo_barras, $9)
               WHERE id = $5`,
              [puedePrecios ? precio : null, puedePrecios ? precio_costo : null, puedePrecios ? precio_mayoreo : null,
               categoria_id, productoId, imagen_url, tipoVentaExcel, puedePrecios ? gananciaDeImportacion(precio_costo, precio) : null,
               ponerCodigo]
            );
            if (ponerCodigo) {
              porCodigo[ponerCodigo] = productoId;
              porNombre[nombreLower] = { id: productoId, codigo: ponerCodigo };
            }
            actualizados++;
          } else {
            const nuevoProducto = await conexion.query(
              `INSERT INTO productos (sucursal_id, nombre, precio, precio_costo, precio_mayoreo, categoria_id, codigo_barras, tipo_venta, usa_inventario, imagen_url, ganancia_porcentaje)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $9, true, $8, $10) RETURNING id`,
              [req.sucursalId, nombre, precio || 0, precio_costo, precio_mayoreo, categoria_id, codigo_barras, imagen_url, tipoVentaExcel || 'peso',
               gananciaDeImportacion(precio_costo, precio)]
            );
            productoId = nuevoProducto.rows[0].id;
            // Se registra en memoria de inmediato para que, si el archivo
            // repite este mismo código/nombre más adelante, se actualice
            // en vez de crear un duplicado dentro de la misma importación.
            if (codigo_barras) porCodigo[codigo_barras] = productoId;
            if (!porNombre[nombreLower]) porNombre[nombreLower] = { id: productoId, codigo: codigo_barras };
            creados++;
          }

          if (!yaExistia) {
            // Producto nuevo: nace con la existencia del archivo.
            await conexion.query(
              `INSERT INTO inventario (producto_id, existencia_actual, stock_minimo, stock_maximo)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (producto_id) DO UPDATE SET
                 existencia_actual = $2, stock_minimo = $3, stock_maximo = COALESCE($4, inventario.stock_maximo)`,
              [productoId, existencia, stock_minimo, stock_maximo]
            );
          } else {
            // Producto que ya existía: mínimo/máximo sí se actualizan; la existencia no se toca...
            const inv = await conexion.query(
              `INSERT INTO inventario (producto_id, existencia_actual, stock_minimo, stock_maximo)
               VALUES ($1, 0, $2, $3)
               ON CONFLICT (producto_id) DO UPDATE SET
                 stock_minimo = $2, stock_maximo = COALESCE($3, inventario.stock_maximo)
               RETURNING existencia_actual`,
              [productoId, stock_minimo, stock_maximo]
            );
            // ...salvo que el usuario pueda ajustar inventario y el archivo traiga la existencia:
            // entonces se pone la del archivo y la diferencia queda en el historial.
            const diferencia = Math.round((existencia - parseFloat(inv.rows[0].existencia_actual)) * 1000) / 1000;
            if (puedeAjustarStock && traeExistencia && diferencia !== 0) {
              await conexion.query('UPDATE inventario SET existencia_actual = $1 WHERE producto_id = $2', [existencia, productoId]);
              await conexion.query(
                `INSERT INTO movimientos_inventario (producto_id, tipo, cantidad, motivo, usuario_id)
                 VALUES ($1, $2, $3, $4, $5)`,
                [productoId, diferencia > 0 ? 'entrada_manual' : 'ajuste_manual', diferencia, 'Importación de Excel', req.usuario.id]
              );
            }
          }

          // Columna opcional "Escalones" (precios por cantidad), ej. "2:45.00; 6:40.00".
          // Solo con permiso de precios; cada escalón debe quedar más barato que el precio normal.
          const escalonesFila = leerEscalonesTexto(fila.escalones);
          if (escalonesFila.length && puedePrecios) {
            const precioActual = parseFloat((await conexion.query('SELECT precio FROM productos WHERE id = $1', [productoId])).rows[0].precio);
            for (const esc of escalonesFila) {
              if (!(esc.precio < precioActual)) { escalonesOmitidos++; continue; }
              await conexion.query('UPDATE promociones SET activo = false WHERE producto_id = $1 AND cantidad_minima = $2 AND activo = true', [productoId, esc.desde]);
              await conexion.query('INSERT INTO promociones (producto_id, cantidad_minima, precio_promocional) VALUES ($1, $2, $3)', [productoId, esc.desde, esc.precio]);
              escalonesGuardados++;
            }
          } else if (escalonesFila.length) {
            escalonesOmitidos += escalonesFila.length;
          }
        }

        await conexion.query('COMMIT');
      } catch (errLote) {
        await conexion.query('ROLLBACK').catch(() => {});
        console.error('Error en lote de importación:', errLote);
        const causa = errLote.code === '23505' ? 'hay un código de barras repetido' : 'revisa los datos de esas filas';
        errores.push(`Filas ${inicio + 1}-${inicio + lote.length}: no se pudieron guardar (${causa})`);
      } finally {
        conexion.release();
      }
    }

    await registrarBitacora(pool, {
      usuario_id: req.usuario.id,
      accion: 'importar_productos',
      modulo: 'productos',
      valor_nuevo: { total: productos.length, creados, actualizados, omitidos, escalones: escalonesGuardados, lotes_fallidos: errores.length }
    });

    res.json({ creados, actualizados, omitidos, errores, escalones: escalonesGuardados, escalones_omitidos: escalonesOmitidos });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al importar el archivo. Revisa el archivo e inténtalo de nuevo.' });
  }
});

// Buscar producto por código de barras (escaneo en mostrador)
router.get('/codigo/:codigo', verificarToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM productos WHERE codigo_barras = $1 AND sucursal_id = $2 AND activo = true',
      [req.params.codigo, req.sucursalId]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'No existe un producto con ese código' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar el producto' });
  }
});

// Busca un código de barras en Open Food Facts (base de datos pública y
// gratuita) para autocompletar nombre e imagen de un producto que NUNCA
// se ha dado de alta — típicamente refrescos, botanas y productos empacados
// con marca. No tiene nada que ver con TU catálogo; es solo para no escribir
// a mano productos comerciales conocidos. Si no lo encuentra, no es un error:
// simplemente no hay datos que autocompletar.
router.get('/buscar-externo/:codigo', verificarToken, async (req, res) => {
  const codigo = codigoBarrasPublico(req.params.codigo);
  if (!codigo) return res.status(400).json({ error: 'El código de barras debe tener solo números (de 8 a 14 dígitos)' });
  try {
    const respuesta = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(codigo)}.json`);
    const datos = await respuesta.json();

    if (datos.status !== 1 || !datos.product) {
      return res.status(404).json({ error: 'No se encontró este código en la base de datos pública' });
    }

    res.json({
      nombre: datos.product.product_name || datos.product.product_name_es || null,
      imagen_url: datos.product.image_url || datos.product.image_front_url || null
    });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: 'No se pudo consultar la base de datos externa en este momento' });
  }
});

// Cambia el tipo de venta (a granel/por pieza) de varios productos a la
// vez — pensado para corregir importaciones masivas donde todo se dio de
// alta igual por defecto y hay que repartir cuáles son cuáles.
router.post('/cambiar-tipo-venta-lote', verificarToken, requierePermiso('PRODUCTOS_EDITAR'), async (req, res) => {
  try {
    const { producto_ids, tipo_venta } = req.body;
    if (!Array.isArray(producto_ids) || producto_ids.length === 0) {
      return res.status(400).json({ error: 'Selecciona al menos un producto' });
    }
    if (!['peso', 'unidad'].includes(tipo_venta)) {
      return res.status(400).json({ error: 'Tipo de venta inválido' });
    }

    const result = await pool.query(
      'UPDATE productos SET tipo_venta = $1 WHERE id = ANY($2::int[]) AND sucursal_id = $3',
      [tipo_venta, producto_ids, req.sucursalId]
    );

    res.json({ actualizados: result.rowCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cambiar el tipo de venta' });
  }
});

// Lista de productos que tienen código de barras pero aún no tienen
// imagen — son los candidatos para completar con Open Food Facts.
router.get('/sin-imagen', verificarToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, nombre, codigo_barras FROM productos
       WHERE sucursal_id = $1 AND activo = true
         AND codigo_barras IS NOT NULL AND codigo_barras != ''
         AND (imagen_url IS NULL OR imagen_url = '')`,
      [req.sucursalId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar productos sin imagen' });
  }
});

// Busca en Open Food Facts la imagen de UN producto por su código de
// barras y la asigna si se encuentra. Se llama una vez por producto desde
// el frontend (no todos de golpe) para no saturar la base de datos pública
// externa ni el tiempo de espera del servidor.
router.post('/:id/actualizar-imagen-externa', verificarToken, requierePermiso('PRODUCTOS_EDITAR'), async (req, res) => {
  try {
    const productoResult = await pool.query(
      'SELECT id, codigo_barras, imagen_url FROM productos WHERE id = $1 AND sucursal_id = $2',
      [req.params.id, req.sucursalId]
    );
    if (productoResult.rows.length === 0) return res.status(404).json({ error: 'Producto no encontrado' });
    const producto = productoResult.rows[0];

    if (!producto.codigo_barras) {
      return res.json({ actualizado: false, motivo: 'Sin código de barras' });
    }
    const codigo = codigoBarrasPublico(producto.codigo_barras);
    if (!codigo) return res.json({ actualizado: false, motivo: 'Código de barras no comercial (no es de 8 a 14 números)' });

    const respuestaExterna = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(codigo)}.json`);
    const datosExternos = await respuestaExterna.json();

    if (datosExternos.status !== 1 || !datosExternos.product) {
      return res.json({ actualizado: false, motivo: 'No encontrado en Open Food Facts' });
    }

    const imagenEncontrada = datosExternos.product.image_url || datosExternos.product.image_front_url || null;
    if (!imagenEncontrada) {
      return res.json({ actualizado: false, motivo: 'Encontrado, pero sin foto disponible' });
    }

    await pool.query('UPDATE productos SET imagen_url = $1 WHERE id = $2', [imagenEncontrada, producto.id]);
    res.json({ actualizado: true });
  } catch (err) {
    console.error(err);
    res.status(502).json({ actualizado: false, motivo: 'Error al consultar la base de datos externa' });
  }
});

// Crear producto (solo dueño/gerente)
router.post('/', verificarToken, requierePermiso('PRODUCTOS_CREAR'), async (req, res) => {
  const conexion = await pool.connect();
  try {
    const {
      nombre, precio, categoria_id, imagen_url, favorito, orden, codigo_barras, tipo_venta,
      precio_costo, ganancia_porcentaje, precio_mayoreo, usa_inventario,
      existencia_inicial, stock_minimo, stock_maximo
    } = req.body;
    if (!nombre || !precio) {
      return res.status(400).json({ error: 'Nombre y precio son requeridos' });
    }
    if (tipo_venta && !['peso', 'unidad'].includes(tipo_venta)) {
      return res.status(400).json({ error: 'Tipo de venta inválido' });
    }

    await conexion.query('BEGIN');

    const result = await conexion.query(
      `INSERT INTO productos (
         sucursal_id, categoria_id, nombre, precio, imagen_url, favorito, orden, codigo_barras, tipo_venta,
         precio_costo, ganancia_porcentaje, precio_mayoreo, usa_inventario
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
      [
        req.sucursalId, categoria_id || null, nombre, precio, imagen_url || null, favorito || false,
        orden || 0, codigo_barras || null, tipo_venta || 'peso',
        precio_costo || null, ganancia_porcentaje || null, precio_mayoreo || null, usa_inventario !== false
      ]
    );
    const producto = result.rows[0];

    // Si se especificó una existencia inicial (o mínimo/máximo), crea el
    // registro de inventario de una vez — así no hay que ir a otra pantalla.
    if (usa_inventario !== false && (existencia_inicial !== undefined || stock_minimo !== undefined || stock_maximo !== undefined)) {
      await conexion.query(
        `INSERT INTO inventario (producto_id, existencia_actual, stock_minimo, stock_maximo)
         VALUES ($1, $2, $3, $4)`,
        [producto.id, existencia_inicial || 0, stock_minimo || 0, stock_maximo || null]
      );
    }

    await registrarBitacora(conexion, {
      usuario_id: req.usuario.id,
      accion: 'crear_producto',
      modulo: 'productos',
      referencia_id: producto.id,
      valor_nuevo: { nombre, precio, tipo_venta: tipo_venta || 'peso' }
    });

    await conexion.query('COMMIT');
    res.json(producto);
  } catch (err) {
    await conexion.query('ROLLBACK');
    console.error(err);
    if (err.code === '23505') return res.status(400).json({ error: await mensajeCodigoRepetido(req.body.codigo_barras, req.sucursalId, req.params.id) });
    res.status(500).json({ error: 'Error al crear producto' });
  } finally {
    conexion.release();
  }
});

// Editar producto
router.put('/:id', verificarToken, async (req, res) => {
  try {
    const {
      nombre, precio, categoria_id, imagen_url, favorito, orden, activo, codigo_barras, tipo_venta,
      precio_costo, ganancia_porcentaje, precio_mayoreo, usa_inventario
    } = req.body;

    const camposDistintosDePrecio = [nombre, categoria_id, imagen_url, favorito, orden, activo, codigo_barras, tipo_venta, precio_costo, ganancia_porcentaje, precio_mayoreo, usa_inventario]
      .some(campo => campo !== undefined);

    if (camposDistintosDePrecio && !tienePermiso(req.usuario, 'PRODUCTOS_EDITAR')) {
      return res.status(403).json({ error: 'No tienes el permiso "PRODUCTOS_EDITAR" para cambiar estos datos del producto.' });
    }
    if (precio !== undefined && !tienePermiso(req.usuario, 'PRODUCTOS_PRECIO') && !tienePermiso(req.usuario, 'PRODUCTOS_EDITAR')) {
      return res.status(403).json({ error: 'No tienes el permiso "PRODUCTOS_PRECIO" para cambiar el precio.' });
    }

    const result = await pool.query(
      `UPDATE productos SET
        nombre = COALESCE($1, nombre),
        precio = COALESCE($2, precio),
        categoria_id = $3,
        imagen_url = COALESCE($4, imagen_url),
        favorito = COALESCE($5, favorito),
        orden = COALESCE($6, orden),
        activo = COALESCE($7, activo),
        codigo_barras = $8,
        tipo_venta = COALESCE($9, tipo_venta),
        precio_costo = COALESCE($10, precio_costo),
        ganancia_porcentaje = COALESCE($11, ganancia_porcentaje),
        precio_mayoreo = COALESCE($12, precio_mayoreo),
        usa_inventario = COALESCE($13, usa_inventario)
       WHERE id = $14 AND sucursal_id = $15 RETURNING *`,
      [nombre, precio, categoria_id, imagen_url, favorito, orden, activo, codigo_barras || null, tipo_venta,
       precio_costo, ganancia_porcentaje, precio_mayoreo, usa_inventario, req.params.id, req.sucursalId]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Producto no encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    if (err.code === '23505') return res.status(400).json({ error: await mensajeCodigoRepetido(req.body.codigo_barras, req.sucursalId, req.params.id) });
    res.status(500).json({ error: 'Error al actualizar producto' });
  }
});

// Eliminar (desactivar) producto
router.delete('/:id', verificarToken, requiereRol('jefe_general', 'dueno', 'gerente'), async (req, res) => {
  try {
    await pool.query(
      'UPDATE productos SET activo = false WHERE id = $1 AND sucursal_id = $2',
      [req.params.id, req.sucursalId]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar producto' });
  }
});

// Mensaje claro cuando el código ya lo tiene otro producto ACTIVO de esta sucursal: dice cuál.
async function mensajeCodigoRepetido(codigo, sucursalId, idPropio) {
  try {
    const r = await pool.query(
      'SELECT nombre FROM productos WHERE codigo_barras = $1 AND sucursal_id = $2 AND activo = true AND id <> $3 LIMIT 1',
      [codigo, sucursalId, Number(idPropio) || 0]
    );
    if (r.rows.length) return `Ese código de barras ya lo tiene el producto «${r.rows[0].nombre}». Búscalo en la lista y edítalo.`;
  } catch (e) { /* si falla la consulta, se da el mensaje general */ }
  return 'Ese código de barras ya está en uso';
}

// Lee la columna "Escalones" del Excel: "2:45.00; 6:40.00" -> [{desde:2, precio:45}, {desde:6, precio:40}].
// Acepta ";" o "|" entre escalones y ":" o "=" entre cantidad y precio. Lo que no se entienda se ignora.
function leerEscalonesTexto(texto) {
  if (texto === undefined || texto === null) return [];
  const vistos = new Map();
  for (const parte of String(texto).split(/[;|]/)) {
    const m = /^\s*([0-9]+(?:[.,][0-9]+)?)\s*[:=]\s*\$?\s*([0-9]+(?:[.,][0-9]+)?)\s*$/.exec(parte);
    if (!m) continue;
    const desde = Math.round(parseFloat(m[1].replace(',', '.')) * 1000) / 1000;
    const precio = Math.round(parseFloat(m[2].replace(',', '.')) * 100) / 100;
    if (desde > 0 && precio > 0) vistos.set(desde, precio); // si se repite la cantidad, gana la última
  }
  return [...vistos].map(([desde, precio]) => ({ desde, precio })).sort((a, b) => a.desde - b.desde);
}

module.exports = router;
module.exports.gananciaDeImportacion = gananciaDeImportacion;
module.exports.leerEscalonesTexto = leerEscalonesTexto;

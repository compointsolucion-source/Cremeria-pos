-- El código de barras era ÚNICO EN TODA LA BASE: contaba productos borrados (activo = false) y los de
-- otras sucursales. Por eso salía «Ese código de barras ya está en uso» al dar de alta un producto
-- que se había borrado antes, o el mismo producto en otra sucursal.
-- Ahora solo no se puede repetir entre productos ACTIVOS de la MISMA sucursal (igual para kits).
ALTER TABLE productos DROP CONSTRAINT IF EXISTS productos_codigo_barras_key;
ALTER TABLE kits DROP CONSTRAINT IF EXISTS kits_codigo_barras_key;
CREATE UNIQUE INDEX IF NOT EXISTS productos_codigo_barras_sucursal_activo
  ON productos (sucursal_id, codigo_barras)
  WHERE activo = true AND codigo_barras IS NOT NULL AND codigo_barras <> '';
CREATE UNIQUE INDEX IF NOT EXISTS kits_codigo_barras_sucursal_activo
  ON kits (sucursal_id, codigo_barras)
  WHERE activo = true AND codigo_barras IS NOT NULL AND codigo_barras <> '';

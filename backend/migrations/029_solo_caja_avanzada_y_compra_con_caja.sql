-- 1) Configuración «Solo Caja Avanzada»: esconde Caja y Mostrador para que todo se cobre en Caja Avanzada
--    (así no se quedan tickets abiertos hechos en Mostrador que nadie cobró).
ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS solo_caja_avanzada boolean DEFAULT false NOT NULL;
-- 2) Compras pagadas con dinero de la caja: en qué turno salió el dinero (la salida queda en movimientos_caja).
ALTER TABLE compras ADD COLUMN IF NOT EXISTS pagado_caja_turno_id integer;

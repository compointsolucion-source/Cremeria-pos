-- Códigos de rescate (utils/rescate.js): Compoint los genera en su panel para el dueño que olvidó su contraseña
-- y no tiene correo guardado. Aquí solo se guarda la huella de cada código ya usado, para que sirva una sola vez.
-- No viaja con la sincronización (es de cada nube).
CREATE TABLE IF NOT EXISTS rescate_usados (
  huella TEXT PRIMARY KEY,
  usado_en TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Corrección de 0200. Las políticas read_ct_ops contienen subconsultas que PostgreSQL
-- evalúa con los privilegios de ct_ops, incluidas las ramas que no se cumplen para el actor:
--   producers   -> coffee_lots.producer_id
--   coffee_lots -> order_items(order_id, lot_id) JOIN orders(id)
--   order_items -> orders(id)
-- Sin estas columnas, private.guard_profile() fallaba con «permission denied for table orders»
-- al cambiar un rol, y también sin cambio de rol cuando el plan de PL/pgSQL pasaba a genérico.
-- Diseño 7.4: la lectura interna de ct_ops es la matriz «con acceso a las columnas necesarias».
-- Solo se concede SELECT por columna, el mínimo comprobado. Sin escrituras. Las filas siguen
-- filtradas por RLS forzada. tests/db/access.sql verifica la lista blanca exacta.
begin;
grant select(id) on public.orders to ct_ops;
grant select(order_id, lot_id) on public.order_items to ct_ops;
grant select(producer_id) on public.coffee_lots to ct_ops;
commit;

// Pruebas con dos conexiones sobre el clúster desechable de run.mjs. Sincronización por pg_locks, no por pausas.
// S05: dos administradores se dan de baja a la vez y dos altas simultáneas del mismo perfil.
// S20: cierre simultáneo de una reserva con dos claves distintas (confirmación y reversión del primero).
// No hace falta ninguna clave ni URL: recibe los ejecutables y el entorno del ejecutor.
import { spawn } from "node:child_process";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

export default async function concurrency({ bin, env, sql }) {
  const sessions = [];

  function open(name) {
    const child = spawn(bin("psql"), ["-X", "-qAt", "-v", "ON_ERROR_STOP=0", "-v", "VERBOSITY=verbose"], {
      env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    const session = { name, out: "", err: "", child, closed: new Promise(resolve => child.on("close", resolve)) };
    child.stdout.setEncoding("utf8").on("data", chunk => { session.out += chunk; });
    child.stderr.setEncoding("utf8").on("data", chunk => { session.err += chunk; });
    child.stdin.on("error", () => {});
    sessions.push(session);
    return session;
  }
  const send = (session, text) => session.child.stdin.write(text + "\n");
  async function until(condition, label, limit = 20000) {
    const start = Date.now();
    while (!condition()) {
      if (Date.now() - start > limit) {
        const detail = sessions.map(s => `[${s.name}] out=${s.out.trim()} err=${s.err.trim()}`).join("\n");
        throw new Error("Tiempo agotado esperando: " + label + "\n" + detail);
      }
      await sleep(40);
    }
  }
  const blocked = () => Number(sql("select count(*) from pg_locks where not granted")) > 0;
  async function finish(session) {
    send(session, "\\q");
    await session.closed;
  }
  const errorCode = session => /ERROR:\s+(\w{5}):/.exec(session.err)?.[1] ?? null;
  function check(valid, label) {
    if (!valid) throw new Error("Fallo de concurrencia: " + label);
    process.stdout.write("OK concurrencia: " + label + "\n");
  }
  const actor = (n, sid = "") =>
    `select test.claims(${n}${sid ? "," + sid : ""}); set role authenticated;`;

  try {
    // Preparación como propietario del clúster: usuarios de Auth ficticios para altas simultáneas.
    sql(`insert into auth.users(id,email,email_confirmed_at) values
      (test.id(10),'u10@example.invalid',now()),(test.id(11),'u11@example.invalid',now())`);

    // S05. Los dos únicos administradores activos se dan de baja a la vez: exactamente una baja se confirma.
    // Demuestra la propiedad (siempre queda un administrador activo). El mecanismo se aísla en el bloque siguiente.
    check(sql("select count(*) from public.profiles where role='admin' and is_active") === "2", "S05 parte de dos administradores");
    const a = open("A"), b = open("B");
    send(a, `begin; ${actor(1)} select public.cambiar_actividad(test.id(9),false); \\echo A_LISTA`);
    await until(() => a.out.includes("A_LISTA"), "A toma el bloqueo administrativo");
    send(b, `begin; ${actor(9)} select public.cambiar_actividad(test.id(1),false); \\echo B_FIN`);
    await until(blocked, "B espera el bloqueo administrativo");
    check(!b.out.includes("B_FIN"), "S05 la segunda baja espera a la primera");
    send(a, "commit; \\echo A_CONFIRMADA");
    await until(() => b.out.includes("B_FIN"), "B termina tras la confirmación de A");
    send(b, "rollback;");
    check(!a.err.includes("ERROR") && errorCode(b) === "42501" && /insufficient_privilege/.test(b.err),
      "S05 la segunda baja falla por insufficient_privilege tras releer el rol");
    check(sql("select string_agg(id::text, ',') from public.profiles where role='admin' and is_active") ===
      "00000000-0000-0000-0000-000000000001", "S05 queda exactamente un administrador activo");
    await finish(a); await finish(b);
    // Restaurar el segundo administrador sin pasar por la operación (solo clúster desechable).
    sql("set session_replication_role = replica; update public.profiles set is_active = true where id = test.id(9)");
    check(sql("select count(*) from public.profiles where role='admin' and is_active") === "2", "S05 estado restaurado");

    // S05. Aísla el bloqueo común de decisiones administrativas. En el cruce de bajas anterior, el FK de la
    // auditoría también deja un bloqueo de clave sobre el perfil del primer actor y serializa por filas;
    // aquí el bloqueo asesor es el único obstáculo: una operación sin relación de filas debe esperarlo.
    const l = open("L"), m = open("M");
    send(l, "begin; select pg_advisory_xact_lock(182715, 2); \\echo L_LISTA");
    await until(() => l.out.includes("L_LISTA"), "L toma el bloqueo asesor común");
    send(m, `begin; ${actor(1)} select public.cambiar_actividad(test.id(8),true); \\echo M_FIN`);
    await until(blocked, "M espera el bloqueo asesor común");
    check(!m.out.includes("M_FIN"), "S05 una decisión administrativa espera el bloqueo común");
    send(l, "commit;");
    await until(() => m.out.includes("M_FIN"), "M termina tras liberar el bloqueo");
    send(m, "rollback;");
    check(!l.err.includes("ERROR") && !m.err.includes("ERROR"), "S05 la decisión continúa sin error al liberarse el bloqueo");
    await finish(l); await finish(m);

    // S05. Dos altas simultáneas del mismo UUID desde dos sesiones del mismo administrador: un perfil y una auditoría.
    const alta = "select public.registrar_perfil(test.id(10),'Perfil ficticio 10','u10@example.invalid','buyer');";
    const c = open("C"), d = open("D");
    send(c, `begin; ${actor(1)} ${alta} \\echo C_LISTA`);
    await until(() => c.out.includes("C_LISTA"), "C registra el perfil");
    send(d, `begin; ${actor(1, 201)} ${alta} \\echo D_FIN`);
    await until(blocked, "D espera");
    send(c, "commit;");
    await until(() => d.out.includes("D_FIN"), "D termina");
    send(d, "commit;");
    check(!c.err.includes("ERROR") && !d.err.includes("ERROR"), "S05 alta repetida concurrente sin error");
    check(sql(`select count(*) from public.profiles where id = test.id(10)`) === "1"
      && sql(`select count(*) from public.audit_logs where entity_id = test.id(10)`) === "1",
      "S05 un solo perfil y una sola auditoría");
    await finish(c); await finish(d);
    const e = open("E");
    send(e, `begin; ${actor(1)} select public.registrar_perfil(test.id(10),'Perfil ficticio 10','u10@example.invalid','distributor'); \\echo E_FIN`);
    await until(() => e.out.includes("E_FIN"), "E termina");
    send(e, "rollback;");
    check(errorCode(e) === "42501" && sql(`select role from public.profiles where id = test.id(10)`) === "buyer",
      "S05 el reintento con otro rol se rechaza y no cambia el perfil");
    await finish(e);

    // S20. Dos cierres de la reserva 52 con claves distintas. Como propietario: aísla el índice one_closure.
    const cierre = (n, tipo) => `select test.mov(${n},'${tipo}',22,42,52,10);`;
    const f = open("F"), g = open("G");
    send(f, `begin; ${cierre(90, "release")} \\echo F_LISTA`);
    await until(() => f.out.includes("F_LISTA"), "F inserta el primer cierre");
    send(g, `begin; ${cierre(91, "dispatch")} \\echo G_FIN`);
    await until(blocked, "G espera la confirmación de F");
    send(f, "commit;");
    await until(() => g.out.includes("G_FIN"), "G termina");
    send(g, "rollback;");
    check(errorCode(g) === "23505" && /one_closure/.test(g.err), "S20 el segundo cierre falla por unicidad (one_closure)");
    check(sql("select count(*) from public.inventory_movements where reservation_id = test.id(52)") === "1"
      && sql("select movement_type from public.inventory_movements where reservation_id = test.id(52)") === "release",
      "S20 queda un solo cierre confirmado");
    sql("delete from public.inventory_movements where id = test.id(90)");
    await finish(f); await finish(g);

    // S20. Si el primero revierte, el otro cierre válido prospera.
    const h = open("H"), i = open("I");
    send(h, `begin; ${cierre(92, "release")} \\echo H_LISTA`);
    await until(() => h.out.includes("H_LISTA"), "H inserta el primer cierre");
    send(i, `begin; ${cierre(93, "dispatch")} \\echo I_FIN`);
    await until(blocked, "I espera la reversión de H");
    send(h, "rollback;");
    await until(() => i.out.includes("I_FIN"), "I termina");
    send(i, "commit;");
    check(!h.err.includes("ERROR") && !i.err.includes("ERROR"), "S20 reversión del primero sin errores");
    check(sql("select movement_type from public.inventory_movements where reservation_id = test.id(52)") === "dispatch",
      "S20 tras revertir el primero prospera el segundo");
    sql("delete from public.inventory_movements where id = test.id(93)");
    await finish(h); await finish(i);

    // Fase 3. Productores, recepción de lotes y evaluaciones con sesiones reales de D1 (usuario 2).
    sql(`insert into public.producers(id, distributor_id, created_by, name, department, province, district, locality)
      select test.id(n), test.id(2), test.id(2), 'Productor concurrente ficticio', 'D', 'P', 'T', 'L'
      from generate_series(60, 63) n`);
    // Segunda sesión de D1 (como la 201 del administrador): dos conexiones del mismo usuario.
    sql("insert into auth.sessions(id, user_id) values (test.id(202), test.id(2))");
    const key = n => `'00000000-0000-0000-0000-0000000000${n}'`;
    const recibir = (k, producer, variety) => `select public.recibir_lote(${key(k)}, test.id(${producer}), '${variety}', 'washed', null, timestamptz '2020-06-15 10:00-05', '5.500', null);`;
    const count = text => Number(sql(text));

    // F3 / S18. El mismo reintento de recepción llega a la vez desde dos sesiones: un lote y una entrada.
    {
      const p = open("P"), q = open("Q");
      send(p, `begin; ${actor(2)} ${recibir("a1", 60, "CONCURRENTE")} \\echo P_LISTA`);
      await until(() => p.out.includes("P_LISTA"), "P recibe el lote");
      send(q, `begin; ${actor(2, 202)} ${recibir("a1", 60, "CONCURRENTE")} \\echo Q_FIN`);
      await until(blocked, "Q espera la clave de recepción");
      check(!q.out.includes("Q_FIN"), "F3 el reintento simultáneo espera al primero");
      send(p, "commit;");
      await until(() => q.out.includes("Q_FIN"), "Q termina tras la confirmación de P");
      send(q, "commit;");
      const lot = sql("select id from public.coffee_lots where variety = 'CONCURRENTE'");
      check(!p.err.includes("ERROR") && !q.err.includes("ERROR"), "F3 el reintento simultáneo no falla");
      check(count("select count(*) from public.coffee_lots where variety = 'CONCURRENTE'") === 1
        && count(`select count(*) from public.inventory_movements where lot_id = '${lot}'`) === 1
        && count(`select count(*) from public.audit_logs where entity_id = '${lot}'`) === 1
        && q.out.includes(lot), "F3 un solo lote, una sola entrada y una sola auditoría; ambas sesiones reciben el mismo lote");
      await finish(p); await finish(q);

      // Dos solicitudes distintas no se bloquean entre sí y reciben códigos distintos.
      const r = open("R"), s = open("S");
      send(r, `begin; ${actor(2)} ${recibir("a2", 60, "CONC2")} \\echo R_LISTA`);
      await until(() => r.out.includes("R_LISTA"), "R recibe su lote");
      send(s, `begin; ${actor(2, 202)} ${recibir("a3", 60, "CONC2")} \\echo S_LISTA`);
      await until(() => s.out.includes("S_LISTA"), "S recibe el suyo sin esperar");
      check(!blocked(), "F3 recepciones con claves distintas no se esperan");
      send(r, "commit;"); send(s, "commit;");
      check(!r.err.includes("ERROR") && !s.err.includes("ERROR")
        && count("select count(distinct code) from public.coffee_lots where variety = 'CONC2'") === 2
        && count("select count(*) from public.inventory_movements m join public.coffee_lots l on l.id = m.lot_id where l.variety = 'CONC2' and m.quantity_kg = l.received_weight_kg") === 2,
        "F3 dos recepciones simultáneas, dos códigos distintos y dos entradas exactas");
      await finish(r); await finish(s);
    }

    // F3. Recibir un lote y archivar al productor a la vez: archivar espera y el resultado es coherente.
    {
      const t = open("T"), u = open("U");
      send(t, `begin; ${actor(2)} ${recibir("b1", 61, "ARCHIVA1")} \\echo T_LISTA`);
      await until(() => t.out.includes("T_LISTA"), "T recibe el lote");
      send(u, `begin; ${actor(2, 202)} select public.archivar_productor(test.id(61), true); \\echo U_FIN`);
      await until(blocked, "U espera el bloqueo compartido del productor");
      check(!u.out.includes("U_FIN"), "F3 archivar espera a la recepción en curso");
      send(t, "commit;");
      await until(() => u.out.includes("U_FIN"), "U termina");
      send(u, "commit;");
      check(!t.err.includes("ERROR") && !u.err.includes("ERROR")
        && count("select count(*) from public.coffee_lots where producer_id = test.id(61)") === 1
        && sql("select archived_at is not null from public.producers where id = test.id(61)") === "t",
        "F3 recepción confirmada y productor archivado después");
      await finish(t); await finish(u);

      // Orden inverso: el archivado en curso bloquea la recepción y esta falla completa tras releer.
      const v = open("V"), w = open("W");
      send(v, `begin; ${actor(2)} select public.archivar_productor(test.id(62), true); \\echo V_LISTA`);
      await until(() => v.out.includes("V_LISTA"), "V archiva al productor");
      send(w, `begin; ${actor(2, 202)} ${recibir("b2", 62, "ARCHIVA2")} \\echo W_FIN`);
      await until(blocked, "W espera el archivado");
      send(v, "commit;");
      await until(() => w.out.includes("W_FIN"), "W termina");
      send(w, "rollback;");
      check(errorCode(w) === "55000" && /PRODUCTOR_ARCHIVADO/.test(w.err)
        && count("select count(*) from public.coffee_lots where producer_id = test.id(62)") === 0
        && count(`select count(*) from public.inventory_movements where idempotency_key = ${key("b2")}::uuid`) === 0,
        "F3 la recepción tras archivar falla completa y no deja lote ni entrada");
      await finish(v); await finish(w);
    }

    // F3. Recibir un lote y renombrar al productor a la vez: la edición espera, relee y se rechaza.
    {
      const x = open("X"), y = open("Y");
      send(x, `begin; ${actor(2)} ${recibir("c1", 63, "CONGELA")} \\echo X_LISTA`);
      await until(() => x.out.includes("X_LISTA"), "X recibe el lote");
      send(y, `begin; ${actor(2, 202)} select public.editar_productor(test.id(63), 'Nombre nuevo concurrente', null, null, 'D', 'P', 'T', 'L', null, null, null); \\echo Y_FIN`);
      await until(blocked, "Y espera el bloqueo del productor");
      send(x, "commit;");
      await until(() => y.out.includes("Y_FIN"), "Y termina");
      send(y, "rollback;");
      check(errorCode(y) === "55000" && /PRODUCTOR_CON_LOTES/.test(y.err)
        && sql("select name from public.producers where id = test.id(63)") === "Productor concurrente ficticio",
        "F3 el nombre no cambia si un lote se recibió durante la edición");
      await finish(x); await finish(y);
    }

    // F3. El mismo reintento de alta de productor y de evaluación desde dos sesiones: una sola fila.
    {
      const crear = `select public.crear_productor(${key("d1")}, null, 'Alta concurrente ficticia', null, null, 'D', 'P', 'T', 'L', null, null, null);`;
      const z1 = open("Z1"), z2 = open("Z2");
      send(z1, `begin; ${actor(2)} ${crear} \\echo Z1_LISTA`);
      await until(() => z1.out.includes("Z1_LISTA"), "Z1 crea al productor");
      send(z2, `begin; ${actor(2, 202)} ${crear} \\echo Z2_FIN`);
      await until(blocked, "Z2 espera la clave de alta");
      send(z1, "commit;");
      await until(() => z2.out.includes("Z2_FIN"), "Z2 termina");
      send(z2, "commit;");
      check(!z1.err.includes("ERROR") && !z2.err.includes("ERROR")
        && count("select count(*) from public.producers where name = 'Alta concurrente ficticia'") === 1
        && count("select count(*) from public.audit_logs a join public.producers p on p.id = a.entity_id where p.name = 'Alta concurrente ficticia'") === 1,
        "F3 alta repetida concurrente: un productor y una auditoría");
      await finish(z1); await finish(z2);

      const lot = sql("select id from public.coffee_lots where variety = 'CONCURRENTE'");
      const evaluar = `select public.evaluar_lote(${key("e1")}, '${lot}', '10.5', null, null, null, null);`;
      const e1 = open("E1"), e2 = open("E2");
      send(e1, `begin; ${actor(2)} ${evaluar} \\echo E1_LISTA`);
      await until(() => e1.out.includes("E1_LISTA"), "E1 evalúa el lote");
      send(e2, `begin; ${actor(2, 202)} ${evaluar} \\echo E2_FIN`);
      await until(blocked, "E2 espera la clave de evaluación");
      send(e1, "commit;");
      await until(() => e2.out.includes("E2_FIN"), "E2 termina");
      send(e2, "commit;");
      check(!e1.err.includes("ERROR") && !e2.err.includes("ERROR")
        && count(`select count(*) from public.quality_assessments where lot_id = '${lot}'`) === 1
        && count(`select count(*) from public.audit_logs where action = 'evaluar_lote' and metadata->>'lot_id' = '${lot}'`) === 1,
        "F3 evaluación repetida concurrente: una fila y una auditoría");
      await finish(e1); await finish(e2);
    }

    // Fase 4. Ajustes y mermas con dos sesiones del administrador (usuario 1: sesiones 101 y 201).
    // Lotes 70, 71, 72 y 74 de 100 kg, con su entrada. El pedido 73 tiene una línea de 70 kg sobre el lote 72.
    sql(`insert into public.coffee_lots(id, code, producer_id, distributor_id, variety, received_at, process_type, received_weight_kg)
      select test.id(n), 'F4-CONC-' || n, test.id(12), test.id(2), 'Prueba', now(), 'washed', 100 from unnest(array[70, 71, 72, 74]) n;
      insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
      select test.id(n), 'entry', 100, test.id(1), gen_random_uuid() from unnest(array[70, 71, 72, 74]) n;
      insert into public.orders(id, buyer_id, distributor_id, status, total_amount, idempotency_key)
        values (test.id(73), test.id(4), test.id(2), 'confirmado', 700, gen_random_uuid());
      insert into public.order_items(order_id, lot_id, distributor_id, quantity_kg, price_per_kg)
        values (test.id(73), test.id(72), test.id(2), 70, 10);`);
    const saldo = n => sql(`select fisico || '/' || reservado || '/' || disponible from private.saldos(test.id(${n}))`);
    const ajustar = (k, n, sentido, kg) =>
      `select public.ajustar_inventario(${key(k)}, test.id(${n}), '${sentido}', '${kg}', 'Ajuste concurrente ficticio');`;
    const merma = (k, n, kg) =>
      `select public.registrar_merma(${key(k)}, test.id(${n}), '${kg}', 'Merma concurrente ficticia');`;
    const directo = (n, kg) => `insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, reason, idempotency_key)
      values (test.id(${n}), 'adjustment_out', ${kg}, test.id(1), 'Directo ficticio', gen_random_uuid());`;

    // F4. Dos salidas de 60 kg sobre 100 disponibles con claves distintas: la segunda espera al bloqueo del
    // lote, relee y falla. Sin el bloqueo, las dos verían 100 disponibles y el lote quedaría en -20.
    {
      const a1 = open("AJ1"), a2 = open("AJ2");
      send(a1, `begin; ${actor(1)} ${ajustar("f1", 70, "salida", "60")} \\echo AJ1_LISTA`);
      await until(() => a1.out.includes("AJ1_LISTA"), "AJ1 saca 60 kg");
      send(a2, `begin; ${actor(1, 201)} ${ajustar("f2", 70, "salida", "60")} \\echo AJ2_FIN`);
      await until(blocked, "AJ2 espera el bloqueo del lote");
      check(!a2.out.includes("AJ2_FIN"), "F4 la segunda salida espera a la primera");
      send(a1, "commit;");
      await until(() => a2.out.includes("AJ2_FIN"), "AJ2 termina tras la confirmación de AJ1");
      send(a2, "rollback;");
      check(!a1.err.includes("ERROR") && errorCode(a2) === "55000" && /STOCK_INSUFICIENTE/.test(a2.err),
        "F4 la segunda salida falla por STOCK_INSUFICIENTE tras releer el saldo");
      check(saldo(70) === "40.000/0.000/40.000"
        && count("select count(*) from public.inventory_movements where lot_id = test.id(70) and movement_type = 'adjustment_out'") === 1
        && count("select count(*) from public.audit_logs where action = 'ajustar_inventario' and metadata->>'lot_id' = test.id(70)::text") === 1,
        "F4 queda una salida, 40 kg y una auditoría");
      await finish(a1); await finish(a2);
    }

    // F4. El mismo reintento llega a la vez desde dos sesiones: un movimiento y una auditoría.
    {
      const b1 = open("AJ3"), b2 = open("AJ4");
      send(b1, `begin; ${actor(1)} ${ajustar("f3", 71, "entrada", "5")} \\echo AJ3_LISTA`);
      await until(() => b1.out.includes("AJ3_LISTA"), "AJ3 ajusta");
      send(b2, `begin; ${actor(1, 201)} ${ajustar("f3", 71, "entrada", "5")} \\echo AJ4_FIN`);
      await until(blocked, "AJ4 espera la clave del ajuste");
      check(!b2.out.includes("AJ4_FIN"), "F4 el reintento simultáneo espera al primero");
      send(b1, "commit;");
      await until(() => b2.out.includes("AJ4_FIN"), "AJ4 termina");
      send(b2, "commit;");
      const id = sql("select id from public.inventory_movements where lot_id = test.id(71) and movement_type = 'adjustment_in'");
      check(!b1.err.includes("ERROR") && !b2.err.includes("ERROR")
        && count("select count(*) from public.inventory_movements where lot_id = test.id(71) and movement_type = 'adjustment_in'") === 1
        && count(`select count(*) from public.audit_logs where entity_id = '${id}'`) === 1
        && b2.out.includes(id) && saldo(71) === "105.000/0.000/105.000",
        "F4 reintento simultáneo: un movimiento, una auditoría y el mismo identificador en ambas sesiones");
      await finish(b1); await finish(b2);
    }

    // F4. Una reserva en curso (con el protocolo de 5.1: bloquear el lote y reservar) y una merma de 31 kg.
    // La merma espera, relee 30 disponibles y se rechaza. Sin el bloqueo vería 100 y la aceptaría.
    {
      const r1 = open("RES"), r2 = open("MER");
      send(r1, `begin; select 1 from public.coffee_lots where id = test.id(72) for update;
        select test.mov(730, 'reservation', 72, 73, null, 70); \\echo RES_LISTA`);
      await until(() => r1.out.includes("RES_LISTA"), "RES reserva 70 kg");
      send(r2, `begin; ${actor(1)} ${merma("f4", 72, "31")} \\echo MER_FIN`);
      await until(blocked, "MER espera el bloqueo del lote");
      check(!r2.out.includes("MER_FIN"), "F4 la merma espera a la reserva en curso");
      send(r1, "commit;");
      await until(() => r2.out.includes("MER_FIN"), "MER termina tras la confirmación de la reserva");
      send(r2, "rollback;");
      check(!r1.err.includes("ERROR") && errorCode(r2) === "55000" && /STOCK_INSUFICIENTE/.test(r2.err),
        "F4 la merma de 31 kg falla tras releer 30 disponibles");
      check(saldo(72) === "100.000/70.000/30.000"
        && count("select count(*) from public.inventory_movements where lot_id = test.id(72) and movement_type = 'adjustment_out'") === 0,
        "F4 no queda merma y la reserva se conserva");
      await finish(r1); await finish(r2);
    }

    // F4. Defensa del disparador: dos inserciones directas de 60 kg (cada una válida por separado, sin pasar por
    // las funciones). El disparador bloquea el lote, así que la segunda espera, relee y falla.
    {
      const d1 = open("DIR1"), d2 = open("DIR2");
      send(d1, `begin; ${directo(74, 60)} \\echo DIR1_LISTA`);
      await until(() => d1.out.includes("DIR1_LISTA"), "DIR1 inserta 60 kg");
      send(d2, `begin; ${directo(74, 60)} \\echo DIR2_FIN`);
      await until(blocked, "DIR2 espera el bloqueo del disparador");
      check(!d2.out.includes("DIR2_FIN"), "F4 la segunda inserción directa espera a la primera");
      send(d1, "commit;");
      await until(() => d2.out.includes("DIR2_FIN"), "DIR2 termina tras la confirmación de DIR1");
      send(d2, "rollback;");
      check(!d1.err.includes("ERROR") && errorCode(d2) === "55000" && /STOCK_INCOHERENTE/.test(d2.err)
        && saldo(74) === "40.000/0.000/40.000",
        "F4 el disparador serializa y rechaza la segunda inserción directa (el saldo no queda negativo)");
      await finish(d1); await finish(d2);
    }
  } finally {
    for (const session of sessions) session.child.kill();
  }
}

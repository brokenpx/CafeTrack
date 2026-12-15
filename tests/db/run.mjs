// Solo crea un clúster efímero propio. No acepta una URL de conexión externa.
import { execFileSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

const root = mkdtempSync(join(tmpdir(), "cafetrack-f2-"));
const data = join(root, "pgdata");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
env.PGPASSWORD = randomBytes(32).toString("hex");
env.PGPORT = String(randomInt(31000, 49000));
env.PGHOST = "127.0.0.1";
env.PGUSER = "postgres";
env.PGDATABASE = "postgres";
env.PGCLIENTENCODING = "UTF8";
const bin = name => process.env.PG_BIN ? join(process.env.PG_BIN, name) : name;
const options = { env, windowsHide: true, encoding: "utf8", timeout: 45000 };
function run(name, args, input) {
  return execFileSync(bin(name), args, { ...options, input, stdio: ["pipe", name === "pg_ctl" ? "ignore" : "pipe", "inherit"] });
}
const args = ["-X", "-qAt", "-v", "ON_ERROR_STOP=1"];
const sql = input => run("psql", args, input).trim();
function file(path) {
  const result = sql(readFileSync(path, "utf8"));
  process.stdout.write("OK " + path + "\n" + (result ? result + "\n" : ""));
}

let started = false;
try {
  const pwfile = join(root, "pw");
  writeFileSync(pwfile, env.PGPASSWORD, { mode: 0o600 });
  run("initdb", ["-D", data, "-U", env.PGUSER, "-E", "UTF8", "--locale=C", "-A", "scram-sha-256",
    "--pwfile=" + pwfile, "--no-sync"]);
  rmSync(pwfile);
  run("pg_ctl", ["-D", data, "-l", join(root, "server.log"), "-w", "-o",
    "-h 127.0.0.1 -p " + env.PGPORT + " -c max_connections=20" + (process.platform === 'win32' ? "" : " -k " + root), "start"]);
  started = true;
  process.stdout.write(sql("select version()") + "\n");
  file("tests/db/auth.sql");
  for (const name of readdirSync("supabase/migrations").filter(s => s.endsWith(".sql")).sort()) {
    file("supabase/migrations/" + name);
  }
  file("tests/db/fixtures.sql");
  for (const name of ["access", "surface", "integrity", "identity", "produccion", "inventario"]) file("tests/db/" + name + ".sql");
  // La última suite crea sesiones propias y deja el clúster modificado: va al final.
  const { default: concurrency } = await import("./concurrency.mjs");
  await concurrency({ bin, env, sql });
} catch (error) {
  if (!started) process.stderr.write(readFileSync(join(root, "server.log"), "utf8"));
  throw error;
} finally {
  if (started) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
  rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}

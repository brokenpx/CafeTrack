// S12 (parte): ningún secreto, variable de servidor ni nombre de clave privilegiada en lo que recibe el navegador.
// Ejecutar después de `pnpm build`. Recorre .next/static (JavaScript, CSS y mapas que se sirven al cliente).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const root = ".next/static";
const forbidden = [
  /sb_secret_[A-Za-z0-9_-]+/,
  /SUPABASE_SECRET_KEY/,
  /SUPABASE_SERVICE_ROLE_KEY/,
  /CAFETRACK_PROTECTED_ACCESS/,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // JWT incrustado
  /\.rpc\(["']asignar_rol|\.rpc\(["']registrar_perfil|\.rpc\(["']cambiar_actividad/, // operaciones administrativas
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

let files = 0;
const findings = [];
try {
  for (const path of walk(root)) {
    if (!/\.(js|css|map|json|html|txt)$/.test(path)) continue;
    files += 1;
    const text = readFileSync(path, "utf8");
    for (const pattern of forbidden) if (pattern.test(text)) findings.push(`${path}: ${pattern}`);
  }
} catch (error) {
  process.stderr.write("No se pudo leer " + root + ". ¿Se ejecutó pnpm build? " + error.message + "\n");
  process.exit(2);
}
if (files === 0) {
  process.stderr.write("No hay archivos que analizar en " + root + "\n");
  process.exit(2);
}
if (findings.length > 0) {
  process.stderr.write("Contenido prohibido en el paquete de cliente:\n" + findings.join("\n") + "\n");
  process.exit(1);
}
process.stdout.write(`OK: ${files} archivos de cliente sin secretos ni variables de servidor.\n`);

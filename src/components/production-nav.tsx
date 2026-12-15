import Link from "next/link";

const link =
  "inline-flex min-h-13 items-center rounded-full bg-pine px-6 font-semibold text-white transition-colors hover:bg-leaf";

// Accesos a los módulos de producción e inventario (fases 3 y 4). Solo orienta: cada página exige su rol en el servidor.
export function ProductionNav() {
  return (
    <nav aria-label="Módulos de producción" className="flex flex-wrap gap-3">
      <Link href="/panel/productores" className={link}>Productores</Link>
      <Link href="/panel/lotes" className={link}>Lotes y calidad</Link>
      <Link href="/panel/inventario" className={link}>Inventario</Link>
    </nav>
  );
}

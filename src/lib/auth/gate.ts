// Compuerta del acceso protegido. Cerrada por defecto: solo el valor exacto «open» la abre.
// La Fase 2 no puede declararse aceptada sin la evidencia de S22 (docs/fase-2-diseno.md, 6.1):
// no abrir la compuerta en ningún entorno compartido hasta registrar esa evidencia.
// Variable solo de servidor. No usar el prefijo NEXT_PUBLIC_.
export const GATE_VARIABLE = "CAFETRACK_PROTECTED_ACCESS";

export function isProtectedAccessOpen(value: string | undefined = process.env[GATE_VARIABLE]): boolean {
  return value === "open";
}

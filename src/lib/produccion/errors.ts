// Traducción de los rechazos de PostgreSQL a mensajes en español. El navegador nunca recibe el mensaje
// interno de la base: solo uno de esta lista cerrada. Los códigos están documentados en docs/fase-3-diseno.md.
export type RpcError = { code?: string; message?: string } | null | undefined;

const GENERIC = "No se pudo completar la operación. Inténtalo de nuevo.";

const BY_MESSAGE: Record<string, string> = {
  PRODUCTOR_ARCHIVADO: "El productor está archivado. Restáuralo para poder recibir lotes.",
  PRODUCTOR_CON_LOTES:
    "El productor ya tiene lotes: el nombre y la procedencia no se pueden cambiar. Solo puedes editar el documento y el teléfono.",
  DISTRIBUIDOR_INACTIVO: "El distribuidor responsable está inactivo.",
  CODIGO_NO_DISPONIBLE: "No se pudo generar el código del lote. Inténtalo de nuevo.",
  IDEMPOTENCIA_CONFLICTO: "Este formulario ya se envió con otros datos. Recarga la página para registrar uno nuevo.",
  // Fase 4: inventario.
  STOCK_INSUFICIENTE: "La cantidad supera los kg disponibles del lote. Lo que está reservado en pedidos no se puede ajustar ni descartar.",
  STOCK_EXCEDIDO: "El ajuste dejaría el lote con más de 999 999 999.999 kg físicos, que es el máximo admitido.",
  STOCK_INCOHERENTE: "El movimiento dejaría un saldo inválido en el lote, así que no se registró.",
};

export function rpcMessage(error: NonNullable<RpcError>): string {
  const message = typeof error.message === "string" ? error.message : "";
  for (const [token, text] of Object.entries(BY_MESSAGE)) {
    if (message.includes(token)) return text;
  }
  if (error.code === "42501") return "No tienes permiso para esta operación o el registro ya no existe.";
  if (error.code === "22023") return "Los datos enviados no son válidos. Revisa los campos.";
  return GENERIC;
}

import "server-only";

import { createActionClient } from "@/lib/supabase/server";
import { rpcMessage } from "./errors";

// Llama a una operación publicada de la base con la sesión de la persona (nunca con la clave secreta).
// PostgreSQL decide la autorización final; aquí solo se traduce el resultado.
export type RpcResult = { ok: true; data: unknown } | { ok: false; error: string };

export async function callRpc(name: string, args: Record<string, unknown>): Promise<RpcResult> {
  try {
    const supabase = await createActionClient();
    const { data, error } = await supabase.rpc(name, args);
    if (error) return { ok: false, error: rpcMessage(error) };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "No se pudo conectar con la base de datos. Inténtalo de nuevo." };
  }
}

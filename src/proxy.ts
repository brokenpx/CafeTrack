import type { NextRequest } from "next/server";
import { handleRequest } from "@/lib/auth/proxy-handler";

export async function proxy(request: NextRequest) {
  return handleRequest(request);
}

// La portada y los recursos estáticos quedan fuera: no consultan a Supabase.
export const config = {
  matcher: ["/panel/:path*", "/perfil/:path*", "/acceso", "/auth/confirmar", "/auth/definir-contrasena"],
};

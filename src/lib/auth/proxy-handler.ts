import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { isProtectedAccessOpen } from "./gate";

// El proxy solo renueva las cookies de sesión y orienta la navegación. No autoriza:
// cada página y cada acción repiten la comprobación completa en el servidor.
export function classify(pathname: string): "protected" | "login" | "other" {
  if (pathname === "/panel" || pathname.startsWith("/panel/")) return "protected";
  if (pathname === "/perfil" || pathname.startsWith("/perfil/")) return "protected";
  // La página de contraseña exige la sesión de la invitación. El enlace de invitación crea esa sesión.
  if (pathname === "/auth/definir-contrasena") return "protected";
  if (pathname === "/acceso" || pathname === "/auth/confirmar") return "login";
  return "other";
}

const NO_STORE = "private, no-store";

export async function handleRequest(request: NextRequest): Promise<NextResponse> {
  const kind = classify(request.nextUrl.pathname);
  if (kind === "other") return NextResponse.next();

  const closed = () => {
    const response = NextResponse.redirect(new URL("/acceso-cerrado", request.url));
    response.headers.set("Cache-Control", NO_STORE);
    return response;
  };
  if (!isProtectedAccessOpen()) return closed();

  let config: ReturnType<typeof getSupabaseConfig>;
  try {
    config = getSupabaseConfig();
  } catch {
    return closed(); // Sin configuración válida, cerrado.
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (updates, headers) => {
        for (const { name, value } of updates) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of updates) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });

  const signedIn = await supabase.auth.getClaims().then(
    ({ data }) => Boolean(data?.claims?.sub),
    () => false,
  );

  if (kind === "protected" && !signedIn) {
    const redirect = NextResponse.redirect(new URL("/acceso", request.url));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    redirect.headers.set("Cache-Control", NO_STORE);
    return redirect;
  }
  response.headers.set("Cache-Control", NO_STORE);
  return response;
}

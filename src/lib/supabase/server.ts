import "server-only";

import { createServerClient } from "@supabase/ssr";
import type { CookieMethodsServer } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { getSupabaseConfig } from "./config";

// Sin respuesta, el cliente de un componente de servidor solo lee las cookies.
export async function createClient(response?: NextResponse) {
  const { url, key } = getSupabaseConfig();
  const store = await cookies();

  const adapter: CookieMethodsServer = { getAll: () => store.getAll() };
  if (response) {
    adapter.setAll = (updates, headers) => {
      for (const { name, value, options } of updates) {
        response.cookies.set(name, value, options);
      }
      for (const [name, value] of Object.entries(headers)) {
        response.headers.set(name, value);
      }
    };
  }

  return createServerClient(url, key, { cookies: adapter });
}

// Solo para acciones de servidor y manejadores de ruta, donde Next.js permite escribir cookies.
// Las respuestas de una acción no se almacenan en caché, por lo que se omiten las cabeceras de caché del adaptador.
export async function createActionClient() {
  const { url, key } = getSupabaseConfig();
  const store = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (updates) => {
        for (const { name, value, options } of updates) store.set(name, value, options);
      },
    },
  });
}

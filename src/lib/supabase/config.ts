export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !key) {
    throw new Error("Falta la URL o la clave publicable de Supabase.");
  }

  const endpoint = URL.parse(url);
  const local = endpoint && ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (
    !endpoint ||
    (endpoint.protocol !== "https:" && !(local && endpoint.protocol === "http:")) ||
    endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
    endpoint.pathname !== "/"
  ) {
    throw new Error("La URL de Supabase debe ser el origen HTTPS del proyecto o un servidor local.");
  }

  if (!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key)) {
    throw new Error("Supabase requiere una clave publicable con prefijo sb_publishable_.");
  }

  return { url: endpoint.origin, key };
}

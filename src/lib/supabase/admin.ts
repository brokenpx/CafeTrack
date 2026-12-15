import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";

// Única puerta de la clave secreta. Solo se usa para invitar y consultar cuentas de Auth.
// Nunca para datos de negocio, pruebas de aislamiento ni suplantación de usuarios (diseño 6, punto 5).
// La variable no lleva el prefijo NEXT_PUBLIC_ y este módulo está protegido por server-only.
export function getSupabaseSecretKey(): string {
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!key) throw new Error("Falta la clave secreta de Supabase para administrar cuentas.");
  if (!/^sb_secret_[a-zA-Z0-9_-]+$/.test(key)) {
    throw new Error("La clave secreta de Supabase debe empezar por sb_secret_.");
  }
  return key;
}

export function createAdminClient() {
  const { url } = getSupabaseConfig();
  return createClient(url, getSupabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

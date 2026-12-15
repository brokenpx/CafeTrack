import type { NextConfig } from "next";
import { getSupabaseConfig } from "./src/lib/supabase/config.ts";

// La portada funciona sin conexión. Si se configura Supabase, validar antes de compilar.
if (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  getSupabaseConfig();
}

const config: NextConfig = {
  // Evitar que Next.js añada instrucciones automáticas al AGENTS.md del proyecto.
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false,
  poweredByHeader: false,
};

export default config;

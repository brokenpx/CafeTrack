import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isProtectedAccessOpen } from "@/lib/auth/gate";
import { createClient } from "@/lib/supabase/server";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = {
  title: "Definir contraseña | CaféTrack",
  robots: { index: false },
};

// Exige la sesión creada por el enlace de invitación. No exige perfil: aún puede estar inactivo.
export default async function DefinePassword() {
  await connection();
  if (!isProtectedAccessOpen()) redirect("/acceso-cerrado");
  const signedIn = await createClient()
    .then((supabase) => supabase.auth.getUser())
    .then(({ data, error }) => !error && Boolean(data.user), () => false);
  if (!signedIn) redirect("/acceso?aviso=enlace");

  return (
    <main className="frame grid min-h-dvh content-center gap-6 py-12 sm:max-w-md">
      <div>
        <h1 className="font-serif text-4xl font-semibold tracking-tight">Define tu contraseña</h1>
        <p className="mt-2 text-ink">Después ingresarás con tu correo y esta contraseña. Tu cuenta debe estar habilitada por la administración.</p>
      </div>
      <PasswordForm />
    </main>
  );
}

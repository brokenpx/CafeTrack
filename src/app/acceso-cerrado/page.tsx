import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isProtectedAccessOpen } from "@/lib/auth/gate";

export const metadata: Metadata = {
  title: "Acceso no disponible | CaféTrack",
  robots: { index: false },
};

export default async function AccessClosed() {
  await connection();
  if (isProtectedAccessOpen()) redirect("/acceso");
  return (
    <main className="frame grid min-h-dvh content-center gap-5 py-12">
      <h1 className="font-serif text-4xl font-semibold tracking-tight">El acceso a cuentas no está disponible</h1>
      <p className="max-w-xl text-lg leading-relaxed text-ink">
        CaféTrack aún no habilita el inicio de sesión ni las secciones privadas. La portada sigue disponible.
      </p>
      <Link
        href="/"
        className="inline-flex min-h-13 w-fit items-center rounded-full bg-pine px-6 font-semibold text-white transition-colors hover:bg-leaf"
      >
        Volver a la portada
      </Link>
    </main>
  );
}

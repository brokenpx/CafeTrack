import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Alert } from "@/components/ui/alert";
import { isProtectedAccessOpen } from "@/lib/auth/gate";
import { homeFor } from "@/lib/auth/roles";
import { getActor } from "@/lib/auth/session";
import { noticeFor } from "@/lib/auth/validation";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Ingresar | CaféTrack",
  robots: { index: false },
};

export default async function Access({ searchParams }: { searchParams: Promise<{ aviso?: string | string[] }> }) {
  await connection();
  if (!isProtectedAccessOpen()) redirect("/acceso-cerrado");
  const actor = await getActor();
  if (actor) redirect(homeFor(actor.role));
  const notice = noticeFor((await searchParams).aviso);

  return (
    <main className="frame grid min-h-dvh content-center gap-6 py-12 sm:max-w-md">
      <div>
        <h1 className="font-serif text-4xl font-semibold tracking-tight">Ingresar</h1>
        <p className="mt-2 text-ink">Las cuentas las crea la administración de CaféTrack.</p>
      </div>
      {notice && <Alert tone="success">{notice}</Alert>}
      <LoginForm />
      <Link href="/" className="text-sm font-semibold underline underline-offset-4">Volver a la portada</Link>
    </main>
  );
}

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import logo from "@/app/icon.svg";
import { cerrarSesion } from "@/app/acceso/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Actor } from "@/lib/auth/profile";
import { ROLE_LABELS, homeFor } from "@/lib/auth/roles";

export function AppShell({ actor, children }: { actor: Actor; children: ReactNode }) {
  return (
    <>
      <header className="border-b border-pine/10">
        <div className="frame flex min-h-19 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
          <Link href={homeFor(actor.role)} className="flex items-center gap-2 font-serif text-2xl font-bold tracking-tight">
            <Image src={logo} width={32} height={32} alt="" className="size-8" />
            CaféTrack
          </Link>
          <nav aria-label="Cuenta" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="text-ink">{actor.fullName} · {ROLE_LABELS[actor.role]}</span>
            <Link href="/perfil" className="font-semibold underline underline-offset-4">Mi perfil</Link>
            <form action={cerrarSesion}>
              <SubmitButton variant="quiet" pending="Cerrando…">Cerrar sesión</SubmitButton>
            </form>
          </nav>
        </div>
      </header>
      <main className="frame py-10 sm:py-14">{children}</main>
    </>
  );
}

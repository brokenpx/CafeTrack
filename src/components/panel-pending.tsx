import Link from "next/link";
import type { ReactNode } from "react";
import type { Actor } from "@/lib/auth/profile";
import { ROLE_LABELS } from "@/lib/auth/roles";

// Portada de los paneles. Con «modules» muestra los módulos ya disponibles; sin ellos, el estado vacío:
// los demás módulos de negocio pertenecen a fases posteriores.
type Props = { actor: Actor; scope: string; modules?: ReactNode };

export function PanelPending({ actor, scope, modules }: Props) {
  return (
    <section aria-labelledby="panel-title" className="grid gap-4">
      <h1 id="panel-title" className="font-serif text-4xl font-semibold tracking-tight">
        Hola, {actor.fullName}
      </h1>
      <p className="text-ink">Rol: {ROLE_LABELS[actor.role]}</p>
      <div className="grid gap-4 rounded-xl border border-pine/15 bg-white p-6">
        {modules ? (
          <>
            <h2 className="font-serif text-2xl font-semibold">Módulos disponibles</h2>
            {modules}
            <p className="max-w-xl leading-relaxed text-ink">{scope}</p>
          </>
        ) : (
          <>
            <h2 className="font-serif text-2xl font-semibold">Aún no hay módulos disponibles</h2>
            <p className="max-w-xl leading-relaxed text-ink">
              {scope} Estas secciones se habilitarán en fases posteriores del proyecto.
            </p>
          </>
        )}
      </div>
      <Link href="/perfil" className="w-fit font-semibold underline underline-offset-4">
        Revisar mi perfil
      </Link>
    </section>
  );
}

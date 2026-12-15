import { ROLE_LABELS } from "@/lib/auth/roles";
import { requireActor } from "@/lib/auth/session";
import { ContactForm } from "./contact-form";

export default async function Profile() {
  const actor = await requireActor();
  return (
    <section aria-labelledby="perfil-title" className="grid gap-8">
      <h1 id="perfil-title" className="font-serif text-4xl font-semibold tracking-tight">Mi perfil</h1>
      <dl className="grid max-w-md gap-4 text-ink">
        <div>
          <dt className="text-sm font-semibold text-pine">Correo</dt>
          <dd>{actor.email}</dd>
        </div>
        <div>
          <dt className="text-sm font-semibold text-pine">Rol</dt>
          <dd>{ROLE_LABELS[actor.role]}</dd>
        </div>
      </dl>
      <p className="max-w-md text-sm text-ink">
        El correo y el rol los gestiona la administración. Desde aquí solo puedes cambiar tu nombre y teléfono.
      </p>
      <ContactForm fullName={actor.fullName} phone={actor.phone} />
    </section>
  );
}

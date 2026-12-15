import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { listUnregistered } from "@/lib/auth/invitations";
import { isRole, ROLE_LABELS } from "@/lib/auth/roles";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { InviteForm } from "./invite-form";
import { RegistrationForm } from "./registration-form";
import { UserActions } from "./user-actions";

export const metadata: Metadata = { title: "Usuarios | CaféTrack" };

type Row = { id: string; full_name: string; email: string; role: string; is_active: boolean };

export default async function Users() {
  const actor = await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, is_active")
    .order("created_at", { ascending: true });
  const rows = (error ? [] : (data as Row[] | null) ?? []).filter((row) => isRole(row.role));

  // La lectura de Auth usa la clave secreta. Si falta o falla, la página sigue funcionando sin esa sección.
  // Sin la lista de perfiles no se puede saber qué cuentas faltan: no se consulta ni se muestra nada.
  const unregistered = error ? [] : await listUnregistered(new Set(rows.map((row) => row.id))).catch(() => null);

  return (
    <div className="grid gap-12">
      <section aria-labelledby="usuarios-title" className="grid gap-5">
        <Link href="/panel/admin" className="w-fit text-sm font-semibold underline underline-offset-4">Volver al panel</Link>
        <h1 id="usuarios-title" className="font-serif text-4xl font-semibold tracking-tight">Usuarios</h1>
        {error && <Alert tone="error">No se pudo cargar la lista de usuarios. Inténtalo de nuevo.</Alert>}
        {!error && rows.length === 0 && <Alert tone="info">Aún no hay usuarios registrados.</Alert>}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-176 text-left text-sm">
              <caption className="sr-only">Usuarios de CaféTrack, su rol y su estado</caption>
              <thead>
                <tr className="border-b border-pine/20">
                  <th scope="col" className="py-2 pr-4">Nombre</th>
                  <th scope="col" className="py-2 pr-4">Correo</th>
                  <th scope="col" className="py-2 pr-4">Rol</th>
                  <th scope="col" className="py-2 pr-4">Estado</th>
                  <th scope="col" className="py-2">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-pine/10 align-top">
                    <td className="py-3 pr-4">{row.full_name}</td>
                    <td className="py-3 pr-4">{row.email}</td>
                    <td className="py-3 pr-4">{isRole(row.role) ? ROLE_LABELS[row.role] : row.role}</td>
                    <td className="py-3 pr-4">{row.is_active ? "Activo" : "Inactivo"}</td>
                    <td className="py-3">
                      {row.id === actor.id || !isRole(row.role)
                        ? <span className="text-ink">Tu cuenta</span>
                        : <UserActions id={row.id} role={row.role} active={row.is_active} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="invitar-title" className="grid gap-5">
        <h2 id="invitar-title" className="font-serif text-3xl font-semibold">Invitar a una persona</h2>
        <p className="max-w-xl text-ink">
          Se envía un correo con un enlace para definir la contraseña. El perfil queda inactivo hasta que lo habilites.
        </p>
        <InviteForm />
      </section>

      <section aria-labelledby="huerfanas-title" className="grid gap-5">
        <h2 id="huerfanas-title" className="font-serif text-3xl font-semibold">Cuentas sin perfil</h2>
        {unregistered === null && (
          <Alert tone="info">No se pudo consultar Auth. Revisa que SUPABASE_SECRET_KEY esté configurada en el servidor.</Alert>
        )}
        {unregistered?.length === 0 && <Alert tone="info">No hay cuentas pendientes de registro.</Alert>}
        {unregistered && unregistered.length > 0 && (
          <div className="grid max-w-md gap-4">
            <p className="text-ink">Invitaciones enviadas cuyo perfil no se registró. Complétalas con el mismo identificador.</p>
            {unregistered.map((account) => <RegistrationForm key={account.id} id={account.id} email={account.email} />)}
          </div>
        )}
      </section>
    </div>
  );
}

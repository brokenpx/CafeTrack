import { isUuid } from "./profile";
import { isRole, type Role } from "./roles";

// Validación de formularios de acceso y perfil. Solo se leen las claves declaradas: cualquier otro campo
// del formulario (role, is_active, id, ...) se ignora y nunca llega a una operación.
export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[0-9+()\- ]+$/;

function text(form: FormData, key: string): string | null {
  const value = form.get(key);
  return typeof value === "string" ? value : null;
}

export function parseLogin(form: FormData): Parsed<{ email: string; password: string }> {
  const email = text(form, "correo")?.trim().toLowerCase() ?? "";
  const password = text(form, "contrasena") ?? "";
  // Mensaje único: no distingue entre formato inválido y credenciales incorrectas.
  const error = "Correo o contraseña incorrectos.";
  if (email.length > 254 || !EMAIL.test(email)) return { ok: false, error };
  if (password.length === 0 || password.length > 72) return { ok: false, error };
  return { ok: true, value: { email, password } };
}

export function parseContact(form: FormData): Parsed<{ nombre: string; telefono: string | null }> {
  const nombre = text(form, "nombre")?.trim() ?? "";
  const telefono = text(form, "telefono")?.trim() ?? "";
  if (nombre.length < 1 || nombre.length > 120) {
    return { ok: false, error: "Escribe tu nombre (hasta 120 caracteres)." };
  }
  if (telefono.length > 30 || (telefono !== "" && !PHONE.test(telefono))) {
    return { ok: false, error: "El teléfono admite dígitos, espacios y los signos + - ( ), hasta 30 caracteres." };
  }
  return { ok: true, value: { nombre, telefono: telefono === "" ? null : telefono } };
}

function name(form: FormData): string | null {
  const value = text(form, "nombre")?.trim() ?? "";
  return value.length >= 1 && value.length <= 120 ? value : null;
}

const NAME_ERROR = "Escribe el nombre (hasta 120 caracteres).";
const ROLE_ERROR = "Elige un rol de la lista.";
const ID_ERROR = "La cuenta indicada no es válida.";

function role(form: FormData): Role | null {
  const value = text(form, "rol");
  return isRole(value) ? value : null;
}

function id(form: FormData): string | null {
  const value = text(form, "id");
  return isUuid(value) ? value : null;
}

// Administración de usuarios. Solo se leen las claves declaradas; el rol se valida contra la lista cerrada.
export function parseInvite(form: FormData): Parsed<{ email: string; nombre: string; rol: Role }> {
  const email = text(form, "correo")?.trim().toLowerCase() ?? "";
  if (email.length > 254 || !EMAIL.test(email)) return { ok: false, error: "Escribe un correo electrónico válido." };
  const nombre = name(form);
  if (!nombre) return { ok: false, error: NAME_ERROR };
  const rol = role(form);
  if (!rol) return { ok: false, error: ROLE_ERROR };
  return { ok: true, value: { email, nombre, rol } };
}

export function parseRegistration(form: FormData): Parsed<{ id: string; nombre: string; rol: Role }> {
  const target = id(form);
  if (!target) return { ok: false, error: ID_ERROR };
  const nombre = name(form);
  if (!nombre) return { ok: false, error: NAME_ERROR };
  const rol = role(form);
  if (!rol) return { ok: false, error: ROLE_ERROR };
  return { ok: true, value: { id: target, nombre, rol } };
}

export function parseRoleChange(form: FormData): Parsed<{ id: string; rol: Role }> {
  const target = id(form);
  if (!target) return { ok: false, error: ID_ERROR };
  const rol = role(form);
  if (!rol) return { ok: false, error: ROLE_ERROR };
  return { ok: true, value: { id: target, rol } };
}

export function parseActivity(form: FormData): Parsed<{ id: string; activo: boolean }> {
  const target = id(form);
  const value = text(form, "activo");
  if (!target || (value !== "true" && value !== "false")) return { ok: false, error: ID_ERROR };
  return { ok: true, value: { id: target, activo: value === "true" } };
}

export const PASSWORD_MIN = 12;

export function parsePassword(form: FormData): Parsed<{ password: string }> {
  const password = text(form, "contrasena") ?? "";
  const confirm = text(form, "confirmacion") ?? "";
  if (password.length < PASSWORD_MIN || password.length > 72) {
    return { ok: false, error: `La contraseña debe tener entre ${PASSWORD_MIN} y 72 caracteres.` };
  }
  if (password !== confirm) return { ok: false, error: "Las contraseñas no coinciden." };
  return { ok: true, value: { password } };
}

// Avisos permitidos en la URL de acceso. Cualquier otro valor se ignora.
export const NOTICES = {
  contacto: "Datos de contacto guardados. Por seguridad, inicia sesión de nuevo.",
  cerrada: "Cerraste tu sesión.",
  clave: "Contraseña definida. Ingresa con tu correo y tu nueva contraseña.",
  enlace: "El enlace de invitación no es válido o ya venció. Pide otro a la administración.",
} as const;

export function noticeFor(value: string | string[] | undefined): string | null {
  return typeof value === "string" && Object.hasOwn(NOTICES, value)
    ? NOTICES[value as keyof typeof NOTICES]
    : null;
}

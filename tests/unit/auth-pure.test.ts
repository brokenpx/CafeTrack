import { describe, expect, it } from "vitest";
import { GATE_VARIABLE, isProtectedAccessOpen } from "@/lib/auth/gate";
import { isUuid, parseProfile } from "@/lib/auth/profile";
import { ROLES, ROLE_LABELS, homeFor, isRole } from "@/lib/auth/roles";
import { noticeFor, parseContact, parseLogin } from "@/lib/auth/validation";

const form = (entries: Record<string, string | Blob>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
};
const ID = "00000000-0000-0000-0000-000000000004";

describe("Compuerta del acceso protegido", () => {
  it("está cerrada por defecto y solo se abre con el valor exacto «open»", () => {
    expect(isProtectedAccessOpen(undefined)).toBe(false);
    for (const value of ["", "closed", "OPEN", "Open", " open", "open ", "true", "1", "yes"]) {
      expect(isProtectedAccessOpen(value)).toBe(false);
    }
    expect(isProtectedAccessOpen("open")).toBe(true);
  });

  it("lee una variable de servidor, sin prefijo público", () => {
    expect(GATE_VARIABLE).toBe("CAFETRACK_PROTECTED_ACCESS");
    expect(GATE_VARIABLE.startsWith("NEXT_PUBLIC_")).toBe(false);
  });
});

describe("Roles", () => {
  it("acepta solo los tres roles del diseño", () => {
    expect(ROLES).toEqual(["admin", "distributor", "buyer"]);
    for (const role of ROLES) expect(isRole(role)).toBe(true);
    for (const value of ["Admin", "superadmin", "", null, undefined, 1, {}, "buyer "]) {
      expect(isRole(value)).toBe(false);
    }
  });

  it("asigna una portada y una etiqueta distintas a cada rol", () => {
    expect(ROLES.map(homeFor)).toEqual(["/panel/admin", "/panel/distribuidor", "/panel/comprador"]);
    expect(new Set(ROLES.map((role) => ROLE_LABELS[role])).size).toBe(3);
  });
});

describe("Perfil", () => {
  const row = { id: ID, full_name: "Perfil ficticio", email: "u4@example.invalid", phone: null, role: "buyer", is_active: true };

  it("construye el actor de una fila válida", () => {
    expect(parseProfile(row, ID)).toEqual({
      id: ID, email: "u4@example.invalid", fullName: "Perfil ficticio", phone: null, role: "buyer",
    });
    expect(parseProfile({ ...row, phone: "999" }, ID)?.phone).toBe("999");
  });

  it.each([
    ["fila ausente", null],
    ["fila que no es un objeto", "buyer"],
    ["perfil inactivo", { ...row, is_active: false }],
    ["actividad no booleana", { ...row, is_active: "true" }],
    ["rol desconocido", { ...row, role: "superadmin" }],
    ["sin rol", { ...row, role: undefined }],
    ["identidad distinta de la verificada", { ...row, id: "00000000-0000-0000-0000-000000000005" }],
    ["sin nombre", { ...row, full_name: undefined }],
    ["sin correo", { ...row, email: 7 }],
  ])("deniega: %s", (_name, value) => {
    expect(parseProfile(value, ID)).toBeNull();
  });

  it("reconoce UUID bien formados", () => {
    expect(isUuid(ID)).toBe(true);
    for (const value of ["no-uuid", "", null, undefined, 3, ID + "0", `${ID}\n`]) expect(isUuid(value)).toBe(false);
  });
});

describe("Validación del acceso", () => {
  it("normaliza el correo y conserva la contraseña tal cual", () => {
    const parsed = parseLogin(form({ correo: "  Persona@Example.Invalid ", contrasena: " clave con espacios " }));
    expect(parsed).toEqual({ ok: true, value: { email: "persona@example.invalid", password: " clave con espacios " } });
  });

  it.each([
    ["correo sin arroba", { correo: "persona", contrasena: "x" }],
    ["correo vacío", { correo: "", contrasena: "x" }],
    ["correo demasiado largo", { correo: `${"a".repeat(250)}@x.co`, contrasena: "x" }],
    ["contraseña vacía", { correo: "a@b.co", contrasena: "" }],
    ["contraseña de más de 72 caracteres", { correo: "a@b.co", contrasena: "x".repeat(73) }],
    ["sin campos", {}],
    ["archivo en lugar de texto", { correo: new Blob(["a@b.co"]), contrasena: "x" }],
  ])("devuelve el mismo mensaje genérico: %s", (_name, fields) => {
    expect(parseLogin(form(fields))).toEqual({ ok: false, error: "Correo o contraseña incorrectos." });
  });
});

describe("Validación del contacto", () => {
  it("recorta y convierte un teléfono vacío en nulo", () => {
    expect(parseContact(form({ nombre: "  Ana  ", telefono: "   " }))).toEqual({ ok: true, value: { nombre: "Ana", telefono: null } });
    expect(parseContact(form({ nombre: "Ana", telefono: "+51 (1) 555-0100" }))).toEqual({
      ok: true, value: { nombre: "Ana", telefono: "+51 (1) 555-0100" },
    });
  });

  it("solo lee nombre y teléfono: role, is_active e id del formulario se ignoran", () => {
    const parsed = parseContact(form({ nombre: "Ana", telefono: "1", role: "admin", is_active: "true", id: ID }));
    expect(parsed).toEqual({ ok: true, value: { nombre: "Ana", telefono: "1" } });
  });

  it.each([
    ["nombre vacío", { nombre: "  ", telefono: "" }],
    ["nombre largo", { nombre: "n".repeat(121), telefono: "" }],
    ["teléfono con letras", { nombre: "Ana", telefono: "12ab" }],
    ["teléfono largo", { nombre: "Ana", telefono: "1".repeat(31) }],
    ["sin campos", {}],
  ])("rechaza: %s", (_name, fields) => {
    expect(parseContact(form(fields)).ok).toBe(false);
  });
});

describe("Avisos de la URL", () => {
  it("muestra solo avisos de la lista", () => {
    expect(noticeFor("contacto")).toMatch(/inicia sesión de nuevo/);
    expect(noticeFor("cerrada")).toMatch(/Cerraste/);
    for (const value of ["<script>", "toString", "__proto__", "", undefined, ["contacto"]]) {
      expect(noticeFor(value as string)).toBeNull();
    }
  });
});

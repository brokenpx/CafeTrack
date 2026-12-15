import { isUuid } from "@/lib/auth/profile";
import type { Parsed } from "@/lib/auth/validation";
import { isProcessType } from "./types";

// Validación de formularios de la fase 3. Reproduce las reglas de las funciones de PostgreSQL para dar un
// mensaje claro antes de viajar a la base; la base repite y decide. Solo se leen las claves declaradas:
// cualquier otro campo (responsable, evaluador, código, rol, ...) se ignora y nunca llega a una operación.
// Los decimales viajan como texto: nunca se convierten a número en el servidor de la aplicación.

export type Field<T> = { ok: true; value: T } | { ok: false; error: string };

export function raw(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

// Igual que private.clean_text: recorta espacios, vacío = ausente y sin caracteres de control.
// En texto de varias líneas se admiten tabulación, salto de línea y retorno de carro.
function hasControl(text: string, multiline: boolean): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const allowed = multiline && (code === 0x09 || code === 0x0a || code === 0x0d);
    if ((code <= 0x1f || code === 0x7f) && !allowed) return true;
  }
  return false;
}

export type TextRule = { label: string; max: number; required?: boolean; multiline?: boolean };

export function readText(form: FormData, key: string, rule: TextRule): Field<string | null> {
  const value = raw(form, key).replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  if (value === "") {
    return rule.required ? { ok: false, error: `Escribe ${rule.label}.` } : { ok: true, value: null };
  }
  if (value.length > rule.max || hasControl(value, rule.multiline === true)) {
    return { ok: false, error: `${capital(rule.label)}: hasta ${rule.max} caracteres y sin caracteres de control.` };
  }
  return { ok: true, value };
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// Igual que private.parse_decimal: solo dígitos ASCII y punto, sin redondear el exceso de decimales.
export type DecimalRule = { label: string; intDigits: number; scale: number; required?: boolean; signed?: boolean; max?: number };

export function readDecimal(form: FormData, key: string, rule: DecimalRule): Field<string | null> {
  const value = raw(form, key).trim();
  if (value === "") {
    return rule.required ? { ok: false, error: `Escribe ${rule.label}.` } : { ok: true, value: null };
  }
  const unsigned = rule.signed && value.startsWith("-") ? value.slice(1) : value;
  const pattern = new RegExp(`^[0-9]+(\\.[0-9]{1,${rule.scale}})?$`);
  const integer = unsigned.split(".")[0].replace(/^0+/, "");
  if (!pattern.test(unsigned) || integer.length > rule.intDigits) {
    return {
      ok: false,
      error: `${capital(rule.label)}: usa números con punto decimal, hasta ${rule.intDigits} enteros y ${rule.scale} decimales.`,
    };
  }
  if (rule.max !== undefined && Number(value) > rule.max) {
    return { ok: false, error: `${capital(rule.label)} no puede ser mayor que ${rule.max}.` };
  }
  return { ok: true, value };
}

export function firstError(fields: Record<string, Field<unknown>>): string | null {
  for (const field of Object.values(fields)) if (!field.ok) return field.error;
  return null;
}

export function value<T>(field: Field<T>): T {
  return (field as { ok: true; value: T }).value;
}

export function readKey(form: FormData): string | null {
  const key = raw(form, "clave");
  return isUuid(key) ? key : null;
}

export function readId(form: FormData, name: string): string | null {
  const id = raw(form, name);
  return isUuid(id) ? id : null;
}

const KEY_ERROR = "El formulario caducó. Recarga la página e inténtalo de nuevo.";

// ───────────────────────── Productores ─────────────────────────

export type ProducerArgs = {
  p_nombre: string | null;
  p_documento: string | null;
  p_telefono: string | null;
  p_departamento: string | null;
  p_provincia: string | null;
  p_distrito: string | null;
  p_localidad: string | null;
  p_finca: string | null;
  p_latitud: string | null;
  p_longitud: string | null;
};

const DOCUMENT = /^[A-Za-z0-9-]+$/;
const PHONE = /^[0-9+() -]+$/;

export function parseProducerData(form: FormData): Parsed<ProducerArgs> {
  const fields = {
    nombre: readText(form, "nombre", { label: "el nombre del productor", max: 120, required: true }),
    documento: readText(form, "documento", { label: "el documento", max: 20 }),
    telefono: readText(form, "telefono", { label: "el teléfono", max: 30 }),
    departamento: readText(form, "departamento", { label: "el departamento", max: 80, required: true }),
    provincia: readText(form, "provincia", { label: "la provincia", max: 80, required: true }),
    distrito: readText(form, "distrito", { label: "el distrito", max: 80, required: true }),
    localidad: readText(form, "localidad", { label: "la localidad", max: 120, required: true }),
    finca: readText(form, "finca", { label: "el nombre de la finca", max: 120 }),
    latitud: readDecimal(form, "latitud", { label: "la latitud", intDigits: 2, scale: 6, signed: true }),
    longitud: readDecimal(form, "longitud", { label: "la longitud", intDigits: 3, scale: 6, signed: true }),
  };
  const error = firstError(fields);
  if (error) return { ok: false, error };

  const documento = value(fields.documento);
  if (documento !== null && !DOCUMENT.test(documento)) {
    return { ok: false, error: "El documento admite letras, números y guiones." };
  }
  const telefono = value(fields.telefono);
  if (telefono !== null && !PHONE.test(telefono)) {
    return { ok: false, error: "El teléfono admite dígitos, espacios y los signos + - ( )." };
  }
  const latitud = value(fields.latitud);
  const longitud = value(fields.longitud);
  if ((latitud === null) !== (longitud === null)) {
    return { ok: false, error: "Indica la latitud y la longitud juntas, o deja ambas vacías." };
  }
  if (latitud !== null && Math.abs(Number(latitud)) > 90) return { ok: false, error: "La latitud debe estar entre -90 y 90." };
  if (longitud !== null && Math.abs(Number(longitud)) > 180) {
    return { ok: false, error: "La longitud debe estar entre -180 y 180." };
  }
  return {
    ok: true,
    value: {
      p_nombre: value(fields.nombre),
      p_documento: documento,
      p_telefono: telefono,
      p_departamento: value(fields.departamento),
      p_provincia: value(fields.provincia),
      p_distrito: value(fields.distrito),
      p_localidad: value(fields.localidad),
      p_finca: value(fields.finca),
      p_latitud: latitud,
      p_longitud: longitud,
    },
  };
}

export function parseProducerCreate(
  form: FormData,
  actorRole: "admin" | "distributor",
): Parsed<ProducerArgs & { p_clave: string; p_distribuidor: string | null }> {
  const clave = readKey(form);
  if (!clave) return { ok: false, error: KEY_ERROR };
  let distribuidor: string | null = null;
  // Solo la administración elige responsable. Para un distribuidor el campo se ignora: lo fija la sesión.
  if (actorRole === "admin") {
    distribuidor = readId(form, "distribuidor");
    if (!distribuidor) return { ok: false, error: "Elige el distribuidor responsable." };
  }
  const data = parseProducerData(form);
  if (!data.ok) return data;
  return { ok: true, value: { ...data.value, p_clave: clave, p_distribuidor: distribuidor } };
}

export function parseProducerEdit(form: FormData): Parsed<ProducerArgs & { p_id: string }> {
  const id = readId(form, "id");
  if (!id) return { ok: false, error: "El productor indicado no es válido." };
  const data = parseProducerData(form);
  if (!data.ok) return data;
  return { ok: true, value: { ...data.value, p_id: id } };
}

export function parseProducerArchive(form: FormData): Parsed<{ p_id: string; p_archivar: boolean }> {
  const id = readId(form, "id");
  const archivar = raw(form, "archivar");
  if (!id || (archivar !== "true" && archivar !== "false")) {
    return { ok: false, error: "El productor indicado no es válido." };
  }
  return { ok: true, value: { p_id: id, p_archivar: archivar === "true" } };
}

// ───────────────────────── Lotes ─────────────────────────

const MIN_YEAR = 2000;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function isRealDate(y: number, m: number, d: number): boolean {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function readHarvest(form: FormData): Field<string | null> {
  const text = raw(form, "cosecha").trim();
  if (text === "") return { ok: true, value: null };
  const match = CALENDAR_DATE.exec(text);
  if (!match || !isRealDate(Number(match[1]), Number(match[2]), Number(match[3])) || Number(match[1]) < MIN_YEAR) {
    return { ok: false, error: "La fecha de cosecha no es válida." };
  }
  return { ok: true, value: text };
}

// El campo es la hora local de Lima (UTC-5, sin horario de verano). Se envía con su desplazamiento explícito.
// No hay valor por omisión: un reintento con los mismos datos debe producir exactamente el mismo instante.
function readReceived(form: FormData, now: number): Field<{ iso: string; day: string }> {
  const text = raw(form, "recibido").trim();
  const match = LOCAL_DATETIME.exec(text);
  const bad = { ok: false, error: "Indica la fecha y la hora de recepción." } as const;
  if (!match) return bad;
  const [y, m, d, hh, mm] = match.slice(1).map(Number);
  if (!isRealDate(y, m, d) || hh > 23 || mm > 59 || y < MIN_YEAR) return bad;
  const iso = `${text}:00-05:00`;
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) return bad;
  if (instant > now) return { ok: false, error: "La recepción no puede estar en el futuro." };
  return { ok: true, value: { iso, day: text.slice(0, 10) } };
}

export type LotArgs = {
  p_clave: string;
  p_productor: string;
  p_variedad: string | null;
  p_proceso: string;
  p_cosecha: string | null;
  p_recibido_en: string;
  p_peso: string | null;
  p_notas: string | null;
};

export function parseLot(form: FormData, now: number = Date.now()): Parsed<LotArgs> {
  const clave = readKey(form);
  if (!clave) return { ok: false, error: KEY_ERROR };
  const productor = readId(form, "productor");
  if (!productor) return { ok: false, error: "Elige el productor." };
  const proceso = raw(form, "proceso");
  if (!isProcessType(proceso)) return { ok: false, error: "Elige el tipo de proceso de la lista." };

  const fields = {
    variedad: readText(form, "variedad", { label: "la variedad", max: 80, required: true }),
    cosecha: readHarvest(form),
    recibido: readReceived(form, now),
    peso: readDecimal(form, "peso", { label: "el peso recibido en kg", intDigits: 9, scale: 3, required: true }),
    notas: readText(form, "notas", { label: "las notas", max: 1000, multiline: true }),
  };
  const error = firstError(fields);
  if (error) return { ok: false, error };

  const peso = value(fields.peso);
  if (peso === null || Number(peso) <= 0) return { ok: false, error: "El peso debe ser mayor que cero." };
  const cosecha = value(fields.cosecha);
  const recibido = value(fields.recibido);
  if (cosecha !== null && cosecha > recibido.day) {
    return { ok: false, error: "La cosecha no puede ser posterior a la fecha de recepción." };
  }
  return {
    ok: true,
    value: {
      p_clave: clave,
      p_productor: productor,
      p_variedad: value(fields.variedad),
      p_proceso: proceso,
      p_cosecha: cosecha,
      p_recibido_en: recibido.iso,
      p_peso: peso,
      p_notas: value(fields.notas),
    },
  };
}

// ───────────────────────── Calidad ─────────────────────────

export type AssessmentArgs = {
  p_clave: string;
  p_lote: string;
  p_humedad: string | null;
  p_defectos: string | null;
  p_puntaje: string | null;
  p_clasificacion: string | null;
  p_observaciones: string | null;
};

export function parseAssessment(form: FormData): Parsed<AssessmentArgs> {
  const clave = readKey(form);
  if (!clave) return { ok: false, error: KEY_ERROR };
  const lote = readId(form, "lote");
  if (!lote) return { ok: false, error: "El lote indicado no es válido." };

  const fields = {
    humedad: readDecimal(form, "humedad", { label: "la humedad", intDigits: 3, scale: 2, max: 100 }),
    defectos: readDecimal(form, "defectos", { label: "el porcentaje de defectos", intDigits: 3, scale: 2, max: 100 }),
    puntaje: readDecimal(form, "puntaje", { label: "el puntaje de catación", intDigits: 3, scale: 2, max: 100 }),
    clasificacion: readText(form, "clasificacion", { label: "la clasificación", max: 80 }),
    observaciones: readText(form, "observaciones", { label: "las observaciones", max: 1000, multiline: true }),
  };
  const error = firstError(fields);
  if (error) return { ok: false, error };

  const measured = [
    value(fields.humedad), value(fields.defectos), value(fields.puntaje),
    value(fields.clasificacion), value(fields.observaciones),
  ];
  if (measured.every((item) => item === null)) {
    return { ok: false, error: "Registra al menos un dato de la evaluación." };
  }
  return {
    ok: true,
    value: {
      p_clave: clave,
      p_lote: lote,
      p_humedad: value(fields.humedad),
      p_defectos: value(fields.defectos),
      p_puntaje: value(fields.puntaje),
      p_clasificacion: value(fields.clasificacion),
      p_observaciones: value(fields.observaciones),
    },
  };
}

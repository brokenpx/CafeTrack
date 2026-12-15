// Resultado de una acción de formulario: vacío antes de enviar, error o éxito después.
// Es estructuralmente igual a AdminState, por lo que StateAlert lo muestra sin cambios.
export type ActionState = { error: string } | { ok: string } | null;

import type { AdminState } from "@/lib/auth/admin-state";
import { Alert } from "./alert";

// Vacío mientras no hay resultado. Error o éxito después de ejecutar la acción.
export function StateAlert({ state }: { state: AdminState }) {
  if (!state) return null;
  return "error" in state
    ? <Alert tone="error">{state.error}</Alert>
    : <Alert tone="success">{state.ok}</Alert>;
}

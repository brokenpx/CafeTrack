"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

type Props = { children: ReactNode; pending?: string; variant?: "primary" | "quiet" };

// Estado de carga: se desactiva y cambia el texto mientras la acción de servidor se ejecuta.
export function SubmitButton({ children, pending = "Procesando…", variant = "primary" }: Props) {
  const { pending: busy } = useFormStatus();
  const look = variant === "primary"
    ? "bg-pine text-white hover:bg-leaf"
    : "border border-pine/30 text-pine hover:bg-mist";
  return (
    <button
      type="submit"
      disabled={busy}
      className={`inline-flex min-h-12 items-center justify-center rounded-full px-6 font-semibold transition-colors disabled:opacity-60 ${look}`}
    >
      {busy ? pending : children}
    </button>
  );
}

import type { ReactNode } from "react";

const styles = {
  error: "border-earth/40 bg-earth/10 text-earth",
  success: "border-leaf/40 bg-mist text-pine",
  info: "border-pine/20 bg-white text-ink",
} as const;

type Props = { tone: keyof typeof styles; children: ReactNode };

// Los errores se anuncian al instante (role=alert). El resto, de forma cortés (role=status).
export function Alert({ tone, children }: Props) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-4 py-3 text-sm ${styles[tone]}`}>
      {children}
    </p>
  );
}

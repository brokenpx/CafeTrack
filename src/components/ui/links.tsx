import Link from "next/link";
import type { ReactNode } from "react";

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="w-fit text-sm font-semibold underline underline-offset-4">{children}</Link>;
}

export function ButtonLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-13 w-fit items-center rounded-full bg-pine px-6 font-semibold text-white transition-colors hover:bg-leaf"
    >
      {children}
    </Link>
  );
}

// Etiqueta de estado con texto (nunca solo color).
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "muted" }) {
  const look = tone === "muted" ? "border-earth/40 bg-earth/10 text-earth" : "border-leaf/40 bg-mist text-pine";
  return <span className={`inline-block rounded-full border px-3 py-0.5 text-xs font-semibold ${look}`}>{children}</span>;
}

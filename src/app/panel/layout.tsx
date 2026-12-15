import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { requireActor } from "@/lib/auth/session";

export const metadata: Metadata = { robots: { index: false } };

// El diseño no protege a las páginas hijas: cada una vuelve a exigir su rol.
export default async function PanelLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  return <AppShell actor={actor}>{children}</AppShell>;
}

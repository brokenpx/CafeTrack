import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { requireActor } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Mi perfil | CaféTrack", robots: { index: false } };

export default async function ProfileLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  return <AppShell actor={actor}>{children}</AppShell>;
}

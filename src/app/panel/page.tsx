import { redirect } from "next/navigation";
import { homeFor } from "@/lib/auth/roles";
import { requireActor } from "@/lib/auth/session";

export default async function Panel() {
  const actor = await requireActor();
  redirect(homeFor(actor.role));
}

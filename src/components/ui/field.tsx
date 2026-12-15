import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<"input">, "id" | "name"> & { name: string; label: string; hint?: string };

export function Field({ name, label, hint, ...input }: Props) {
  const hintId = hint ? `${name}-ayuda` : undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={name} className="text-sm font-semibold">{label}</label>
      <input
        id={name}
        name={name}
        aria-describedby={hintId}
        className="min-h-12 rounded-lg border border-pine/30 bg-white px-3 text-base text-pine read-only:bg-mist read-only:text-ink"
        {...input}
      />
      {hint && <p id={hintId} className="text-sm text-ink">{hint}</p>}
    </div>
  );
}

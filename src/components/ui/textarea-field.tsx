import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<"textarea">, "id" | "name"> & { name: string; label: string; hint?: string };

export function TextAreaField({ name, label, hint, ...area }: Props) {
  const hintId = hint ? `${name}-ayuda` : undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={name} className="text-sm font-semibold">{label}</label>
      <textarea
        id={name}
        name={name}
        rows={3}
        aria-describedby={hintId}
        className="rounded-lg border border-pine/30 bg-white px-3 py-2 text-base text-pine"
        {...area}
      />
      {hint && <p id={hintId} className="text-sm text-ink">{hint}</p>}
    </div>
  );
}

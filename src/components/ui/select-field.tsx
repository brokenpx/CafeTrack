import type { ComponentProps } from "react";

type Option = { value: string; label: string };
type Props = Omit<ComponentProps<"select">, "id" | "name" | "children"> & {
  name: string;
  label: string;
  options: readonly Option[];
  placeholder?: string;
  hint?: string;
};

export function SelectField({ name, label, options, placeholder, hint, ...select }: Props) {
  const hintId = hint ? `${name}-ayuda` : undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={name} className="text-sm font-semibold">{label}</label>
      <select
        id={name}
        name={name}
        aria-describedby={hintId}
        className="min-h-12 rounded-lg border border-pine/30 bg-white px-3 text-base text-pine"
        {...select}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      {hint && <p id={hintId} className="text-sm text-ink">{hint}</p>}
    </div>
  );
}

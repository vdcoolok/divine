import { GlassSelect, type GlassSelectOption } from "./liquid-glass/glass-select";

export type FluidGlassSelectOption = {
  value: string;
  label: string;
  swatch?: string;
  disabled?: boolean;
  group?: string;
};

export type FluidGlassSelectBridgeProps = {
  label: string;
  value: string | null;
  options: FluidGlassSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  search?: string;
  empty?: string;
  disabled?: boolean;
};

export default function FluidGlassSelectBridge({
  label,
  value,
  options,
  onChange,
  placeholder = "Select…",
  search = "Search…",
  empty = "No matches",
  disabled = false,
}: FluidGlassSelectBridgeProps) {
  const mapped: GlassSelectOption[] = options.map((option) => ({
    value: option.value,
    disabled: option.disabled,
    group: option.group,
    label: option.swatch ? (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <span
          aria-hidden
          style={{
            width: 14,
            height: 14,
            flex: "0 0 14px",
            borderRadius: 999,
            background: option.swatch,
            boxShadow: "inset 0 0 0 1px rgba(128, 128, 128, 0.4)",
          }}
        />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{option.label}</span>
      </span>
    ) : (
      option.label
    ),
  }));

  return (
    <GlassSelect
      label={label}
      options={mapped}
      value={value ?? ""}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      placeholder={placeholder}
      search={search}
      empty={empty}
      disabled={disabled}
    />
  );
}

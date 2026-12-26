import { GlassInput } from "./liquid-glass/glass-input";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidGlassInputBridgeProps = {
  value: string;
  onValueChange?: (value: string) => void;
  label: string;
  placeholder?: string;
  icon?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
  clearLabel?: string;
  type?: "search" | "text";
  inputMode?: "search" | "text" | "none" | "numeric" | "tel" | "url" | "email" | "decimal";
  enterKeyHint?: "search" | "done" | "go" | "next" | "send";
};

export default function FluidGlassInputBridge({
  value,
  onValueChange,
  label,
  placeholder = "",
  icon = "search",
  size = "md",
  className = "",
  clearLabel = "Clear search",
  type = "search",
  inputMode = "search",
  enterKeyHint,
}: FluidGlassInputBridgeProps) {
  return (
    <div className={`divine-glass-input ${className}`}>
      <GlassInput
        value={value ?? ""}
        onValueChange={(next) => onValueChange?.(next)}
        aria-label={label}
        placeholder={placeholder}
        type={type}
        inputMode={inputMode}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint={enterKeyHint ?? (type === "search" ? "search" : "done")}
        clearLabel={clearLabel}
        start={icon ? fluidIcon(icon, 16, 2) : undefined}
        size={size}
        material="clear"
        tint={0.74}
        className="w-full"
      />
    </div>
  );
}

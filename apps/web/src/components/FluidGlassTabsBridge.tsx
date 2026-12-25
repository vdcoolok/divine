import { GlassTabs } from "./liquid-glass/glass-tabs";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidGlassTabsOption = {
  value: string;
  label: string;
  icon?: string;
  disabled?: boolean;
};

export type FluidGlassTabsBridgeProps = {
  options: FluidGlassTabsOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  size?: "sm" | "md" | "lg";
  orientation?: "horizontal" | "vertical";
  className?: string;
};

export default function FluidGlassTabsBridge({
  options,
  value,
  onChange,
  ariaLabel,
  size = "sm",
  orientation = "horizontal",
  className = "",
}: FluidGlassTabsBridgeProps) {
  const mapped = options.map((option) => ({
    value: option.value,
    label: option.label,
    icon: option.icon ? fluidIcon(option.icon, 16, 2) : undefined,
    "aria-label": option.label,
  }));

  return (
    <div className="fluid-glass-tabs w-full">
      <GlassTabs
        aria-label={ariaLabel}
        options={mapped}
        value={value}
        onValueChange={onChange}
        size={size}
        orientation={orientation}
        className={`max-w-full ${className}`}
      />
    </div>
  );
}

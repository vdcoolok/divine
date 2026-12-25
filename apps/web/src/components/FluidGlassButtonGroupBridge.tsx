import { GlassButtonGroup, GlassButtonGroupItem } from "./liquid-glass";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidGlassButtonGroupItem = {
  id: string;
  label?: string;
  icon?: string;
  reveal?: string;
  ariaLabel?: string;
  disabled?: boolean;
  active?: boolean;
  className?: string;
};

export type FluidGlassButtonGroupBridgeProps = {
  items: FluidGlassButtonGroupItem[];
  onSelect: (id: string) => void;
  ariaLabel: string;
  orientation?: "horizontal" | "vertical";
  size?: "sm" | "md" | "lg";
  material?: "clear" | "tinted";
  className?: string;
};

export default function FluidGlassButtonGroupBridge({
  items,
  onSelect,
  ariaLabel,
  orientation = "horizontal",
  size = "md",
  material = "clear",
  className = "",
}: FluidGlassButtonGroupBridgeProps) {
  return (
    <div className={`divine-glass-button-group ${className}`}>
      <GlassButtonGroup
        aria-label={ariaLabel}
        orientation={orientation}
        size={size}
        material={material}
      >
        {items.map((item) => (
          <GlassButtonGroupItem
            key={item.id}
            aria-label={item.ariaLabel ?? item.label}
            aria-pressed={item.active === undefined ? undefined : item.active}
            data-active={item.active ? "" : undefined}
            disabled={item.disabled}
            reveal={item.reveal}
            className={`${item.active ? "divine-glass-group-active" : ""} ${item.className ?? ""}`}
            onClick={() => onSelect(item.id)}
          >
            {item.icon ? fluidIcon(item.icon, 16, 2) : null}
            {item.label ? <span>{item.label}</span> : null}
          </GlassButtonGroupItem>
        ))}
      </GlassButtonGroup>
    </div>
  );
}

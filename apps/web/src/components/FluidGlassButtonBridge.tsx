import { GlassButton, type GlassButtonSize, type GlassSurface } from "./liquid-glass";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidGlassButtonBridgeProps = {
  label: string;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  icon?: string;
  iconPosition?: "start" | "end";
  material?: "clear" | "tinted";
  surface?: GlassSurface;
  size?: GlassButtonSize;
  pull?: boolean;
  tint?: number;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  className?: string;
  ariaLabel?: string;
};

export default function FluidGlassButtonBridge({
  label,
  onClick,
  icon,
  iconPosition = "end",
  material = "clear",
  surface,
  size = "md",
  pull = true,
  tint,
  disabled = false,
  type = "button",
  className = "",
  ariaLabel,
}: FluidGlassButtonBridgeProps) {
  return (
    <GlassButton
      material={material}
      surface={surface}
      size={size}
      pull={pull}
      tint={tint}
      disabled={disabled}
      type={type}
      onClick={onClick}
      aria-label={ariaLabel}
      className={`divine-glass-button ${className}`}
      icon={icon ? fluidIcon(icon, 16, 2) : undefined}
      iconPosition={iconPosition}
    >
      {label}
    </GlassButton>
  );
}

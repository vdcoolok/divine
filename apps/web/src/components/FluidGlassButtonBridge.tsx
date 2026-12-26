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
  subtitle?: string;
  badge?: string;
  id?: string;
  role?: string;
  tabIndex?: number;
  ariaSelected?: boolean;
  ariaControls?: string;
  ariaCurrent?: "page" | "step" | "location" | "date" | "time" | "true" | "false" | boolean;
  ariaPressed?: boolean;
  title?: string;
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
  subtitle,
  badge,
  id,
  role,
  tabIndex,
  ariaSelected,
  ariaControls,
  ariaCurrent,
  ariaPressed,
  title,
}: FluidGlassButtonBridgeProps) {
  const content = subtitle || badge ? (
    <span className="fluid-glass-button-copy">
      <span className="fluid-glass-button-text">
        <span className="fluid-glass-button-label">{label}</span>
        {subtitle ? <span className="fluid-glass-button-subtitle">{subtitle}</span> : null}
      </span>
      {badge ? <span className="fluid-glass-button-badge">{badge}</span> : null}
    </span>
  ) : (
    label
  );

  return (
    <GlassButton
      id={id}
      role={role}
      tabIndex={tabIndex}
      aria-selected={ariaSelected}
      aria-controls={ariaControls}
      aria-current={ariaCurrent}
      aria-pressed={ariaPressed}
      title={title}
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
      icon={icon ? fluidIcon(icon, 18, 2) : undefined}
      iconPosition={iconPosition}
    >
      {content}
    </GlassButton>
  );
}

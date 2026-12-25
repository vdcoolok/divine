import { GlassActionButton, type GlassSurface } from "./liquid-glass";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidGlassActionButtonBridgeProps = {
  label: string;
  onAction: () => unknown;
  onError?: (error: unknown) => void;
  pendingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
  resetAfter?: number;
  resetKey?: unknown;
  size?: "sm" | "md" | "lg";
  material?: "clear" | "tinted";
  surface?: GlassSurface;
  icon?: string;
  tint?: number;
  className?: string;
  disabled?: boolean;
};

export default function FluidGlassActionButtonBridge({
  label,
  onAction,
  onError,
  pendingLabel,
  successLabel,
  errorLabel,
  resetAfter = 1400,
  resetKey,
  size = "md",
  material = "clear",
  surface,
  icon,
  tint,
  className = "",
  disabled = false,
}: FluidGlassActionButtonBridgeProps) {
  return (
    <GlassActionButton
      size={size}
      material={material}
      surface={surface}
      icon={icon ? fluidIcon(icon, 16, 2) : undefined}
      tint={tint}
      className={`divine-glass-action-button ${className}`}
      disabled={disabled}
      pendingLabel={pendingLabel}
      successLabel={successLabel}
      errorLabel={errorLabel}
      resetAfter={resetAfter}
      resetKey={resetKey}
      onAction={onAction}
      onActionError={onError}
    >
      {label}
    </GlassActionButton>
  );
}

import { GlassActionButton } from "./liquid-glass";

export type FluidGlassActionButtonBridgeProps = {
  label: string;
  onAction: () => unknown;
  onError?: (error: unknown) => void;
  pendingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
  resetAfter?: number;
  size?: "sm" | "md" | "lg";
  material?: "clear" | "tinted";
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
  size = "md",
  material = "clear",
  className = "",
  disabled = false,
}: FluidGlassActionButtonBridgeProps) {
  return (
    <GlassActionButton
      size={size}
      material={material}
      className={`divine-glass-action-button ${className}`}
      disabled={disabled}
      pendingLabel={pendingLabel}
      successLabel={successLabel}
      errorLabel={errorLabel}
      resetAfter={resetAfter}
      onAction={onAction}
      onActionError={onError}
    >
      {label}
    </GlassActionButton>
  );
}

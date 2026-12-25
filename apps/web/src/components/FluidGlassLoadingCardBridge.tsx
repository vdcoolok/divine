import { GlassCard } from "./liquid-glass";

export type FluidGlassLoadingCardBridgeProps = {
  label?: string;
};

export default function FluidGlassLoadingCardBridge({
  label = "Loading...",
}: FluidGlassLoadingCardBridgeProps) {
  return (
    <GlassCard
      className="home-loading-card"
      aria-live="polite"
      aria-label="Loading your music"
    >
      <span className="home-loading-spinner" aria-hidden="true" />
      <span className="home-loading-label">{label}</span>
    </GlassCard>
  );
}

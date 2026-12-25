import { GlassCard } from "./liquid-glass";

export type FluidGlassLoadingCardBridgeProps = {
  label?: string;
  done?: boolean;
};

export default function FluidGlassLoadingCardBridge({
  label = "Loading...",
  done = false,
}: FluidGlassLoadingCardBridgeProps) {
  return (
    <GlassCard
      surface="clear"
      adaptive={false}
      className="home-loading-card rounded-[32px]"
      aria-live="polite"
      aria-label={done ? "Loaded" : "Loading your music"}
    >
      <span className="home-loading-mark" aria-hidden="true">
        <span className="home-loading-halo" />
        <span className="home-loading-ring" />
        <span className="home-loading-orb">
          <img src="/cherub.png" alt="" draggable={false} />
        </span>
        <span className="home-loading-check" />
      </span>
      <span className="home-loading-label">{label}</span>
      <span className="home-loading-bar" aria-hidden="true">
        <i />
      </span>
    </GlassCard>
  );
}

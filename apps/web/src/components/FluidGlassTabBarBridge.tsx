import GlassTabBar from "./liquid-glass/glass-tab-bar";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidGlassTabBarItem = {
  value: string;
  label: string;
  icon: string;
};

export type FluidGlassTabBarBridgeProps = {
  items: FluidGlassTabBarItem[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
};

export default function FluidGlassTabBarBridge({
  items,
  value,
  onChange,
  ariaLabel,
}: FluidGlassTabBarBridgeProps) {
  const mapped = items.map((item) => ({
    value: item.value,
    label: item.label,
    icon: fluidIcon(item.icon, 24, 1.8),
  }));

  return (
    <div className="fluid-glass-tab-bar w-full">
      <GlassTabBar
        aria-label={ariaLabel}
        items={mapped}
        value={value}
        onValueChange={onChange}
      />
    </div>
  );
}

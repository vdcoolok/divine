import GlassTabBar from "./liquid-glass/glass-tab-bar";
import { Icon } from "./liquid-glass/controls/Icon";
import type { IconName } from "./liquid-glass/controls/Icon";

export type FluidGlassTabBarItem = {
  value: string;
  label: string;
  icon: IconName;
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
    icon: <Icon name={item.icon} size={22} />,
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

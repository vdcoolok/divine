import { useEffect, useRef } from "react";
import Switch from "./liquid-glass/controls/Switch";

export type FluidSwitchBridgeProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  labelledBy?: string;
  size?: "sm" | "md" | "lg";
  theme?: "light" | "dark";
  color?: string;
  title?: string;
};

export default function FluidSwitchBridge({
  checked,
  onChange,
  disabled = false,
  label = "",
  labelledBy = "",
  size = "md",
  theme = "light",
  color,
  title,
}: FluidSwitchBridgeProps) {
  const hostRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const button = hostRef.current?.querySelector<HTMLButtonElement>('button[role="switch"]');
    if (!button) return;
    if (label) button.setAttribute("aria-label", label);
    else button.removeAttribute("aria-label");
    if (labelledBy) button.setAttribute("aria-labelledby", labelledBy);
    else button.removeAttribute("aria-labelledby");
  });

  return (
    <span ref={hostRef} className="inline-flex items-center" title={title}>
      <Switch
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        size={size}
        theme={theme}
        color={color}
        label=""
      />
    </span>
  );
}

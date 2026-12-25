import { useEffect, useRef } from "react";
import RangeSlider from "./liquid-glass/controls/RangeSlider";

export type FluidRangeSliderBridgeProps = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel?: string;
  theme?: "light" | "dark";
  color?: string;
  size?: "sm" | "md" | "lg" | "xl";
  disabled?: boolean;
};

export default function FluidRangeSliderBridge({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  ariaLabel = "",
  theme = "dark",
  color,
  size = "md",
  disabled = false,
}: FluidRangeSliderBridgeProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !ariaLabel) return;
    for (const input of Array.from(host.querySelectorAll<HTMLInputElement>('input[type="range"]'))) {
      input.setAttribute("aria-label", ariaLabel);
    }
  });

  return (
    <div ref={hostRef} className={`fluid-range-slider w-full${disabled ? " fluid-range-slider-disabled" : ""}`} aria-disabled={disabled || undefined}>
      <RangeSlider
        value={value}
        onChange={(next) => { if (!disabled) onChange(next); }}
        min={min}
        max={max}
        step={step}
        label=""
        showValue={false}
        theme={theme}
        color={color}
        size={size}
      />
    </div>
  );
}

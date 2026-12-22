export type DropdownOption = { value: string; label: string; swatch?: string };

export type SettingDropdown = {
  id: string;
  label: string;
  current: string;
  options: DropdownOption[];
  onPick: (value: string) => void;
  top: number;
  left: number;
  width: number;
};

export const dropdownState = $state<{ current: SettingDropdown | null }>({
  current: null,
});

export function closeDropdown() {
  dropdownState.current = null;
}

export function toggleDropdown(
  id: string,
  trigger: HTMLElement,
  config: Omit<SettingDropdown, "id" | "top" | "left" | "width">,
) {
  if (dropdownState.current?.id === id) {
    dropdownState.current = null;
    return;
  }
  const rect = trigger.getBoundingClientRect();
  const viewportW = typeof window !== "undefined" ? window.innerWidth : 1024;
  const viewportH = typeof window !== "undefined" ? window.innerHeight : 768;
  const width = Math.min(320, Math.max(208, viewportW - 24));
  const left = Math.max(12, Math.min(rect.right - width, viewportW - width - 12));
  const estimatedHeight = Math.min(340, config.options.length * 44 + 14);
  let top = rect.bottom + 8;
  if (top + estimatedHeight > viewportH - 12) {
    top = Math.max(12, rect.top - estimatedHeight - 8);
  }
  dropdownState.current = {
    id,
    ...config,
    top,
    left,
    width,
  };
}

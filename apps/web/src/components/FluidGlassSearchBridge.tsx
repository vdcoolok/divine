import { GlassSearch, type GlassSearchItem, type GlassSearchLayer } from "./liquid-glass/glass-search";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidGlassSearchBridgeLayer = {
  value: string;
  label: string;
  icon?: string;
  items?: { value: string; label: string; description?: string; icon?: string; keywords?: string[]; disabled?: boolean }[];
  search?: (query: string, signal: AbortSignal) => Promise<{ value: string; label: string; description?: string; icon?: string; keywords?: string[]; disabled?: boolean }[]>;
};

export type FluidGlassSearchBridgeProps = {
  layers: FluidGlassSearchBridgeLayer[];
  label: string;
  placeholder?: string;
  onAction?: (item: { value: string; label: string; description?: string }, layer: { value: string; label: string }) => unknown;
  onQueryChange?: (query: string) => void;
  defaultLayer?: string | null;
  empty?: string;
  limit?: number;
  material?: "clear" | "tinted";
  tint?: number;
  blur?: number;
  arrive?: boolean;
  className?: string;
  plain?: boolean;
};

function mapItem(item: NonNullable<FluidGlassSearchBridgeLayer["items"]>[number]): GlassSearchItem {
  return {
    value: item.value,
    label: item.label,
    description: item.description,
    icon: item.icon ? fluidIcon(item.icon, 16, 2) : undefined,
    keywords: item.keywords,
    disabled: item.disabled,
  };
}

export default function FluidGlassSearchBridge({
  layers,
  label,
  placeholder = "Search",
  onAction,
  onQueryChange,
  defaultLayer = null,
  empty = "No results",
  limit = 50,
  material = "clear",
  tint,
  blur,
  arrive = false,
  className = "",
  plain = false,
}: FluidGlassSearchBridgeProps) {
  const mapped: GlassSearchLayer[] = layers.map((layer) => ({
    value: layer.value,
    label: layer.label,
    icon: fluidIcon(layer.icon ?? "sparkles", 18, 2),
    items: layer.items?.map(mapItem),
    search: layer.search
      ? async (query, signal) => (await layer.search(query, signal)).map(mapItem)
      : undefined,
  }));

  return (
    <div className={`divine-glass-search ${className}`}>
      <GlassSearch
        layers={mapped}
        label={label}
        placeholder={placeholder}
        defaultLayer={defaultLayer}
        empty={empty}
        limit={limit}
        material={material}
        tint={tint}
        blur={blur}
        arrive={arrive}
        plain={plain}
        tempo="quick"
        onQueryChange={onQueryChange}
        onAction={(item, layer) =>
          onAction?.(
            { value: item.value, label: item.label, description: item.description },
            { value: layer.value, label: layer.label },
          )
        }
      />
    </div>
  );
}

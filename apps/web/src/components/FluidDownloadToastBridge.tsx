import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import {
  GlassToast,
  GlassToaster,
  createToaster,
  type GlassToastData,
} from "./liquid-glass/glass-toast";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidDownloadToastBridgeProps = {
  active: boolean;
  title: string;
  description: string;
  percent: number;
  mode: "downloading" | "paused" | "idle";
  onOpen?: () => void;
};

type DownloadToastPayload = {
  title: string;
  description: string;
  percent: number;
  mode: FluidDownloadToastBridgeProps["mode"];
};

const downloadToaster = createToaster<ReactNode>({ duration: Infinity });
const TOAST_ID = "divine-download-toast";

export default function FluidDownloadToastBridge({
  active,
  title,
  description,
  percent,
  mode,
  onOpen,
}: FluidDownloadToastBridgeProps) {
  const openRef = useRef<(() => void) | undefined>(onOpen);
  openRef.current = onOpen;
  const toastIdRef = useRef<string | null>(null);
  const clamped = Math.max(0, Math.min(100, Math.round(percent || 0)));
  const progress = clamped > 0 ? clamped : 0;

  useEffect(() => {
    if (!active) {
      if (toastIdRef.current) {
        downloadToaster.dismiss(toastIdRef.current);
        toastIdRef.current = null;
      }
      return;
    }
    const payload: DownloadToastPayload = {
      title,
      description,
      percent: progress,
      mode,
    };
    const options = {
      id: TOAST_ID,
      title,
      description,
      data: payload,
      duration: Infinity,
      dismissible: false,
    };
    if (!toastIdRef.current || !downloadToaster.update(toastIdRef.current, options)) {
      toastIdRef.current = downloadToaster(options);
    }
  }, [active, title, description, progress, mode]);

  useEffect(() => {
    return () => {
      if (toastIdRef.current) {
        downloadToaster.dismiss(toastIdRef.current);
        toastIdRef.current = null;
      }
    };
  }, []);

  return (
    <GlassToaster
      toaster={downloadToaster}
      side="bottom"
      align="center"
      offset={20}
      gather={false}
      className="divine-dl-toaster"
      aria-label="Download progress"
    >
      {(toastData: GlassToastData) => {
        const payload = (toastData.data ?? {}) as DownloadToastPayload;
        const value = Math.max(0, Math.min(100, payload.percent ?? 0));
        return (
          <GlassToast
            className="dl-download-toast"
            icon={
              <span className="dl-toast-icon" aria-hidden="true">
                {fluidIcon("download", 17, 2)}
              </span>
            }
          >
            <div className="dl-toast-copy">
              <div className="dl-toast-top">
                <span className="dl-toast-title">{payload.title || "Downloading music"}</span>
                <span className="dl-toast-percent">{value}%</span>
              </div>
              <div
                className="dl-toast-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={value}
              >
                <span
                  className={`dl-toast-fill${value <= 0 ? " is-indeterminate" : ""}`}
                  style={{ width: `${value <= 0 ? 34 : value}%` }}
                />
              </div>
              <span className="dl-toast-desc">{payload.description}</span>
            </div>
            <button
              type="button"
              className="dl-toast-open"
              onClick={(event) => {
                event.stopPropagation();
                openRef.current?.();
              }}
            >
              Open
            </button>
          </GlassToast>
        );
      }}
    </GlassToaster>
  );
}

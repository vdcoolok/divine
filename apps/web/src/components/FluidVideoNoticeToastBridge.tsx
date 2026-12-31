import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import {
  GlassToast,
  GlassToastAction,
  GlassToaster,
  createToaster,
  type GlassToastData,
} from "./liquid-glass/glass-toast";
import { fluidIcon } from "./FluidGlassIcons";

export type FluidVideoNoticeToastBridgeProps = {
  visible: boolean;
  kind: "not-downloaded" | "audio-only";
  title: string;
  description: string;
  actionLabel: string;
  onOpen?: () => void;
  onDismiss?: () => void;
};

type VideoNoticePayload = {
  kind: FluidVideoNoticeToastBridgeProps["kind"];
  title: string;
  description: string;
  actionLabel: string;
};

const noticeToaster = createToaster<ReactNode>({ duration: Infinity });

export default function FluidVideoNoticeToastBridge({
  visible,
  kind,
  title,
  description,
  actionLabel,
  onOpen,
  onDismiss,
}: FluidVideoNoticeToastBridgeProps) {
  const openRef = useRef<(() => void) | undefined>(onOpen);
  openRef.current = onOpen;
  const dismissRef = useRef<(() => void) | undefined>(onDismiss);
  dismissRef.current = onDismiss;
  const toastIdRef = useRef<string | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (!visible) {
      if (toastIdRef.current) {
        noticeToaster.dismiss(toastIdRef.current);
        toastIdRef.current = null;
      }
      return;
    }
    const payload: VideoNoticePayload = {
      kind,
      title,
      description,
      actionLabel,
    };
    const makeOptions = (id: string) => ({
      id,
      title,
      description,
      data: payload,
      duration: Infinity,
      dismissible: true,
      action: {
        label: actionLabel,
        dismiss: true,
        onAction: () => {
          openRef.current?.();
        },
      },
      onDismiss: () => {
        dismissRef.current?.();
      },
    });
    const nextId = () => `divine-video-notice-toast-${++seqRef.current}`;
    if (!toastIdRef.current || !noticeToaster.update(toastIdRef.current, makeOptions(toastIdRef.current))) {
      toastIdRef.current = noticeToaster(makeOptions(nextId()));
    }
  }, [visible, kind, title, description, actionLabel]);

  useEffect(() => {
    return () => {
      if (toastIdRef.current) {
        noticeToaster.dismiss(toastIdRef.current);
        toastIdRef.current = null;
      }
    };
  }, []);

  if (!visible) return null;

  return (
    <GlassToaster
      toaster={noticeToaster}
      side="top"
      align="center"
      offset={20}
      gather={false}
      className="divine-video-notice-toaster"
      aria-label="Video notices"
    >
      {(toastData: GlassToastData) => {
        const payload = (toastData.data ?? {}) as VideoNoticePayload;
        return (
          <GlassToast
            className="dl-video-notice-toast"
            icon={
              <span className="dl-video-notice-icon" aria-hidden="true">
                {fluidIcon(payload.kind === "audio-only" ? "music" : "download", 17, 2)}
              </span>
            }
          >
            <div className="dl-video-notice-copy">
              <span className="dl-video-notice-title">{payload.title}</span>
              <span className="dl-video-notice-desc">{payload.description}</span>
            </div>
            <GlassToastAction className="dl-video-notice-action" />
          </GlassToast>
        );
      }}
    </GlassToaster>
  );
}

import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from "./liquid-glass/glass-dialog";

export type FluidGlassDialogBridgeProps = {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  alert?: boolean;
  onResult: (confirmed: boolean) => void;
};

export default function FluidGlassDialogBridge({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  alert = false,
  onResult,
}: FluidGlassDialogBridgeProps) {
  return (
    <GlassDialog
      alert={alert}
      open={open}
      onOpenChange={(nextOpen: boolean, details: { returnValue?: string }) => {
        if (nextOpen) return;
        onResult(details?.returnValue === "confirm");
      }}
    >
      <GlassDialogContent>
        <GlassDialogTitle>{title}</GlassDialogTitle>
        {description ? <GlassDialogDescription>{description}</GlassDialogDescription> : null}
        <GlassDialogFooter>
          {!alert ? (
            <GlassDialogClose value="cancel" onClick={() => undefined}>
              {cancelLabel}
            </GlassDialogClose>
          ) : null}
          <GlassDialogClose
            value="confirm"
            variant={destructive ? "destructive" : "solid"}
            onClick={() => undefined}
          >
            {confirmLabel}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

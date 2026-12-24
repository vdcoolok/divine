export function releaseWebglContext(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {}
}

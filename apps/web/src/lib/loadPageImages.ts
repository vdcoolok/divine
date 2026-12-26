export function eagerLoadImages(root: ParentNode = document) {
  for (const img of root.querySelectorAll<HTMLImageElement>('img[loading="lazy"]')) img.loading = "eager";
}

export function waitForImages(root: ParentNode = document, timeout = 2400): Promise<void> {
  const pending = Array.from(root.querySelectorAll<HTMLImageElement>("img")).filter((img) => !img.complete);
  if (pending.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    let left = pending.length;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeout);
    for (const img of pending) {
      const done = () => {
        left -= 1;
        if (left <= 0) finish();
      };
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    }
  });
}

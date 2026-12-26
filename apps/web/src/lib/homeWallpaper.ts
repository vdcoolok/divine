const DB_NAME = "divine-home-wallpaper";
const STORE = "wallpapers";
const KEY = "current";
const FALLBACK_KEY = "divine.home.wallpaper.v1";
const MAX_EDGE = 2560;
const MAX_INPUT_BYTES = 40 * 1024 * 1024;
const SOFT_OUTPUT_BYTES = 3.5 * 1024 * 1024;

export interface StoredHomeWallpaper {
  id: string;
  url: string;
  revoke: () => void;
}

interface WallpaperRecord {
  id: string;
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, 1);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    request.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
}

function runStore<T>(run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        let value: T;
        const done = (err: unknown) => {
          db.close();
          if (err) reject(err);
          else resolve(value);
        };
        try {
          const tx = db.transaction(STORE, "readwrite");
          const request = run(tx.objectStore(STORE));
          request.onsuccess = () => {
            value = request.result;
          };
          tx.oncomplete = () => done(null);
          tx.onabort = () => done(tx.error ?? request.error ?? new Error("IndexedDB transaction aborted"));
          tx.onerror = () => done(tx.error ?? request.error ?? new Error("IndexedDB transaction failed"));
        } catch (err) {
          done(err);
        }
      }),
  );
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image."));
    reader.readAsDataURL(blob);
  });
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function decodeFile(file: File): Promise<DecodedSource> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {}
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = "async";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That image could not be read."));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function renderScaled(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxEdge: number,
  quality: number,
): Promise<Blob> {
  const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Could not process that image."));
  ctx.fillStyle = "#0b0b0c";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  try {
    ctx.drawImage(source, 0, 0, width, height);
  } catch {
    return Promise.reject(new Error("Could not process that image."));
  }
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Could not process that image."));
        },
        "image/jpeg",
        quality,
      );
    } catch (err) {
      reject(err);
    }
  });
}

export async function prepareHomeWallpaper(file: File): Promise<Blob> {
  if (!file) throw new Error("No image selected.");
  if (file.type && !file.type.startsWith("image/")) {
    throw new Error("Choose an image file (PNG, JPG or WebP).");
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error("That image is over 40 MB. Choose a smaller one.");
  }
  const decoded = await decodeFile(file);
  try {
    if (!decoded.width || !decoded.height) throw new Error("That image could not be read.");
    let blob = await renderScaled(decoded.source, decoded.width, decoded.height, MAX_EDGE, 0.86);
    if (blob.size > SOFT_OUTPUT_BYTES) {
      blob = await renderScaled(decoded.source, decoded.width, decoded.height, 1920, 0.78);
    }
    return blob;
  } finally {
    try {
      decoded.close();
    } catch {}
  }
}

export async function saveHomeWallpaper(blob: Blob): Promise<StoredHomeWallpaper> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await runStore((store) => store.put({ id, blob } satisfies WallpaperRecord, KEY));
    try {
      window.localStorage.removeItem(FALLBACK_KEY);
    } catch {}
    const url = URL.createObjectURL(blob);
    return { id, url, revoke: () => URL.revokeObjectURL(url) };
  } catch {
    const dataUrl = await blobToDataUrl(blob);
    try {
      window.localStorage.setItem(FALLBACK_KEY, JSON.stringify({ id, dataUrl }));
    } catch {
      throw new Error("Wallpaper could not be saved on this device. Try a smaller image.");
    }
    return { id, url: dataUrl, revoke: () => {} };
  }
}

export async function loadHomeWallpaper(id: string | null): Promise<StoredHomeWallpaper | null> {
  if (!id) return null;
  try {
    const record = await runStore<WallpaperRecord | undefined>((store) => store.get(KEY));
    if (record && record.id === id && record.blob) {
      const url = URL.createObjectURL(record.blob);
      return { id, url, revoke: () => URL.revokeObjectURL(url) };
    }
  } catch {}
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: string; dataUrl?: string };
    if (parsed.id === id && typeof parsed.dataUrl === "string" && parsed.dataUrl.startsWith("data:image/")) {
      return { id, url: parsed.dataUrl, revoke: () => {} };
    }
  } catch {}
  return null;
}

export async function clearHomeWallpaper(): Promise<void> {
  try {
    await runStore((store) => store.delete(KEY));
  } catch {}
  try {
    window.localStorage.removeItem(FALLBACK_KEY);
  } catch {}
}

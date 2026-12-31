import { registerSW } from 'virtual:pwa-register';

/** The service worker's cache of photos, named in vite.config.ts. */
const PHOTO_CACHE = 'closecall-photos';

type UpdateHandler = () => void;

let handlers: UpdateHandler[] = [];
let update: ((reload?: boolean) => Promise<void>) | null = null;
let pending = false;

/** Registers the service worker and remembers when a new version is waiting. */
export function initPwa(): void {
  update = registerSW({
    immediate: true,
    onNeedRefresh() {
      pending = true;
      handlers.forEach((handler) => handler());
    },
  });
}

/** Calls back when a new version is ready, including one that arrived before subscribing. */
export function onUpdateAvailable(handler: UpdateHandler): () => void {
  handlers.push(handler);
  if (pending) handler();
  return () => {
    handlers = handlers.filter((h) => h !== handler);
  };
}

/**
 * Keeps today's photo for offline play when the service worker wasn't there to see it load, as on a first visit.
 * After that the worker keeps each day's photo itself.
 */
export async function keepPhoto(url: string): Promise<void> {
  if (!('serviceWorker' in navigator) || !('caches' in window) || navigator.serviceWorker.controller) return;
  await navigator.serviceWorker.ready;
  try {
    const photo = await fetch(url);
    // A missing photo is answered with the home page, and a success status.
    if (!photo.ok || !photo.headers.get('content-type')?.startsWith('image/')) return;
    await (await caches.open(PHOTO_CACHE)).put(url, photo);
  } catch {
    // Offline already, or out of room: the game still works while there's a connection.
  }
}

/** Activates the waiting service worker and reloads into the new version. */
export function applyUpdate(): void {
  void update?.(true);
}

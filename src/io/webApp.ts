// The hosted app as an installable web app (Tobias 2026-11-15, „1b“): at an https address the page
// links its manifest and icons and registers the service worker that the build wrote next to it
// (src/build/webApp.ts). A downloaded copy (file://) and the builds that are not uploaded link nothing.
import { WEB_APP_FILES, webAppHere, type OfflineStart } from '../logic/webApp';

let offlineStart: OfflineStart = 'unknown';
const listeners = new Set<() => void>();

function settle(state: OfflineStart): void {
  offlineStart = state;
  for (const listener of listeners) listener();
}

/** Whether the app is stored for a start without a network; for React's `useSyncExternalStore`. */
export const offlineStartState = (): OfflineStart => offlineStart;
export function onOfflineStart(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Opened from the home screen or as an installed app, not in a browser tab. */
export function openedAsApp(win: Window = window): boolean {
  // iOS Safari's own flag; elsewhere the display mode of the manifest.
  const ios = (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return ios || win.matchMedia?.('(display-mode: standalone)').matches === true;
}

/**
 * Registers the service worker and waits until a copy is stored. A copy stored earlier counts, also
 * when this visit's update fails: it still starts without a network.
 */
export async function storeForOfflineStart(
  workers: ServiceWorkerContainer | undefined,
): Promise<OfflineStart> {
  if (workers === undefined) return 'failed';
  try {
    const registration = await workers.register(WEB_APP_FILES.serviceWorker);
    if (registration.active) return 'ready';
    const worker = registration.installing ?? registration.waiting;
    if (!worker) return 'failed';
    return await new Promise((resolve) => {
      const look = () => {
        if (worker.state === 'activated') resolve('ready');
        else if (worker.state === 'redundant') resolve('failed');
      };
      worker.addEventListener('statechange', look);
      look();
    });
  } catch {
    const earlier = await workers.getRegistration().catch(() => undefined);
    return earlier?.active ? 'ready' : 'failed';
  }
}

function add(doc: Document, tag: 'link' | 'meta', attributes: Record<string, string>): void {
  const element = doc.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  doc.head.append(element);
}

/**
 * Links manifest and icons and registers the service worker. Behind the test zone's login the
 * manifest is fetched with the login's cookie (`crossorigin="use-credentials"`). Without a stored
 * copy the app runs as before, it only does not start offline; the start page says so where the app
 * was opened from the home screen (`offlineStartNote`).
 */
export function offerInstallation(doc: Document = document, nav: Navigator = navigator): void {
  if (!webAppHere(__WEB_APP__, doc.location.protocol)) return;
  add(doc, 'link', {
    rel: 'manifest',
    href: WEB_APP_FILES.manifest,
    crossorigin: 'use-credentials',
  });
  add(doc, 'link', { rel: 'apple-touch-icon', href: WEB_APP_FILES.appleTouch });
  add(doc, 'meta', { name: 'apple-mobile-web-app-title', content: doc.title });
  void storeForOfflineStart('serviceWorker' in nav ? nav.serviceWorker : undefined).then(settle);
}

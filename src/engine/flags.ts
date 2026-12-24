/** Country flags (4:3 SVG from the free flag-icons package), drawn by the map renderers and the ready-made scenes. */
let files: Record<string, string> = {};
try { files = import.meta.glob('/node_modules/flag-icons/flags/4x3/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>; } catch { /* outside Vite (tests): no flags */ }
const imgs = new Map<string, HTMLImageElement>();
export const hasFlag = (a2: string) => !!files[`/node_modules/flag-icons/flags/4x3/${a2.toLowerCase()}.svg`];
export function flagImage(a2?: string): HTMLImageElement | null {
  if (!a2) return null;
  let im = imgs.get(a2);
  if (!im) { const url = files[`/node_modules/flag-icons/flags/4x3/${a2.toLowerCase()}.svg`]; if (!url) return null; im = new Image(); im.src = url; imgs.set(a2, im); }
  return im.complete && im.naturalWidth ? im : null;
}
export function flagReady(a2?: string): Promise<void> { flagImage(a2); const im = a2 ? imgs.get(a2) : undefined; return im ? im.decode().catch(() => {}) : Promise.resolve(); }

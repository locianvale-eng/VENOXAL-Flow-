/**
 * Kings and famous people as old, free paintings: public/people/<id>.webp, list and sources in people.json (made by scripts/stickers/real/people.py).
 * Only pictures whose own page says public domain or CC0; no photographs of people.
 */
import data from './people.json';
export interface Person { id: string; name: string; also?: string[]; by?: string; year?: string; page: string }
export const PEOPLE = data as unknown as Person[];
const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^(sultan|king|queen|emperor|empress|tsar|captain|sir|general|mughal emperor) /, '').replace(/[^a-z0-9]/g, '');
let by: Map<string, Person> | null = null;
/** "Mehmed the Conqueror" -> the painting of Mehmed II; the whole name must fit, so that a story never shows the wrong person */
export function personOf(q: string): Person | null { if (!q) return null; if (!by) { by = new Map(); for (const p of PEOPLE) for (const n of [p.name, ...(p.also ?? [])]) by.set(key(n), p); } return by.get(key(q)) ?? null; }
export const personPicture = (p: Person): string => `people/${p.id}.webp`;
export const searchPeople = (q: string): Person[] => PEOPLE.filter((p) => !q || [p.name, ...(p.also ?? [])].some((n) => key(n).includes(key(q))));
export const personCredit = (p: Person): string => `${p.name}: ${p.by || 'old picture, artist unknown'}${p.year ? `, ${p.year}` : ''}. Public domain, ${p.page}`;
/** source lines for every painting a story shows (map elements, overlays, banners without an own picture) */
export function peopleCredits(scenes: unknown): string[] {
  const out = new Set<string>(), go = (x: any): void => { if (Array.isArray(x)) return x.forEach(go); if (!x || typeof x !== 'object') return; if ((x.type === 'sticker' || x.type === 'banner') && !x.image) { const p = personOf(String((x.type === 'banner' ? x.sticker ?? x.name : x.name) ?? '')); if (p) out.add(personCredit(p)); } Object.values(x).forEach(go); }; go(scenes); return [...out];
}

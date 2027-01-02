/** Every place name in a map scene. Also used by the job tools, so a wrong name is reported before anything is rendered. */
import { elementNames } from './mapElements';
import type { MapSpec, PlaceRef } from './mapScene';
import { ownShapes, resolvePlace } from './places';
import { findRealm, realmProblem, splitYear, suggestRealms, REALM_CREDIT } from './realms';
import { realmPlan, yearOf } from './realmElement';

export const homesOf = (s: MapSpec) => { ownShapes(s.shapes); const out = new Set<string>(); for (const c of s.states ?? []) { const p = resolvePlace(c); if (p.a2) out.add(p.a2); } return [...out]; };
const text = (x: unknown): x is string => typeof x === 'string';
export function mapNames(spec: MapSpec): { areas: string[]; points: string[] } {
  const el = (spec.elements ?? []).map(elementNames);
  return {
    areas: [...el.flatMap((x) => x.areas), ...(spec.highlights ?? []).flatMap((h) => (h.morphFrom && h.morphFrom !== 'previous' ? [h.place, h.morphFrom] : [h.place])), ...Object.keys(spec.values?.data ?? {}), ...(spec.camera ?? []).flatMap((k) => (Array.isArray(k.fit) && typeof k.fit[0] !== 'number' ? (k.fit as PlaceRef[]) : [k.fit as PlaceRef]).filter((x): x is string => text(x) && x !== 'world' && x !== 'ride' && x !== 'bearing'))],
    points: [...el.flatMap((x) => x.points), ...(spec.pins ?? []).map((p) => p.at), ...(spec.routes ?? []).flatMap((r) => r.points), ...(spec.camera ?? []).map((k) => k.at)].filter(text),
  };
}
/** one sentence for each name the maps do not know */
export function unknownPlaces(spec: MapSpec): string[] {
  const out = new Set<string>(), tried = <T,>(f: () => T): T | null => { try { return f(); } catch (e) { out.add((e as Error).message); return null; } };
  const homes = tried(() => homesOf(spec)) ?? [], n = mapNames(spec); n.areas.forEach((x) => tried(() => resolvePlace(x, 'area', homes))); n.points.forEach((x) => tried(() => resolvePlace(x, 'point', homes)));
  for (const e of spec.elements ?? []) if (e.type === 'realm') { const p = realmPlan(e); for (const y of [p.from, p.to]) if (!findRealm(p.name, y)) out.add(realmProblem(p.name, y) || `"${p.name}" is no realm of the old maps.${suggestRealms(p.name).length ? ` Did you mean ${suggestRealms(p.name).join(' or ')}?` : ''}`); }
  return [...out].filter(Boolean);
}
/** the credit line of the old borders, when a map shows some */
export const realmCredit = (spec: MapSpec): string | null => { const n = mapNames(spec), old = (x: string) => { const y = splitYear(x); return !!y && !!findRealm(y.name, y.year); }; return spec.era !== undefined || (spec.elements ?? []).some((e) => e.type === 'realm') || [...n.areas, ...n.points].some(old) ? REALM_CREDIT : null; };
export { yearOf };

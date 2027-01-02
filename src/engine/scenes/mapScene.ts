/**
 * Ready-made map scene: a photo-real or styled Earth with highlighted places, moving routes, pins, value maps and labels.
 * Give it names ("India", "Kerala", "Mumbai"); framing, mountains, borders, labels and sizes are worked out here.
 * Pure function of (spec, time) after prepareMap(), so the app, the hidden browser and job files draw the same picture.
 */
import { maskPlate } from '../finish';
import { aliveMap, clouds, snowfall, waves } from './alive';
import { groundAt, needsOf, probe } from './probe';
import { NAIP_ZOOM } from './groundSource';
import { geoContains, geoDistance, geoEquirectangular, geoInterpolate, geoPath } from 'd3-geo';
import { autoMoves, blendCams, makeView, nearLon, type Cam, type CamKey, type Motion, type View } from '../mapCamera';
import { diveZoom, flightAt, flightLegs, globeExtra, joinFlight, LANDSAT_ZOOM, POLE, type Track } from './flightPath';
import { addFlyer, drawBefore, MELT, recentre, startOf, type After, type Pose } from '../flight';
import { poolC } from '../maskOps';
import { flagImage, flagReady } from '../flags';
import { bandFade, bandLift, captionBand, spokenUntil, type Spoken } from './captionBand';
import { badgesApart, fillWithFlag, FLAG_WAYS, poleFlagBox, standApart, type FlagWay } from '../flagShapes';
import { alpha, c01, drawLines, fitText, font, frameOf, imageOf, lerp, loadImage, lookOf, mix, num, outBack, outCubic, rr, smooth, stars, type Box, type Look } from './kit';
import type { Clips } from '../modelLoader';
import { builtInVehicle, fileVehicle, isVehicle, SPAN, vehiclePicture, type Vehicle, type Vehicle3D } from '../vehicles3d';
import { type ModelPose } from '../modelPose';
import { groundFineness, drawGround, loadHiRelief, prepareGround, type HiRelief } from './mapGround';
import { BASE_ZOOM, bbox, landPicture, shapeOf, visible } from './baseMap';
import { planTiles, renderTiles } from '../tileRenderer';
import { DAY_SKY, finishGround, groundCam, heightAt, heightScale, planHeights, prepareHeights, restHeight } from '../mapTerrain';
import { MAP_STYLES, POLITICAL, RAMPS, type MapStyle } from './mapStyles';
import { loadSticker, setOf } from './stickers';
import { layOnTable } from './props';
import { homesOf, mapNames, yearOf } from './mapNames';
import { fitInside, seenMerc } from './inside';
import { drawRealmName, layoutRealm, realmPlan, SANS } from './realmElement';
import { realmsAt } from './realms';
import { Bloom, drawPattern, ENTER_DUR, fillAfterTrace, morphRing, PATTERNS, reached, ringPath, SWEEP, sweepBand, traceBorder, type Pattern } from './shapeFx';
import { cardSpot, landingRing, type CardSpot } from './mapExtras';
import { cardOf, cardTable, layCard, sheetRing } from './mapCard';
import { needsWho } from './readyPeople';
import { characters, groundElement, portraitOf, ON_GROUND, topElement, nameOf, standingText, wordLights, type ElementEnv, type MapElement, type PlannedSticker } from './mapElements';
import { autoSize, saneSize, settle, STAY, type Moved, type PlaceItem } from './stickerPlace';
import { nameOfBearing, rhumb, rhumbLine } from './bearing';
import { lengthKm, lineOf, pointOn, softLine, type LineRef } from './mapLines';
import { layoutText, type TextLayout } from './mapText';
import { camAt, fitCam, globeZoom, groundAt as groundAtView, leanOf, mapView, seenBox, type LL, type MapView, type ViewKind } from './mapView';
import { GRID_H, GRID_W, seaGrid, seaRoute, spread } from './seaRoute';
import { afterKeys, chooseKicks, extrasAt, followTime, mapWindows, planKicks, rideTime, windowAt, type Beats, type ChosenMove, type Pose5 } from '../kick';
import { centroidOf } from '../geoData';
import { warped, type Guided, type GuideField } from '../guide';
import { dimRest, freeCorner, leadingLight, miniGlobe, starsAt, targetRings, veilAt } from './guideDraw';
import { prepareLights } from './dataLights';
import { blockGround, earthKeys, earthLayers, isEarth, prepareEarth, shownBox, type EarthScene } from './earthFx';
import { breathing, naturalKeys, naturalWindows, riseLeft } from '../natural';
import { livingDrift, livingTurn, livingTurns, runOn, type Speed } from '../living';
import { OPEN, smear, smearOf } from './smear';
import { moveCam, type Move } from './moves';
import { cloudDive } from './cloudDive';
import { biggestCities as bigCities, shortName, byCode, countriesAt, framePoints, groupAt, loadHd, loadRealmOf, realmPlace, loadStates, loadWater, resolvePlace, stateOf, statesOf, waterFeatures, placeKey, type AreaFeature, type Place } from './places';

export type PlaceRef = string | LL;
/** a giant beside small countries (Russia next to Germany): only the part of it that lies near them has to fit in */
export function nearPart(lists: LL[][]): LL[] {
  const wide = (l: LL[]) => { const x = l.map((p) => p[0]); return Math.max(...x) - Math.min(...x); }, small = lists.filter((l) => wide(l) < 60).flat(); if (lists.length < 2 || !small.length || wide(small) > 60) return lists.flat();
  const x = small.map((p) => p[0]), y = small.map((p) => p[1]), a = Math.min(...x) - 20, b = Math.max(...x) + 20, c = Math.min(...y) - 12, d = Math.max(...y) + 12;
  return lists.flatMap((l) => { if (wide(l) <= 90) return l; const n = l.filter((p) => p[0] >= a && p[0] <= b && p[1] >= c && p[1] <= d); return n.length >= 3 ? n : l; });
}
/** the two standard side colours of map.versus: a style with its own country colours replaces them */
const SIDES = ['#ffb020', '#3fb6ff'];
export interface MapCamKey { t: number; /** frame these places as large as possible */ fit?: PlaceRef | PlaceRef[]; at?: PlaceRef; zoom?: number; /** degrees east of the place the camera looks at: the globe turns while it comes nearer */ spin?: number; /** move closer (+) or further (-) than the fit */ closer?: number; pitch?: number; bearing?: number; ease?: CamKey['ease']; dur?: number; drift?: CamKey['drift']; through?: boolean; hold?: boolean; onWord?: boolean }
export interface MapHighlight { /** its name: "screen" (usual) or "map", grows with the map */ size?: 'screen' | 'map'; place: string; t?: number; until?: number; color?: string; look?: 'glow' | 'fill' | 'lift' | 'outline' | 'flag' | Pattern; label?: string | boolean; value?: string; /** how it comes in: flags pop (default) or wipe; the others trace2 (the border from two ends), grow (from the capital) or wipe */ enter?: 'pop' | 'wipe' | 'trace2' | 'grow'; /** seconds it takes to come in */ dur?: number; /** strength of the three-blur glow, 0..1 */ glow?: number; /** a band of light runs over it once after it has come in, or at this second */ sweep?: boolean | number; /** the shape it turns out of: a place, or "previous" */ morphFrom?: string; /** second in which the name is spoken: the label waits for it */ said?: number }
export interface MapRoute { points: PlaceRef[]; t?: number; dur?: number; /** second in which line, vehicle and label are gone again */ until?: number; vehicle?: Vehicle | 'dot' | 'none'; /** a 3D model instead of the built-in vehicle: the job tools turn a library id, tag or file into { url, pose } */ model?: string | { name?: string; url: string; pose?: ModelPose; clip?: string | number }; /** size on the screen, 1 = usual */ size?: number; color?: string; line?: 'arc' | 'straight' | 'dashed'; label?: string; said?: number; stops?: boolean; /** ships: may use the Suez and Panama canals (default true) */ canals?: boolean; /** a line of constant direction (bearing.ts): degrees from north, `km` long */ bearing?: number; km?: number; /** the angle to north is drawn on it (default true) */ angle?: boolean }
export interface MapPin { /** the ring of a landing (true or a colour) */ ring?: boolean | string; /** "screen" (usual), "map": grows with the map, or a number: 1.6 = larger */ size?: 'screen' | 'map' | number; at: PlaceRef; t?: number; until?: number; label?: string | boolean; said?: number; sub?: string; color?: string; style?: 'pin' | 'pulse' | 'dot' | 'flag'; image?: string; change?: MapChange }
/** what a pin turns into when `word` is spoken (or at second `t`) */
export interface MapChange { word?: string; t?: number; color?: string; label?: string; sub?: string }
export interface MapValues { data: Record<string, number>; ramp?: string; title?: string; unit?: string; prefix?: string; t?: number; dur?: number; showValues?: boolean; min?: number; max?: number }
export interface MapSpec {
  /** said once when the job is made, e.g. why the camera stops earlier */ note?: string;
  /** clouds, waves, snow; everything that stands on the map moves a little (alive.ts) */ alive?: unknown;
  /** "fine" = sharper land, thin air, the Milky Way and thousands of stars behind the globe; written by the story, older stories keep their look */ earth?: 'fine' | 'plain';
  scene: 'map'; look?: string; /** zooms between which the satellite pictures fade in (small islands: earlier than usual) */ nearZoom?: [number, number]; style?: string; /** dive = a globe from far away that turns into the flat, tilted map when the camera comes near */ view?: ViewKind | 'dive'; camera?: MapCamKey[]; highlights?: MapHighlight[]; /** darken everything that is not highlighted, 0..1 */ focus?: number;
  /** the map lies on a wooden table with candles (props.ts) */ table?: boolean;
  /** the map as a sheet on a table (mapCard.ts) */ mapCard?: unknown; /** strength of the three-blur glow for borders, lines and big names, 0..1 */ glow?: number; /** areas from own files, by the name used in the scene */ shapes?: Record<string, any>;
  /** draw the states/provinces of these countries */ states?: string[]; routes?: MapRoute[]; pins?: MapPin[]; values?: MapValues;
  /** borders of that year instead of today's: 1812 or "117 AD" */ era?: number | string; /** today's borders (default true, false on maps of old realms) */ borders?: boolean;
  /** names written on the map */ labels?: 'countries' | 'states' | 'cities' | 'none'; /** overlays lying on this map (set by the story): stickers keep out of them */ over?: Covering[]; title?: string; subtitle?: string; rivers?: boolean; captions?: boolean; /** height of the mountains on tilted maps: 1 = natural look, 0 = flat, 2 = twice as high */ relief?: number;
  /** seconds a name stays on the map (default 2, 0 = to the end) */ labelHold?: number;
  /** camera between the given moves: lively (default) = a new small move every 1.5-3 s, calm = slow drift, still */ motion?: Motion; /** "kick": every move starts fast, lands softly and creeps on until the next one, on spoken words (kick.ts) */ cameraRhythm?: 'kick' | 'off'; /** natural motion: lengths by zoom size, speed limit, things apart (natural.ts) */ natural?: boolean; /** the map is never still: turns all the time and with every zoom (living.ts); needs the kick rhythm */ living?: boolean; /** when the words of the scene are spoken */ beats?: Beats; /** another number = other directions, angles and speeds */ seed?: number;
  /** nobody gets lost, dizzy or left behind (guide.ts): true, or parts switched off */ guide?: GuideField; /** worked out from `guide` when the job is written (guidePlan.ts) */ guided?: Guided;
  /** names, flags, rulers, arrows, borders of other years ... see mapElements.ts */ elements?: MapElement[];
  /** the camera flies along a border, river or coast; zoom is worked out from its length */ ride?: { along: LineRef; t?: number; dur?: number; zoom?: number; pitch?: number; color?: string };
  /** the camera flies along with what moves on the routes (default true) */ follow?: boolean; /** the keys are one flight without a stop between them (map.flight) */ flight?: boolean; /** another scene goes on from the planned last camera (flightEnd) */ handsOver?: boolean; /** a satellite move by name (map.move, moves.ts) */ move?: Move; /** a photo covers this part of the picture (overlay "split"): what is shown stays in the rest */ split?: { side?: 'top' | 'bottom'; share: number }; /** a dive goes through a layer of clouds (cloudDive.ts) */ cloudDive?: boolean; /** parts of the flight in which the camera goes with a moving thing */ track?: Track[];
  /** the map turns into another style at these seconds */ styles?: { t: number; style: string }[];
  /** pictures for close views (zoom over 8.6): s2 = 10 m per pixel, up to 82.7 degrees north (default), landsat = 30 m, also further north, usgs = 1 m, United States only, naip = 0.6 m, the 48 states, elsewhere s2; "sharpest" (in a story) = the best allowed one for the place; false = never */ source?: 's2' | 'landsat' | 'usgs' | 'naip' | 'eox' | false; /** the scene before: this one goes on from its camera */ after?: After; /** or: the camera of a 3D scene that this one goes on from, seen from the middle of the picture */ from?: { center: LL; zoom: number; pitch: number; bearing: number };
}
interface Ready { /** seconds the picture of the scene before stays, because this drawn map is too coarse so close */ hold?: number; exact?: boolean; /** what drain, flood ... read */ earth?: EarthScene; corners: Map<object, number>; /** boxes of all names and things of the frame just drawn, for whoever asks */ asked?: Box[]; /** realms of the year of the map */ era: Place[]; /** the map shows old realms */ old?: boolean; /** size and place of every sticker */ stands: Map<object, Moved & { size: number; unit: number; line?: boolean }>; plan?: PlannedSticker[]; /** side of every photo card */ cards: Map<object, CardSpot>; /** edge of the sheet (mapCard) */ sheet?: LL[]; /** time along the ride, when the camera moves in kicks */ rideAt?: (t: number) => number; /** px by which what is spoken about sticks out of the safe area; wanted = without the small moves */ check?: (t: number) => { objects: number; out: number; wanted: number }; moves?: ChosenMove[]; /** places of names, chosen once so that they do not jump while the camera moves */ tags?: Map<string, any>; record?: boolean; near?: [number, number]; style: MapStyle; look: Look; places: Map<string, Place>; keys: CamKey[]; cam: (t: number) => Cam; riders: (Vehicle3D | null)[]; kind: ViewKind; /** mountains in detail, one picture for each part of the scene that comes close */ hi: { from: number; to: number; pic: HiRelief | null }[]; objects: Map<MapElement, Vehicle3D>; texts: Map<MapElement, TextLayout>; W: number; H: number; box: Box; end: number; legendY: number; labelSet: { text: string; at: LL; w: number }[]; valueAreas: { f: AreaFeature; v: number; at: LL }[]; homes: string[]; pinAt: LL[]; /** lines of the elements and of the ride */ lines: Map<object, LL[]>; /** pole flags: the side and height that keeps them apart */ ways: Map<string, FlagWay>; /** round flag badges: moved by so many radii */ shifts: Map<object, [number, number]>; /** per route and leg: points over water, for ships */ sea: (LL[] | null)[][] }
/** zooms between which a dive changes from the globe to the flat map */
const DIVE = [4.1, 4.9];
/** near the poles the flat map is stretched (Mercator) and ends at 85 degrees: there the globe, seen from straight above, is kept until the picture is about 200 km high */
const diveOf = (lat: number) => { if (Math.abs(lat) > POLE) return [90, 91]; const k = smooth((Math.abs(lat) - 66) / 10); return [lerp(DIVE[0], 6.6, k), lerp(DIVE[1], 7.2, k)]; };
const ready = new WeakMap<MapSpec, Map<string, Ready>>();
/** the picture's view at second t: a dive is a globe as long as the camera is far away */
function viewIn(spec: MapSpec, r: Ready, W: number, H: number, t: number): MapView { const c = r.cam(t), far = spec.view === 'dive' && c.zoom < diveOf(c.lat)[0]; return mapView(far ? 'globe' : r.kind, far ? { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) } : c, W, H, r.box); }

const areaKey = (p: PlaceRef, want: 'area' | 'point') => `${want}:${typeof p === 'string' ? placeKey(p) : p.join()}`;

export async function prepareMap(spec: MapSpec, W: number, H: number, duration = 8): Promise<void> {
  const look = lookOf(spec.look), style = MAP_STYLES[spec.style ?? look.map];
  if (!style) throw new Error(`Unknown map style "${spec.style}". Use one of: ${Object.keys(MAP_STYLES).join(', ')}.`);
  for (const e of spec.elements ?? []) if (e.type === 'person') needsWho(e as { who?: unknown });
  const homes = homesOf(spec), els = spec.elements ?? [], { areas: areaNames, points: pointNames } = mapNames(spec);
  const need = new Set(homes);
  for (const n of areaNames) { const p = tryPlace(n, 'area', homes); if (p?.kind === 'state') need.add(stateOf(n, homes)?.a2 ?? p.a2!); }
  for (const n of pointNames) { const p = tryPlace(n, 'point', homes); if (p?.kind === 'state') need.add(p.a2!); }
  const old = [...areaNames.map((n) => tryPlace(n, 'area', homes)), ...pointNames.map((n) => tryPlace(n, 'point', homes))].flatMap((p) => (p.realm ? [p.realm] : [])).concat(els.flatMap((e) => (e.type === 'realm' ? realmPlan(e).hits : []))), era = spec.era === undefined ? [] : realmsAt(yearOf(spec.era));
  if (spec.era !== undefined && !era.length) throw new Error(`era: no borders are known for "${spec.era}". Give a year between 3400 BC and 1945.`);
  await Promise.all([...old, ...era].map(loadRealmOf)); const eraShapes = era.map((h) => realmPlace(h)).filter((p) => p.feature);
  await Promise.all([loadHd(), loadWater(), prepareGround(style, spec.earth === 'fine'), prepareEarth(spec.elements ?? []), prepareLights(spec.elements ?? []), ...stylesOf(spec).map((s) => prepareGround(s, spec.earth === 'fine')), prepareHeights(), ...[...need].map(loadStates)]);
  const places = new Map<string, Place>();
  for (const n of areaNames) places.set(areaKey(n, 'area'), resolvePlace(n, 'area', homes));
  for (const n of pointNames) places.set(areaKey(n, 'point'), resolvePlace(n, 'point', homes));
  await Promise.all([...(spec.guided?.signs ?? []).map((x) => x.a2 && flagReady(x.a2)), ...[...places.values()].map((p) => p.a2 && flagReady(p.a2)), ...[...(spec.pins ?? []), ...els].map((p) => p.image && !['sticker', 'banner'].includes((p as MapElement).type) && loadImage(p.image, 'picture on the map')), ...els.map((e) => (e.type === 'sticker' || e.type === 'banner') && loadSticker(portraitOf(e), setOf(look, e.set)))]);
  const f0 = boxOf(spec, W, H), ox = f0.x + f0.w / 2, oy = f0.y + f0.h / 2, start = spec.from ? { cam: recentre({ cam: { lon: spec.from.center[0], lat: spec.from.center[1], zoom: spec.from.zoom, pitch: spec.from.pitch, bearing: spec.from.bearing }, kind: 'flat', ox: W / 2, oy: H / 2 }, W, H, ox, oy) } : await startOf(spec.after, W, H, ox, oy);
  if (start) startsAt(spec, start.cam.zoom);
  const lines = new Map<object, LL[]>(); for (const e of els) if (e.type === 'line' || (e.type === 'name' && !e.at && !e.inside)) lines.set(e, lineOf(e)); if (spec.ride) lines.set(spec.ride, lineOf(spec.ride.along));
  const r = layout(spec, look, style, places, homes, W, H, duration, start, lines, eraShapes); r.old = old.length + era.length > 0;
  // a drawn map after a close satellite view: the picture before stays until the camera is so high that the drawn map is sharp
  if (spec.after?.spec?.scene === 'map' && !closeSource(spec) && closeSource(spec.after.spec)) { let t = 0; while (t < Math.min(3, duration * 0.6) && r.cam(t).zoom > BASE_ZOOM[0]) t += 0.05; r.hold = Math.max(0, t - MELT * 0.5); }
  // mountains in high detail where the camera comes close
  type Part = { from: number; to: number; box: [number, number, number, number] }; const parts: Part[] = [];
  for (let t = 0; t <= duration + 1e-6; t += Math.max(0.1, duration / 60)) {
    const v = mapView(r.kind, r.cam(t), W, H, r.box); if (v.ppd < 13) continue;
    const b = seenBox(v), p = parts.at(-1); if (p) { const sh = Math.round((p.box[0] - b[0]) / 360) * 360, a: Part['box'] = [Math.min(p.box[0], b[0] + sh), Math.min(p.box[1], b[1]), Math.max(p.box[2], b[2] + sh), Math.max(p.box[3], b[3])]; if (!spec.flight || Math.max(a[2] - a[0], a[3] - a[1]) < 130) { p.box = a; p.to = t; continue; } } parts.push({ from: t, to: t, box: b });   // a flight over half the Earth: one picture for each part
  }
  for (const p of parts) r.hi.push({ from: p.from, to: p.to, pic: await loadHiRelief(p.box) });
  flagWays(spec, r, duration);
  r.riders = await Promise.all((spec.routes ?? []).map((x) => riderOf(x, x.color ?? style.hi)));
  for (const e of els) if (e.type === 'object') { const v = await riderOf({ points: [], vehicle: e.vehicle ?? 'plane', model: e.model, t: e.t, acts: e.acts }, e.color ?? style.hi); if (v) r.objects.set(e, v); }
  for (const e of els) if (e.type === 'card') { const t = Math.min(Math.max(duration - 0.2, 0), (e.t ?? 0.4) + 0.8); r.cards.set(e, cardSpot(mapView(r.kind, r.cam(t), W, H, r.box).at(Array.isArray(e.at) ? e.at as LL : places.get(areaKey(e.at, 'point'))!.lonLat) ?? null, W, H, r.box)); }
  for (const e of els) if (e.type === 'name' || e.type === 'realm') { // size and place are chosen for the moment in which it is read
    const t = Math.min(Math.max(duration - 0.2, 0), (e.t ?? 0.4) + 1.3), viewAt = (t: number) => { const c = r.cam(t), far = spec.view === 'dive' && c.zoom < diveOf(c.lat)[0]; return mapView(far ? 'globe' : r.kind, far ? { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) } : c, W, H, r.box); }, v = viewAt(t); if (e.type === 'realm') { layoutRealm(e, viewAt, r.box, duration, W, H, els.filter((x) => x.type === 'realm').length < 2); continue; } const land = e.inside ? places.get(areaKey(e.inside, 'area'))! : null, ins = land?.feature ? fitInside(land.feature, nameOf(e), { seen: seenMerc(v, land.lonLat, r.box) }) : null; if (ins) { r.texts.set(e, layoutText({ text: nameOf(e), line: ins.line, side: 'on', em: ins.em * (typeof e.size === 'number' ? e.size : 1), gap: ins.gap, family: SANS }, v, r.box)); continue; } const at = e.inside ? places.get(areaKey(e.inside, 'area'))!.lonLat : e.at && (Array.isArray(e.at) ? e.at as LL : places.get(areaKey(e.at, 'point'))!.lonLat);
    r.texts.set(e, layoutText({ text: nameOf(e), at, line: at ? undefined : lines.get(e), side: e.side, angle: e.angle, size: typeof e.size === 'number' ? e.size : undefined, km: e.km, stand: e.stand, sink: e.sink, family: look.display }, v, r.box)); }
  let m = ready.get(spec); if (!m) ready.set(spec, (m = new Map())); m.set(`${W}x${H}`, r);
  if (r.tags) { // where each name goes is decided once, in the frame in which it has just appeared: later it only moves with the ground
    const at: number[] = [...(spec.highlights ?? []).filter((h) => h.label !== false).map((h) => Math.max(namedFrom(h), h.said ?? 0)), ...(spec.pins ?? []).filter((p) => p.label !== false).map((p) => Math.max((p.t ?? 0.4) + 0.35, p.said ?? 0)), ...(spec.routes ?? []).filter((x) => x.label).map((x) => Math.max((x.t ?? 0.6) + (x.dur ?? 2.6) * 0.56, x.said ?? 0))].map((t) => +(t + 0.6).toFixed(2)).filter((t) => t < duration + 0.5);
    r.record = true; try { for (const t of [...new Set(at)].sort((a, b) => a - b)) renderMap(poolC('sm-record', W, H), W, H, spec, t); } finally { r.record = false; }
  }
  placeStickers(spec, r, W, H, duration);
  miniCorners(spec, r, W, H);
}
/** stickers: how big, and where they do not lie on names, captions or each other. Chosen once; afterwards they only move with the map */
interface Covering { type: string; text?: string; at?: [number, number] }
/** about where the number, the place name or the stamp of an overlay lies */
function coveredBy(list: Covering[], W: number, H: number): Box[] {
  const { u, box } = frameOf(W, H), chars = (s?: string) => s?.length ?? 0;
  return list.flatMap((o): Box[] => {
    if (o.type === 'number') return [{ x: box.x, y: box.y, w: Math.min(box.w, (164 + (o.text ? chars(o.text) * 34 + 56 : 0)) * u), h: 150 * u }];
    if (o.type === 'location') return [{ x: box.x, y: box.y, w: Math.min(box.w, (chars(o.text) * 28 + 130) * u), h: 128 * u }];
    if (o.type === 'stamp') { const [x, y] = o.at ?? [48, 36], w = Math.min(box.w * 0.85, (chars(o.text) * 72 + 70) * u), h = 230 * u; return [{ x: (x / 100) * W - w / 2, y: (y / 100) * H - h / 2, w, h }]; }
    return [];
  });
}
function placeStickers(spec: MapSpec, r: Ready, W: number, H: number, duration: number): void {
  /** on a whole country the picture stands with its middle on it, on a city or point with its foot */ const SINK = 0.42, sunk = new Set<MapElement>(), list = (spec.elements ?? []).filter((e) => e.type === 'sticker'); if (!list.length || r.stands.size) return; const u = Math.min(W, H) / 1080, from = (e: MapElement) => e.t ?? 0.4, to = (e: MapElement) => Math.min(e.until ?? duration, duration);
  for (const e of list) { const together = list.filter((x) => from(x) < to(e) && to(x) > from(e)).length, size = typeof e.size === 'number' ? saneSize(e.size) : autoSize(together); const spot = typeof e.at === 'string' ? r.places.get(areaKey(e.at, 'point')) : null; r.stands.set(e, { ...STAY, size, unit: 165 * u * size, line: !spot || ['city', 'point'].includes(spot.kind) }); if (spot && !['city', 'point'].includes(spot.kind) && !e.offset && !e.to && e.fixed !== true) sunk.add(e); }
  const times = [...new Set(list.flatMap((e) => [from(e) + 0.7, (from(e) + to(e)) / 2, to(e) - 0.15]).map((t) => +Math.max(0, Math.min(duration - 0.05, t)).toFixed(1)))].sort((a, b) => a - b), few = times.length > 9 ? times.filter((_, i) => i % Math.ceil(times.length / 9) === 0 || i === times.length - 1) : times;
  const boxes: Box[][] = [], seen: PlannedSticker[][] = []; for (const t of few) { r.asked = coveredBy(spec.over ?? [], W, H); r.plan = []; renderMap(poolC('sm-record', W, H), W, H, spec, t); boxes.push(r.asked); seen.push(r.plan); } r.asked = r.plan = undefined;
  const items: PlaceItem[] = list.map((e) => ({ fixed: e.fixed === true || e.to !== undefined, at: seen.map((s) => { const p = s.find((q) => q.e === e); return p && p.x > Math.max(W * 0.03, p.w * 0.35) && p.x < W - Math.max(W * 0.03, p.w * 0.35) && p.y > r.box.y && p.y < H * 0.97 ? (sunk.has(e) ? { ...p, y: p.y + SINK * p.h } : p) : null; }) }));
  const box = r.box, frame: Box = { x: W * 0.02, y: box.y, w: W * 0.96, h: box.h }; settle(items, boxes, frame, 10 * u).forEach((m, i) => { const s = r.stands.get(list[i])!, hh = seen.map((x) => x.find((q) => q.e === list[i])?.h).find(Boolean) ?? s.unit; r.stands.set(list[i], { ...s, ...m, dy: m.dy + (sunk.has(list[i]) ? SINK : 0), unit: hh }); });
}
/** corner of the small globe: chosen once, where no name stands */
function miniCorners(spec: MapSpec, r: Ready, W: number, H: number): void { for (const m of spec.guided?.mini ?? []) { if (r.corners.has(m)) continue; r.asked = []; renderMap(poolC('sm-record', W, H), W, H, spec, (m.t + m.until) / 2); r.corners.set(m, freeCorner(r.box, Math.min(W, H) / 1080, r.asked)); r.asked = undefined; } }
/** the camera of a map scene without drawing it: works without a browser (robot check). `start` = the camera the scene before stopped with */
export async function planMap(given: MapSpec, W: number, H: number, duration: number, start: { cam: Cam } | null = null): Promise<{ cam: (t: number) => Cam; moves?: ChosenMove[]; kind: ViewKind; check?: Ready['check']; /** screen place of a point on the Earth, and the way back */ view: (t: number) => { at: (p: LL) => [number, number] | null; ground: (x: number, y: number) => LL }; spot: (p: PlaceRef) => LL | undefined }> {
  const { after, from, ...rest } = given, spec: MapSpec = { ...rest, labels: 'none' }, homes = homesOf(spec), { areas, points } = mapNames(spec), need = new Set(homes), places = new Map<string, Place>();
  for (const [list, want] of [[areas, 'area'], [points, 'point']] as const) for (const n of list) { const p = resolvePlace(n, want, homes); if (p.kind === 'state') need.add(want === 'area' ? stateOf(n, homes)?.a2 ?? p.a2! : p.a2!); }
  await Promise.all([loadHd(), loadWater(), ...[...need].map(loadStates)]);
  for (const n of areas) places.set(areaKey(n, 'area'), resolvePlace(n, 'area', homes)); for (const n of points) places.set(areaKey(n, 'point'), resolvePlace(n, 'point', homes));
  const lines = new Map<object, LL[]>(); for (const e of spec.elements ?? []) if (e.type === 'line' || (e.type === 'name' && !e.at)) lines.set(e, lineOf(e)); if (spec.ride) lines.set(spec.ride, lineOf(spec.ride.along));
  if (!start && from) start = { cam: { lon: from.center[0], lat: from.center[1], zoom: from.zoom, pitch: from.pitch, bearing: from.bearing } };
  const look = lookOf(spec.look), r = layout(spec, look, MAP_STYLES[spec.style ?? look.map], places, homes, W, H, duration, start, lines); const view = (t: number) => { const c = r.cam(t), far = spec.view === 'dive' && c.zoom < diveOf(c.lat)[0], v = mapView(far ? 'globe' : r.kind, far ? { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) } : c, W, H, r.box); return { at: (p: LL) => v.at(p), ground: (x: number, y: number) => groundAtView(v, x, y) }; };
  return { cam: r.cam, moves: r.moves, kind: r.kind, check: r.check, view, spot: (p) => (Array.isArray(p) ? p : places.get(areaKey(p, 'point'))?.lonLat ?? places.get(areaKey(p, 'area'))?.lonLat) };
}
/** the map styles a scene changes into */
const stylesOf = (spec: MapSpec): MapStyle[] => (spec.styles ?? []).map((s) => { const st = MAP_STYLES[s.style]; if (!st) throw new Error(`Unknown map style "${s.style}". Use one of: ${Object.keys(MAP_STYLES).join(', ')}.`); return st; });
const TURN = 0.9;
/** the style at time t, and while it changes the one that comes in with 0..1 */
function styleAt(spec: MapSpec, base: MapStyle, t: number): { st: MapStyle; next?: MapStyle; k: number } { let st = base; for (const s of spec.styles ?? []) { const n = MAP_STYLES[s.style]; if (n === st || t < s.t) continue; const k = c01((t - s.t) / TURN); if (k < 1) return { st, next: n, k }; st = n; } return { st, k: 0 }; }
const hiAt = (r: Ready, t: number) => (r.hi.length < 2 ? r.hi[0]?.pic ?? null : r.hi.reduce((a, b) => (Math.max(b.from - t, t - b.to) < Math.max(a.from - t, t - a.to) ? b : a)).pic);
const sheetOf = (spec: MapSpec) => { const c = cardOf(spec.mapCard); return !!c && c.cut !== 'land'; };
const kindOf = (spec: MapSpec): ViewKind => (spec.view === 'dive' || (spec.view === 'globe' && sheetOf(spec)) ? 'flat' : spec.view ?? 'flat');
/** satellite pictures for close views: only the photo look, only where the camera comes nearer than the ready-made map is sharp */
const softFrom = (spec: MapSpec) => (spec.source === 'landsat' ? LANDSAT_ZOOM : spec.nearZoom ?? BASE_ZOOM)[0];   // Landsat: far north and south only, where the ready-made map is coarse
const photo = (spec: MapSpec) => spec.source !== false && kindOf(spec) === 'flat' && [spec.style ?? lookOf(spec.look).map, ...(spec.styles ?? []).map((s) => s.style)].includes('satellite');
/** the scene's own camera comes that close */
const ownSource = (spec: MapSpec): string | null => (photo(spec) && ((spec.ride?.zoom ?? 0) > softFrom(spec) || (spec.camera ?? []).some((k) => (k.zoom ?? 0) + (k.closer ?? 0) > softFrom(spec))) ? spec.source || 's2' : null);
/** scenes that go on from a camera close to the ground: the pictures of the scene before stay until the camera is high enough */
const began = new WeakMap<MapSpec, string>();
export const startsAt = (spec: MapSpec, zoom: number): void => { if (zoom > softFrom(spec)) began.set(spec, spec.source || (spec.after?.spec?.scene === 'map' ? closeSource(spec.after.spec) ?? 's2' : 's2')); else began.delete(spec); };
export const closeSource = (spec: MapSpec): string | null => ownSource(spec) ?? (photo(spec) ? began.get(spec) ?? null : null);
/** "earth": "fine": between the ready-made map (5 km a dot) and the 10 m pictures lie NASA's 600 m pictures, so no height is soft */
const MID: [number, number] = [5, 6], FINE_ZOOM: [number, number] = [8.4, 9.2], midway = (spec: MapSpec) => spec.earth === 'fine' && photo(spec) && closeSource(spec) !== 'gibs' && closeSource(spec) !== 'landsat';
const midCfg = { source: 'gibs', noMask: true, minZoom: 5, maxZoom: 8, under: true, grainZoom: 5.5 };
/** a 3D city goes on from here: on the way down the land takes the colours of the picture, which the 3D ground has too */
const naturalAt = (spec: MapSpec, zoom: number) => ((spec.camera?.at(-1) as { flow?: number } | undefined)?.flow ? smooth((zoom - 9) / 4) : 0);
/** between which zooms the tiles fade in over the ready-made map. A quick dive starts later: the wide tiles would show for a few frames only, but cost pictures of a whole region */
const nearOf = (spec: MapSpec, r: Ready): [number, number] => {
  if (r.near) return r.near; if (spec.nearZoom) return (r.near = spec.nearZoom); const b = spec.after && !ownSource(spec) ? ready.get(spec.after.spec)?.get(`${r.W}x${r.H}`) : undefined; if (b && closeSource(spec.after!.spec)) return (r.near = nearOf(spec.after!.spec, b)); if (closeSource(spec) === 'landsat') return (r.near = LANDSAT_ZOOM); const end = Math.max(0, ...(spec.camera ?? []).map((k) => (k.t ?? 0) + 0.1)); let slow = closeSource(spec) === 'gibs' || !!spec.flight;
  for (let t = 0; t <= end && !slow; t += 0.05) { const z = r.cam(t).zoom; if (z > BASE_ZOOM[0] - 0.6 && z < BASE_ZOOM[1] + 1 && Math.abs(r.cam(t + 0.05).zoom - z) < 0.11) slow = true; }
  return (r.near = slow ? (spec.flight && midway(spec) ? FINE_ZOOM : BASE_ZOOM) : [10.1, 11]);
};
const tileCfg = (source: string, near: [number, number], living?: boolean) => ({ ...(living ? { sat: 0.96, contrast: 1, rows: true } : {}), source, noMask: true, minZoom: near === LANDSAT_ZOOM ? 6 : near[0] <= BASE_ZOOM[0] ? 8 : 10, maxZoom: ({ s2: 14, landsat: 11, usgs: 16, naip: 18, gibs: 8 } as Record<string, number>)[source] ?? 13, under: true, asIs: source === 'landsat', grainZoom: (near[0] + near[1]) / 2 });
/** r.exact: heights and pictures must lie exactly on each other in a tilted map too (elements that read heights) */
const tileView = (r: Ready, W: number, H: number, t: number, p?: Pose) => { const q: Pose = p ?? { cam: r.cam(t), kind: 'flat', ox: r.box.x + r.box.w / 2, oy: r.box.y + r.box.h / 2 }; return r.exact && q.kind === 'flat' ? { ...makeView(q.cam, W, H), off: [q.ox - W / 2, q.oy - H / 2] as [number, number] } : middleView(q, W, H); };
const middleView = (p: Pose, W: number, H: number) => makeView(recentre(p, W, H, W / 2, H / 2), W, H);
/** far north and south a dive stays a globe until it is close: the same tiles, laid on that globe */
const onGlobe = (v: View, g: MapView): View => ({ ...v, bend: { to: (lon, lat) => g.at([lon, lat]), from: (x, y) => { const p = groundAtView(g, x, y); return Number.isFinite(p[0]) && Number.isFinite(p[1]) ? (p as LL) : null; } } });
/** the tiles a prepared map scene needs ("source/z/x/y") */
export function mapTileKeys(spec: MapSpec, W: number, H: number, duration: number): string[] {
  const r = ready.get(spec)?.get(`${W}x${H}`), src = closeSource(spec) ?? (r?.hold ? closeSource(spec.after!.spec) : null); if (!r) return []; const own = earthKeys(spec.elements ?? [], earthOf(spec, r, W, H)); if (midway(spec)) { const low: View[] = []; for (let t = 0; t <= duration + 1e-6; t += 0.1) { const v = tileView(r, W, H, t), c = r.cam(t), [d0] = diveOf(c.lat); if (v.zoom0 > MID[0] && v.zoom0 < nearOf(spec, r)[1] + 1) low.push(v, ...(spec.view === 'dive' && c.zoom < diveOf(c.lat)[1] && c.zoom > d0 - 4 ? [onGlobe(v, mapView('globe', { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) }, W, H, r.box))] : [])); } own.push(...planTiles(midCfg, low)); }
  if (!src && !r.hold) return own;
  // while the camera dives, one level coarser is enough: nobody sees single pixels then, and it saves most of the reading
  if (r.hold) duration = Math.min(duration, r.hold + MELT); const near = nearOf(spec, r), cfg = tileCfg(src!, near), still: View[] = [], fast = new Map<number, View[]>(), zoomAt = (t: number) => r.cam(Math.max(0, Math.min(duration, t))).zoom;
  for (let t = 0; t <= duration + 1e-6; t += Math.abs(zoomAt(t + 0.05) - zoomAt(t)) > 0.1 ? 1 / 30 : 0.1) { const v = tileView(r, W, H, t); if (v.zoom0 <= near[0]) continue; const c = r.cam(t), [d0, d1] = diveOf(c.lat), dive = spec.view === 'dive', vs = [...(dive && c.zoom < d1 ? [onGlobe(v, mapView('globe', { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) }, W, H, r.box))] : []), ...(dive && c.zoom <= d0 ? [] : [v])];
    if (Math.abs(zoomAt(t + 0.1) - zoomAt(t - 0.1)) < 0.24) still.push(...vs); else { const top = Math.max(cfg.minZoom, Math.ceil(v.cam.zoom) - 1); fast.set(top, [...(fast.get(top) ?? []), ...vs]); } }
  return [...new Set([...own, ...planTiles(cfg, still), ...[...fast].flatMap(([top, vs]) => planTiles({ ...cfg, maxZoom: Math.min(cfg.maxZoom, top) }, vs))])];
}
/** height tiles for the real shape of mountains under a tilted, close camera ("terrarium/z/x/y"); only living scenes, older ones keep the coarse heights */
export function mapHeightKeys(spec: MapSpec, W: number, H: number, duration: number): string[] {
  const r = ready.get(spec)?.get(`${W}x${H}`); if (!r || !spec.living || r.kind !== 'flat' || (spec.relief ?? 1) <= 0 || spec.mapCard) return []; const cams: Cam[] = []; for (let t = 0; t <= duration + 1e-6; t += 0.1) cams.push(r.cam(t)); return planHeights(cams);
}
/** does this scene read tiles at all */
export const needsTiles = (spec: MapSpec): boolean => !!spec.living || !!closeSource(spec) || midway(spec) || (spec.after?.spec?.scene === 'map' && !!closeSource(spec.after.spec)) || (!!spec.from && photo(spec) && spec.from.zoom > softFrom(spec)) || (spec.elements ?? []).some(isEarth);
const earthOf = (spec: MapSpec, r: Ready, W: number, H: number): EarthScene => (r.earth ??= { dur: r.end, point: (p) => (Array.isArray(p) ? (p as LL) : r.places.get(areaKey(p as PlaceRef, 'point'))?.lonLat ?? null), plan: new Map(), box: new Map(), view: (t) => { const c = r.cam(t), far = spec.view === 'dive' && !sheetOf(spec) && c.zoom < diveOf(c.lat)[0]; return mapView(far ? 'globe' : r.kind, far ? { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) } : c, W, H, r.box); } });
/** a person walks until the place is reached and then stands; moves on words come one after the other, a jump only once */
function clipsOf(x: { t?: number; dur?: number; acts?: { do: string; t?: number }[] }, clip?: string | number): Clips | undefined {
  if (x.acts?.length) return [[0, String(clip ?? 'idle')], ...x.acts.flatMap((a): [number, string][] => { const t = Math.max(0, (a.t ?? 0) - (x.t ?? 0.4)); return a.do === 'jump' ? [[t, 'jump'], [t + 1.85, 'idle']] : [[t, a.do]]; })];
  return x.dur && typeof clip === 'string' && /^(walk|run|march)$/.test(clip) ? [[0, clip], [x.dur, 'idle']] : clip;
}
/** the 3D vehicle of a route; null = the flat icon is drawn instead */
async function riderOf(x: MapRoute & { /** moves on spoken words */ acts?: { do: string; t?: number }[] }, color: string): Promise<Vehicle3D | null> {
  const kind = x.vehicle ?? 'plane'; if (kind === 'dot' || kind === 'none') return null;
  try {
    if (x.model && typeof x.model === 'object') return await fileVehicle(x.model.url, x.model.pose ?? null, { clip: clipsOf(x, x.model.clip), name: x.model.name });
    return isVehicle(kind) ? builtInVehicle(kind, color) : null;
  } catch (e) { console.warn(`3D vehicle not usable (${(e as Error).message}); the icon is drawn instead`); return null; }
}
function tryPlace(n: PlaceRef, want: 'area' | 'point', homes: string[]) { return resolvePlace(n, want, homes); }

function boxOf(spec: MapSpec, W: number, H: number): Box { const fr = frameOf(W, H, spec.captions !== false), box = { ...fr.box }; if (spec.title) { const h = fr.u * (spec.subtitle ? 190 : 140); box.y += h; box.h -= h; } if (spec.values) box.h -= 150 * fr.u; if (spec.split) { const top = spec.split.side !== 'bottom', edge = spec.split.share * H + 0.07 * W; if (top) { const y = Math.max(box.y, edge); box.h = Math.max(0.2 * H, box.y + box.h - y); box.y = y; } else box.h = Math.max(0.2 * H, Math.min(box.h, H - edge - box.y)); } return box; }
/** places along a route on the ground: k = 0 at its start, 1 at its end */
const LEG = 72;
function along(pts: LL[], sea: (LL[] | null)[], k: number): LL {
  const n = c01(k) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(n)), e = n - i, leg = sea[i]; if (!leg) return geoInterpolate(pts[i], pts[i + 1])(e) as LL;
  const x = e * (leg.length - 1), j = Math.min(leg.length - 2, Math.floor(x)); return [lerp(leg[j][0], nearLon(leg[j + 1][0], leg[j][0]), x - j), lerp(leg[j][1], leg[j + 1][1], x - j)];
}
const routeTime = (rt: MapRoute): [number, number] => [rt.t ?? 0.6, rt.dur ?? 2.6];
function layout(spec: MapSpec, look: Look, style: MapStyle, places: Map<string, Place>, homes: string[], W: number, H: number, duration: number, start: { cam: Cam; v?: Speed } | null, lines: Map<object, LL[]>, era: Place[] = []): Ready {
  const sea = (spec.routes ?? []).map((x) => (x.bearing !== undefined ? [rhumbLine(Array.isArray(x.points[0]) ? x.points[0] : places.get(areaKey(x.points[0], 'point'))!.lonLat, x.bearing, x.km ?? 5000)] : x.vehicle === 'ship' && !x.line ? x.points.slice(1).map((p, i) => { const ll = (q: PlaceRef) => (Array.isArray(q) ? q : places.get(areaKey(q, 'point'))!.lonLat); const l = seaRoute(seaMask(x.canals !== false), ll(x.points[i]), ll(p)); return l && spread(l, 72); }) : []));
  const kind = kindOf(spec), dive = spec.view === 'dive' && !sheetOf(spec), fr = frameOf(W, H, spec.captions !== false), box = boxOf(spec, W, H), legendY = box.y + box.h + (spec.values ? 150 * fr.u : 0);
  const cams = spec.camera?.length ? spec.camera : [{ t: 0, fit: spec.highlights?.map((h) => h.place) ?? homes }];
  const given: CamKey[] = [...cams].sort((a, b) => a.t - b.t).map((k, i, all) => {
    const drift = k.drift ?? (i === all.length - 1 && kind === 'globe' && k.fit === 'world' ? { lon: 4 } : undefined);
    const rest = { t: k.t, ease: k.ease, dur: k.dur, through: k.through, hold: k.hold, onWord: k.onWord, ...((k as { flow?: number }).flow ? { flow: (k as { flow?: number }).flow } : {}), drift, pitch: k.pitch ?? 0, bearing: k.bearing ?? 0 };
    if (k.at) { const c = Array.isArray(k.at) ? k.at : places.get(areaKey(k.at, 'point'))!.lonLat; return { ...rest, center: [c[0] + (k.spin ?? 0), c[1]] as LL, zoom: (k.zoom ?? (dive ? diveZoom(globeZoom(W, H, box), c[1]) : 4)) + (k.closer ?? 0) }; }
    if (!k.fit || k.fit === 'world') { const z = kind === 'globe' || dive ? globeZoom(W, H, box) : Math.log2((kind === 'world' ? box.w / 5.4 : Math.max(W, H * 0.9) / (2 * Math.PI)) * 2 * Math.PI / 256) - Math.log2(Math.min(W, H) / 1080); return { ...rest, center: [kind === 'globe' || dive ? 60 : 12, kind === 'globe' || dive ? 18 : kind === 'world' ? 6 : 22] as LL, zoom: k.zoom ?? z + (k.closer ?? 0) }; }
    if (k.fit === 'bearing') { // the whole line on the flat map, also when it goes half around the world
      const l = sea.flat().find((_, n) => (spec.routes ?? [])[n]?.bearing !== undefined) as LL[], y = (p: LL) => Math.asinh(Math.tan((p[1] * Math.PI) / 180)) * (180 / Math.PI), xs = l.map((p) => p[0]), ys = l.map(y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const ppd = Math.max(W / 352 /* the world once */, Math.min((box.w * 0.84) / Math.max(4, x1 - x0), (box.h * 0.84) / Math.max(4, y1 - y0))); return { ...rest, center: [((((x0 + x1) / 2 + 540) % 360) + 360) % 360 - 180, (Math.atan(Math.sinh(((y0 + y1) / 2) * (Math.PI / 180))) * 180) / Math.PI] as LL, zoom: Math.min(7, Math.log2((ppd * 360 * 1080) / Math.min(W, H) / 256)) + (k.closer ?? 0) };
    }
    if (k.fit === 'ride') { const l = lines.get(spec.ride!)!, c = fitCam(kind, l, W, H, box, { pitch: k.pitch, maxZoom: 8, pad: 0.08 }); return { ...rest, center: [c.lon, c.lat] as LL, zoom: c.zoom + (k.closer ?? 0) }; }
    const refs = (Array.isArray(k.fit) && typeof k.fit[0] !== 'number' ? k.fit : [k.fit]) as PlaceRef[];
    const lists = refs.map((p) => (Array.isArray(p) ? [p] : (() => { const q = places.get(areaKey(p, 'area'))!; const f = framePoints(q); return f.length ? f : [q.lonLat]; })())), pts = kind === 'world' ? lists.flat() : nearPart(lists);
    // the whole sea route has to fit in, not only its ends
    (spec.routes ?? []).forEach((x, n) => { if (Array.isArray(k.fit) && x.points.every((p) => refs.some((q) => String(q) === String(p)))) for (const l of sea[n]) if (l) pts.push(...l.filter((_, j) => j % 6 === 0)); });
    const single = pts.length === 1, c = fitCam(kind, pts, W, H, box, { pitch: k.pitch, bearing: k.bearing, maxZoom: single ? 6.2 : 8, pad: refs.length > 1 ? 0.1 : 0.05 });
    return { ...rest, center: [c.lon, c.lat] as LL, zoom: k.zoom ?? c.zoom + (k.closer ?? 0) - (spec.cameraRhythm === 'kick' && !single ? 0.32 : 0) };   // a little room for the moves
  });
  if (sheetOf(spec)) { const z = given.at(-1)!.zoom ?? 3; for (const k of given) if ((k.zoom ?? 3) < z - 1) { k.zoom = z - 1; k.center = [lerp(given.at(-1)!.center[0], k.center[0], 0.06), lerp(given.at(-1)!.center[1], k.center[1], 0.06)]; } }   // the sheet stays in sight
  if (spec.move) return finish(namedMove(spec, given, lines, sea, duration, start ?? null, (rt) => rt.points.map((p) => (Array.isArray(p) ? p : places.get(areaKey(p, 'point'))!.lonLat))));
  start ??= spec.after ? { cam: { lon: given[0].center[0], lat: given[0].center[1], zoom: given[0].zoom ?? 3, pitch: given[0].pitch ?? 0, bearing: given[0].bearing ?? 0 } } : null;
  if (start && kind !== 'world') { // go on from the camera of the scene before
    const c = start.cam, first: CamKey = { t: 0, center: [c.lon, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing, drift: { zoom: 0.02 } };
    const joined = spec.flight ? joinFlight(first, given) : afterKeys(given, first, duration); given.splice(0, given.length, ...joined);
  }
  const ptsOf = (rt: MapRoute) => rt.points.map((p) => (Array.isArray(p) ? p : places.get(areaKey(p, 'point'))!.lonLat));
  if (spec.cameraRhythm === 'kick' && !sheetOf(spec)) { const k = kickCamera(spec, given, kind, places, homes, W, H, duration, box, ptsOf, sea, lines, start?.v); return finish(k.cam, k); }
  const withTrack = tracker(spec, ptsOf, sea, lines).cam;
  // the camera flies along with the first thing that moves, then pulls back to show the whole way
  const ride = spec.follow === false || spec.motion === 'still' || kind === 'world' ? -1 : (spec.routes ?? []).findIndex((x) => (x.vehicle ?? 'plane') !== 'none' && routeTime(x)[1] >= 1.4);
  const [rt0, rtD] = ride >= 0 ? routeTime(spec.routes![ride]) : [0, 0], busy: [number, number][] = ride >= 0 ? [[rt0 - 0.2, rt0 + rtD * 1.05 + 0.3]] : [];
  const keys = autoMoves(spec.natural ? naturalKeys(given, duration) : given, Math.max(600, duration), { motion: (kind === 'world' || spec.ride || sheetOf(spec)) && !spec.motion ? 'calm' : spec.motion, seed: spec.seed ?? hashOf(JSON.stringify([spec.camera, spec.highlights?.[0]?.place])) % 997, tilt: kind === 'flat', zoom: cams.some((k) => k.at) ? 0.34 : 0.2, busy });
  const line = spec.ride ? lines.get(spec.ride)! : null, soft = line && softLine(line), rd = spec.ride, lt = rd?.t ?? 0.8, lD = rd?.dur ?? Math.max(1.5, duration - lt - 1.6);
  const lz = rd ? rd.zoom ?? Math.max(4.4, Math.min(BASE_ZOOM[0] - 0.2, Math.log2((1080 * 40075 * Math.cos((line![line!.length >> 1][1] * Math.PI) / 180)) / (256 * Math.max(60, lengthKm(line!) / 3.2))))) : 0;
  const cam = (t: number): Cam => {
    if (spec.flight) { const c = withTrack(flightAt(given, t), t), k = smooth((c.zoom - diveOf(c.lat)[1]) / 1.4); return { ...c, pitch: c.pitch * k, bearing: c.bearing * k }; }   // the globe is seen from straight above, north up
    const c = camAt(keys, t);
    if (rd && soft) { const e = (t - lt) / lD, w = smooth((t - lt + 0.7) / Math.min(1.4, lD * 0.4)) * (1 - smooth((e - 0.93) / Math.max(0.05, 1.3 / lD))); if (w <= 0) return c; const p = pointOn(soft, smooth(c01(e))); return { lon: lerp(c.lon, nearLon(p[0], c.lon), w), lat: lerp(c.lat, p[1], w), zoom: lerp(c.zoom, lz, w), pitch: lerp(c.pitch, rd.pitch ?? 46, w), bearing: c.bearing + 14 * w * Math.sin(e * 5) }; }
    if (ride < 0) return c; const e = (t - rt0) / rtD, w = smooth((t - rt0 + 0.25) / Math.min(1.1, rtD * 0.35)) * (1 - smooth((e - 0.84) / 0.24)); if (w <= 0) return c;
    // a little ahead of the vehicle, so there is room in front of it
    const p = along(ptsOf(spec.routes![ride]), sea[ride], c01(smooth(e) + 0.02)), near = kind === 'flat' ? 1 : 0.6;
    return { lon: lerp(c.lon, nearLon(p[0], c.lon), w), lat: lerp(c.lat, p[1], w), zoom: c.zoom + near * w, pitch: kind === 'flat' ? lerp(c.pitch, Math.max(38, c.pitch), w) : c.pitch, bearing: c.bearing + 10 * w * (e - 0.4) };
  };
  return finish(cam);
  function finish(plan: (t: number) => Cam, extra: Partial<Ready> = {}): Ready {
  if (spec.guided?.warp) { const plain = plan, w = spec.guided.warp; plan = (t) => plain(warped(w, t)); }
  const cam = onSheet(aboveCaptions(spec, plan, kind, places, W, H, duration, box, !!start), kind, W, H, box, spec.view === 'dive');
  const last = given[given.length - 1], end = Math.max(duration, last.t), v = mapView(kind, camAt(given, Math.min(end, last.t + 0.01)), W, H, box);
  const valueAreas = Object.entries(spec.values?.data ?? {}).sort((a, b) => sizeOf(places.get(areaKey(b[0], 'area'))!) - sizeOf(places.get(areaKey(a[0], 'area'))!)).map(([n, val]) => { const p = places.get(areaKey(n, 'area'))!; if (!p.feature) throw new Error(`Map values need countries or states, but "${n}" is a ${p.kind}.`); return { f: p.feature, v: val, at: p.lonLat }; });
  return { exact: (spec.elements ?? []).some(isEarth), corners: new Map(), stands: new Map(), cards: new Map(), ways: new Map(), shifts: new Map(), style, look, places, keys: given, cam, riders: [], kind, hi: [], objects: new Map(), texts: new Map(), W, H, box, end, legendY, era, labelSet: chooseLabels(spec, v, fr.u, homes, look, era), valueAreas, homes, sea, lines, pinAt: [...(spec.pins ?? []).map((p) => p.at), ...(spec.routes ?? []).flatMap((x) => x.points)].map((p) => (Array.isArray(p) ? p : places.get(areaKey(p, 'point'))!.lonLat)), ...extra, ...(spec.guided || spec.guide ? { cam } : {}) };
  }
}
/** the camera of a named move: its formula, slow waves, and the way over from the camera of the scene before */
function namedMove(spec: MapSpec, given: CamKey[], lines: Map<object, LL[]>, sea: (LL[] | null)[][], duration: number, start: { cam: Cam; v?: Speed } | null, ptsOf: (rt: MapRoute) => LL[]): (t: number) => Cam {
  const m = spec.move!, seed = m.seed ?? spec.seed ?? 0, rt = spec.routes?.[0], el = (spec.elements ?? []).find((e) => e.type === 'line'), l = m.kind === 'chase' && !rt ? softLine(lines.get(el!)!, 12) : null, way = m.kind === 'chase' ? (k: number): LL => (l ? pointOn(l, k) : along(ptsOf(rt!), sea[0], k)) : undefined, run: [number, number] = rt ? routeTime(rt) : [Number(el?.t ?? 0.4), Number(el?.dur ?? 2.4)];
  const keys = given.map((k) => ({ center: k.center as LL, zoom: k.zoom ?? 3 })), c0 = start?.cam, plan = (t?: number, heading = m.heading) => moveCam({ ...m, run, t, heading, before: start?.cam.bearing }, keys, duration, way);
  // no heading given: as far as possible the move goes on from the way the camera looks already, so it does not have to swing round first
  const head = m.heading ?? (c0 && m.kind !== 'chase' ? Math.max(-55, Math.min(55, nearLon(c0.bearing - plan(m.t, 0)(0).bearing, 0))) : undefined); let go = plan(m.t, head); const first = go(0), px = c0 ? (Math.hypot(nearLon(first.lon - c0.lon, 0), first.lat - c0.lat) * 256 * 2 ** Math.min(c0.zoom, first.zoom)) / 360 : 0, rise = Math.max(0, Math.min(Math.min(c0?.zoom ?? 3, first.zoom) - 2.4, Math.log2(Math.max(1, px / 800)))), T = Math.min(duration * 0.5, 1.2 + 0.36 * (Math.abs(first.zoom - (c0?.zoom ?? first.zoom)) + 2 * rise));
  if (c0 && m.kind === 'reveal') go = plan(Math.max(m.t ?? 0, T), head);   // first there, then out again
  /** the turn over to the new view takes longer than the way there */ const L = Math.max(T, duration * 0.8);
  return (t) => {
    let c = go(t); const w = livingDrift(t, seed), deg = 1080 / 2 ** c.zoom; c = { ...c, lon: c.lon + w.x * deg * 0.6, zoom: c.zoom + w.z * 0.4, pitch: Math.max(0, c.pitch + w.p * smooth(c.pitch / 20)) };
    if (c0 && t < T) { const u = smooth(t / T), b = c.bearing; c = { ...blendCams(c0, { ...c, lon: nearLon(c.lon, c0.lon) }, u), bearing: b }; if (rise > 0.2) c.zoom -= rise * Math.sin(Math.PI * u) ** 2; }
    if (c0 && t < L) c.bearing -= nearLon(c.bearing - c0.bearing, 0) * (1 - smooth(t / L));
    c = runOn(c, start?.v, t); const k = smooth((c.zoom - diveOf(c.lat)[1]) / 1.4); return { ...c, pitch: c.pitch * k, roll: c.bearing };
  };
}
/** a flat map ends near the poles: the picture never goes below (or above) that edge while the map is higher than the picture */
function onSheet(plan: (t: number) => Cam, kind: ViewKind, W: number, H: number, box: Box, dive: boolean): (t: number) => Cam {
  if (kind !== 'flat') return plan; const my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)), top = my(84.4);
  return (t) => { const c = plan(t); if (Math.abs(c.lat) < 30 || c.zoom > 9 || (dive && (Math.abs(c.lat) > 84.3 || c.zoom < diveOf(c.lat)[1]))) return c;   /* a dive is a globe up there */ const R = mapView(kind, c, W, H, box).R, oy = box.y + box.h / 2, low = -top + (H - oy) / R, high = top - oy / R; if (low >= high) return c; const y = my(c.lat), q = Math.max(low, Math.min(high, y)); return q === y ? c : { ...c, lat: (Math.atan(Math.sinh(q)) * 180) / Math.PI }; };
}
/** the same camera, moved a little while a place is spoken about that would stand behind the captions */
function aboveCaptions(spec: MapSpec, plan: (t: number) => Cam, kind: ViewKind, places: Map<string, Place>, W: number, H: number, duration: number, box: Box, joined: boolean): (t: number) => Cam {
  if (spec.captions === false || kind === 'world') return plan; const u = Math.min(W, H) / 1080, dive = spec.view === 'dive';
  const viewOf = (c: Cam) => { const far = dive && c.zoom < diveOf(c.lat)[0]; return mapView(far ? 'globe' : kind, far ? { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) } : c, W, H, box); };
  const views = new Map<number, MapView>(), view = (t: number) => { let v = views.get(t); if (!v) views.set(t, (v = viewOf(plan(t)))); return v; };
  const spot = (p: PlaceRef): LL | undefined => (Array.isArray(p) ? p : places.get(areaKey(p, 'point'))?.lonLat ?? places.get(areaKey(p, 'area'))?.lonLat), stand = (p: PlaceRef, up: number): Spoken['at'] => (t) => { const l = spot(p), q = l && view(t).at(l); return q ? { mid: q[1], top: q[1] - up * u, bottom: q[1] + 24 * u } : null; };
  const area = (n: string): Spoken['at'] => { const p = places.get(areaKey(n, 'area'))!, all = framePoints(p), pts = all.filter((_, i) => i % Math.max(1, Math.floor(all.length / 30)) === 0); return (t) => { const v = view(t), m = v.at(p.lonLat); if (!m) return null; const ys = pts.map((l) => v.at(l)?.[1]).filter((y): y is number => y !== undefined); return { mid: m[1], top: Math.min(m[1] - 40 * u, ...ys), bottom: Math.max(m[1] + 40 * u, ...ys) }; }; };
  const said = [...(spec.highlights ?? []).map((h) => ({ from: h.said ?? h.t ?? 0, until: h.until, at: area(h.place) })), ...(spec.pins ?? []).map((p) => ({ from: p.said ?? p.t ?? 0.4, until: p.until, at: stand(p.at, 100) })), ...(spec.elements ?? []).filter((e) => e.type === 'flag' || e.type === 'badge').map((e) => ({ from: e.t ?? 0.4, until: e.until, at: stand(e.at ?? e.country, 120) }))]; if (!said.length) return plan;
  const ends = spokenUntil(said.map((x) => x.from), duration), lift = bandLift(said.map((x, i) => ({ from: x.from, to: Math.min(ends[i], x.until ?? Infinity), at: x.at })), box, H, duration, { start: joined, end: spec.handsOver });
  return (t) => { const c = plan(t), y = lift(t); if (y < 0.5) return c; const [lon, lat] = groundAtView(viewOf(c), box.x + box.w / 2, box.y + box.h / 2 + y); return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) < 84 ? { ...c, lon: nearLon(lon, c.lon), lat } : c; };
}
/** a flight that goes along with a ship, a plane or the tip of a line for a while */
function tracker(spec: MapSpec, ptsOf: (rt: MapRoute) => LL[], sea: (LL[] | null)[][], lines: Map<object, LL[]>) {
  const soft = new Map<Track, LL[]>(), line = (x: Track, s: boolean) => { const l = lines.get(spec.elements![x.line!])!; if (!s) return l; let q = soft.get(x); if (!q) soft.set(x, (q = softLine(l, 40))); return q; };
  const pos = (x: Track, t: number, s = false): LL => { const k = c01(smooth((t - x.t) / x.dur)); return x.route !== undefined ? along(ptsOf(spec.routes![x.route]), sea[x.route], k) : pointOn(line(x, s), k); };
  return { tip: (t: number): LL | null => { const x = (spec.track ?? []).find((q) => t > q.t && t < (q.until ?? q.t + q.dur)); return x ? pos(x, t) : null; },
    cam: (c: Cam, t: number): Cam => { for (const x of spec.track ?? []) { const w = smooth((t - x.t + 0.35) / 0.9) * (1 - smooth((t - (x.until ?? x.t + x.dur)) / 0.7)); if (w <= 0) continue; const p = pos(x, t + 0.12, true); c = { ...c, lon: lerp(c.lon, nearLon(p[0], c.lon), w), lat: lerp(c.lat, p[1], w) }; } return c; } };
}
/** the camera of a scene with the rhythm "kick": its own way (keys, flight, ride, a moving object) in kicks, plus small moves in between */
function kickCamera(spec: MapSpec, given: CamKey[], kind: ViewKind, places: Map<string, Place>, homes: string[], W: number, H: number, duration: number, box: Box, ptsOf: (rt: MapRoute) => LL[], sea: (LL[] | null)[][], lines: Map<object, LL[]>, v0?: Speed) {
  const living = !!spec.living && spec.motion !== 'still' && kind !== 'world', still = spec.motion === 'still', dive = spec.view === 'dive', legs = spec.natural && spec.flight ? flightLegs(given) : null, wins0 = mapWindows(spec, given, duration), wins = spec.natural ? naturalWindows(given, wins0, duration, { flight: legs?.size, fixed: (k) => (spec.track ?? []).some((x) => Math.abs(x.t + x.dur - k.t) < 0.02) }) : wins0, seed = spec.seed ?? hashOf(JSON.stringify([spec.camera, spec.highlights?.[0]?.place])) % 997, plan = planKicks(wins, Math.max(duration, 0.1), { beats: spec.beats, seed, still });
  const at = (i: number, t: number) => windowAt(plan, i, t, still), keyWins = wins.map((w, i) => ({ w, i })).filter((x) => x.w.key > 0).sort((a, b) => a.w.key - b.w.key), special = (k: number) => wins.findIndex((w) => w.key === k);
  const held = (k: CamKey, s: number): Cam => { const d = k.drift ?? {}; return { lon: k.center[0] + (d.lon ?? 0) * s, lat: k.center[1] + (d.lat ?? 0) * s, zoom: (k.zoom ?? 3) + (d.zoom ?? 0) * s, pitch: (k.pitch ?? 0) + (d.pitch ?? 0) * s, bearing: (k.bearing ?? 0) + (d.bearing ?? 0) * s }; };
  const startOfKey = (n: number) => { const x = keyWins.find((q) => q.w.key === n); return x ? plan.find((m) => m.win === x.i)?.t ?? x.w.from : given[n].t; };
  const onKeys = (t: number): Cam => { // one key after the other; the kicks of two keys may overlap, the way stays round
    let c = held(given[0], Math.max(0, Math.min(t, given.length > 1 ? startOfKey(1) : Infinity) - given[0].t));
    for (let n = 1; n < given.length; n++) { const w = keyWins.find((q) => q.w.key === n), from = startOfKey(n), u = w ? at(w.i, t) : t >= given[n].t ? 1 : 0; if (u <= 0) break; const next = n < given.length - 1 ? startOfKey(n + 1) : Infinity, b = held(given[n], Math.max(0, Math.min(t, next) - Math.max(from + 1.2, 0)));
      b.lon = nearLon(b.lon, c.lon); const far = Math.hypot(b.lon - c.lon, b.lat - c.lat), wide = (spec.natural ? riseLeft(b.zoom - c.zoom) : 1) * Math.log2(Math.max(1, (far * 256 * 2 ** Math.min(c.zoom, b.zoom)) / 360 / 900)), m = blendCams(c, b, Math.min(1, u), spec.natural ? 1 + 0.8 * (1 - riseLeft(b.zoom - c.zoom)) * c01(far * 256 * 2 ** Math.min(c.zoom, b.zoom) / 360 / 1800) : 1); c = wide > 0.2 && u < 1 ? { ...m, zoom: m.zoom - Math.min(2.2, wide) * Math.sin(Math.PI * u) ** 2 } : m; }
    return c;
  };
  const path = special(-1), rd = spec.ride, line = rd ? lines.get(rd)! : null, soft = line && softLine(line, 60), [lt, lD] = rideTime(spec, duration), rideAt = rd ? (t: number) => (t <= lt || path < 0 ? t : t > lt + lD + 3 ? t : lt + lD * at(path, t)) : undefined;
  const lz = rd ? rd.zoom ?? Math.max(4.4, Math.min(BASE_ZOOM[0] - 0.2, Math.log2((1080 * 40075 * Math.cos((line![line!.length >> 1][1] * Math.PI) / 180)) / (256 * Math.max(60, lengthKm(line!) / 2.3))))) : 0;
  const follow = followTime(spec), come = special(-2), go = special(-3), riding = (t: number) => along(ptsOf(spec.routes![follow![2]]), sea[follow![2]], c01(smooth((t - follow![0]) / follow![1]) + 0.02));
  const trk = tracker(spec, ptsOf, sea, lines);
  const base = (t: number): Cam => {
    if (spec.flight && (given.at(-1) as { flow?: number }).flow) return trk.cam(flightAt(given, t), t);   // a 3D city goes on from here: no soft stop
    if (spec.flight) { let s = given[0].t, stop = s; for (const { w, i } of keyWins) { const to = given[w.key].t, u = at(i, t); s += legs && w.len ? (u > 0 ? legs.at(w.key, Math.min(1, u)) - stop : 0) : (to - stop) * u; stop = to; } return trk.cam(flightAt(given, s), t); }
    const c = onKeys(t);
    if (rd && soft) { const e = at(path, t), w = smooth(e / 0.4) * (1 - smooth((e - 0.66) / 0.34)); if (w <= 0) return c; const p = pointOn(soft, smooth(c01(e))); return { lon: lerp(c.lon, nearLon(p[0], c.lon), w), lat: lerp(c.lat, p[1], w), zoom: lerp(c.zoom, lz, w), pitch: lerp(c.pitch, rd.pitch ?? 46, w), bearing: c.bearing }; }
    if (follow) { const w = at(come, t) * (1 - at(go, t)); if (w > 0) { const p = riding(t); return { lon: lerp(c.lon, nearLon(p[0], c.lon), w), lat: lerp(c.lat, p[1], w), zoom: c.zoom + (kind === 'flat' ? 1 : 0.6) * w, pitch: kind === 'flat' ? lerp(c.pitch, Math.max(34, c.pitch), w) : c.pitch, bearing: c.bearing }; } }
    return c;
  };
  const top = ownSource(spec) === 'naip' ? NAIP_ZOOM : ownSource(spec) ? 14.5 : BASE_ZOOM[0] - 0.05;
  const add = (c: Cam, o: Pose5): Cam => {
    let lon = c.lon, lat = c.lat; const zoom = o.z > 0 ? Math.max(c.zoom, Math.min(Math.max(top, c.zoom), c.zoom + o.z)) : c.zoom + o.z; if (o.x || o.y) [lon, lat] = groundAtView(mapView(kind, { ...c, zoom }, W, H, box), box.x + box.w / 2 + o.x * W, box.y + box.h / 2 + o.y * W);
    const out = { lon, lat: Math.max(-84, Math.min(84, lat)), zoom, pitch: kind === 'flat' ? Math.max(0, Math.min(Math.max(62, c.pitch), c.pitch + o.p)) : c.pitch, bearing: kind === 'flat' ? c.bearing + o.b : c.bearing, ...(living && kind === 'globe' ? { roll: (c.roll ?? 0) + o.b } : {}) }; if (Math.abs(c.lat) > 84) out.lat = c.lat;
    if (dive) { const k = smooth((out.zoom - diveOf(out.lat)[1]) / 1.4); out.pitch *= k; if (living) out.roll = out.bearing; else out.bearing *= k; } return out;   // the globe is seen from straight above, north up
  };
  /** far away the globe spins a little too, less the closer it is */
  const spun = (c: Cam, b: number): Cam => { const k = kind === 'globe' ? 1 : dive ? 1 - smooth((c.zoom - diveOf(c.lat)[0]) / (diveOf(c.lat)[1] - diveOf(c.lat)[0])) : 0; return k > 0 ? { ...c, lon: c.lon + k * b * Math.min(0.5, 1200 / (256 * 2 ** c.zoom)) } : c; };
  // what is spoken about, and since when
  const area = (n: PlaceRef): LL[] => { if (Array.isArray(n)) return [n]; const a = places.get(areaKey(n, 'area')), q = a ?? places.get(areaKey(n, 'point')); if (!q) return []; const f = a?.feature ? framePoints(a) : []; return f.length ? f.filter((_, i) => i % Math.max(1, Math.floor(f.length / 40)) === 0) : [q.lonLat]; };
  const subjects = [...(spec.highlights ?? []).map((h) => ({ t: h.said ?? h.t ?? 0, pts: area(h.place), mid: h.label === false ? undefined : places.get(areaKey(h.place, 'area'))?.lonLat })), ...(spec.pins ?? []).map((p) => ({ t: p.said ?? p.t ?? 0.4, pts: [Array.isArray(p.at) ? p.at : places.get(areaKey(p.at, 'point'))!.lonLat] })), ...(spec.elements ?? []).filter((e) => !['year', 'countdown', 'photos', 'drain', 'sun', 'flood', 'flows', 'block'].includes(e.type)).map((e) => ({ t: e.t ?? 0.4, realm: e.type === 'realm', pts: e.type === 'line' ? (lines.get(e) ?? []).filter((_, i) => i % 12 === 0) : [e.at, e.place, e.from, e.to, e.over, ...(e.places ?? [])].filter((x) => x !== undefined && typeof x !== 'number').flatMap((x) => { const pt = places.get(areaKey(x, 'point')); return Array.isArray(x) ? [x as LL] : pt ? [pt.lonLat] : area(x); }) }))].filter((x) => x.pts.length).sort((a, b) => a.t - b.t);
  const about = (t: number): LL[] => { const tip = trk.tip(t); if (tip) return [tip]; if (follow && t > follow[0] - 0.2 && t < follow[0] + follow[1] + 0.3) return [riding(t)]; if (rd && soft && t > lt && t < lt + lD) return [pointOn(line!, smooth(c01(at(path, t))))]; const l = subjects.filter((x) => x.t <= t + 0.4); return l.length ? subjects.filter((x) => Math.abs(x.t - l[l.length - 1].t) < 0.5 || ('realm' in x && x.realm && x.t <= t)).flatMap((x) => x.pts) : []; };
  /** the name of the country spoken about stands in the middle of it: it may not come near the left or right edge */
  const named = (c: Cam, t: number): boolean => { const l = subjects.filter((x) => x.t <= t + 0.4), m = l.at(-1); return !m || !('mid' in m) || !m.mid || out(c, [m.mid as LL], 0.2 * W) <= 0; };
  /** how far the points stick out of the safe area, in pixels; Infinity = cannot be seen */
  const out = (c: Cam, pts: LL[], side = 0) => { const far = dive && c.zoom < diveOf(c.lat)[0], v = mapView(far ? 'globe' : kind, far ? { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) } : c, W, H, box); let m = 0; for (const p of pts) { const q = v.at(p); if (!q) { m = Math.max(m, W); continue; } m = Math.max(m, box.x + side - q[0], q[0] + side - box.x - box.w, box.y - q[1], q[1] - box.y - box.h); } return m; };
  const realms = (spec.elements ?? []).some((e) => e.type === 'realm');   // an old realm fills the picture and is the story: it stays near the middle
  const moves = chooseKicks(plan, { seed, still, living, tilt: kind === 'flat', world: kind === 'world', pitch: (t) => base(t).pitch, shift: (a, b, t) => { const c = base(t), v = mapView(kind, add(c, a), W, H, box), w = mapView(kind, add(c, b), W, H, box); let s = 0, n = 0; for (const x of [0.2, 0.5, 0.8]) for (const y of [0.25, 0.5, 0.75]) { const q = w.at(groundAtView(v, x * W, y * H)); if (q) { s += Math.min(W, Math.hypot(q[0] - x * W, q[1] - y * H)); n++; } } return n ? s / n / W : 0; }, safe: (o, t) => { const pts = about(t); if (!pts.length) return true; if (realms && Math.hypot(o.x, o.y) > 0.09) return false; const c = base(t); if (living && !named(add(c, o), t) && named(c, t)) return false; return out(add(c, o), pts) <= Math.max(living && pts.length > 1 ? 0.14 * W : 4, out(c, pts)) + 1; } });
  const turns = living ? livingTurns(moves, duration, { seed, own: (m) => { const a = base(m.t), b = base(m.t + m.gap); return Math.abs(b.bearing - a.bearing); }, safe: (b, t) => { const pts = about(t); if (!pts.length) return true; const c = base(t), e = extrasAt(moves, t); if (!named(spun(add(c, { ...e, b: e.b + b }), b), t) && named(add(c, e), t)) return false; return out(spun(add(c, { ...e, b: e.b + b }), b), pts) <= Math.max(pts.length > 1 ? 0.14 * W : 4, out(add(c, e), pts)) + 1; } }) : [];
  const extra = (t: number): Pose5 => { const e = extrasAt(moves, t, still); if (living) { const w = livingDrift(t, seed); return { z: e.z + w.z, x: e.x + w.x, y: e.y + w.y, b: e.b + livingTurn(turns, t), p: e.p + w.p }; } if (!spec.natural || still) return e; const w = breathing(t, seed); return { z: e.z + w.z, x: e.x + w.x, y: e.y + w.y, b: e.b + w.b, p: e.p }; };
  const whole = (t: number): Cam => (living ? runOn(spun(add(base(t), extra(t)), livingTurn(turns, t)), v0, t) : add(base(t), extra(t)));
  return { cam: whole, moves, rideAt, tags: new Map<string, any>(), check: (t: number) => { const pts = about(t), c = whole(t); return { objects: pts.length, out: pts.length ? Math.max(0, out(c, pts)) : 0, wanted: pts.length ? Math.max(0, out(base(t), pts)) : 0 }; } };
}

/** every flag on a pole of this scene, in the order in which they are drawn; s = size at 1080 px */
function polesOf(spec: MapSpec, r: Ready) {
  return (spec.elements ?? []).flatMap((e, n) => { const pt = (p: string | LL) => (Array.isArray(p) ? p : r.places.get(areaKey(p, 'point'))?.lonLat ?? r.places.get(areaKey(p, 'area'))!.lonLat), t = e.t ?? 0.4;
    return e.type === 'flag' ? [{ key: `${n}/0`, at: pt(e.at ?? e.country), s: 110 * (Number(e.size) || 1), t }] : e.type === 'flags' && !e.over ? (e.places as string[]).map((p, i) => ({ key: `${n}/${i}`, at: r.places.get(areaKey(p, 'area'))!.lonLat, s: 84 * (Number(e.size) || 1), t })) : []; });
}
/** the side and the height of every pole, chosen once for the whole scene */
function flagWays(spec: MapSpec, r: Ready, duration: number) {
  const all = polesOf(spec, r), badges = (spec.elements ?? []).filter((e) => e.type === 'badge'); if (all.length + badges.length < 1) return; const u = Math.min(r.W, r.H) / 1080, from = Math.min(...[...all, ...badges].map((p) => p.t ?? 0.4)), times = Array.from({ length: 9 }, (_, i) => lerp(Math.min(from, duration), duration, i / 8)), views = times.map((t) => mapView(r.kind, r.cam(t), r.W, r.H, r.box));
  const big = Math.max(0, ...all.map((p) => p.s)), feet = all.map((p) => views.map((v) => v.at(p.at) ?? null)); standApart(feet, big * u, r.W, r.H).forEach((w, i) => r.ways.set(all[i].key, w));
  const spot = (e: MapElement) => { const p = e.at ?? e.country; return Array.isArray(p) ? (p as LL) : (r.places.get(areaKey(p, 'point')) ?? r.places.get(areaKey(p, 'area'))!).lonLat; };
  badgesApart(badges.map((e) => views.map((v) => v.at(spot(e)) ?? null)), badges.map((e) => 62 * u * (Number(e.size) || 1)), views.map((_, m) => all.flatMap((p, i) => { const q = feet[i][m]; return q ? [poleFlagBox(q[0], q[1], p.s * u, r.ways.get(p.key))] : []; }))).forEach((d, i) => r.shifts.set(badges[i], d));
}
const sizeOf = (p: Place) => { if (!p.feature) return 0; const b = bbox(p.feature); return (b[2] - b[0]) * (b[3] - b[1]); };
let meas: CanvasRenderingContext2D | null = null;
/** names that fit into the final picture without touching each other, biggest places first */
function chooseLabels(spec: MapSpec, v: MapView, u: number, homes: string[], look: Look, era: Place[] = []) {
  const what = spec.labels ?? 'none'; if (what === 'none') return [];
  meas ??= document.createElement('canvas').getContext('2d')!;
  const own = new Set((spec.highlights ?? []).filter((h) => h.label !== false).map((h) => placeKey(h.place)).concat((spec.pins ?? []).map((p) => (typeof p.at === 'string' ? placeKey(p.at) : ''))));
  const cand: { text: string; at: LL; w: number }[] = [], path = v.path(null);
  if (what === 'cities') { for (const h of homes.length ? homes : (spec.highlights ?? []).map((x) => resolvePlace(x.place).a2!)) cand.push(...bigCities(h, 14).map((c) => ({ text: c.name, at: c.lonLat, w: 1e9 }))); }
  else if (era.length && what === 'countries') for (const p of era) { if (spec.elements?.some((e) => e.type === 'realm' && realmPlan(e).hits.some((h) => h.id === p.realm?.id))) continue; const b = path.bounds(mainPart(p.feature!) as any), w = b[1][0] - b[0][0], h = b[1][1] - b[0][1]; if (isFinite(w) && w >= 40 * u) cand.push({ text: p.name, at: p.lonLat, w: Math.min(w, h * 2.2) }); }
  else for (const f of what === 'states' ? homes.flatMap(statesOf) : countriesAt('mid')) {
    const p = resolvePlaceOf(f, what === 'states' ? 'state' : 'country'), b = path.bounds(mainPart(f) as any), w = b[1][0] - b[0][0], h = b[1][1] - b[0][1]; if (!isFinite(w) || w < 40 * u) continue;
    cand.push({ text: p.name, at: p.lonLat, w: Math.min(w, h * 2.2) });
  }
  cand.sort((a, b) => b.w - a.w); const out: typeof cand = [], placed: Box[] = [], size = 25 * u;
  for (const c of cand) {
    if (own.has(placeKey(c.text))) continue; const q = v.at(c.at); if (!q) continue; meas.font = font(size, 700, look.body);
    const w = meas.measureText(c.text).width, b = { x: q[0] - w / 2 - 8 * u, y: q[1] - size * 0.8, w: w + 16 * u, h: size * 1.6 };
    if (b.x < 0 || b.x + b.w > v.W || b.y < 0 || b.y + b.h > v.H || (what !== 'cities' && w > c.w * 1.05) || placed.some((r) => hit(r, b))) continue;
    placed.push(b); out.push(c); if (out.length >= 40) break;
  }
  return out;
}
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function resolvePlaceOf(f: AreaFeature, kind: 'state' | 'country'): Place { return kind === 'state' ? { kind, name: f.properties.name, lonLat: centre(f), a2: f.properties.a2, feature: f } : { kind, name: shortOf(f), lonLat: centre(f), a2: f.properties.a2, feature: f }; }
const shortOf = (f: AreaFeature) => shortName(f.properties.a2, f.properties.name);
const centre = (f: AreaFeature) => centroidOf(f as never) as LL;

const inside = new Map<string, boolean>();
function liftOf(spec: MapSpec, r: Ready, p: LL, t: number, h: number): number {
  let y = 0; for (const x of spec.highlights ?? []) { if (x.look !== 'lift') continue; const pl = r.places.get(areaKey(x.place, 'area')); if (!pl?.feature) continue; const k = `${x.place}|${p}`; let on = inside.get(k); if (on === undefined) { on = geoContains(pl.feature as never, p); inside.set(k, on); } if (on) y = Math.max(y, h * outBack((t - (x.t ?? 0)) / 0.7)); }
  return y;
}

/** a map on a table: the map becomes the sheet, what belongs to the picture (year, scroll, banner, title) is drawn over it afterwards */
interface Apart { spec: MapSpec; list: Map<unknown, (c: CanvasRenderingContext2D) => void> }
let apart = null as Apart | null;
const OFF_MAP = ['year', 'years', 'realm', 'scroll', 'banner', 'countdown'];
export function renderMap(ctx: CanvasRenderingContext2D, W: number, H: number, spec: MapSpec, t: number, pose?: Pose, only?: MapStyle): boolean {
  if (!spec.table || pose || only || apart) return paintMap(ctx, W, H, spec, t, pose, only);
  const c = poolC('sm-table', W, H), mine: Apart = { spec, list: new Map() }; apart = mine; try { if (!paintMap(c, W, H, spec, t)) return false; } finally { apart = null; }
  layOnTable(ctx, c.canvas, W, H, t, setOf(lookOf(spec.look)), !!spec.title); for (const f of mine.list.values()) { ctx.save(); f(ctx); ctx.restore(); } return true;
}
/** the globe of a dive at second t, and how far it has turned into the flat map (k = 1: entirely) */
/** the camera just before and after t, for the motion blur of a living camera */
const nearOfCam = (spec: MapSpec, r: Ready, t: number): [Cam, Cam] | undefined => (spec.living && !r.record ? [r.cam(Math.max(0, t - OPEN)), r.cam(t + OPEN)] : undefined);
function farPose(r: Ready, t: number, near?: [Cam, Cam]) { const c = r.cam(t), [d0, d1] = diveOf(c.lat); return { c, near, k: smooth((c.zoom - d0) / (d1 - d0)), far: { kind: 'globe' as const, flatZoom: c.zoom, ox: r.box.x + r.box.w / 2, oy: r.box.y + r.box.h / 2, cam: { ...c, pitch: 0, bearing: 0, zoom: c.zoom - globeExtra(c.zoom, c.lat) }, near: near?.map((q) => ({ ...q, zoom: q.zoom - globeExtra(q.zoom, q.lat) })) as [Cam, Cam] | undefined } }; }
function paintDive(ctx: CanvasRenderingContext2D, W: number, H: number, spec: MapSpec, t: number, { c, k, far, near }: ReturnType<typeof farPose>, only?: MapStyle): boolean {
  if (k <= 0) return renderMap(ctx, W, H, spec, t, far, only); const flat: Pose = { ...far, cam: c, kind: 'flat', flatZoom: undefined, near }; if (k >= 1) return renderMap(ctx, W, H, spec, t, flat, only);
  const o = poolC('sm-dive', W, H); renderMap(o, W, H, spec, t, far, only); renderMap(ctx, W, H, spec, t, flat, only); ctx.save(); ctx.globalAlpha = 1 - k; ctx.drawImage(o.canvas, 0, 0); ctx.restore(); return true;
}
function paintMap(ctx: CanvasRenderingContext2D, W: number, H: number, spec: MapSpec, t: number, pose?: Pose, only?: MapStyle): boolean {
  const r = ready.get(spec)?.get(`${W}x${H}`); if (!r) return false;
  const hold = r.hold ?? 0; if (!pose && spec.after && t < hold + MELT) { // still melting out of the scene before, both seen by this camera
    const dive = spec.earth === 'fine' && spec.view === 'dive' && !sheetOf(spec) ? farPose(r, t, nearOfCam(spec, r, t)) : null;   // far away the dive is a globe here too (older stories show the flat map for half a second)
    const now: Pose = dive && dive.k < 1 ? dive.far : { cam: r.cam(t), kind: r.kind, ox: r.box.x + r.box.w / 2, oy: r.box.y + r.box.h / 2, near: nearOfCam(spec, r, t) };
    if (drawBefore(ctx, W, H, spec.after, t, now)) { if (t <= hold) return true; const c = poolC('sm-next', W, H); if (dive) paintDive(c, W, H, spec, t, dive); else renderMap(c, W, H, spec, t, now); ctx.save(); ctx.globalAlpha = smooth((t - hold) / MELT); ctx.drawImage(c.canvas, 0, 0); ctx.restore(); return true; }
  }
  if (!only && spec.styles?.length) { // the new map runs over the old one from the middle of the picture
    const { st, next, k } = styleAt(spec, r.style, t); renderMap(ctx, W, H, spec, t, pose, st); if (!next || r.record) return true;
    const c = poolC('sm-style', W, H); renderMap(c, W, H, spec, t, pose, next); const R = Math.hypot(W, H) * 0.62, q = smooth(k), g = c.createRadialGradient(r.box.x + r.box.w / 2, r.box.y + r.box.h / 2, Math.max(0, R * (q * 1.35 - 0.35)), r.box.x + r.box.w / 2, r.box.y + r.box.h / 2, Math.max(1, R * q * 1.35)); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'destination-in'; c.fillStyle = g; c.fillRect(0, 0, W, H); c.restore(); ctx.drawImage(c.canvas, 0, 0); return true;
  }
  if (!pose && spec.view === 'dive' && !sheetOf(spec)) { // far away a globe; near the ground the flat map with its mountains; both have the same scale where they change
    const at = farPose(r, t, nearOfCam(spec, r, t)); if (at.k < 1) return paintDive(ctx, W, H, spec, t, at, only);
  }
  const st = only ?? r.style, look = r.look, kind = pose?.kind ?? r.kind, u = Math.min(W, H) / 1080, eye: Box = pose ? { x: pose.ox, y: pose.oy, w: 0, h: 0 } : r.box; const now = pose?.cam ?? r.cam(t), bank = kind === 'flat' ? now.bank ?? 0 : 0; let v = mapView(kind, bank ? { ...now, bank: 0 } : now, W, H, eye);
  const detail = v.ppd > 30 ? 'hd' : v.ppd > 7 ? 'mid' : 'low', all = countriesAt(detail), byId = byCode(all);
  // the flat map would show Antarctica as an endless white area: it is left out at every zoom, until the camera itself goes down there or it is spoken about
  const noSouth = kind === 'flat' && !(spec.highlights ?? []).some((h) => r.places.get(areaKey(h.place, 'area'))?.a2 === 'AQ') ? smooth((v.cam.lat + 62) / 7) : 0;
  const seen = (kind === 'world' ? all : visible(all, seenBox(v))).filter((f) => noSouth < 1 || f.properties.a2 !== 'AQ');
  const shape = (p: Place): AreaFeature | undefined => (p.kind === 'country' ? p.members ? groupAt(p, detail) : byId.get(p.a2 ?? p.name) ?? p.feature : p.feature);
  const many = new Set((spec.highlights ?? []).map((h) => String(h.place))).size > 1, his = (spec.highlights ?? []).map((h, hi) => { const p = r.places.get(areaKey(h.place, 'area'))!, a = smooth((t - (h.t ?? 0)) / 0.6) * (h.until !== undefined ? 1 - smooth((t - h.until) / 0.5) : 1); return { h, p, a, f: shape(p), color: h.color && !(st.fills && SIDES.includes(h.color)) ? h.color : (many && st.fills ? st.fills[hi % st.fills.length] : st.hi), look: h.look ?? 'glow', fill: a }; }).filter((x) => x.f && x.a > 0) as Hi[], bloom = new Bloom(W, H, u, !st.dark && !st.photo);
  for (const x of his) comeIn(x, r, v, t);

  // land mask (red) and what stays bright when the rest is darkened (green)
  const outlines = shapeOf(v, seen), m = landPicture('sm-mask', v, seen, u, outlines), mp = v.path(m), w = waterFeatures();
  const dim = (spec.focus ?? 0) * Math.max(0, ...his.map((x) => x.a));
  if (dim > 0) { m.globalCompositeOperation = 'lighter'; m.beginPath(); for (const x of his) mp(x.f as never); m.fillStyle = '#0f0'; m.fill(); m.globalCompositeOperation = 'source-over'; }

  // colours laid under the mountain shading: political fills, value map, highlight tint
  let paint: HTMLCanvasElement | null = null;
  const vals = spec.values, fills: [AreaFeature, string, Hi?][] = [];
  if (st.id === 'political') seen.forEach((f) => fills.push([f, POLITICAL[hashOf(f.properties.a2 ?? f.properties.name) % POLITICAL.length]]));
  const scale = vals ? valueScale(vals) : null;
  if (vals && scale) { const n = r.valueAreas.length, order = [...r.valueAreas].sort((a, b) => a.v - b.v); order.forEach((x, i) => { const p = smooth((t - (vals.t ?? 0.3) - (i / Math.max(1, n)) * (vals.dur ?? 1.6)) / 0.5); if (p > 0) fills.push([x.f.properties.a2 && !x.f.properties.code ? byId.get(x.f.properties.a2) ?? x.f : x.f, alpha(scale.color(x.v), p)]); }); }
  for (const x of his) if (x.look !== 'outline' && x.look !== 'flag' && x.fill > 0) fills.push([x.f!, alpha(x.color, x.fill * (x.look === 'fill' ? 0.92 : isPattern(x.look) ? 0.62 : st.photo ? 0.42 : 0.72)), x]);
  if (fills.length) { const p = poolC('sm-paint', W, H), pp = v.path(p); for (const [f, c, x] of fills) { if (x?.region) { p.save(); x.region(p); p.clip(); } if (x?.morph) ringPath(p, v, x.morph); else { p.beginPath(); pp(f as never); } p.fillStyle = c; p.fill(); if (x?.region) p.restore(); } paint = p.canvas; }

  const src = closeSource(spec), nearK = src && st.id === 'satellite' && !r.record && (kind === 'flat' || pose?.flatZoom !== undefined) ? smooth(((pose?.flatZoom ?? v.cam.zoom) - nearOf(spec, r)[0]) / (nearOf(spec, r)[1] - nearOf(spec, r)[0])) : 0;   // close up the satellite picture has the real coast: no light along the drawn one
  let ground = drawGround(v, st, m.canvas, paint, hiAt(r, t), { dim: dim * 0.95, stars: st.stars, fine: spec.earth === 'fine', south: noSouth, coast: 1 - nearK * smooth((v.cam.zoom - 9.5) / 1.5) });
  const flatZ = pose?.flatZoom ?? v.cam.zoom, midK = midway(spec) && st.id === 'satellite' && !r.record && (kind === 'flat' || pose?.flatZoom !== undefined) && nearK < 1 ? smooth((flatZ - MID[0]) / (MID[1] - MID[0])) : 0;
  const closeView = () => { const tv = tileView(r, W, H, t, { cam: { ...v.cam, zoom: flatZ }, kind: 'flat', ox: eye.x + eye.w / 2, oy: eye.y + eye.h / 2 }); return kind === 'globe' ? onGlobe(tv, v) : tv; };
  if (midK > 0) { const c = poolC('sm-mid', W, H); c.drawImage(ground, 0, 0); c.globalAlpha = 1 - dim * 0.6; c.drawImage(renderTiles(closeView(), { ...midCfg, enter: midK, land: m.canvas, ground: ground as HTMLCanvasElement }), 0, 0); c.globalAlpha = 1; ground = c.canvas; }
  if (nearK > 0) { const c = poolC('sm-close', W, H); c.drawImage(ground, 0, 0); c.globalAlpha = 1 - dim * 0.6; c.drawImage(renderTiles(closeView(), { ...tileCfg(src!, nearOf(spec, r), spec.living), enter: nearK, natural: naturalAt(spec, flatZ), ...(midway(spec) ? { matchArea: 5.5 } : {}), land: m.canvas, ground: ground as HTMLCanvasElement }), 0, 0); c.globalAlpha = 1; ground = c.canvas; }
  if (!r.record && (spec.elements ?? []).some(isEarth)) ground = earthLayers(ground, spec.elements!, earthOf(spec, r, W, H), v, m.canvas, st, t) as HTMLCanvasElement;
  // tilted: rivers and borders are laid on the ground first, then mountains, haze and sky are added and all else stands on them
  const card = cardOf(spec.mapCard), tilted = kind === 'flat' && v.sinP > 0.02, screen = ctx, plain = v, beside = card || kind === 'world' ? undefined : pose ? pose.near : nearOfCam(spec, r, t), moved = beside ? smearOf(v, beside) : null; if (tilted || card || moved) ctx = poolC('sm-flat', W, H);
  ctx.save(); ctx.drawImage(ground, 0, 0); ctx.lineJoin = ctx.lineCap = 'round';
  const path = v.path(ctx), zoomK = Math.max(0.7, Math.min(1.7, v.ppd / 14));
  // rivers, borders
  if ((spec.rivers ?? v.ppd > 30) && w && st.id !== 'neon') { ctx.beginPath(); for (const f of w.rivers) if (f.properties.rank <= (v.ppd > 60 ? 6 : 4)) path(f as never); ctx.strokeStyle = alpha(st.seaShallow, 0.55 * c01((v.ppd - 9) / 12)); ctx.lineWidth = 1.5 * u * zoomK; ctx.stroke(); }
  // close to the ground these lines (drawn for whole countries) lie beside the real coast in the satellite picture
  const lineA = nearK > 0 ? (src === 'landsat' ? 1 - nearK : 1 - smooth((v.cam.zoom - 9) / 1.3)) : 1;
  if (r.era.length) { const fs = r.era.map((p) => p.feature!), near = kind === 'world' ? fs : visible(fs, seenBox(v)); ctx.beginPath(); for (const f of near) path(f as never); ctx.strokeStyle = st.border; ctx.lineWidth = 1.7 * u * zoomK; ctx.stroke(); }
  if ((spec.borders ?? !r.old) && lineA > 0 && (kind === 'globe' ? v.ppd > 4 : true)) { ctx.globalAlpha = lineA; ctx.strokeStyle = st.border; ctx.lineWidth = 1.15 * u * zoomK; ctx.stroke(outlines); ctx.globalAlpha = 1; }
  for (const a2 of r.homes) { ctx.beginPath(); for (const f of statesOf(a2)) path(f as never); ctx.strokeStyle = st.stateBorder; ctx.lineWidth = 1.5 * u * zoomK; ctx.stroke(); }
  if (vals) { ctx.beginPath(); for (const x of r.valueAreas) path(x.f as never); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.4 * u; ctx.stroke(); }

  // elements: `lying` ones on the land, the others later, over everything that stands on it
  const band = captionBand(W, H, spec.captions !== false), placed: Box[] = [], moving: Box[] = band ? [band] : [], els = spec.elements ?? [];   // names fade where the captions stand
  const poles = polesOf(spec, r).flatMap(({ key, at, s, t: t0 }) => { const q = t > t0 ? v.at(at) : null; return q ? [{ key, ...poleFlagBox(q[0], q[1] - liftOf(spec, r, at, t, 26 * u), s * u, r.ways.get(key)) }] : []; });
  const G = r.record ? undefined : spec.guided, star = starsAt(G, t), starBoxes: [Box, number][] = [], starred = (id: string, draw: () => void) => { const k = star.get(id), n = placed.length; draw(); if (k) for (const b of placed.slice(n)) starBoxes.push([b, k]); };
  const life = aliveMap(spec.alive), openSea = (p: LL) => groundAt(seaMask(true), GRID_W, GRID_H, p) === 'sea';
  const hung = H > W ? els.find((e) => e.type === 'banner' && e.side !== 'center') : undefined, bw = 345 * u * (hung?.size as number ?? 1);
  const env: ElementEnv = { viewAt: (x) => viewIn(spec, r, W, H, x), plan: r.plan, stand: (e) => r.stands.get(e) ?? { ...STAY, size: typeof e.size === 'number' ? e.size : 1, unit: 165 * u }, block: (e) => blockGround(e, earthOf(spec, r, W, H), ground as CanvasImageSource), shown: (e) => ({ box: shownBox(earthOf(spec, r, W, H), e) }), top: hung ? [r.box.x + (hung.side === 'right' ? 0 : bw) + (r.box.w - bw) / 2, r.box.w - bw] : undefined, band, sea: openSea, alive: spec.alive ? true : undefined, v, u, t, dur: r.end, look, st, box: r.box, placed, moving, lift: (p) => liftOf(spec, r, p, t, 26 * u), area: (n) => r.places.get(areaKey(n, 'area'))!, point: (n) => (Array.isArray(n) ? n : r.places.get(areaKey(n, 'point'))!.lonLat), line: (e) => r.lines.get(e)!, ground: ground as HTMLCanvasElement, way: (e, i) => r.ways.get(`${els.indexOf(e)}/${i}`) ?? FLAG_WAYS[0], shift: (e) => r.shifts.get(e) ?? [0, 0], object: (e) => r.objects.get(e), text: (e) => r.texts.get(e), spot: (e) => r.cards.get(e), bloom, glow: spec.glow, coast: outlines };
  // size "map": grows with the map; 1 = as big as usual once the camera has arrived
  const scaled = (x: { size?: unknown; t?: number }) => (typeof x.size === 'number' && 'at' in x && !('type' in x) ? x.size : x.size !== 'map' ? 1 : Math.max(0.12, Math.min(6, 2 ** ((pose?.flatZoom ?? v.cam.zoom) - r.cam(Math.min(r.end, Math.max((x.t ?? 0.4) + 1.3, Math.min(r.end, r.keys.at(-1)!.t)))).zoom)))), sized = (e: MapElement): [MapElement, ElementEnv] => (typeof e.size !== 'string' ? [e, env] : [plainSize(e), { ...env, text: () => env.text(e), line: () => env.line(e), way: (_, i) => env.way(e, i), shift: () => env.shift(e), spot: () => env.spot(e), object: () => env.object(e), u: u * scaled(e) }]);
  if (spec.ride) { const g = { type: 'line', t: spec.ride.t ?? 0.8, dur: (spec.ride.dur ?? Math.max(1.5, r.end - (spec.ride.t ?? 0.8) - 1.6)) * 1.02, color: spec.ride.color }; groundElement(ctx, g, { ...env, t: r.rideAt?.(t) ?? t, line: () => r.lines.get(spec.ride!)! }); }
  for (const x of his) if (isPattern(x.look) && x.fill > 0) { ctx.save(); if (x.region) { x.region(ctx); ctx.clip(); } if (x.morph) ringPath(ctx, v, x.morph); else { ctx.beginPath(); path(x.f as never); } ctx.clip(); drawPattern(ctx, v, x.look as Pattern, x.f!, seenBox(v), t - (x.h.t ?? 0), x.color, x.fill * 0.75, u); ctx.restore(); }
  for (const e of els) if (ON_GROUND.includes(e.type)) groundElement(ctx, ...sized(e));

  for (const e of els) if (e.type === 'realm') { const b = drawRealmName(ctx, e, env); if (b) placed.push(b); }

  if (tilted) {
    ctx.restore(); const gc = groundCam(v, v.cam.zoom), relief = spec.relief ?? 1, k = heightScale(gc, relief), h0 = restHeight(gc);
    ground = finishGround(ctx.canvas, gc, { relief, dots: groundFineness(), ...(spec.living ? { shade: 0.3, steps: 160 } : {}), sky: st.photo || !st.dark ? DAY_SKY : { top: st.sky, horizon: mix(st.sky2, st.air, 0.55), haze: mix(st.sky2, st.air, 0.4) } });
    if (moved) ground = smear(ground as HTMLCanvasElement, moved);
    const lean = bank ? leanOf(now, W, H) : null; if (lean) { const c = poolC('sm-lean', W, H); c.imageSmoothingQuality = 'high'; c.save(); c.translate(v.ox, v.oy); c.rotate(lean.a); c.scale(lean.k, lean.k); c.drawImage(ground, -v.ox, -v.oy); c.restore(); ground = c.canvas; }
    if (!card) { ctx = screen; ctx.save(); ctx.drawImage(ground, 0, 0); ctx.lineJoin = ctx.lineCap = 'round'; }
    if (k > 0 || lean) v = mapView(kind, now, W, H, eye, (lo, la) => (heightAt(lo, la, gc) - h0) * k);
  }
  if (moved && !tilted) { ctx.restore(); ground = smear(ctx.canvas, moved); ctx = screen; ctx.save(); ctx.drawImage(ground, 0, 0); ctx.lineJoin = ctx.lineCap = 'round'; }
  let onSheet: ((c: CanvasRenderingContext2D) => void) | null = null;   // nothing is painted beside the sheet
  if (card) {
    if (!tilted) { ctx.restore(); ground = ctx.canvas; } ctx = screen; ctx.save(); ctx.lineJoin = ctx.lineCap = 'round'; const last = r.keys.at(-1)!;
    cardTable(ctx, W, H, u, card, { x: -nearLon(v.cam.lon - last.center[0], 0) * v.R * (Math.PI / 180), y: (v.cam.lat - last.center[1]) * v.ppd, zoom: v.cam.zoom - (last.zoom ?? 3) });
    if (card.cut === 'land') layCard(ctx, ground as HTMLCanvasElement, W, H, u, card, null, kind === 'world' ? shapeOf(v, seen.filter((f) => f.properties.a2 !== 'AQ')) : v === plain ? outlines : shapeOf(v, seen));   // Antarctica would be a long strip
    else if (kind === 'world') layCard(ctx, ground as HTMLCanvasElement, W, H, u, card, (c) => plain.path(c)({ type: 'Sphere' } as never), null);
    else { r.sheet ??= sheetRing(r.keys.filter((k) => (k.zoom ?? 3) > (last.zoom ?? 3) - 0.5).map((k) => mapView('flat', { lon: k.center[0], lat: k.center[1], zoom: k.zoom ?? 3, pitch: 0, bearing: 0 }, W, H, r.box)), r.box); const pts = r.sheet.map((p) => plain.at(p)!); onSheet = (c) => { pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.closePath(); }; layCard(ctx, ground as HTMLCanvasElement, W, H, u, card, onSheet, null); }
    const back = poolC('sm-carded', W, H); back.drawImage(screen.canvas, 0, 0, W, H); ground = back.canvas;
  }
  const liftH = 26 * u;
  if (life?.waves) waves(ctx, v, t, life.waves * (st.dark ? 0.8 : 1), u, openSea, life.seed);
  if (onSheet) { ctx.save(); ctx.beginPath(); onSheet(ctx); ctx.clip(); }
  for (const x of his) highlight(ctx, v, x, ground, u, liftH, t, band, bloom, spec.glow, r);
  if (onSheet) { bloom.flush(ctx); ctx.restore(); }
  if (probe.flags) noteGround(v, nearK > 0.9 && !(life?.waves), pose?.flatZoom ?? v.cam.zoom);
  if (probe.flags) { const hs = spec.highlights ?? [], from = hs.map((h) => h.said ?? h.t ?? 0), to = spokenUntil(from, Infinity);   // only for the look check
    for (const x of his) { const i = hs.indexOf(x.h), said = t >= from[i] + 0.3 && t < to[i], f = probe.flags.find((q) => q.kind === 'fill' && q.name === x.p.name); if (f) f.said = said; else { const b = v.path(null).bounds(mainPart(x.f!) as never); if (Number.isFinite(b[0][0])) probe.flags.push({ name: x.p.name, kind: 'area', said, x: b[0][0], y: b[0][1], w: b[1][0] - b[0][0], h: b[1][1] - b[0][1], a: x.a }); } } }

  for (const e of els) if (e.stand || e.lift) standingText(ctx, ...sized(e), groundCam(v, v.cam.zoom), { relief: spec.relief ?? 1, haze: st.photo || !st.dark ? DAY_SKY.haze : mix(st.sky2, st.air, 0.4) });

  bloom.flush(ctx); wordLights(ctx); for (const f of afterAll.get(r) ?? []) f(); afterAll.delete(r);
  if (spec.cloudDive && kind !== 'world') cloudDive(ctx, W, H, { ox: v.ox, oy: v.oy, zoom: pose?.flatZoom ?? v.cam.zoom, end: r.keys.at(-1)!.zoom ?? 3, turn: kind === 'globe' ? v.cam.roll ?? 0 : v.cam.bearing, seed: spec.seed });
  if (life?.clouds) clouds(ctx, v, t, life.clouds, life.wind, life.seed);
  placed.push(...poles);
  env.v = v; env.ground = ground as HTMLCanvasElement;
  // where a vehicle starts and stops, names keep their distance
  (spec.routes ?? []).forEach((x, i) => { if (!r.riders[i]) return; for (const p of isRoad(spec, x) ? [x.points[0], x.points.at(-1)!] : x.points) { const q = v.at(Array.isArray(p) ? p : r.places.get(areaKey(p, 'point'))!.lonLat); if (q) placed.push({ x: q[0] - 85 * u, y: q[1] - 85 * u, w: 170 * u, h: 150 * u }); } });
  const onTop: (() => void)[] = [];   // vehicles stand on their stops, never under them
  for (const rt of spec.routes ?? []) route(ctx, v, r, spec, rt, t, u, st, look, moving, onTop);
  const written = new Set(els.filter((e) => e.type === 'name' && t > (e.t ?? 0.4) - 0.3 && (e.until === undefined || t < e.until)).map((e) => placeKey(nameOf(e))));   // a name that already lies on the map needs no label
  for (const x of his) if (x.h.label !== false && !written.has(placeKey(typeof x.h.label === 'string' ? x.h.label : x.p.name))) starred(`h${(spec.highlights ?? []).indexOf(x.h)}`, () => nameTag(ctx, v, spec, x, t, u * scaled({ size: x.h.size, t: x.h.said ?? x.h.t }), look, st, r, placed, liftH, moving));
  for (const p of spec.pins ?? []) { const k = u * scaled(p); if (p.ring) { const ll = Array.isArray(p.at) ? p.at : r.places.get(areaKey(p.at, 'point'))!.lonLat, q = v.at(ll), t1 = t - (p.t ?? 0.4) - 0.3; if (q && t1 > 0) landingRing(ctx, v, [q[0], q[1] - liftOf(spec, r, ll, t, liftH)], t1, { color: typeof p.ring === 'string' ? p.ring : p.color ?? '#ff3b30', u: k, size: 1, bloom: undefined }); } starred(`p${spec.pins!.indexOf(p)}`, () => pin(ctx, v, r, spec, p, t, k, st, look, placed, liftH, moving)); }
  for (const f of onTop) f();
  const faces = els.flatMap((e): [MapElement, ElementEnv][] => (e.type === 'character' ? [[e, env]] : [])); characters(ctx, 'body', faces); characters(ctx, 'face', faces);
  els.forEach((e, i) => { if (!ON_GROUND.includes(e.type) || e.type === 'years' || e.type === 'flows' || (e.type === 'realm' && e.year)) starred(`e${i}`, () => { if (apart?.spec === spec && OFF_MAP.includes(e.type)) apart.list.set(e, (c) => topElement(c, ...sized(e))); else topElement(ctx, ...sized(e)); }); });
  bloom.flush(ctx);
  if (G?.veil !== undefined) dimRest(ctx, W, H, u, veilAt(G, t), (c) => starShape(c, spec, r, v, his, star, starBoxes, u, t, liftH));
  if (G) { targetRings(ctx, v, G, t, u, st); leadingLight(ctx, v, G, t, u, st); for (const s of G.signs ?? []) sign(ctx, v, s, t, u, st, look, placed, r); for (const m of G.mini ?? []) { const c = m.corner ?? r.corners.get(m); if (c !== undefined) miniGlobe(ctx, m, t, r.box, u, st, c); } }
  if (r.asked) r.asked.push(...placed, ...moving);
  if (life?.snow) snowfall(ctx, W, H, t, life.snow, life.seed);
  const tags = placed;
  // names on the map
  const labA = smooth((t - 0.5) / 0.6), last = r.keys[r.keys.length - 1].zoom ?? 3, near = c01((r.moves ? 1.7 : 1) - Math.abs(v.cam.zoom - last) / 1.2) * labA;
  if (near > 0) for (const l of r.labelSet) { const q = v.at(l.at); if (q) { const y = q[1] - liftOf(spec, r, l.at, t, liftH), bx = { x: q[0] - l.text.length * 7 * u, y: y - 18 * u, w: l.text.length * 14 * u, h: 36 * u }; const free = r.moves ? clearOf(bx, [...tags, ...moving], u) : 1; if (free <= 0.01 || tags.some((b) => hit(b, bx)) || moving.some((b) => hit(b, bx))) continue; ctx.save(); if (spec.labels === 'cities') { ctx.globalAlpha = near * free; ctx.beginPath(); ctx.arc(q[0], y, 5 * u, 0, 7); ctx.fillStyle = st.label; ctx.fill(); halo(ctx, l.text, q[0], y - 22 * u, 25 * u, look.body, st, 1, 700); } else halo(ctx, l.text, q[0], y, 25 * u, look.body, st, near * free * 0.92, 700); ctx.restore(); } }
  if (vals && scale && vals.showValues) { const taken: Box[] = []; for (const x of r.valueAreas) { const q = v.at(x.at); if (!q) continue; const bx = { x: q[0] - 42 * u, y: q[1] - 17 * u, w: 84 * u, h: 34 * u }; if (taken.some((b) => hit(b, bx))) continue; taken.push(bx); halo(ctx, num(x.v, { unit: vals.unit, prefix: vals.prefix, short: true, decimals: scale.dec }), q[0], q[1] + (spec.labels && spec.labels !== 'none' ? 28 * u : 0), 26 * u, look.body, st, near, 800); } }

  if (vals && scale) legend(ctx, r, vals, scale, u, look, st, smooth((t - 0.2) / 0.6));
  const tt = spec.after ? t - 0.18 : t, stay = 1 - (pose?.gone ?? 0);
  const head = (ctx: CanvasRenderingContext2D) => { const fr = frameOf(W, H, spec.captions !== false), ti = stars(spec.title!), f = fitText(ctx, ti.text, { w: fr.box.w, h: 120 * u, max: 66 * u, family: look.display, weight: 800, maxLines: 2 }), a = outCubic(tt / 0.6) * stay;
    ctx.globalAlpha = a; const g = ctx.createLinearGradient(0, 0, 0, fr.box.y + 240 * u); g.addColorStop(0, alpha(st.dark || st.title ? '#0b1016' : st.sky2, 0.72)); g.addColorStop(1, alpha(st.dark || st.title ? '#0b1016' : st.sky2, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, fr.box.y + 240 * u);
    const cx = fr.box.x + fr.box.w / 2, ink = st.title ?? (st.dark ? '#ffffff' : st.label); drawLines(ctx, f, cx, fr.box.y, { align: 'center', color: ink, family: look.display, weight: 800, reveal: tt / 0.6, hot: ti.hot, hotColor: st.title ? look.accent : st.hi });
    if (spec.subtitle) { ctx.font = font(32 * u, 600, look.body); ctx.textAlign = 'center'; ctx.fillStyle = alpha(ink, 0.8); ctx.fillText(spec.subtitle, cx, fr.box.y + f.h + 40 * u); } };
  if (spec.title && tt > 0 && stay > 0) { if (apart?.spec === spec) apart.list.set('title', head); else head(ctx); }
  ctx.restore(); return true;
}

/** the outline of what is the star now: the country, or a soft round spot under a pin or a thing, and its name */
function starShape(c: CanvasRenderingContext2D, spec: MapSpec, r: Ready, v: MapView, his: Hi[], star: Map<string, number>, boxes: [Box, number][], u: number, t: number, liftH: number) {
  c.fillStyle = '#000'; c.strokeStyle = '#000'; c.lineJoin = c.lineCap = 'round'; const path = v.path(c), foot = (p: PlaceRef): [number, number] | null => { const l = Array.isArray(p) ? p : (r.places.get(areaKey(p, 'point')) ?? r.places.get(areaKey(p, 'area')))?.lonLat, q = l && v.at(l); return q ? [q[0], q[1] - liftOf(spec, r, l!, t, liftH)] : null; }, spotAt = (q: [number, number] | null, R: number) => { if (!q) return; c.beginPath(); c.ellipse(q[0], q[1] - R * 0.3, R, R, 0, 0, 7); c.fill(); };
  const area = (f: AreaFeature | undefined) => { if (!f) return; c.beginPath(); path(f as never); c.fill(); c.lineWidth = 26 * u; c.stroke(); };
  for (const [id, k] of star) { c.globalAlpha = k; const i = Number(id.slice(1)), kind = id[0];
    if (kind === 'h') { const h = spec.highlights?.[i], x = his.find((q) => q.h === h); if (x) area(x.f); }
    else if (kind === 'p') spotAt(foot(spec.pins![i].at), 130 * u);
    else { const e = spec.elements?.[i]; if (!e) continue; for (const n of e.type === 'zone' ? [] : [e.place, ...(e.places ?? [])]) { const p = n && r.places.get(areaKey(n, 'area')); if (p?.feature) area(p.feature); else if (n) spotAt(foot(n), 150 * u); }
      const a = e.from !== undefined && typeof e.from !== 'number' ? foot(e.from) : null, b = e.to !== undefined && typeof e.to !== 'number' ? foot(e.to) : null; if (a && b) { const bow = e.type === 'arrow' ? (e.bend ?? 0.28) * Math.hypot(b[0] - a[0], b[1] - a[1]) : 0, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo((a[0] + b[0]) / 2 + ((b[1] - a[1]) / L) * bow * 2, (a[1] + b[1]) / 2 - ((b[0] - a[0]) / L) * bow * 2, b[0], b[1]); c.lineWidth = 150 * u; c.stroke(); }
      const ref = e.at ?? e.country; if (ref !== undefined) { const lay = e.type === 'name' ? r.texts.get(e) : undefined; spotAt(foot(ref), (lay ? 210 : 170) * u * (typeof e.size === 'number' ? Math.max(0.7, Math.min(2.5, e.size)) : 1)); } } }
  for (const [b, k] of boxes) { c.globalAlpha = k; rr(c, b.x - 24 * u, b.y - 24 * u, b.w + 48 * u, b.h + 48 * u, 24 * u); c.fill(); }
}
/** small sign after a landing where neither a coast nor a border is in view: flag, place and country */
function sign(ctx: CanvasRenderingContext2D, v: MapView, s: NonNullable<Guided['signs']>[number], t: number, u: number, st: MapStyle, look: Look, placed: Box[], r: Ready) {
  const a = smooth((t - s.t) / 0.25) * (1 - smooth((t - s.until + 0.3) / 0.3)); if (a <= 0) return; const q = v.at(s.at); if (!q) return; const flag = s.a2 ? flagImage(s.a2) : null, m = tagBox(ctx, s.text, undefined, flag, look, u, 0.94), b = spot(v, r, placed, q[0], q[1], m.w, m.h, 60 * u, ''); if (!b) return;
  placed.push(b); ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - a) * 14 * u); drawTag(ctx, b, s.text, undefined, flag, look, st, u, st.hi, 0.94, m); ctx.restore();
}

const hashOf = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

function valueScale(v: MapValues) {
  const xs = Object.values(v.data), lo = v.min ?? Math.min(...xs), hi = v.max ?? Math.max(...xs), ramp = RAMPS[v.ramp ?? 'orange'] ?? RAMPS.orange;
  const dec = Math.max(0, ...xs.map((x) => (Math.abs(x) >= 1000 ? 0 : (String(x).split('.')[1] ?? '').slice(0, 1).length)));
  return { lo, hi, ramp, dec, color: (x: number) => { const q = c01(hi === lo ? 1 : (x - lo) / (hi - lo)) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(q)); return mix(ramp[i], ramp[i + 1], q - i); } };
}
function legend(ctx: CanvasRenderingContext2D, r: Ready, v: MapValues, s: ReturnType<typeof valueScale>, u: number, look: Look, st: MapStyle, a: number) {
  const w = Math.min(r.box.w * 0.8, 560 * u), h = 20 * u, x = r.box.x + (r.box.w - w) / 2, y = r.legendY - 70 * u, f = (n: number) => num(n, { unit: v.unit, prefix: v.prefix, short: true, decimals: s.dec });
  ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = st.dark ? 'rgba(5,10,18,0.66)' : 'rgba(255,255,255,0.86)'; rr(ctx, x - 28 * u, y - 62 * u, w + 56 * u, 130 * u, 20 * u); ctx.fill();
  const ink = st.dark ? '#fff' : '#1a2633'; ctx.fillStyle = ink; ctx.textAlign = 'center'; if (v.title) { ctx.font = font(26 * u, 700, look.body); ctx.fillText(v.title, x + w / 2, y - 22 * u); }
  const g = ctx.createLinearGradient(x, 0, x + w, 0); s.ramp.forEach((c, i) => g.addColorStop(i / (s.ramp.length - 1), c)); ctx.fillStyle = g; rr(ctx, x, y, w, h, h / 2); ctx.fill();
  ctx.font = font(24 * u, 700, look.body); ctx.fillStyle = ink; ctx.textAlign = 'left'; ctx.fillText(f(s.lo), x, y + 48 * u); ctx.textAlign = 'right'; ctx.fillText(f(s.hi), x + w, y + 48 * u); ctx.restore();
}

function halo(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, family: string, st: Pick<MapStyle, 'label' | 'halo'>, a: number, weight = 700) {
  ctx.save(); ctx.globalAlpha *= a; ctx.font = font(size, weight, family); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.26; ctx.strokeStyle = st.halo; ctx.strokeText(text, x, y); ctx.fillStyle = st.label; ctx.fillText(text, x, y); ctx.restore();
}

const partCache = new WeakMap<object, Map<number, AreaFeature>>();
/** the parts of a country that are at least `deg` degrees big */
function bigParts(f: AreaFeature, deg: number): AreaFeature {
  const g = f.geometry as any; if (g.type !== 'MultiPolygon') return f; const k = Math.round(Math.log2(deg) * 2); let m = partCache.get(f); if (!m) partCache.set(f, (m = new Map())); let o = m.get(k);
  if (!o) { const d = 2 ** (k / 2), c = g.coordinates.filter((p: any) => { const b = bbox({ geometry: { coordinates: p } }); return Math.max(b[2] - b[0], b[3] - b[1]) > d; }); o = c.length ? { ...f, geometry: { type: 'MultiPolygon', coordinates: c } as any } : f; m.set(k, o!); }
  return o!;
}
/** the biggest piece of land of a place */
function mainPart(f: AreaFeature): AreaFeature { const g = f.geometry as any; if (g.type !== 'MultiPolygon') return f; let best = g.coordinates[0], a = -1; for (const p of g.coordinates) { const b = bbox({ geometry: { coordinates: p } }), s = (b[2] - b[0]) * (b[3] - b[1]); if (s > a) { a = s; best = p; } } return { ...f, geometry: { type: 'Polygon', coordinates: best } as any }; }
/** land (1) and water (0) on the half-degree grid of the ship routes */
const masks = new Map<boolean, Uint8Array>();
/** the same land without a canvas (the checks before the render run in Node): every row is filled between the edges it crosses */
function landRows(): Uint8Array {
  const land = new Uint8Array(GRID_W * GRID_H), pr = geoEquirectangular().scale(GRID_W / (2 * Math.PI)).translate([GRID_W / 2, GRID_H / 2]).precision(0.1);
  for (const f of countriesAt('mid')) { const rows: number[][] = []; let x0 = 0, y0 = 0, sx = 0, sy = 0; const edge = (x: number, y: number) => { const [ax, ay, bx, by] = y0 < y ? [x0, y0, x, y] : [x, y, x0, y0]; for (let r = Math.max(0, Math.ceil(ay - 0.5)); r + 0.5 < by && r < GRID_H; r++) (rows[r] ??= []).push(ax + ((bx - ax) * (r + 0.5 - ay)) / (by - ay)); x0 = x; y0 = y; };
    geoPath(pr, { beginPath() {}, arc() {}, moveTo(x: number, y: number) { x0 = sx = x; y0 = sy = y; }, lineTo: edge, closePath() { edge(sx, sy); } } as never)(f as never);
    rows.forEach((l, r) => { l.sort((a, b) => a - b); for (let i = 1; i < l.length; i += 2) for (let x = Math.max(0, Math.ceil(l[i - 1] - 0.5)); x + 0.5 < l[i] && x < GRID_W; x++) land[r * GRID_W + x] = 1; }); }
  return land;
}
function seaMask(canals: boolean): Uint8Array {
  let g = masks.get(canals); if (g) return g; if (typeof document === 'undefined') { masks.set(canals, (g = seaGrid(landRows(), canals))); return g; } const c = document.createElement('canvas'); c.width = GRID_W; c.height = GRID_H; const x = c.getContext('2d')!, p = geoPath(geoEquirectangular().scale(GRID_W / (2 * Math.PI)).translate([GRID_W / 2, GRID_H / 2]).precision(0.1), x);
  x.beginPath(); for (const f of countriesAt('mid')) p(f as never); x.fill(); const d = x.getImageData(0, 0, GRID_W, GRID_H).data, land = new Uint8Array(GRID_W * GRID_H); for (let i = 0; i < land.length; i++) land[i] = d[i * 4 + 3] > 110 ? 1 : 0; masks.set(canals, (g = seaGrid(land, canals))); return g;
}
/** for the look check: how close the camera is and, over satellite pictures, dots of open sea well away from every coast */
function noteGround(v: MapView, photo: boolean, zoom: number): void {
  const sea: [number, number][] = []; probe.ground = { zoom, sea }; if (!photo || typeof document === 'undefined') return;
  const k = 90 / v.W, c = document.createElement('canvas'); c.width = 90; c.height = Math.round(v.H * k); const x = c.getContext('2d', { willReadFrequently: true })!, p = mapView(v.kind, v.cam, v.W, v.H, { x: v.ox, y: v.oy, w: 0, h: 0 }).path(x); x.scale(k, k);   // without the heights: high land would leave the top of the picture open
  x.lineWidth = v.W * 0.05; x.lineJoin = 'round';
  for (const f of visible(countriesAt('hd'), seenBox(v))) { x.beginPath(); p(f as never); x.fill(); x.stroke(); }   /* one by one: in one path two countries that both fill the picture can cancel out */
  const d = x.getImageData(0, 0, c.width, c.height).data; for (let j = 1; j < c.height; j += 3) for (let i = 1; i < c.width; i += 3) if (!d[(j * c.width + i) * 4 + 3]) sea.push([+((i + 0.5) / c.width).toFixed(3), +((j + 0.5) / c.height).toFixed(3)]);
}
const plains = new WeakMap<object, MapElement>();
const plainSize = (e: MapElement): MapElement => { let o = plains.get(e); if (!o) plains.set(e, (o = { ...e, size: undefined })); return o; };
type Hi = { h: MapHighlight; p: Place; a: number; f?: AreaFeature; color: string; look: string; /** how much of its colour is there */ fill: number; /** the part of the picture it has reached */ region?: ((c: CanvasRenderingContext2D) => void) | null; /** its outline while it turns out of another shape */ morph?: LL[] };
const isPattern = (look: string) => (PATTERNS as string[]).includes(look);
/** how long a highlight takes to come in */
const enterDur = (h: MapHighlight) => h.dur ?? (h.morphFrom ? 1.2 : ENTER_DUR[h.enter ?? ''] ?? 0.6);
/** when the name of a country may come: after its colour, not before the border is closed or the shape has turned */
const namedFrom = (h: MapHighlight) => (h.t ?? 0) + (h.look === 'lift' ? 0.35 : h.enter === 'trace2' ? enterDur(h) * 0.72 + 0.25 : h.morphFrom ? enterDur(h) : 0.35);
/** trace2: the colour waits for the border; grow and wipe: only a part is there; morph: the outline on its way */
function comeIn(x: Hi, r: Ready, v: MapView, t: number) {
  const t0 = t - (x.h.t ?? 0), d = enterDur(x.h), out = x.h.until !== undefined ? 1 - smooth((t - x.h.until) / 0.5) : 1; if (x.look === 'lift') return;
  if (x.h.morphFrom && x.h.morphFrom !== 'previous') { const from = r.places.get(areaKey(x.h.morphFrom, 'area'))?.feature, to = x.p.feature; if (from && to && t0 < d) { x.morph = morphRing(from, to, t0 / d); x.fill = x.a = out * smooth(t0 / 0.15); } else x.fill = x.a = out; return; }
  if (x.h.enter === 'trace2') { x.a = out * smooth(t0 / 0.2); x.fill = out * fillAfterTrace(t0, d); return; }
  if (x.look === 'flag' || t0 >= d || (x.h.enter !== 'grow' && x.h.enter !== 'wipe')) return;
  const b = v.path(null).bounds(mainPart(x.f!) as never); if (!Number.isFinite(b[0][0])) return; x.a = x.fill = out * smooth(t0 / 0.12); const capital = x.p.a2 && x.p.kind === 'country' ? bigCities(x.p.a2, 1)[0]?.lonLat : undefined;
  x.region = reached(x.h.enter, t0 / d, { x: b[0][0], y: b[0][1], w: b[1][0] - b[0][0], h: b[1][1] - b[0][1] }, v.at(capital ?? x.p.lonLat));
}
/** drawn after all borders of this frame */
const afterAll = new WeakMap<Ready, (() => void)[]>();
const later = (r: Ready, f: () => void) => { const l = afterAll.get(r); if (l) l.push(f); else afterAll.set(r, [f]); };
function highlight(ctx: CanvasRenderingContext2D, v: MapView, x: Hi, ground: HTMLCanvasElement, u: number, liftH: number, t: number, band: Box | null, bloom: Bloom, sceneGlow: number | undefined, r: Ready) {
  const path = v.path(ctx), f = (x.look === 'lift' ? bigParts(x.f!, (26 * u) / v.ppd) : x.f) as never, t0 = t - (x.h.t ?? 0);
  const outline = (w: number, c: string) => { ctx.beginPath(); path(f); ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(); };
  const trace = x.h.enter === 'trace2' && x.look !== 'lift', dur = enterDur(x.h), glow = x.h.glow ?? sceneGlow, out = x.h.until !== undefined ? 1 - smooth((t - x.h.until) / 0.5) : 1;
  ctx.save(); ctx.globalAlpha = x.a;
  if (x.h.sweep) { const s0 = typeof x.h.sweep === 'number' ? t - x.h.sweep : t0 - dur - 0.35, k = s0 / SWEEP; if (k > 0 && k < 1) { const b = path.bounds(mainPart(x.f!) as never), lift = x.look === 'lift' ? liftH : 0; if (Number.isFinite(b[0][0])) later(r, () => { ctx.save(); ctx.translate(0, -lift); ctx.beginPath(); path(f); ctx.clip(); sweepBand(ctx, { x: b[0][0], y: b[0][1], w: b[1][0] - b[0][0], h: b[1][1] - b[0][1] }, k); ctx.restore(); }); } }
  if (trace && t0 < dur + 0.6 && x.f) { ctx.save(); const left = 1 - smooth((t0 - dur) / 0.6); ctx.globalAlpha = x.a * (x.look === 'flag' ? left : 1); traceBorder(ctx, v, x.f, t0, { dur, color: x.look === 'flag' ? '#ffffff' : x.color, u, glow: (glow ?? 0.6) * out * left, bloom }); ctx.restore(); if (x.look !== 'flag') ctx.globalAlpha = x.a * smooth((t0 - dur) / 0.6); if (t0 < dur && x.look !== 'flag') { ctx.restore(); return; } }
  if (x.look === 'flag') {   // the box of the country without islands far away, so the flag is not blown up by them
    const pts = framePoints(x.p).map((l) => v.at(l)).filter((q): q is [number, number] => !!q); if (!pts.length) { ctx.restore(); return; } const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    const mb = path.bounds(mainPart(x.f!) as never), aim = { x: mb[0][0], y: mb[0][1], w: mb[1][0] - mb[0][0], h: mb[1][1] - mb[0][1] };
    const main = Number.isFinite(aim.w) ? aim : box, clear = bandFade(main, band); if (clear < 1) { ctx.globalAlpha = x.a * 0.8; outline(3 * u, 'rgba(255,255,255,0.75)'); ctx.globalAlpha = x.a; }   // behind the captions only its outline is left
    if (clear > 0) fillWithFlag(ctx, () => path(f), flagImage(x.p.a2), { a2: x.p.a2, box, aim: main, k: (trace ? t0 - dur * 0.72 : t0) / (x.h.dur && !trace ? x.h.dur : 0.75), enter: x.h.enter === 'wipe' ? 'wipe' : 'pop', alpha: (x.h.until !== undefined ? 1 - smooth((t - x.h.until) / 0.5) : 1) * clear, u, ground, raise: Math.min(13, Math.max(5, (Math.min(box.w, box.h) / u) * 0.05)) });
    if (probe.flags) probe.flags.push({ name: x.p.name, kind: 'fill', ...main, a: x.a * clear }); ctx.restore(); return; }
  if (x.look === 'lift') {
    const h = liftH * outBack(t0 / 0.7), n = Math.max(1, Math.ceil(h / (1.5 * u))), side = mix(x.color, '#000000', 0.62);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 44 * u; ctx.shadowOffsetY = 26 * u; ctx.beginPath(); path(f); ctx.fillStyle = side; ctx.fill(); ctx.restore();
    for (let i = 0; i <= n; i++) { ctx.save(); ctx.translate(0, (-h * i) / n); ctx.beginPath(); path(f); ctx.fillStyle = mix(side, x.color, (i / n) * 0.35); ctx.fill(); ctx.restore(); }
    ctx.translate(0, -h); ctx.save(); ctx.beginPath(); path(f); ctx.clip(); ctx.drawImage(ground, 0, 0); ctx.restore(); outline(3 * u, mix(x.color, '#ffffff', 0.65)); ctx.restore(); return;
  }
  if (x.region) { x.region(ctx); ctx.clip(); }
  const line = x.morph ? (w: number, c: string) => { ringPath(ctx, v, x.morph!); ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(); } : outline;
  if (x.look !== 'fill' && (glow !== undefined || trace || x.morph)) {   // three blurs, laid over the picture as light
    const g = (glow ?? 0.6) * (0.94 + 0.06 * Math.sin((t0 / 2.4) * Math.PI * 2)) * ctx.globalAlpha; if (g > 0) { const b = bloom.on(g); b.save(); if (x.region) { x.region(b); b.clip(); } if (x.morph) ringPath(b, v, x.morph); else { b.beginPath(); v.path(b)(f); } b.lineJoin = 'round'; b.lineWidth = 9 * u; b.strokeStyle = x.color; b.stroke(); b.restore(); }
    line(5 * u, x.color); line(2.1 * u, mix(x.color, '#ffffff', 0.75)); ctx.restore(); return;
  }
  // glow: light runs round the border once, then breathes
  const breathe = 0.82 + 0.18 * Math.sin(t0 * 2.6);
  if (x.look !== 'fill') { ctx.shadowColor = x.color; ctx.shadowBlur = 38 * u * breathe; outline(6 * u, alpha(x.color, 0.85)); ctx.shadowBlur = 16 * u; outline(4 * u, x.color); ctx.shadowBlur = 0; }
  outline(x.look === 'fill' ? 2.6 * u : 2.2 * u, mix(x.color, '#ffffff', 0.72)); ctx.restore();
}

function tagBox(ctx: CanvasRenderingContext2D, text: string, sub: string | undefined, flag: HTMLImageElement | null, look: Look, u: number, k = 1) {
  const s = 34 * u * k, s2 = 25 * u * k; ctx.font = font(s, 800, look.display); let w = ctx.measureText(text).width; if (sub) { ctx.font = font(s2, 600, look.body); w = Math.max(w, ctx.measureText(sub).width); }
  const fw = flag ? 50 * u * k : 0; return { s, s2, fw, w: w + 44 * u * k + (flag ? fw + 16 * u * k : 0), h: (sub ? 92 : 60) * u * k };
}
function drawTag(ctx: CanvasRenderingContext2D, b: Box, text: string, sub: string | undefined, flag: HTMLImageElement | null, look: Look, st: MapStyle, u: number, color: string, k: number, m: { s: number; s2: number; fw: number }) {
  maskPlate(ctx, (x) => rr(x, b.x, b.y, b.w, b.h, 14 * u * k)); ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 18 * u; ctx.shadowOffsetY = 6 * u; rr(ctx, b.x, b.y, b.w, b.h, 14 * u * k); ctx.fillStyle = st.dark ? 'rgba(10,16,26,0.88)' : 'rgba(255,255,255,0.95)'; ctx.fill(); ctx.restore();
  rr(ctx, b.x, b.y + b.h * 0.2, 6 * u * k, b.h * 0.6, 3 * u); ctx.fillStyle = color; ctx.fill();
  let x = b.x + 24 * u * k; if (flag) { const fh = m.fw * 0.75; ctx.save(); rr(ctx, x, b.y + (b.h - fh) / 2, m.fw, fh, 5 * u); ctx.clip(); ctx.drawImage(flag, x, b.y + (b.h - fh) / 2, m.fw, fh); ctx.restore(); x += m.fw + 16 * u * k; }
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = font(m.s, 800, look.display); ctx.fillStyle = st.dark ? '#fff' : '#17212c'; ctx.fillText(text, x, b.y + (sub ? b.h * 0.36 : b.h * 0.53));
  if (sub) { ctx.font = font(m.s2, 600, look.body); ctx.fillStyle = st.dark ? 'rgba(255,255,255,0.78)' : 'rgba(23,33,44,0.75)'; ctx.fillText(sub, x, b.y + b.h * 0.72); }
}
/** names come with the spoken word and go again after a moment */
function labelAlpha(spec: MapSpec, t: number, from: number, said?: number): number { const s = Math.max(from, (said ?? from) - 0.05), hold = spec.labelHold ?? 2; return t < s ? 0 : c01((t - s) / 0.35) * (hold > 0 ? 1 - smooth((t - s - hold) / 0.35) : 1); }
/** 1 = far from everything that moves, 0 = touched by it */
function clearOf(b: Box, moving: Box[], u: number): number { let a = 1; for (const m of moving) { const dx = Math.max(m.x - b.x - b.w, b.x - m.x - m.w, 0), dy = Math.max(m.y - b.y - b.h, b.y - m.y - m.h, 0); a = Math.min(a, smooth(Math.hypot(dx, dy) / (26 * u))); } return a; }
/** first free spot near (x, y) that stays in the picture; null = no room, better no name than one over something else */
function spot(v: MapView, r: Ready, placed: Box[], x: number, y: number, w: number, h: number, gap: number, key = ''): Box | null {
  const lim = { x0: v.W * 0.03, x1: v.W * 0.97, y0: r.box.y * 0.7, y1: Math.min(r.box.y + r.box.h, frameOf(v.W, v.H, true).box.y + frameOf(v.W, v.H, true).box.h - 42 * Math.min(v.W, v.H) / 1080) }, mk = (cx: number, cy: number): Box => ({ x: Math.max(lim.x0, Math.min(lim.x1 - w, cx - w / 2)), y: Math.max(lim.y0, Math.min(lim.y1 - h, cy - h / 2)), w, h });
  const tries: [number, number][] = [[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1], [0, -2], [0, 2], [1, -2], [-1, -2], [1, 2], [-1, 2], [1.6, 0], [-1.6, 0], [0, -3], [0, 3], [0, -4], [0, 4]];
  const own = r.tags?.get(key)?.way; if (own !== undefined) return mk(x + tries[own][0] * (w / 2 + gap), y + tries[own][1] * (h / 2 + gap));
  for (const [n, [i, j]] of tries.entries()) { const b = mk(x + i * (w / 2 + gap), y + j * (h / 2 + gap)); if (!placed.some((p) => hit(p, b))) { if (r.record && key) r.tags!.set(key, { way: n }); return b; } }
  return null;
}
function nameTag(ctx: CanvasRenderingContext2D, v: MapView, spec: MapSpec, x: Hi, t: number, u: number, look: Look, st: MapStyle, r: Ready, placed: Box[], liftH: number, moving: Box[]) {
  let q = v.at(x.p.lonLat); const seen = (p: [number, number] | null): p is [number, number] => !!p && p[0] > 0 && p[0] < v.W && p[1] > 0 && p[1] < v.H;
  if (!q || !seen(q)) {   // the middle of a giant (Russia) lies outside the picture: its name goes into the part that is seen
    const b = v.path(null).bounds(x.f as never), X0 = Math.max(0, b[0][0]), X1 = Math.min(v.W, b[1][0]), Y0 = Math.max(0, b[0][1]), Y1 = Math.min(v.H, b[1][1]); if (!(X1 - X0 > v.W * 0.16 && Y1 - Y0 > v.H * 0.06)) return;
    const pts = framePoints(x.p).map((l) => v.at(l)).filter(seen); if (pts.length < 6) return; q = [(X0 + X1) / 2, (Y0 + Y1) / 2];
  }
  const from = namedFrom(x.h), p = c01((t - Math.max(from, (x.h.said ?? from) - 0.05)) / 0.45); let a = Math.min(labelAlpha(spec, t, from, x.h.said), x.a); if (a <= 0) return;
  const text = typeof x.h.label === 'string' ? x.h.label : x.p.name, b0 = v.path(null).bounds(x.f as never), aw = Math.min(v.W, b0[1][0]) - Math.max(0, b0[0][0]), y = q[1] - (x.look === 'lift' ? liftH : 0);
  // big areas carry their name inside, small ones get a tag beside them
  const pins = r.pinAt.map((l) => v.at(l)).filter((q2): q2 is [number, number] => !!q2).map((q2) => ({ x: q2[0] - 40 * u, y: q2[1] - 95 * u, w: 80 * u, h: 110 * u }));
  const key = `h${(spec.highlights ?? []).indexOf(x.h)}`, kept = r.tags?.get(key), f = kept?.f ?? fitText(ctx, text.toUpperCase(), { w: Math.min(aw * 0.62, v.W * 0.7), h: 160 * u, max: 62 * u, min: 10 * u, family: look.display, maxLines: 2 });
  if (kept ? kept.f : f.size > 33 * u && x.look !== 'flag') {
    const nh = f.h + (x.h.value ? f.size : 0), ways = [[0, 0], [0, 1.1], [0, -1.1], [-0.6, 0], [0.6, 0], [0, 2], [0, -2], [-0.7, 1.2], [0.7, 1.2]].map(([i, j]) => [q![0] + i * f.w, y + j * nh]), way = kept ? kept.at : ways.findIndex(([X, Y]) => X - f.w / 2 > 0 && X + f.w / 2 < v.W && ![...pins, ...placed].some((b) => hit(b, { x: X - f.w / 2, y: Y - f.h / 2, w: f.w, h: nh }))), at = ways[way]; if (!at) return; if (r.record && !kept) r.tags!.set(key, { f, at: way });
    a *= clearOf({ x: at[0] - f.w / 2, y: at[1] - f.h / 2, w: f.w, h: nh }, moving, u);
    const k = lerp(0.85, 1, outBack(p)); ctx.save(); ctx.globalAlpha = a; ctx.translate(at[0], at[1]); ctx.scale(k, k); ctx.font = font(f.size, 800, look.display); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 16 * u;
    f.lines.forEach((l: string, i: number) => { const yy = (i - (f.lines.length - 1) / 2) * f.lh; ctx.lineWidth = f.size * 0.2; ctx.strokeStyle = 'rgba(8,12,20,0.82)'; ctx.strokeText(l, 0, yy); ctx.shadowBlur = 0; ctx.fillStyle = '#fff'; ctx.fillText(l, 0, yy); });
    let hh = f.h; if (x.h.value) { ctx.font = font(f.size * 0.72, 800, look.display); const yy = f.h / 2 + f.size * 0.42; ctx.lineWidth = f.size * 0.16; ctx.strokeText(x.h.value, 0, yy); ctx.fillStyle = st.title ? look.accent : mix(x.color, '#ffffff', 0.25); ctx.fillText(x.h.value, 0, yy); hh += f.size; }
    ctx.restore(); placed.push({ x: at[0] - f.w / 2, y: at[1] - f.h / 2, w: f.w, h: hh }); return;
  }
  const flag = x.p.kind === 'country' ? flagImage(x.p.a2) : null, m = tagBox(ctx, text, x.h.value, flag, look, u), gap = Math.min(230 * u, (b0[1][1] - b0[0][1]) / 2 + 14 * u), b = spot(v, r, placed, q[0], y, m.w, m.h, gap, key); if (!b) return; placed.push(b); a *= clearOf(b, moving, u);
  ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - outCubic(p)) * 20 * u); drawTag(ctx, b, text, x.h.value, flag, look, st, u, x.color, 1, m); ctx.restore();
}

function pin(ctx: CanvasRenderingContext2D, v: MapView, r: Ready, spec: MapSpec, p: MapPin, t: number, u: number, st: MapStyle, look: Look, placed: Box[], liftH: number, moving: Box[]) {
  const t0 = t - (p.t ?? 0.4); if (t0 <= 0) return; const pl = typeof p.at === 'string' ? r.places.get(areaKey(p.at, 'point'))! : null, ll = pl?.lonLat ?? (p.at as LL), q = v.at(ll); if (!q) return;
  const out = p.until !== undefined ? 1 - smooth((t - p.until) / 0.4) : 1; if (out <= 0) return;
  const x = q[0], y = q[1] - liftOf(spec, r, ll, t, liftH), ch = p.change?.t === undefined ? null : p.change, turn = ch ? smooth((t - ch.t!) / 0.3) : 0, c = mix(p.color ?? st.hi, ch?.color ?? p.color ?? st.hi, turn), style = p.style ?? 'pin', drop = outBack(t0 / 0.55, 1.2); let top = 0;
  ctx.save(); ctx.globalAlpha = out;
  const ph = (t0 % 1.8) / 1.8; ctx.save(); ctx.translate(x, y); ctx.scale(1, style === 'pin' || style === 'flag' ? 0.5 : 1); ctx.beginPath(); ctx.arc(0, 0, (12 + 52 * outCubic(ph)) * u, 0, 7); ctx.strokeStyle = alpha(c, (1 - ph) * 0.85); ctx.lineWidth = 4 * u; ctx.stroke(); ctx.restore();
  if (style === 'dot' || style === 'pulse') { ctx.shadowColor = c; ctx.shadowBlur = 18 * u; ctx.beginPath(); ctx.arc(x, y, 12 * u * Math.max(0, drop), 0, 7); ctx.fillStyle = c; ctx.fill(); ctx.shadowBlur = 0; ctx.lineWidth = 4 * u; ctx.strokeStyle = '#fff'; ctx.stroke(); top = 24 * u; }
  else {
    const R = 30 * u, hh = 78 * u, dy = (1 - c01(t0 / 0.32)) ** 2 * -240 * u, sq = t0 > 0.32 ? 1 + 0.16 * Math.exp(-(t0 - 0.32) * 9) * Math.cos((t0 - 0.32) * 26) : 1;
    ctx.beginPath(); ctx.ellipse(x, y, 16 * u, 6 * u, 0, 0, 7); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
    const hop = ch && t > ch.t! ? Math.exp(-(t - ch.t!) * 7) * Math.sin(Math.min(Math.PI * 3, (t - ch.t!) * 16)) * 0.3 : 0; ctx.translate(x, y + dy); ctx.scale((2 - sq) * (1 + hop), sq * (1 + hop)); ctx.globalAlpha = out * c01(t0 / 0.12); ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 12 * u;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-8 * u, -22 * u, -R, -30 * u, -R, -hh + R); ctx.arc(0, -hh + R, R, Math.PI, 0); ctx.bezierCurveTo(R, -30 * u, 8 * u, -22 * u, 0, 0);
    const g = ctx.createLinearGradient(-R, 0, R, 0); g.addColorStop(0, mix(c, '#ffffff', 0.22)); g.addColorStop(1, mix(c, '#000000', 0.2)); ctx.fillStyle = g; ctx.fill(); ctx.shadowBlur = 0; ctx.lineWidth = 2.5 * u; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.stroke();
    const im = p.image ? imageOf(p.image) : style === 'flag' ? flagImage(pl?.a2) : null; ctx.beginPath(); ctx.arc(0, -hh + R, R * (im ? 0.74 : 0.42), 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
    if (im) { ctx.save(); ctx.clip(); const s = Math.max((R * 1.5) / im.naturalWidth, (R * 1.5) / im.naturalHeight); ctx.drawImage(im, (-im.naturalWidth * s) / 2, -hh + R - (im.naturalHeight * s) / 2, im.naturalWidth * s, im.naturalHeight * s); ctx.restore(); }
    top = hh;
  }
  ctx.restore();
  const now = turn > 0.5, label = now && ch!.label !== undefined ? ch!.label : p.label === false ? '' : typeof p.label === 'string' ? p.label : pl?.name ?? '', sub = now && ch!.sub !== undefined ? ch!.sub : p.sub; if (!label) return;
  let a = labelAlpha(spec, t, (p.t ?? 0.4) + 0.35, ch && t > ch.t! - 0.3 ? ch.t : p.said) * out; if (a <= 0 || x < 0 || x > v.W || y < 0 || y > r.box.y + r.box.h + 60 * u) return; const m = tagBox(ctx, label, sub, null, look, u, 0.94);
  placed.push({ x: x - 20 * u, y: y - top, w: 40 * u, h: top }); const b = spot(v, r, placed, x, y - top / 2, m.w, m.h, top / 2 + 10 * u, `p${(spec.pins ?? []).indexOf(p)}`); if (!b) return; placed.push(b); a *= clearOf(b, moving, u);
  ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - outCubic(a)) * 14 * u); if (turn > 0 && turn < 1 && (ch!.label !== undefined || ch!.sub !== undefined)) { const k = Math.max(0.02, Math.abs(1 - 2 * turn)), my = b.y + b.h / 2; ctx.translate(0, my); ctx.scale(1, k); ctx.translate(0, -my); } drawTag(ctx, b, label, sub, null, look, st, u, c, 0.94, m); ctx.restore();
}

/** a way with its real bends: many coordinates between the two ends. They are no stops, so they get no dots */
const isRoad = (spec: MapSpec, rt: MapRoute) => !!spec.living && rt.points.length > 8 && rt.points.slice(1, -1).every((p) => Array.isArray(p));
function route(ctx: CanvasRenderingContext2D, v: MapView, r: Ready, spec: MapSpec, rt: MapRoute, t: number, u: number, st: MapStyle, look: Look, placed: Box[], onTop: (() => void)[]) {
  const t0 = rt.t ?? 0.6, dur = rt.dur ?? 2.6, k = smooth((t - t0) / dur), out = rt.until !== undefined ? 1 - smooth((t - rt.until) / 0.4) : 1; if (t < t0 - 0.3 || out <= 0) return;
  const pts = rt.points.map((p) => (Array.isArray(p) ? p : r.places.get(areaKey(p, 'point'))!.lonLat)), c = rt.color ?? st.hi, vehicle = rt.vehicle ?? 'plane', lox = rt.bearing !== undefined, road = isRoad(spec, rt), N = lox ? r.sea[(spec.routes ?? []).indexOf(rt)][0]!.length - 1 : road ? 4 : 72;
  const arc = (rt.line ?? (vehicle === 'plane' ? 'arc' : 'straight')) === 'arc';
  type S = { g: [number, number] | null; p: [number, number] | null }; const S: S[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const leg = r.sea[(spec.routes ?? []).indexOf(rt)]?.[i], it = leg ? (e: number) => leg[Math.round(e * N)] : geoInterpolate(pts[i], pts[i + 1]), A = v.at(pts[i]), B = v.at(pts[i + 1]), span = A && B ? Math.hypot(A[0] - B[0], A[1] - B[1]) : v.R * 0.6, hgt = arc ? Math.min(span * 0.24, v.H * 0.2) : 0;
    for (let j = i ? 1 : 0; j <= N; j++) { const e = j / N, g = lox && v.kind === 'flat' && Math.abs((it(e) as LL)[1]) > 85.05 ? null : v.at(it(e) as LL), up = Math.sin(Math.PI * e) * hgt; S.push({ g, p: g ? (v.kind === 'globe' ? [g[0] + ((g[0] - v.ox) / v.R) * up * 1.2, g[1] + ((g[1] - v.oy) / v.R) * up * 1.2 - up * 0.35] : [g[0], g[1] - up]) : null }); }
  }
  const line = (key: 'g' | 'p', to: number) => { ctx.beginPath(); let on = false; const n = to * (S.length - 1); for (let i = 0; i <= Math.ceil(n); i++) { const a = S[Math.min(i, S.length - 1)][key]; let q = a; if (i > n && a && S[i - 1][key]) { const b = S[i - 1][key]!, f = n - (i - 1); q = [lerp(b[0], a[0], f), lerp(b[1], a[1], f)]; } if (!q) { on = false; continue; } if (on) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); on = true; } };
  ctx.save(); ctx.globalAlpha = c01((t - t0 + 0.3) / 0.3) * out;
  if (lox && rt.angle !== false) angles(ctx, v, r.sea[(spec.routes ?? []).indexOf(rt)][0]!, rt.bearing!, k, u, c, look);
  line('p', 1); ctx.setLineDash([4 * u, 14 * u]); ctx.lineWidth = 4 * u; ctx.strokeStyle = st.dark ? 'rgba(255,255,255,0.42)' : 'rgba(20,30,45,0.4)'; ctx.stroke(); ctx.setLineDash([]);
  if (k > 0) {
    if (arc) { line('g', k); ctx.lineWidth = 6 * u; ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.stroke(); }
    if (rt.line === 'dashed') ctx.setLineDash([26 * u, 18 * u]);
    line('p', k); ctx.shadowColor = c; ctx.shadowBlur = 24 * u; ctx.lineWidth = 9 * u; ctx.strokeStyle = c; ctx.stroke(); ctx.shadowBlur = 0; ctx.lineWidth = 3 * u; ctx.strokeStyle = mix(c, '#ffffff', 0.7); ctx.stroke(); ctx.setLineDash([]);
  }
  if (rt.stops !== false) pts.forEach((p, i) => { if (road && i && i < pts.length - 1) return; const q = v.at(p), on = k >= i / (pts.length - 1) - 1e-3; if (!q) return; ctx.beginPath(); ctx.arc(q[0], q[1], (on ? 13 : 9) * u, 0, 7); ctx.fillStyle = on ? c : '#fff'; ctx.fill(); ctx.lineWidth = 4 * u; ctx.strokeStyle = '#fff'; ctx.stroke(); });
  const n = k * (S.length - 1), i = Math.min(S.length - 2, Math.floor(n)), a = S[i].p, b = S[i + 1].p;
  if (a && b && vehicle !== 'none') {
    const mix2 = (key: 'g' | 'p', m: number): [number, number] | null => { const j = Math.max(0, Math.min(S.length - 2, Math.floor(m))), A = S[j][key], B = S[j + 1][key], f = c01(m - j); return A && B ? [lerp(A[0], B[0], f), lerp(A[1], B[1], f)] : null; };
    const [x, y] = mix2('p', n)!, i0 = mix2('p', n - 2) ?? a, i1 = mix2('p', n + 3) ?? b, rider = r.riders[(spec.routes ?? []).indexOf(rt)];
    if (probe.models) { // only for the look check
      const L = pts.length - 1, m = Math.min(L - 1e-6, (n / (S.length - 1)) * L), i2 = Math.floor(m), leg = r.sea[(spec.routes ?? []).indexOf(rt)]?.[i2], ll = leg ? leg[Math.round((m - i2) * N)] : (geoInterpolate(pts[i2], pts[i2 + 1])(m - i2) as LL);
      const s = rider ? 130 * u * (rt.size ?? 1) : 80 * u; probe.models.push({ name: vehicle, x: x - s / 2, y: y - s / 2, w: s, h: s, a: ctx.globalAlpha, needs: needsOf(vehicle), on: groundAt(seaMask(true), GRID_W, GRID_H, ll) });
    }
    if (!rider) { vehicleIcon(ctx, vehicle, x, y, Math.atan2(i1[1] - i0[1], i1[0] - i0[0]), u, c); placed.push({ x: x - 44 * u, y: y - 44 * u, w: 88 * u, h: 88 * u }); }
    else {
      const air = ['plane', 'fighter', 'helicopter', 'rocket'].includes(vehicle), tall = ['walk', 'soldier', 'camel'].includes(vehicle), deg = (v.kind === 'flat' ? Math.asin(v.sinP) : 0.5) * 57.3, tilt = Math.max(air ? 32 : tall ? 58 : 44, Math.min(74, deg)), ct = Math.max(0.35, v.kind === 'flat' ? v.cosP : 0.9);
      // grows out of its start, stands still a little smaller at the end
      const size = ({ ship: 215, train: 230, truck: 170, plane: 200, car: 130, walk: 150, soldier: 150, camel: 150, helicopter: 250, person: 230 } as Record<string, number>)[vehicle === 'walk' && rt.model ? 'person' : vehicle] ?? 180, px = size * u * (rt.size ?? 1) * lerp(0.55, 1, outCubic((t - t0 + 0.3) / 0.5));
      const dirAt = (m: number): number | null => { const p0 = mix2('p', m - 2), p1 = mix2('p', m + 2); return p0 && p1 && Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.01 ? Math.atan2((p1[1] - p0[1]) / ct, p1[0] - p0[0]) : null; };
      const d = dirAt(n) ?? 0, e0 = dirAt(n - 5) ?? d, e1 = dirAt(n + 5) ?? d, turn = Math.atan2(Math.sin(e1 - e0), Math.cos(e1 - e0)), bank = air ? Math.max(-0.6, Math.min(0.6, turn * 1.6)) : 0, dir: [number, number] = [Math.cos(d), Math.sin(d)];
      const shot = () => vehiclePicture(rider, { dir, tilt, bank, t: Math.max(0, t - t0), size: px }), pic = shot(), w = px * SPAN, foot = rider.mid * Math.sin((tilt * Math.PI) / 180) * px, g = mix2('g', n) ?? [x, y];
      if (vehicle === 'ship' || vehicle === 'boat') wake(ctx, (m) => mix2('g', m), n, px, k, u);
      // shadow: the same shape, dark and soft, on the ground below
      const q = 96, sh = poolC('sm-shadow', q, q); sh.drawImage(pic, 0, 0, q, q); sh.globalCompositeOperation = 'source-in'; sh.fillStyle = '#000'; sh.fillRect(0, 0, q, q); sh.globalCompositeOperation = 'source-over';
      const sw = w * (air ? 0.86 : 1.02), sx = (air ? g[0] + 16 * u : x + 6 * u) - sw / 2, sy = (air ? g[1] + 22 * u : y - foot * 0.55 + 5 * u) - (sw * (air ? 1 : 0.94)) / 2; ctx.save(); ctx.globalAlpha *= air ? 0.34 : 0.4; ctx.imageSmoothingEnabled = true; ctx.drawImage(sh.canvas, sx, sy, sw, sw * (air ? 1 : 0.94)); ctx.restore();
      const al = ctx.globalAlpha; onTop.push(() => { ctx.save(); ctx.globalAlpha *= al; ctx.drawImage((spec.routes ?? []).length > 1 ? shot() : pic, x - w / 2, y - (air ? 0 : foot) - w / 2, w, w); ctx.restore(); }); const bw = px * 0.92, bh = px * (tall ? 1 : 0.8); placed.push({ x: x - bw / 2, y: y - (air ? 0 : foot) - bh / 2, w: bw, h: bh });
    }
  }
  ctx.restore();
  if (rt.label) { const m = S[Math.floor(S.length / 2)].p, la = labelAlpha(spec, t, t0 + dur * 0.56, rt.said) * out; if (m && la > 0) { const tb = tagBox(ctx, rt.label, undefined, null, look, u, 0.9), bx = spot(v, r, placed, m[0], m[1], tb.w, tb.h, 34 * u, `r${(spec.routes ?? []).indexOf(rt)}`); if (!bx) return; placed.push(bx); ctx.save(); ctx.globalAlpha = la * clearOf(bx, placed.filter((q) => q !== bx), u); drawTag(ctx, bx, rt.label, undefined, null, look, st, u, c, 0.9, tb); ctx.restore(); } }
}

/** the angle between north and a line of constant direction, at its start and again on the way: it never changes */
function angles(ctx: CanvasRenderingContext2D, v: MapView, l: LL[], b: number, k: number, u: number, c: string, look: Look) {
  const turns = Math.abs(l[Math.round((l.length - 1) * 0.85)][0] - l[0][0]) / 360, drawn: [number, number][] = [], all = turns > 1.2 ? [0, 0.12, 0.24, 0.4, 0.6] : [0, 0.34, 0.67];
  all.forEach((f, n) => {
    const a = c01((k - f) / 0.06) * (n ? 0.9 : 1), p = l[Math.round(f * (l.length - 1))], q = v.at(p), up = v.at([p[0], p[1] + 0.4]); if ((n && a <= 0) || Math.abs(p[1]) > 78 || !q || !up) return; if (v.kind === 'globe' && geoDistance(p, [v.cam.lon, v.cam.lat]) > 1) return; if (drawn.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 150 * u)) return; drawn.push(q); const R = (n ? 74 : 104) * u, d = Math.min(14, (R * 0.4) / Math.max(1e-6, Math.hypot(up[0] - q[0], up[1] - q[1]))) * 111.195, arc = Math.max(2, Math.ceil(b / 6));
    const top = v.at(rhumb(p, 0, d)); if (!top) return; ctx.save(); ctx.globalAlpha *= n ? a : 1; ctx.lineCap = 'round'; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 8 * u; ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineWidth = 4 * u; ctx.setLineDash([12 * u, 9 * u]); ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(top[0], top[1]); ctx.stroke(); ctx.setLineDash([]);
    const h = Math.atan2(top[1] - q[1], top[0] - q[0]), s = 15 * u; ctx.beginPath(); ctx.moveTo(top[0] + Math.cos(h) * s, top[1] + Math.sin(h) * s); ctx.lineTo(top[0] + Math.cos(h + 2.3) * s, top[1] + Math.sin(h + 2.3) * s); ctx.lineTo(top[0] + Math.cos(h - 2.3) * s, top[1] + Math.sin(h - 2.3) * s); ctx.fill();
    if (b > 0.5) { ctx.beginPath(); let on = false; for (let i = 0; i <= arc; i++) { const e = v.at(rhumb(p, (b * i) / arc, d * 0.62)); if (!e) { on = false; continue; } if (on) ctx.lineTo(e[0], e[1]); else ctx.moveTo(e[0], e[1]); on = true; } ctx.lineWidth = 5 * u; ctx.strokeStyle = c; ctx.stroke(); }
    const m = b > 0.5 ? v.at(rhumb(p, b > 200 ? b - 30 : b / 2, d * (n ? 1.0 : 1.08))) : [q[0] + 70 * u, q[1] - 40 * u]; if (m) { const text = n ? `${Math.round(b * 10) / 10}°` : nameOfBearing(b); ctx.font = font((n ? 30 : 42) * u, 800, look.body); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = 8 * u; ctx.strokeStyle = 'rgba(10,16,26,0.85)'; ctx.strokeText(text, m[0], m[1]); ctx.shadowBlur = 0; ctx.fillText(text, m[0], m[1]); } ctx.restore();
  });
}

/** foam behind a ship: two widening lines and a bright strip, along the way it came */
function wake(ctx: CanvasRenderingContext2D, at: (m: number) => [number, number] | null, n: number, px: number, k: number, u: number) {
  const pts: [number, number][] = []; let left = px * 2.1, prev = at(n); if (!prev || k <= 0) return; pts.push(prev);
  for (let m = n - 0.25; m > 0 && left > 0; m -= 0.25) { const q = at(m); if (!q) break; left -= Math.hypot(q[0] - prev[0], q[1] - prev[1]); pts.push(q); prev = q; }
  if (pts.length < 3) return; let run = 0; const L = [] as { x: number; y: number; nx: number; ny: number; d: number }[];
  for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 2)], b = pts[Math.min(pts.length - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; if (i) run += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); L.push({ x: pts[i][0], y: pts[i][1], nx: -(b[1] - a[1]) / l, ny: (b[0] - a[0]) / l, d: run }); }
  const max = px * 2.1, gone = 1 - smooth((k - 0.93) / 0.07) * 0.8; ctx.save(); ctx.lineCap = 'round'; ctx.shadowBlur = 0;
  for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i], f = (1 - b.d / max) * gone; if (f <= 0) break; for (const s of [-1, 1]) { const wa = s * (px * 0.05 + a.d * 0.17), wb = s * (px * 0.05 + b.d * 0.17); ctx.beginPath(); ctx.moveTo(a.x + a.nx * wa, a.y + a.ny * wa); ctx.lineTo(b.x + b.nx * wb, b.y + b.ny * wb); ctx.strokeStyle = `rgba(255,255,255,${0.6 * f})`; ctx.lineWidth = (2 + 5 * f) * u; ctx.stroke(); } ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.strokeStyle = `rgba(225,242,250,${0.34 * f})`; ctx.lineWidth = px * (0.09 + (0.1 * b.d) / max); ctx.lineCap = 'butt'; ctx.stroke(); }
  ctx.restore();
}

export function vehicleIcon(ctx: CanvasRenderingContext2D, kind: NonNullable<MapRoute['vehicle']>, x: number, y: number, ang: number, u: number, c: string) {
  ctx.save(); ctx.translate(x, y); ctx.scale(u, u); ctx.lineJoin = ctx.lineCap = 'round';
  if (kind === 'dot') { ctx.shadowColor = c; ctx.shadowBlur = 26 * u; ctx.beginPath(); ctx.arc(0, 0, 15, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore(); return; }
  if (kind === 'plane') { // seen from above, nose to the right
    ctx.rotate(ang); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 14 * u; ctx.shadowOffsetY = 10 * u; ctx.beginPath(); ctx.moveTo(48, 0); ctx.bezierCurveTo(46, -7, 36, -8, 26, -8); ctx.lineTo(12, -8); ctx.lineTo(-12, -46); ctx.lineTo(-22, -46); ctx.lineTo(-10, -8); ctx.lineTo(-32, -7); ctx.lineTo(-44, -20); ctx.lineTo(-51, -20); ctx.lineTo(-44, 0);
    ctx.lineTo(-51, 20); ctx.lineTo(-44, 20); ctx.lineTo(-32, 7); ctx.lineTo(-10, 8); ctx.lineTo(-22, 46); ctx.lineTo(-12, 46); ctx.lineTo(12, 8); ctx.lineTo(26, 8); ctx.bezierCurveTo(36, 8, 46, 7, 48, 0); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(20,30,45,0.55)'; ctx.stroke(); ctx.beginPath(); ctx.moveTo(-36, 0); ctx.lineTo(30, 0); ctx.strokeStyle = c; ctx.lineWidth = 4; ctx.stroke(); ctx.restore(); return;
  }
  // round badge with a side view, facing the way it goes
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 16 * u; ctx.shadowOffsetY = 6 * u; ctx.beginPath(); ctx.arc(0, 0, 38, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.lineWidth = 6; ctx.strokeStyle = c; ctx.stroke();
  if (Math.cos(ang) < 0) ctx.scale(-1, 1); const d = '#1b2735'; ctx.fillStyle = d; ctx.strokeStyle = d;
  const wheel = (wx: number, wy: number, r = 5.5) => { ctx.beginPath(); ctx.arc(wx, wy, r, 0, 7); ctx.fillStyle = d; ctx.fill(); ctx.beginPath(); ctx.arc(wx, wy, r * 0.42, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.fillStyle = d; };
  if (kind === 'ship') { ctx.beginPath(); ctx.moveTo(-25, 6); ctx.lineTo(27, 6); ctx.lineTo(18, 19); ctx.lineTo(-18, 19); ctx.closePath(); ctx.fill(); ctx.fillStyle = c; ctx.fillRect(-17, -5, 12, 9); ctx.fillRect(-3, -5, 12, 9); ctx.fillStyle = d; ctx.fillRect(-17, -16, 9, 9); ctx.beginPath(); ctx.moveTo(-26, 25); ctx.quadraticCurveTo(-13, 20, 0, 25); ctx.quadraticCurveTo(13, 30, 26, 25); ctx.lineWidth = 3; ctx.stroke(); }
  else if (kind === 'car') { ctx.beginPath(); ctx.moveTo(-26, 9); ctx.lineTo(-26, 0); ctx.lineTo(-17, -3); ctx.lineTo(-10, -13); ctx.lineTo(8, -13); ctx.lineTo(17, -3); ctx.lineTo(26, 0); ctx.lineTo(26, 9); ctx.closePath(); ctx.fillStyle = c; ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillRect(-8, -9, 7, 7); ctx.fillRect(2, -9, 7, 7); wheel(-14, 10, 7); wheel(14, 10, 7); }
  else if (kind === 'truck') { ctx.fillStyle = c; ctx.fillRect(-27, -15, 33, 23); ctx.fillStyle = d; ctx.beginPath(); ctx.moveTo(8, -8); ctx.lineTo(18, -8); ctx.lineTo(26, 1); ctx.lineTo(26, 8); ctx.lineTo(8, 8); ctx.closePath(); ctx.fill(); wheel(-17, 11, 6.5); wheel(16, 11, 6.5); }
  else if (kind === 'train') { ctx.fillStyle = c; rr(ctx, -27, -14, 48, 23, 5); ctx.fill(); ctx.beginPath(); ctx.moveTo(12, -14); ctx.quadraticCurveTo(28, -10, 28, 9); ctx.lineTo(12, 9); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#fff'; for (const q of [-22, -11, 0, 11]) ctx.fillRect(q, -8, 7, 8); ctx.fillStyle = d; ctx.fillRect(-28, 16, 56, 3); for (const q of [-19, -7, 7, 19]) wheel(q, 12, 4); }
  else { ctx.beginPath(); ctx.arc(2, -18, 6, 0, 7); ctx.fill(); ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(1, -9); ctx.lineTo(-1, 6); ctx.lineTo(9, 21); ctx.moveTo(-1, 6); ctx.lineTo(-10, 20); ctx.moveTo(1, -7); ctx.lineTo(12, 3); ctx.moveTo(1, -7); ctx.lineTo(-9, 2); ctx.stroke(); }
  ctx.restore();
}

addFlyer('map', {
  prepare: async (spec, W, H, dur) => { if (!ready.get(spec)?.has(`${W}x${H}`)) await prepareMap(spec, W, H, dur); },
  pose: (spec, W, H, t) => { const r = ready.get(spec)?.get(`${W}x${H}`); return r ? { cam: r.cam(t), kind: r.kind, ox: r.box.x + r.box.w / 2, oy: r.box.y + r.box.h / 2 } : null; },
  draw: (ctx, W, H, spec, t, pose) => { renderMap(ctx, W, H, spec, t, pose); },
});

/** how the camera of a prepared map scene moves at time t: px per second at 1080 px (mean over the picture), for scripts/rhythm.mjs */
/** today's countries on the last picture of a map with old borders for which that year has none: said before the render, never invented */
export async function eraGaps(spec: MapSpec, W: number, H: number, duration: number): Promise<string[]> {
  if (spec.era === undefined) return []; await prepareMap(spec, W, H, duration); const r = ready.get(spec)?.get(`${W}x${H}`); if (!r) return []; const v = earthOf(spec, r, W, H).view(Math.max(0, r.end - 0.1)), old = r.era.map((p) => p.feature!);
  const cs = visible(countriesAt('mid'), seenBox(v)).filter((f) => f.properties?.name !== 'Antarctica'), near = visible(old, seenBox(v)), n = new Map<string, [number, number]>();
  for (let j = 0; j < 22; j++) for (let i = 0; i < 16; i++) { const X = ((i + 0.5) / 16) * W, Y = ((j + 0.5) / 22) * H, p = groundAtView(v, X, Y) as LL | null, back = p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? v.at(p) : null; if (!p || !back || Math.hypot(back[0] - X, back[1] - Y) > 4) continue; const c = cs.find((f) => geoContains(f as never, p)); if (!c) continue; const k = String(c.properties?.name), x = n.get(k) ?? [0, 0]; n.set(k, x); x[near.some((o) => geoContains(o as never, p)) ? 1 : 0]++; }
  return [...n].filter(([, [no, yes]]) => no >= 2 && no / (no + yes) > 0.2).sort((a, b) => b[1][0] - a[1][0]).map(([k, [, yes]]) => (yes ? `part of ${k}` : k));
}
export function mapMotion(spec: MapSpec, W: number, H: number, t: number, dt = 1 / 30): { cam: Cam; px: number; kind: ViewKind; moves?: { t: number; kind: string }[]; objects?: number; out?: number; wanted?: number } | null {
  const r = ready.get(spec)?.get(`${W}x${H}`); if (!r) return null; const c = r.cam(t), d = r.cam(t + dt), far = spec.view === 'dive' && c.zoom < diveOf(c.lat)[0], kind: ViewKind = far ? 'globe' : r.kind, f = (x: Cam): Cam => (far ? { ...x, pitch: 0, bearing: 0, zoom: x.zoom - globeExtra(x.zoom, x.lat) } : x), a = mapView(kind, f(c), W, H, r.box), b = mapView(kind, f(d), W, H, r.box); let s = 0, n = 0;
  for (const x of [0.2, 0.4, 0.6, 0.8]) for (const y of [0.3, 0.45, 0.6, 0.75]) { const X = kind === 'globe' ? a.ox + (x - 0.5) * Math.min(W, a.R) : x * W, Y = kind === 'globe' ? a.oy + (y - 0.5) * Math.min(H, a.R) : y * H, q = b.at(groundAtView(a, X, Y)), p = a.at(groundAtView(a, X, Y)); if (q && p) { s += Math.min(W, Math.hypot(q[0] - p[0], q[1] - p[1])); n++; } }
  return { cam: c, kind, px: n ? (s / n / dt) * (1080 / Math.min(W, H)) : 0, moves: r.moves?.map((m) => ({ t: m.t, kind: m.kind })), ...(r.check?.(t) ?? {}) };
}

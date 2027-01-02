// How long a full render will take, said before it starts. Blender scenes cost nearly all of the time: pictures x size x samples / cores,
// with a pace for every kind of scene. The first numbers were measured (2 cores, 576x1024, 8 samples); every finished render makes them better.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runsDir } from './runs.mjs';

/** core seconds for a million pixels and one sample; `BASE` samples are for what every picture needs anyway */
const BASE = 1.2, PACE = { trucks: 3.9, train: 3.9, walk: 3.9, person: 3.9, talk: 3.9, soldiers: 4.2, helicopter: 3, mountain: 4.6, cut: 2.5, place: 5, other: 3.9 }, START = 25, PLUS = { trucks: 1.7, train: 1.7, walk: 1.2, person: 1.1 }, DRAWN = 0.15;   // seconds to build a scene; frames between that are rendered too; core seconds of a picture drawn in the browser
const QUICK = new Set(['walk', 'person']);      // shot.cutout shows these out of ready pictures
const paceFile = () => path.join(runsDir(), 'pace.json'), read = () => { try { return JSON.parse(fs.readFileSync(paceFile(), 'utf8')); } catch { return {}; } };
export function kindOf(spec) {
  const o = (spec?.objects ?? []).find((x) => ['shot', 'cut', 'place'].includes(x.kind)); if (!o) return 'other';
  return o.kind !== 'shot' ? o.kind : o.place === 'mountain' ? 'mountain' : o.model ?? 'other';
}
const work = (o) => { const [w, h] = String(o.res).split('x').map(Number); return (w * h * ((o.samples ?? 3) + BASE)) / 1e6; };
/** pictures that Blender renders for a scene: every second one, and more where the picture moves fast */
export const framesOf = (spec, o, learned = read()) => { const k = kindOf(spec), total = Math.max(2, Math.round(o.seconds * (o.fps ?? 30))); return spec?.interpolate === false || (o.fps ?? 30) < 24 || spec?.objects?.some((x) => x.kind === 'cut') ? total : Math.ceil(Math.min(total, ((total - 1) / 2 + 1) * (learned[`${k} more`] ?? PLUS[k] ?? 1.3))); };
/** seconds for a Blender scene that has `done` pictures already */
export function sceneSeconds(spec, o, { cores = os.cpus().length, done = 0, learned = read() } = {}) {
  const kind = kindOf(spec), pace = learned[kind] ?? PACE[kind] ?? PACE.other; return START + Math.max(0, framesOf(spec, o, learned) - done) * ((pace * work(o)) / cores);
}
const save = (l) => { try { fs.mkdirSync(runsDir(), { recursive: true }); fs.writeFileSync(`${paceFile()}.tmp`, JSON.stringify(l)); fs.renameSync(`${paceFile()}.tmp`, paceFile()); } catch { /* only a guess for the next time */ } };
/** a finished render says how fast this kind of scene is here */
export function learn(spec, o, perFrame, cores = os.cpus().length) {
  if (!perFrame.length || o.engine === 'eevee') return; const t = [...perFrame].sort((a, b) => a - b)[perFrame.length >> 1], now = (t * (o.threads || cores)) / work(o), l = read(), k = kindOf(spec); if (!(now > 0)) return;
  l[k] = +(l[k] === undefined ? now : l[k] * 0.5 + now * 0.5).toFixed(3); save(l);
}
/** and how many pictures between had to be rendered too: all / every second one */
export function learnMore(spec, all, half) { const l = read(), k = `${kindOf(spec)} more`; l[k] = +(l[k] === undefined ? all / half : (l[k] + all / half) / 2).toFixed(2); save(l); }
const mins = (s) => (s < 90 ? `${Math.max(5, Math.round(s / 5) * 5)} s` : `${Math.round(s / 60)} min`);
/** the whole video: { seconds, text, scenes, quicker } */
export function expected(job, { cores = os.cpus().length, limit = 90 * 60, learned = read() } = {}) {
  const scenes = [], fps = job.project?.fps ?? 30, drawn = ((job.project?.duration ?? 0) * fps * DRAWN * 2) / cores;
  for (const [id, a] of Object.entries(job.assets ?? {})) {
    const b = a.blender; if (!b || fs.existsSync(b.final)) continue; let spec; try { spec = JSON.parse(fs.readFileSync(b.spec, 'utf8')); } catch { continue; } if (spec.engine === 'film') continue;
    let done = 0; try { done = fs.readdirSync(`${b.final}.frames`).filter((f) => /^f\d+\.png$/.test(f)).length; } catch { /* not started */ }
    scenes.push({ n: a.n ?? Number(/\d+/.exec(id)?.[0] ?? 0), kind: kindOf(spec), seconds: sceneSeconds(spec, b.opts, { cores, done, learned }) });
  }
  scenes.sort((a, b) => b.seconds - a.seconds); const blender = scenes.reduce((s, x) => s + x.seconds, 0), seconds = blender + drawn;
  const text = `expected time: about ${mins(seconds)} on ${cores} cores${scenes.length ? ` (${scenes.length} Blender scene${scenes.length > 1 ? 's' : ''} ${mins(blender)}: ${scenes.slice(0, 3).map((x) => `scene ${x.n} ${x.kind} ${mins(x.seconds)}`).join(', ')}${scenes.length > 3 ? ' ...' : ''})` : ''}`;
  const people = scenes.filter((x) => QUICK.has(x.kind)), quicker = seconds > limit && people.length ? `quicker: scene ${people.map((x) => x.n).sort((a, b) => a - b).join(', ')} with "use": "shot.cutout" saves about ${mins(people.reduce((s, x) => s + x.seconds, 0))}` : '';
  return { seconds, text, scenes, quicker };
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Film, ImagePlus, MapPin, Monitor, Plus, Search } from 'lucide-react';
import type { StudioProject } from '../types/studio';
import { getCanvasDimensions } from '../engine/exportEstimator';
import { suggestPlaces } from '../engine/scenes/places';
import { LOOK_LIST, MAP_STYLE_LIST, type Order, expandScene } from '../engine/scenes/presets';
import { exampleValues, fieldsOf, isMap, placeField, SCENE_CHOICES, SCENE_GROUPS, toOrder, type FormField, type SceneChoice, type SceneGroup } from '../engine/scenes/sceneForm';
import { addSceneToProject, overlaySpec, scenesEnd, withoutDemo } from '../engine/scenes/sceneClips';

const thumb = (use: string) => `${import.meta.env.BASE_URL}scenes/${use}.webp`;
const lookName = (k: string) => k[0].toUpperCase() + k.slice(1);
const box = 'w-full rounded-xl bg-[#151821] border border-[#2A2F3C] focus:border-[#FF4D33] outline-none px-3 text-sm text-white placeholder:text-[#5F6778]';
const chip = (on: boolean) => `min-h-10 px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border ${on ? 'bg-[#FF4D33] border-[#FF4D33] text-white' : 'bg-[#151821] border-[#262A34] text-[#CBD5E1]'}`;

type Shape = StudioProject['exportSettings']['aspectRatio'];
const SHAPES: [Shape, string][] = [['9:16', 'Tall (Shorts)'], ['16:9', 'Wide'], ['1:1', 'Square']];

/** a photo from the phone, small enough to live inside the project */
async function photoToUrl(file: File): Promise<string> {
  const im = await createImageBitmap(file).catch(() => { throw new Error('This picture cannot be opened in the browser.'); });
  const k = Math.min(1, 1280 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.82);
}

/** The scene plays here in a loop, drawn by the same code as the finished video. */
function ScenePreview({ order, seconds, aspect, onProblem }: { order: Order | null; seconds: number; aspect: Shape; onProblem: (m: string) => void }) {
  const ref = useRef<HTMLCanvasElement | null>(null), [loading, setLoading] = useState(false);
  const full = getCanvasDimensions('720p', aspect), k = 540 / Math.min(full.width, full.height), W = Math.round(full.width * k), H = Math.round(full.height * k);
  useEffect(() => {
    if (!order) return; let live = true, raf = 0; setLoading(true);
    (async () => {
      try {
        const { prepareScene, renderScene, sharpenScene } = await import('../engine/scenes');
        const over = overlaySpec(order), spec = (over ?? expandScene(order, seconds)) as Parameters<typeof prepareScene>[0], back = { scene: 'background', look: order.look, background: 'waves' } as Parameters<typeof prepareScene>[0];
        await prepareScene(spec, W, H, seconds); if (!live) return; setLoading(false); onProblem(''); if (!over) sharpenScene(spec, W, H, seconds).catch(() => {});
        const ctx = ref.current?.getContext('2d'); if (!ctx) return; const t0 = performance.now(); let last = -1;
        const draw = (now: number) => {
          if (!live) return; raf = requestAnimationFrame(draw); if (now - last < 40) return; last = now;   // 25 pictures a second are enough here
          const t = Math.min(seconds - 0.05, ((now - t0) / 1000) % (seconds + 1)); ctx.clearRect(0, 0, W, H); if (over) renderScene(ctx, W, H, back, t, seconds); renderScene(ctx, W, H, spec, t, seconds);
        };
        raf = requestAnimationFrame(draw);
      } catch (e) { if (live) { setLoading(false); onProblem(e instanceof Error ? e.message : String(e)); } }
    })();
    return () => { live = false; cancelAnimationFrame(raf); };
  }, [order, seconds, W, H]);
  return (
    <div className="relative h-full w-full flex items-center justify-center">
      <canvas ref={ref} width={W} height={H} data-testid="scene-preview" className="max-h-full max-w-full rounded-xl bg-[#0C0E14]" />
      {loading && <span className="absolute px-3 py-1.5 rounded-lg bg-black/70 text-xs">Drawing the scene...</span>}
    </div>
  );
}

function PlaceField({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) {
  const [open, setOpen] = useState(false), found = useMemo(() => (open && value.trim().length > 1 ? suggestPlaces(value.trim(), 5).filter((x) => x !== value) : []), [open, value]);
  return (
    <div>
      <input id={id} value={value} onChange={(e) => { onChange(e.target.value); setOpen(true); }} placeholder="Country, city, or 28.61, 77.21" autoComplete="off" className={`${box} h-11`} />
      {found.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {found.map((p) => <button key={p} type="button" onClick={() => { onChange(p); setOpen(false); }} className="min-h-10 px-3 rounded-lg bg-[#1D2230] text-xs flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-[#FF7864]" />{p}</button>)}
        </div>
      )}
    </div>
  );
}

function Field({ f, value, onChange, onProblem }: { f: FormField; value: string; onChange: (v: string) => void; onProblem: (m: string) => void }) {
  const id = `scene-field-${f.key}`, many = f.kind === 'rows' || f.kind === 'pairs' || f.kind === 'series' || f.kind === 'list';
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-xs font-semibold text-[#CBD5E1]"><span>{f.label}{f.needed ? '' : <span className="font-normal text-[#8E95A5]"> (optional)</span>}</span>{f.hint && <span className="font-normal text-[#8E95A5] text-right">{f.hint}</span>}</label>
      {f.kind === 'place' ? <PlaceField id={id} value={value} onChange={onChange} />
        : f.kind === 'choice' ? <div className="flex gap-1.5 flex-wrap">{f.options!.map((o) => <button key={o} type="button" onClick={() => onChange(o)} className={chip(value === o)}>{o ? lookName(o) : 'None'}</button>)}</div>
        : f.kind === 'image' ? (
          <label className="h-11 rounded-xl border border-dashed border-[#3A4152] flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer">
            {value ? <img src={value} alt="" className="h-8 w-8 rounded object-cover" /> : <ImagePlus className="w-4 h-4" />}{value ? 'Choose another photo' : 'Choose a photo'}
            <input id={id} type="file" accept="image/*" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) photoToUrl(file).then(onChange).catch((x) => onProblem(x.message)); }} />
          </label>
        ) : many || f.kind === 'long' ? <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={many ? Math.min(7, Math.max(3, value.split('\n').length + 1)) : 2} className={`${box} py-2.5 leading-relaxed`} />
        : <input id={id} value={value} inputMode={f.kind === 'number' ? 'decimal' : undefined} onChange={(e) => onChange(e.target.value)} className={`${box} h-11`} />}
    </div>
  );
}

function SceneEditor({ choice, start, shape, onShape, now, onBack, onAdd }: { choice: SceneChoice; start: Record<string, string>; shape: Shape; onShape: (s: Shape) => void; now: number; onBack: () => void; onAdd: (o: Order, seconds: number) => Promise<void> }) {
  const [values, setValues] = useState(() => ({ ...exampleValues(choice.use), ...start })), [look, setLook] = useState(''), [style, setStyle] = useState(''), [seconds, setSeconds] = useState(5);
  const [order, setOrder] = useState<Order | null>(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => { try { setOrder(toOrder(choice.use, values, { look, mapStyle: style })); setProblem(''); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); } }, 450);
    return () => clearTimeout(id);
  }, [choice, values, look, style]);
  const overlay = choice.group === 'Overlays';
  const add = async () => { setBusy(true); try { await onAdd(toOrder(choice.use, values, { look, mapStyle: style }), seconds); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
      <div className="shrink-0 h-[38dvh] lg:h-auto lg:flex-1 bg-[#07080B] p-3 relative">
        <button type="button" onClick={onBack} aria-label="Back to all scenes" className="absolute z-10 top-3 left-3 w-11 h-11 rounded-xl bg-[#151821] border border-[#2A2F3C] flex items-center justify-center"><ArrowLeft className="w-5 h-5" /></button>
        <ScenePreview order={order} seconds={seconds} aspect={shape} onProblem={setProblem} />
      </div>
      <div className="flex-1 min-h-0 flex flex-col lg:max-w-md lg:border-l border-[#222631]">
        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 space-y-4">
          <div><h1 className="text-base font-bold">{choice.name}</h1><p className="text-xs text-[#A6AEBF] mt-0.5">{choice.what}</p></div>
          {fieldsOf(choice.use).map((f) => <Field key={f.key} f={f} value={values[f.key] ?? ''} onChange={(v) => setValues((p) => ({ ...p, [f.key]: v }))} onProblem={setProblem} />)}
          {isMap(choice.use) && <div className="space-y-1.5"><div className="text-xs font-semibold text-[#CBD5E1]">Map</div><div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">{['', ...MAP_STYLE_LIST].map((s) => <button key={s} type="button" onClick={() => setStyle(s)} className={chip(style === s)}>{s ? lookName(s) : 'Automatic'}</button>)}</div></div>}
          <div className="space-y-1.5"><div className="text-xs font-semibold text-[#CBD5E1]">Colours and letters</div><div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">{['', ...Object.keys(LOOK_LIST)].map((l) => <button key={l} type="button" title={LOOK_LIST[l]} onClick={() => setLook(l)} className={chip(look === l)}>{l ? lookName(l) : 'Automatic'}</button>)}</div></div>
          <div className="space-y-1.5"><div className="text-xs font-semibold text-[#CBD5E1]">Shape of the whole video</div><div className="flex gap-1.5">{SHAPES.map(([s, name]) => <button key={s} type="button" onClick={() => onShape(s)} className={chip(shape === s)}>{name}</button>)}</div></div>
          <label className="block text-xs font-semibold text-[#CBD5E1]">Length: {seconds} seconds<input type="range" min={2} max={15} step={0.5} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} className="w-full h-8 accent-[#FF4D33]" /></label>
        </div>
        <div className="shrink-0 p-3 border-t border-[#222631] bg-[#0D0F15] space-y-2">
          {problem && <p role="alert" className="text-xs text-[#FFB4A6]">{problem}</p>}
          <button type="button" disabled={busy || !!problem} onClick={add} className="w-full h-12 rounded-xl bg-[#FF4D33] disabled:opacity-45 text-sm font-bold flex items-center justify-center gap-2"><Plus className="w-4 h-4" />{busy ? 'Adding...' : overlay ? `Add on top at ${now.toFixed(1)} s` : 'Add to the video'}</button>
        </div>
      </div>
    </div>
  );
}

/** Scenes and maps: search a place or a scene, fill in words and numbers, look at it moving, add it to the timeline. */
export function ScenesScreen({ project, currentTime, commitProject, onNotify, onOpenEditor }: { project: StudioProject; currentTime: number; commitProject: (u: (p: StudioProject) => StudioProject) => void; onNotify: (m: string) => void; onOpenEditor: (at?: number) => void }) {
  const [query, setQuery] = useState(''), [group, setGroup] = useState<SceneGroup | null>(null), [open, setOpen] = useState<{ choice: SceneChoice; start: Record<string, string> } | null>(null), [added, setAdded] = useState<{ at: number } | null>(null);
  // Shorts are the usual case, so a video that still is the demo starts tall
  const [shape, setShape] = useState<Shape>(() => (withoutDemo(project) === project ? project.exportSettings.aspectRatio : '9:16'));
  const shaped = (p: StudioProject): StudioProject => { const c = withoutDemo(p); return c.exportSettings.aspectRatio === shape ? c : { ...c, exportSettings: { ...c.exportSettings, aspectRatio: shape } }; };
  const q = query.trim().toLowerCase(), places = useMemo(() => (q.length > 1 ? suggestPlaces(query.trim(), 4) : []), [q]);
  const inGroup = SCENE_CHOICES.filter((c) => !group || c.group === group), named = inGroup.filter((c) => !q || `${c.use} ${c.name} ${c.what} ${c.group}`.toLowerCase().includes(q));
  // a place was typed: every scene that shows one place, ready with it
  const forPlace = named.length === 0 && places.length > 0, shown = forPlace ? inGroup.filter((c) => !c.computer && placeField(c.use) === 'place') : named;
  const count = withoutDemo(project).tracks.flatMap((t) => t.clips).filter((c) => c.scene && c.kind === 'video').length;
  const openWith = (use: string, place?: string) => { const choice = SCENE_CHOICES.find((c) => c.use === use)!, key = placeField(use); setOpen({ choice, start: place && key ? { ...Object.fromEntries(fieldsOf(use).filter((f) => !f.needed).map((f) => [f.key, ''])), [key]: place } : {} }); };
  const add = async (order: Order, seconds: number) => {
    const over = order.use === 'overlay', seed = Date.now().toString(36), at = over ? currentTime : scenesEnd(shaped(project));
    const { prepareProjectScenes } = await import('../engine/scenes/sceneClips'), next = addSceneToProject(shaped(project), order, at, seconds, seed), { width, height } = getCanvasDimensions('720p', shape);
    // a place nobody knows or a picture that does not open is said here, before anything changes
    await prepareProjectScenes({ ...next.project, tracks: next.project.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => next.clipIds.includes(c.id)) })) }, Math.round(width), Math.round(height));
    commitProject((prev) => addSceneToProject(shaped(prev), order, at, seconds, seed).project);
    onNotify(`Added at ${at.toFixed(1)} s`); setAdded({ at: at + seconds * 0.6 }); setOpen(null);
  };
  if (open) return <div data-testid="scenes-view" className="flex-1 min-h-0 flex flex-col bg-[#090A0E] text-white"><SceneEditor key={open.choice.use} choice={open.choice} start={open.start} shape={shape} onShape={setShape} now={currentTime} onBack={() => setOpen(null)} onAdd={add} /></div>;
  return (
    <div data-testid="scenes-view" className="flex-1 min-h-0 flex flex-col bg-[#090A0E] text-white">
      <div className="shrink-0 bg-[#101218] border-b border-[#222631] px-4 sm:px-6 py-4 space-y-3">
        <h1 className="text-lg font-bold">Scenes and maps</h1>
        <div className="relative"><Search className="w-4 h-4 text-[#8E95A5] absolute left-3.5 top-1/2 -translate-y-1/2" /><input type="search" aria-label="Search a place or a scene" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a place or a scene" className={`${box} h-11 pl-10`} /></div>
        {places.length > 0 && <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">{places.map((p) => <button key={p} type="button" onClick={() => openWith('map.place', p)} className="min-h-10 px-3 rounded-xl bg-[#1D2230] text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-[#FF7864]" />{p}</button>)}</div>}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">{[null, ...SCENE_GROUPS].map((g) => <button key={g ?? 'all'} type="button" onClick={() => setGroup(g)} className={chip(group === g)}>{g ?? 'All'}</button>)}</div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 sm:p-6">
        {shown.length === 0 && <p className="text-sm text-[#A6AEBF] py-8 text-center">No scene or place is called that.</p>}
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-3">
          {shown.map((c) => (
            <button key={c.use} type="button" onClick={() => (c.computer ? onNotify('This one is drawn by Blender on a computer. Ask Claude to use it in a story.') : openWith(c.use, forPlace ? places[0] : undefined))} title={c.what} className="text-left min-w-0">
              <div className="relative aspect-[9/16] rounded-xl overflow-hidden bg-[#151821] border border-[#232733]">
                {c.group === 'Overlays' ? <div className="absolute inset-0 flex items-center justify-center text-[#8E95A5]"><Film className="w-6 h-6" /></div> : <img src={thumb(c.use)} alt="" loading="lazy" className={`absolute inset-0 w-full h-full object-cover ${c.computer ? 'opacity-60' : ''}`} />}
                {c.computer && <span className="absolute bottom-1.5 left-1.5 right-1.5 px-1.5 py-1 rounded-md bg-black/75 text-[10px] flex items-center gap-1"><Monitor className="w-3 h-3 shrink-0" />On a computer</span>}
              </div>
              <div className="mt-1.5 text-xs font-semibold truncate">{c.name}</div>
            </button>
          ))}
        </div>
      </div>
      {(added || count > 0) && <div className="shrink-0 p-3 border-t border-[#222631] bg-[#0D0F15]"><button type="button" onClick={() => onOpenEditor(added?.at)} className="w-full h-12 rounded-xl bg-[#1D2230] text-sm font-bold flex items-center justify-center gap-2"><Film className="w-4 h-4 text-[#FF7864]" />Open the video ({count} {count === 1 ? 'scene' : 'scenes'})</button></div>}
    </div>
  );
}

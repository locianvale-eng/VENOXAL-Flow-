import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Box, Cloud, Copy, Download, Film, Image as ImageIcon, Mic, Music, Palette, Pause, Play, RefreshCw, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import type { DriveFileRecord } from '../types/studio';
import { formatBytes, getDriveFileBlob } from '../engine/projectStorage';
import { IMPORT_ACCEPT } from '../engine/mediaImport';
import { findOnShelf, FROM_LABEL, KIND_LABEL, shelf, type LibraryItem, type LibraryKind, type ShelfItem } from '../engine/libraryItems';
import { loadModel, parseModel, rememberModel } from '../engine/modelLoader';
import { modelClipSpec, prepareScene3D, renderScene3D } from '../engine/scene3dRenderer';
import { createSfxWavBlob } from '../engine/sfxLibrary';
import type { ProjectBundleSummary } from '../engine/projectBundle';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  googleDriveStatus,
  listGoogleDriveBackups,
  deleteGoogleDriveBackup,
  cleanupGoogleDriveBackups,
  getGoogleDriveRetentionCount,
  setGoogleDriveAutoConfig,
  setGoogleDriveRetentionCount,
  type GoogleDriveBackup,
  type GoogleDriveStatus,
  type GoogleDriveAutoConfig,
  type GoogleDriveAutoInterval,
  type GoogleDriveRetentionCount,
} from '../engine/googleDrive';

export interface LibraryViewProps {
  files: DriveFileRecord[];
  onImport: (files: File[]) => Promise<void>;
  onSpawn3DAsset: (file: DriveFileRecord) => void;
  onOpenPhotoInEditor: (file: DriveFileRecord) => void;
  onAddMediaToVideo: (file: DriveFileRecord) => void;
  onAddLibraryItem: (item: LibraryItem, file: File, onTop: boolean) => Promise<void>;
  onAddSfx: (id: string) => void;
  onDownloadFile: (file: DriveFileRecord) => void;
  onDeleteFile: (id: string) => void;
  onNotify: (m: string) => void;
  onBackupProjectToGoogleDrive: () => void;
  onPreviewRestoreFromGoogleDrive: (backupId: string, backupName: string) => Promise<{ blob: Blob; summary: ProjectBundleSummary }>;
  onRestoreProjectFromGoogleDrive: (blob: Blob, backupName: string) => Promise<void>;
  googleDriveAutoConfig: GoogleDriveAutoConfig;
  googleDriveLastAutoBackupAt: number;
}
const ICON: Record<LibraryKind, React.ComponentType<{ className?: string }>> = { '3d': Box, music: Music, sfx: AudioLines, voice: Mic, image: ImageIcon, video: Film };
const isSound = (k: LibraryKind) => k === 'music' || k === 'sfx' || k === 'voice';
const libUrl = (i: LibraryItem) => `/api/library/file/${encodeURIComponent(i.id)}`;
const time = (s?: number) => (s ? (s < 10 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`) : '');
const facts = (i: ShelfItem) => [FROM_LABEL[i.from], time(i.durationSec), i.sizeBytes ? formatBytes(i.sizeBytes) : '', i.creditNeeded ? 'Credit needed' : ''].filter(Boolean).join(' · ');

async function blobOf(i: ShelfItem): Promise<Blob> {
  if (i.library) { const r = await fetch(libUrl(i.library)); if (!r.ok) throw new Error(`"${i.title}" could not be loaded from the computer that runs the app.`); return r.blob(); }
  if (i.sfxId) return createSfxWavBlob(i.sfxId).blob;
  const b = await getDriveFileBlob(i.device!.id); if (!b) throw new Error(`"${i.title}" is not on this device any more. Import it again.`); return b;
}

/** a 3D model turning slowly; drag sideways to turn it */
function ModelPreview({ item }: { item: ShelfItem }) {
  const ref = useRef<HTMLCanvasElement | null>(null), turn = useRef(0), drag = useRef<number | null>(null), [state, setState] = useState('Loading the model...');
  useEffect(() => {
    let live = true, raf = 0;
    (async () => {
      try {
        const id = item.device?.id ?? `library:${item.library!.id}`, name = item.device?.name ?? item.library!.fileName;
        if (item.library) rememberModel(id, await parseModel(await blobOf(item), name)); else await loadModel({ driveFileId: id, name });
        const spec = modelClipSpec({ driveFileId: id, name }); await prepareScene3D(spec); if (!live) return; setState('');
        const ctx = ref.current!.getContext('2d')!, t0 = performance.now(); let last = 0;
        const draw = (now: number) => { if (!live) return; raf = requestAnimationFrame(draw); if (now - last < 40) return; last = now; renderScene3D(ctx, 480, 480, spec, Math.max(0, (now - t0) / 1000 + turn.current)); };
        raf = requestAnimationFrame(draw);
      } catch (e) { if (live) setState(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { live = false; cancelAnimationFrame(raf); };
  }, [item]);
  return (
    <div className="relative aspect-square w-full max-w-sm mx-auto rounded-xl overflow-hidden bg-[#0C0E14]">
      <canvas ref={ref} width={480} height={480} data-testid="model-preview" className="w-full h-full touch-pan-y" onPointerDown={(e) => { drag.current = e.clientX; }} onPointerMove={(e) => { if (drag.current !== null) { turn.current += (e.clientX - drag.current) * 0.04; drag.current = e.clientX; } }} onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }} />
      {state && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-[#CBD5E1]">{state}</p>}
    </div>
  );
}

function MediaPreview({ item }: { item: ShelfItem }) {
  const [url, setUrl] = useState(item.library ? libUrl(item.library) : '');
  useEffect(() => { if (item.library) return; let u = ''; blobOf(item).then((b) => { u = URL.createObjectURL(b); setUrl(u); }).catch(() => {}); return () => { if (u) URL.revokeObjectURL(u); }; }, [item]);
  if (!url) return null;
  return item.kind === 'video' ? <video src={url} controls playsInline className="w-full max-h-[45dvh] rounded-xl bg-black" /> : <img src={url} alt={item.title} className="w-full max-h-[45dvh] object-contain rounded-xl bg-[#0C0E14]" />;
}

/** One place for everything a video can use: files on this device, the shared library and what is built in. */
export function LibraryView(p: LibraryViewProps) {
  const [kind, setKind] = useState<LibraryKind | null>(null), [query, setQuery] = useState(''), [remote, setRemote] = useState<LibraryItem[]>([]), [open, setOpen] = useState<ShelfItem | null>(null), [limit, setLimit] = useState(60), [busy, setBusy] = useState('');
  const [driveStatus, setDriveStatus] = useState<GoogleDriveStatus | null>(null);
  const [driveBackups, setDriveBackups] = useState<GoogleDriveBackup[]>([]);
  const [driveBusy, setDriveBusy] = useState(false);
  const [restorePreview, setRestorePreview] = useState<{ name: string; blob: Blob; summary: ProjectBundleSummary } | null>(null);
  const [retentionCount, setRetentionCount] = useState<GoogleDriveRetentionCount>(() => getGoogleDriveRetentionCount());
  const [playing, setPlaying] = useState(''), audio = useRef<HTMLAudioElement | null>(null), input = useRef<HTMLInputElement | null>(null), blobUrl = useRef('');
  // the library is on the computer that runs the app; without one the screen shows what is on this device
  useEffect(() => { fetch('/api/library').then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : { items: [] })).then((d) => setRemote(d.items ?? [])).catch(() => {}); }, []);
  const refreshDrive = async () => {
    setDriveBusy(true);
    try {
      const status = await googleDriveStatus();
      setDriveStatus(status);
      if (status.connected) setDriveBackups(await listGoogleDriveBackups());
      else setDriveBackups([]);
    } catch (error) {
      p.onNotify(error instanceof Error ? error.message : String(error));
    } finally {
      setDriveBusy(false);
    }
  };
  useEffect(() => { void refreshDrive(); }, []);
  const stop = () => { audio.current?.pause(); setPlaying(''); if (blobUrl.current) URL.revokeObjectURL(blobUrl.current); blobUrl.current = ''; };
  useEffect(() => stop, []);
  const all = useMemo(() => shelf(p.files, remote), [p.files, remote]), found = useMemo(() => findOnShelf(all, query, kind ?? undefined), [all, query, kind]);
  const say = (e: unknown) => p.onNotify(e instanceof Error ? e.message : String(e));
  const listen = async (i: ShelfItem) => {
    if (playing === i.key) return stop(); stop(); setPlaying(i.key);
    try { const a = (audio.current ??= new Audio()); if (i.library) a.src = libUrl(i.library); else a.src = blobUrl.current = URL.createObjectURL(await blobOf(i)); a.onended = () => setPlaying(''); await a.play(); } catch (e) { setPlaying(''); say(e); }
  };
  const add = async (i: ShelfItem, onTop = false) => {
    stop(); setBusy(i.key);
    try { if (i.sfxId) p.onAddSfx(i.sfxId); else if (i.library) await p.onAddLibraryItem(i.library, new File([await blobOf(i)], i.library.fileName), onTop); else if (i.device!.builtIn) p.onSpawn3DAsset(i.device!); else p.onAddMediaToVideo(i.device!); } catch (e) { say(e); } finally { setBusy(''); }
  };
  const btn = 'min-h-12 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2';
  return (
    <div data-testid="cloud-drive-view" className="flex-1 min-h-0 flex flex-col bg-[#090A0E] text-white relative">
      <input ref={input} type="file" multiple accept={IMPORT_ACCEPT} aria-label="Import files" className="hidden" onChange={async (e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (!f.length) return; setBusy('import'); try { await p.onImport(f); } finally { setBusy(''); } }} />
      <div className="shrink-0 bg-[#101218] border-b border-[#222631] px-4 sm:px-6 py-4 space-y-3">
        <div className="flex items-center justify-between gap-3"><h1 className="text-lg font-bold">Library</h1><button type="button" onClick={() => input.current?.click()} disabled={busy === 'import'} className="h-11 px-4 rounded-xl bg-[#FF4D33] text-sm font-bold flex items-center gap-2 disabled:opacity-60"><Upload className="w-4 h-4" />{busy === 'import' ? 'Importing...' : 'Import'}</button></div>
        <div className="relative"><Search className="w-4 h-4 text-[#8E95A5] absolute left-3.5 top-1/2 -translate-y-1/2" /><input type="search" aria-label="Search the library" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(60); }} placeholder="Search ship, whoosh, tense..." className="w-full h-11 bg-[#151821] border border-[#262A34] focus:border-[#FF4D33] rounded-xl pl-10 pr-3 text-sm outline-none placeholder:text-[#5F6778]" /></div>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
          {([null, ...Object.keys(KIND_LABEL)] as (LibraryKind | null)[]).map((k) => <button key={k ?? 'all'} type="button" onClick={() => { setKind(k); setLimit(60); }} className={`min-h-10 px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border ${kind === k ? 'bg-[#FF4D33] border-[#FF4D33]' : 'bg-[#151821] border-[#262A34] text-[#CBD5E1]'}`}>{k ? KIND_LABEL[k] : 'All'} {findOnShelf(all, query, k ?? undefined).length}</button>)}
        </div>
      </div>
      <div className="shrink-0 px-4 sm:px-6 pt-3">
        <div className="max-w-4xl mx-auto rounded-2xl border border-[#262A34] bg-[#101218] p-3.5 space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-[#1B2C35] text-[#8BE0F6] flex items-center justify-center"><Cloud className="w-5 h-5" /></div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold">Google Drive backups</div>
              <p className="text-xs text-[#A6AEBF] mt-0.5 break-words">
                {driveStatus?.next ?? 'Checking Google Drive setup...'}
                {p.googleDriveLastAutoBackupAt > 0 && (
                  <span className="block mt-1 text-[11px] text-[#8BE0F6]">
                    Last automatic backup: {new Date(p.googleDriveLastAutoBackupAt).toLocaleString()}
                  </span>
                )}
              </p>
            </div>
            <button type="button" aria-label="Refresh Google Drive" disabled={driveBusy} onClick={() => void refreshDrive()} className="w-11 h-11 shrink-0 rounded-xl bg-[#1D2230] flex items-center justify-center disabled:opacity-60"><RefreshCw className={`w-4 h-4 ${driveBusy ? 'animate-spin' : ''}`} /></button>
          </div>
          <div className="flex flex-wrap gap-2">
            {!driveStatus?.connected ? (
              <button type="button" disabled={driveBusy || !driveStatus?.configured} onClick={async () => {
                setDriveBusy(true);
                try {
                  const login = await connectGoogleDrive();
                  if (login.signInUrl) window.open(login.signInUrl, '_blank', 'noopener,noreferrer');
                  p.onNotify('Complete Google sign-in, then refresh this panel.');
                } catch (error) { p.onNotify(error instanceof Error ? error.message : String(error)); }
                finally { setDriveBusy(false); }
              }} className={`${btn} bg-[#FF4D33] disabled:opacity-60`}>
                <Cloud className="w-4 h-4" /> Connect Google Drive
              </button>
            ) : (
              <>
                <button type="button" disabled={driveBusy} onClick={() => p.onBackupProjectToGoogleDrive()} className={`${btn} bg-[#FF4D33] disabled:opacity-60`}><Upload className="w-4 h-4" /> Back up current project</button>
                <label className="min-h-12 px-3 rounded-xl bg-[#1D2230] flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={p.googleDriveAutoConfig.enabled}
                    onChange={(event) => setGoogleDriveAutoConfig({ ...p.googleDriveAutoConfig, enabled: event.target.checked })}
                    className="accent-[#FF4D33]"
                  />
                  Automatic backup
                </label>
                <label className="min-h-12 px-3 rounded-xl bg-[#1D2230] flex items-center gap-2 text-xs font-semibold">
                  Every
                  <select
                    aria-label="Automatic backup interval"
                    value={p.googleDriveAutoConfig.intervalMinutes}
                    onChange={(event) => setGoogleDriveAutoConfig({
                      ...p.googleDriveAutoConfig,
                      intervalMinutes: Number(event.target.value) as GoogleDriveAutoInterval,
                    })}
                    className="h-9 rounded-lg bg-[#101218] border border-[#303645] px-2 outline-none"
                  >
                    <option value={5}>5 min</option>
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </label>
                <label className="min-h-12 px-3 rounded-xl bg-[#1D2230] flex items-center gap-2 text-xs font-semibold">
                  Keep
                  <select
                    aria-label="Google Drive backup retention"
                    value={retentionCount}
                    onChange={(event) => {
                      const count = Number(event.target.value) as GoogleDriveRetentionCount;
                      setRetentionCount(count);
                      setGoogleDriveRetentionCount(count);
                    }}
                    className="h-9 rounded-lg bg-[#101218] border border-[#303645] px-2 outline-none"
                  >
                    <option value={5}>5 backups</option>
                    <option value={10}>10 backups</option>
                    <option value={20}>20 backups</option>
                    <option value={50}>50 backups</option>
                  </select>
                </label>
                <button type="button" disabled={driveBusy} onClick={async () => {
                  setDriveBusy(true);
                  try {
                    const result = await cleanupGoogleDriveBackups(retentionCount);
                    await refreshDrive();
                    p.onNotify(`Deleted ${result.deleted} old backup${result.deleted === 1 ? '' : 's'}; kept ${result.kept}.`);
                  } catch (error) { p.onNotify(error instanceof Error ? error.message : String(error)); }
                  finally { setDriveBusy(false); }
                }} className={`${btn} bg-[#1D2230] text-[#FF7864] disabled:opacity-60`}><Trash2 className="w-4 h-4" /> Clean old backups</button>
                <button type="button" disabled={driveBusy} onClick={async () => {
                  setDriveBusy(true);
                  try { await disconnectGoogleDrive(); setDriveStatus((status) => status ? { ...status, connected: false, next: 'Google Drive is disconnected.' } : status); setDriveBackups([]); p.onNotify('Google Drive disconnected'); }
                  catch (error) { p.onNotify(error instanceof Error ? error.message : String(error)); }
                  finally { setDriveBusy(false); }
                }} className={`${btn} bg-[#1D2230] text-[#FF7864] disabled:opacity-60`}>Disconnect</button>
              </>
            )}
          </div>
          {driveStatus?.connected && driveBackups.length > 0 && (
            <ul className="divide-y divide-[#232734]">
              {driveBackups.map((backup) => (
                <li key={backup.id} className="py-2 flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold truncate">{backup.name}</p>
                    <p className="text-[10px] text-[#8E95A5]">{formatBytes(backup.size)} · {new Date(backup.modifiedTime).toLocaleString()}</p>
                  </div>
                  <button type="button" aria-label={`Preview restore ${backup.name}`} disabled={driveBusy} onClick={async () => {
                    setDriveBusy(true);
                    try {
                      const preview = await p.onPreviewRestoreFromGoogleDrive(backup.id, backup.name);
                      setRestorePreview({ name: backup.name, ...preview });
                    } catch (error) { say(error); }
                    finally { setDriveBusy(false); }
                  }} className="w-11 h-11 shrink-0 rounded-xl bg-[#1D2230] flex items-center justify-center disabled:opacity-60"><RotateCcw className="w-4 h-4" /></button>
                  <button type="button" aria-label={`Delete ${backup.name}`} onClick={async () => {
                    setDriveBusy(true);
                    try { await deleteGoogleDriveBackup(backup.id); setDriveBackups((items) => items.filter((item) => item.id !== backup.id)); p.onNotify(`Deleted "${backup.name}"`); }
                    catch (error) { p.onNotify(error instanceof Error ? error.message : String(error)); }
                    finally { setDriveBusy(false); }
                  }} className="w-11 h-11 shrink-0 rounded-xl bg-[#1D2230] text-[#FF7864] flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll">
        {found.length === 0 && <div className="py-14 px-6 text-center space-y-1.5"><p className="text-sm font-semibold">{query ? 'Nothing here is called that' : 'Nothing here yet'}</p><p className="text-xs text-[#A6AEBF]">Import takes videos, photos, music, voice recordings and 3D models.</p></div>}
        <ul className="max-w-4xl mx-auto divide-y divide-[#1C202B]">
          {found.slice(0, limit).map((i) => { const Icon = ICON[i.kind], src = i.kind === 'image' ? i.device?.previewDataUrl ?? (i.library && libUrl(i.library)) : i.device?.previewDataUrl; return (
            <li key={i.key} className="flex items-center gap-1 pr-2">
              <button type="button" onClick={() => { stop(); setOpen(i); }} className="flex-1 min-w-0 flex items-center gap-3 pl-4 py-2.5 text-left">
                <span className="w-11 h-11 shrink-0 rounded-lg bg-[#171B25] flex items-center justify-center overflow-hidden">{src ? <img src={src} alt="" loading="lazy" className="w-full h-full object-cover" /> : <Icon className="w-5 h-5 text-[#A6AEBF]" />}</span>
                <span className="min-w-0"><span className="block text-sm font-semibold truncate">{i.title}</span><span className="block text-xs text-[#A6AEBF] truncate">{facts(i)}</span></span>
              </button>
              {isSound(i.kind) && <button type="button" onClick={() => listen(i)} aria-label={playing === i.key ? `Stop ${i.title}` : `Listen to ${i.title}`} className="w-11 h-11 shrink-0 rounded-full bg-[#1D2230] flex items-center justify-center">{playing === i.key ? <Pause className="w-4 h-4 text-[#FF7864]" /> : <Play className="w-4 h-4" />}</button>}
            </li>); })}
        </ul>
        {found.length > limit && <div className="p-4 flex justify-center"><button type="button" onClick={() => setLimit(limit + 120)} className={`${btn} bg-[#1D2230]`}>Show more ({found.length - limit})</button></div>}
      </div>
      {open && (
        <div role="dialog" aria-label={open.title} className="absolute inset-0 z-20 bg-black/60 flex flex-col justify-end sm:items-center sm:justify-center" onClick={() => { stop(); setOpen(null); }}>
          <div className="w-full sm:max-w-md max-h-full overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#12151D] border border-[#2A2F3C] p-4 space-y-3.5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3"><div className="flex-1 min-w-0"><h2 className="text-base font-bold break-words">{open.title}</h2><p className="text-xs text-[#A6AEBF]">{facts(open)}</p></div><button type="button" onClick={() => { stop(); setOpen(null); }} aria-label="Close" className="w-11 h-11 -mt-1.5 -mr-1.5 flex items-center justify-center"><X className="w-5 h-5" /></button></div>
            {open.kind === '3d' && !open.device?.builtIn && <ModelPreview item={open} />}
            {(open.kind === 'image' || open.kind === 'video') && <MediaPreview item={open} />}
            {isSound(open.kind) && <button type="button" onClick={() => listen(open)} className={`${btn} w-full bg-[#1D2230]`}>{playing === open.key ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}{playing === open.key ? 'Stop' : 'Listen'}</button>}
            {open.device?.builtIn && <p className="text-xs text-[#A6AEBF]">A simple shape the app draws itself. It opens in the 3D studio.</p>}
            {open.credit && <div className="text-xs text-[#CBD5E1] flex items-start gap-2"><p className="flex-1 min-w-0 break-words">{open.creditNeeded ? 'Put this in the video description: ' : 'No credit needed. Made by: '}{open.credit}</p><button type="button" aria-label="Copy the credit" onClick={() => navigator.clipboard.writeText(open.credit!).then(() => p.onNotify('Credit copied'), () => p.onNotify('The browser did not allow copying'))} className="w-11 h-11 -my-2 shrink-0 flex items-center justify-center"><Copy className="w-4 h-4" /></button></div>}
            {open.library?.shareAlike && <p className="text-xs text-[#FFB4A6]">Share-alike licence: the finished video would have to be shared under the same licence.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!!busy} onClick={() => add(open)} className={`${btn} flex-1 bg-[#FF4D33] disabled:opacity-60`}>{open.device?.builtIn ? <><Box className="w-4 h-4" />Open in 3D</> : <><Film className="w-4 h-4" />Add to the video</>}</button>
              {open.kind === '3d' && open.device && !open.device.builtIn && <button type="button" onClick={() => p.onSpawn3DAsset(open.device!)} className={`${btn} bg-[#1D2230]`}><Box className="w-4 h-4" />3D studio</button>}
              {open.library && (open.kind === '3d' || open.kind === 'image' || open.kind === 'video') && <button type="button" disabled={!!busy} onClick={() => add(open, true)} className={`${btn} bg-[#1D2230]`}>Add on top</button>}
              {open.kind === 'image' && open.device && <button type="button" onClick={() => p.onOpenPhotoInEditor(open.device!)} className={`${btn} bg-[#1D2230]`}><Palette className="w-4 h-4" />Edit</button>}
              {open.device && !open.device.builtIn && <><button type="button" onClick={() => p.onDownloadFile(open.device!)} aria-label={`Download ${open.title}`} className={`${btn} bg-[#1D2230]`}><Download className="w-4 h-4" /></button><button type="button" onClick={() => { p.onDeleteFile(open.device!.id); setOpen(null); }} aria-label={`Delete ${open.title}`} className={`${btn} bg-[#1D2230] text-[#FF7864]`}><Trash2 className="w-4 h-4" /></button></>}
            </div>
          </div>
        </div>
      )}
      {restorePreview && (
        <div role="dialog" aria-modal="true" aria-label="Google Drive restore preview" className="absolute inset-0 z-30 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#12151D] border border-[#2A2F3C] p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold">Review backup before restoring</h2>
              <p className="mt-1 text-xs text-[#A6AEBF] break-words">{restorePreview.name}</p>
            </div>
            <div className="rounded-xl bg-[#0C0E14] border border-[#262A34] p-4 space-y-2 text-sm">
              <p className="font-semibold break-words">{restorePreview.summary.title}</p>
              <p className="text-xs text-[#A6AEBF]">
                {restorePreview.summary.category} · {restorePreview.summary.durationSec.toFixed(1)} sec · {restorePreview.summary.clipCount} clips
              </p>
              <p className="text-xs text-[#A6AEBF]">
                {restorePreview.summary.mapSceneCount} map scenes · {restorePreview.summary.mediaCount} media files · {restorePreview.summary.modelCount} 3D models
              </p>
              <p className="text-xs text-[#A6AEBF]">
                {restorePreview.summary.resolution} · {restorePreview.summary.aspectRatio} · {restorePreview.summary.frameRate} fps
              </p>
            </div>
            <p className="text-xs text-[#CBD5E1]">
              Restoring will add this as a new project and open it. Your existing projects will not be replaced.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={driveBusy} onClick={() => setRestorePreview(null)} className={`${btn} bg-[#1D2230] disabled:opacity-60`}>Cancel</button>
              <button type="button" disabled={driveBusy} onClick={async () => {
                setDriveBusy(true);
                try {
                  await p.onRestoreProjectFromGoogleDrive(restorePreview.blob, restorePreview.name);
                  setRestorePreview(null);
                } catch (error) { say(error); }
                finally { setDriveBusy(false); }
              }} className={`${btn} bg-[#FF4D33] disabled:opacity-60`}>
                {driveBusy ? 'Restoring...' : 'Restore as new project'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import type {
  DriveFileRecord,
  PluginItem,
  StudioProject,
} from '../types/studio';
import { createInitialProject } from './initialProject';

const LS_PROJECTS_KEY = 'venoxal_studio_projects_v2';
const LS_LEGACY_KEY = 'venoxal_studio_project_v1';
const LS_PLUGINS_KEY = 'venoxal_studio_plugins_v1';
const DB_NAME = 'VenoxalStudioDB';
const DB_VERSION = 3;
const PROJECTS_STORE = 'projects';
const DRIVE_META_STORE = 'drive_meta';
const DRIVE_BLOBS_STORE = 'drive_blobs';

export function openStudioDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
          db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(DRIVE_META_STORE)) {
          db.createObjectStore(DRIVE_META_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(DRIVE_BLOBS_STORE)) {
          db.createObjectStore(DRIVE_BLOBS_STORE);
        }
        if (!db.objectStoreNames.contains('media_assets')) {
          db.createObjectStore('media_assets', { keyPath: 'id' }); // see assetStore.ts
        }
      };
      req.onsuccess = () => {
        // a newer version of the app in another tab may upgrade the database
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function hydrateProject(raw: Partial<StudioProject>): StudioProject {
  const defaults = createInitialProject();
  return {
    ...defaults,
    ...raw,
    category: raw.category || 'video',
    filterIntensity:
      typeof raw.filterIntensity === 'number'
        ? raw.filterIntensity
        : defaults.filterIntensity,
    adjustments: { ...defaults.adjustments, ...(raw.adjustments || {}) },
    effects: { ...defaults.effects, ...(raw.effects || {}) },
    chromaKey: { ...defaults.chromaKey, ...(raw.chromaKey || {}) },
    exportSettings: { ...defaults.exportSettings, ...(raw.exportSettings || {}) },
    preferences: { ...defaults.preferences, ...(raw.preferences || {}) },
    scene3D: raw.scene3D
      ? {
          ...defaults.scene3D,
          ...raw.scene3D,
          shadingMode: raw.scene3D.shadingMode || 'rendered',
          showGrid: raw.scene3D.showGrid ?? true,
          showAxes: raw.scene3D.showAxes ?? true,
          props: Array.isArray(raw.scene3D.props)
            ? raw.scene3D.props
            : defaults.scene3D.props,
        }
      : {
          ...defaults.scene3D,
          shadingMode: 'rendered',
          showGrid: true,
          showAxes: true,
        },
  };
}

export function createStarterProjects(): StudioProject[] {
  const now = Date.now();
  const main = hydrateProject(createInitialProject());

  const reelsBase = hydrateProject(createInitialProject());
  const reels: StudioProject = {
    ...reelsBase,
    id: 'proj_reels_neon_02',
    title: 'Neon_Cyber_Reels',
    category: 'video',
    activeFilterPreset: 'cyberpunk',
    adjustments: {
      exposure: 4,
      contrast: 28,
      saturation: 36,
      highlights: 18,
      shadows: -18,
      temperature: -34,
      sharpen: 22,
    },
    exportSettings: {
      ...reelsBase.exportSettings,
      aspectRatio: '9:16',
      frameRate: 60,
      resolution: '1080p',
    },
    updatedAt: now - 1000 * 60 * 42,
  };

  const forestBase = hydrateProject(createInitialProject());
  const forest3D: StudioProject = {
    ...forestBase,
    id: 'proj_blender_forest_03',
    title: 'Blender_3D_Sakura_Forest',
    category: '3d',
    scene3D: {
      lightingMood: 'misty-dawn',
      cameraPreset: 'aerial',
      shadingMode: 'rendered',
      showGrid: true,
      showAxes: true,
      sunElevation: 38,
      fogDensity: 28,
      autoOrbit: false,
      props: [
        ...forestBase.scene3D.props,
        {
          id: 'prop_tree_sakura_1',
          kind: 'sakura-tree',
          name: 'Sakura Tree',
          visible: true,
          x: -3.2,
          y: 0,
          z: -1.8,
          scale: 1.15,
          rotationY: 20,
          roughness: 0.72,
          metalness: 0.05,
          accentColor: '#F9A8D4',
        },
        {
          id: 'prop_tree_pine_1',
          kind: 'pine-tree',
          name: 'Alpine Pine Tree',
          visible: true,
          x: 3.1,
          y: 0,
          z: -2.2,
          scale: 1.1,
          rotationY: -15,
          roughness: 0.85,
          metalness: 0.02,
          accentColor: '#2D6A4F',
        },
      ],
    },
    updatedAt: now - 1000 * 60 * 180,
  };

  return [main, reels, forest3D];
}

export function loadAllProjects(): StudioProject[] {
  try {
    const raw = localStorage.getItem(LS_PROJECTS_KEY);
    if (raw) {
      const list = JSON.parse(raw) as Partial<StudioProject>[];
      if (Array.isArray(list) && list.length > 0) {
        return list.map(hydrateProject);
      }
    }
    // Migrate legacy single project if present
    const legacy = localStorage.getItem(LS_LEGACY_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as Partial<StudioProject>;
      if (parsed && Array.isArray(parsed.tracks)) {
        const starters = createStarterProjects();
        const migrated = [hydrateProject(parsed), ...starters.slice(1)];
        localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(migrated));
        return migrated;
      }
    }
  } catch {
    // Fallback to starters
  }
  return createStarterProjects();
}

export function saveProjectsListSync(projects: StudioProject[]): void {
  try {
    localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(projects));
  } catch {
    // Quota fallback
  }
}

export async function saveProjectLocally(project: StudioProject): Promise<boolean> {
  const payload = { ...project, updatedAt: Date.now() };
  try {
    const existing = loadAllProjects();
    const idx = existing.findIndex((p) => p.id === payload.id);
    const next =
      idx >= 0
        ? existing.map((p) => (p.id === payload.id ? payload : p))
        : [payload, ...existing];
    saveProjectsListSync(next);
  } catch {
    // ignore
  }

  try {
    const db = await openStudioDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(PROJECTS_STORE, 'readwrite');
        tx.objectStore(PROJECTS_STORE).put(payload);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
    }
    return true;
  } catch {
    return true;
  }
}

export function loadProjectFromLocalStorage(): StudioProject | null {
  const all = loadAllProjects();
  return all[0] || null;
}

export async function clearSavedProject(): Promise<void> {
  try {
    localStorage.removeItem(LS_PROJECTS_KEY);
    localStorage.removeItem(LS_LEGACY_KEY);
  } catch {
    // ignore
  }
  try {
    const db = await openStudioDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(PROJECTS_STORE, 'readwrite');
        tx.objectStore(PROJECTS_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
    }
  } catch {
    // ignore
  }
}

// ============================================================================
// CLOUD DRIVE & 3D ASSET LIBRARY PERSISTENT STORAGE (IndexedDB Blobs + Meta)
// ============================================================================

/** Simple shapes the app draws itself. There is no file behind them, so no size and no download. */
export function getBuiltInDriveAssets(): DriveFileRecord[] {
  const shapes = [['sakura-tree', 'Blossom tree'], ['pine-tree', 'Pine tree'], ['torii-gate', 'Torii gate'], ['cinema-camera', 'Film camera']] as const;
  return shapes.map(([kind, name]) => ({ id: `builtin_3d_${kind}`, name, category: '3d-model' as const, mimeType: '', sizeBytes: 0, createdAt: 0, formatTag: 'SHAPE', builtInPropKind: kind, builtIn: true }));
}

export async function listDriveFiles(): Promise<DriveFileRecord[]> {
  const builtIns = getBuiltInDriveAssets();
  const db = await openStudioDb();
  if (!db) return builtIns;

  const stored = await new Promise<DriveFileRecord[]>((resolve) => {
    try {
      const tx = db.transaction(DRIVE_META_STORE, 'readonly');
      const req = tx.objectStore(DRIVE_META_STORE).getAll();
      req.onsuccess = () => resolve((req.result as DriveFileRecord[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  db.close();

  const sortedStored = stored.sort((a, b) => b.createdAt - a.createdAt);
  return [...sortedStored, ...builtIns];
}

export async function saveDriveFile(
  record: DriveFileRecord,
  blob: Blob
): Promise<DriveFileRecord> {
  const db = await openStudioDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([DRIVE_META_STORE, DRIVE_BLOBS_STORE], 'readwrite');
        tx.objectStore(DRIVE_META_STORE).put(record);
        tx.objectStore(DRIVE_BLOBS_STORE).put(blob, record.id);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(new Error(`"${record.name}" could not be saved on this device (${tx.error?.message ?? 'not enough free space'}).`));
      });
    } finally {
      db.close();
    }
  }
  return record;
}

export async function getDriveFileBlob(id: string): Promise<Blob | null> {
  const db = await openStudioDb();
  if (!db) return null;
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(DRIVE_BLOBS_STORE, 'readonly');
      const req = tx.objectStore(DRIVE_BLOBS_STORE).get(id);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  db.close();
  return blob;
}

export async function deleteDriveFile(id: string): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([DRIVE_META_STORE, DRIVE_BLOBS_STORE], 'readwrite');
      tx.objectStore(DRIVE_META_STORE).delete(id);
      tx.objectStore(DRIVE_BLOBS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// ============================================================================
// APP PLUGIN & CLOUD CONNECTOR REGISTRY
// ============================================================================

/** Built-in tools and external connections, with setup needs stated honestly. */
export function getDefaultPlugins(): PluginItem[] {
  const part = (id: string, name: string, description: string, targetView: PluginItem['targetView']): PluginItem => ({ id, name, provider: 'Part of the app', category: 'effects', description, version: '', installed: true, enabled: true, statusLabel: 'Built in', targetView });
  const link = (id: string, name: string, description: string, statusLabel: string): PluginItem => ({ id, name, provider: 'Connection', category: 'connectors', description, version: '', installed: true, enabled: true, statusLabel });
  return [
    part('part_scenes', 'Scenes and maps', 'Ready-made maps, charts and text scenes: fill in words and numbers, look, add to the video.', 'scenes'),
    part('part_library', 'Library', '3D models, music, sounds, voices, pictures and videos, with the credit each one needs.', 'cloud-drive'),
    part('part_3d', '3D studio', 'Place your own GLB, OBJ or FBX models and shapes in a small stage and use it in the video.', 'blender-3d'),
    part('part_tools', 'Video analyzer, backgrounds and sound maker', 'Measure a video, draw backgrounds and thumbnails, make simple music and sounds.', 'tools-hub'),
    part('part_looks', 'Colour looks', 'Filters, film grain and colour curves in the video editor.', 'video-editor'),
    link('link_claude', 'Claude MCP', 'Connect a supported Claude client to this app server to edit projects. The browser prompts are helpers, not an MCP connection. Setup: docs/claude-mcp.md.', 'MCP setup required'),
    link('link_youtube', 'YouTube upload', 'Optional YouTube OAuth setup is required. Claude prepares title, text and tags, shows them to you, and uploads only after your yes.', 'Google authorization required'),
    link('link_cloudflare', 'Cloudflare Quick Tunnel', 'Already available through `npm run share`: creates a temporary public link to the app and exports. Anyone with the link can open the app while it runs; the MCP and browser-bridge endpoints remain local-only.', 'Built-in share; not MCP'),
    link('link_canva', 'Canva (optional external MCP)', 'Canva is not directly connected to Venoxal. If your Claude client has Canva MCP configured, it can be used separately; import Canva exports into Venoxal. Venoxal already makes thumbnails without Canva.', 'External client only'),
    link('link_stock', 'Free stock media and music', 'Pexels/Pixabay stock search needs an optional free API key. Openverse music search needs no key. Claude can search, import and keep asset credits.', 'Optional keys; Openverse is key-free'),
  ];
}

/** the parts above plus notes somebody saved earlier as "custom plugins" (these were never connected to anything) */
export function loadPlugins(): PluginItem[] {
  let own: PluginItem[] = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_PLUGINS_KEY) ?? '[]') as PluginItem[];
    if (Array.isArray(parsed)) own = parsed.filter((p) => p?.id?.startsWith('plugin_custom_')).map((p) => ({ ...p, statusLabel: 'Only a note, not connected' }));
  } catch {
    // ignore
  }
  return [...getDefaultPlugins(), ...own];
}

export function savePlugins(plugins: PluginItem[]): void {
  try {
    localStorage.setItem(LS_PLUGINS_KEY, JSON.stringify(plugins));
  } catch {
    // ignore
  }
}

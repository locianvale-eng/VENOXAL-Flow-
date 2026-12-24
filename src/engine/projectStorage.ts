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

export function getBuiltInDriveAssets(): DriveFileRecord[] {
  const baseTs = Date.now() - 86400000;
  return [
    {
      id: 'builtin_3d_sakura_tree',
      name: 'Sakura_Blossom_Tree_3D.glb',
      category: '3d-model',
      mimeType: 'model/gltf-binary',
      sizeBytes: 1_840_000,
      createdAt: baseTs,
      formatTag: '3D TREE',
      builtInPropKind: 'sakura-tree',
      builtIn: true,
    },
    {
      id: 'builtin_3d_pine_tree',
      name: 'Alpine_Pine_Tree_3D.glb',
      category: '3d-model',
      mimeType: 'model/gltf-binary',
      sizeBytes: 1_420_000,
      createdAt: baseTs + 1000,
      formatTag: '3D TREE',
      builtInPropKind: 'pine-tree',
      builtIn: true,
    },
    {
      id: 'builtin_3d_torii',
      name: 'Shrine_Torii_Gate_PBR.glb',
      category: '3d-model',
      mimeType: 'model/gltf-binary',
      sizeBytes: 2_310_000,
      createdAt: baseTs + 2000,
      formatTag: '3D PBR',
      builtInPropKind: 'torii-gate',
      builtIn: true,
    },
    {
      id: 'builtin_3d_camera',
      name: 'Cinema_Camera_Rig_3D.glb',
      category: '3d-model',
      mimeType: 'model/gltf-binary',
      sizeBytes: 1_190_000,
      createdAt: baseTs + 3000,
      formatTag: '3D RIG',
      builtInPropKind: 'cinema-camera',
      builtIn: true,
    },
  ];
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

export function getDefaultPlugins(): PluginItem[] {
  return [
    {
      id: 'plugin_blender_bridge',
      name: 'Blender 3D GLB/OBJ Bridge',
      provider: 'Venoxal 3D Engine',
      category: '3d-blender',
      description: 'Import custom .GLB/.GLTF/.OBJ models, 3D trees, wireframe shading, and capture renders directly to tracks.',
      version: '2.4.0',
      installed: true,
      enabled: true,
      statusLabel: 'Active',
      targetView: 'blender-3d',
    },
    {
      id: 'plugin_cloud_drive',
      name: 'Venoxal Cloud Drive & Sync',
      provider: 'Venoxal Storage',
      category: 'cloud',
      description: 'Persistent Drive vault for uploaded videos, photos, audio stems, and 3D assets across editing sessions.',
      version: '1.9.2',
      installed: true,
      enabled: true,
      statusLabel: 'Synced',
      targetView: 'cloud-drive',
    },
    {
      id: 'plugin_video_analyzer',
      name: 'Smart Video Analyzer Pro',
      provider: 'Venoxal Vision',
      category: 'ai',
      description: 'Analyze luminance, color palette, beat intervals, scene pacing, and shot cuts on uploaded videos or projects.',
      version: '1.5.0',
      installed: true,
      enabled: true,
      statusLabel: 'Active',
      targetView: 'tools-hub',
    },
    {
      id: 'plugin_photo_gen',
      name: 'Studio Backdrop & Photo Generator',
      provider: 'Venoxal Art',
      category: 'ai',
      description: 'Generate high-resolution stylized backdrops, thumbnails, and posters ready for Photo Editor or Video PIP.',
      version: '1.4.1',
      installed: true,
      enabled: true,
      statusLabel: 'Ready',
      targetView: 'tools-hub',
    },
    {
      id: 'plugin_audio_synth',
      name: 'Procedural Audio & WAV Synth',
      provider: 'Venoxal Sound Lab',
      category: 'effects',
      description: 'Synthesize royalty-free BGM tracks and SFX directly into downloadable WAV files and timeline audio clips.',
      version: '2.0.1',
      installed: true,
      enabled: true,
      statusLabel: 'Active',
      targetView: 'tools-hub',
    },
    {
      id: 'plugin_cloud_ai_connector',
      name: 'Cloud AI App Connector',
      provider: 'External Ecosystem',
      category: 'connectors',
      description: 'Connect external creative apps, webhook pipelines, and future cloud AI endpoints cleanly into Venoxal Flow.',
      version: '1.0.0',
      installed: false,
      enabled: false,
      endpointUrl: 'https://api.venoxal.example/v1/hook',
      statusLabel: 'Available',
    },
    {
      id: 'plugin_premiere_xml',
      name: 'Premiere Pro & CapCut EDL Bridge',
      provider: 'Open Timeline IO',
      category: 'connectors',
      description: 'Export and exchange multi-track edit decision lists (EDL/JSON) between desktop and mobile studios.',
      version: '1.2.4',
      installed: false,
      enabled: false,
      statusLabel: 'Available',
    },
    {
      id: 'plugin_cinema_luts',
      name: 'Cinema 4K LUT & Grain Pack',
      provider: 'Venoxal Color',
      category: 'effects',
      description: 'Anamorphic film stock looks, halation bloom, and precision 32-bit color curves for grading panels.',
      version: '3.1.0',
      installed: true,
      enabled: true,
      statusLabel: 'Active',
      targetView: 'video-editor',
    },
  ];
}

export function loadPlugins(): PluginItem[] {
  try {
    const raw = localStorage.getItem(LS_PLUGINS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PluginItem[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return getDefaultPlugins();
}

export function savePlugins(plugins: PluginItem[]): void {
  try {
    localStorage.setItem(LS_PLUGINS_KEY, JSON.stringify(plugins));
  } catch {
    // ignore
  }
}

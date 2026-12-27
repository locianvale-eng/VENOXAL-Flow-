export interface GoogleDriveStatus {
  configured: boolean;
  connected: boolean;
  clientFile?: string;
  folder: string;
  next: string;
}

export interface GoogleDriveBackup {
  id: string;
  name: string;
  size: number;
  modifiedTime: string;
}

export type GoogleDriveAutoInterval = 5 | 15 | 30 | 60;
export interface GoogleDriveAutoConfig {
  enabled: boolean;
  intervalMinutes: GoogleDriveAutoInterval;
}

export type GoogleDriveRetentionCount = 5 | 10 | 20 | 50;

export function getGoogleDriveRetentionCount(): GoogleDriveRetentionCount {
  const raw = Number(localStorage.getItem('venoxal_google_drive_keep') || 10);
  return [5, 10, 20, 50].includes(raw) ? raw as GoogleDriveRetentionCount : 10;
}

export function setGoogleDriveRetentionCount(count: GoogleDriveRetentionCount): void {
  localStorage.setItem('venoxal_google_drive_keep', String(count));
  window.dispatchEvent(new CustomEvent('venoxal:drive-retention', { detail: count }));
}

export const getGoogleDriveAutoConfig = (): GoogleDriveAutoConfig => {
  try {
    const raw = JSON.parse(localStorage.getItem('venoxal_google_drive_auto') || '{}') as Partial<GoogleDriveAutoConfig>;
    return {
      enabled: raw.enabled === true,
      intervalMinutes: [5, 15, 30, 60].includes(raw.intervalMinutes as number)
        ? raw.intervalMinutes as GoogleDriveAutoInterval
        : 15,
    };
  } catch {
    return { enabled: false, intervalMinutes: 15 };
  }
};

export function setGoogleDriveAutoConfig(config: GoogleDriveAutoConfig): void {
  localStorage.setItem('venoxal_google_drive_auto', JSON.stringify(config));
  window.dispatchEvent(new CustomEvent('venoxal:drive-auto-config', { detail: config }));
}

async function jsonResponse<T>(responsePromise: Promise<Response>): Promise<T> {
  const response = await responsePromise;
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error((body as { error?: string }).error || `Google Drive request failed (${response.status}).`);
  return body;
}

export async function googleDriveStatus(): Promise<GoogleDriveStatus> {
  return jsonResponse(fetch('/api/drive/status'));
}

export async function connectGoogleDrive(): Promise<{ opened: boolean; signInUrl: string }> {
  return jsonResponse(fetch('/api/drive/connect', { method: 'POST' }));
}

export async function disconnectGoogleDrive(): Promise<void> {
  await jsonResponse(fetch('/api/drive/disconnect', { method: 'POST' }));
}

export async function listGoogleDriveBackups(): Promise<GoogleDriveBackup[]> {
  const body = await jsonResponse<{ files: GoogleDriveBackup[] }>(fetch('/api/drive/files'));
  return body.files;
}

export async function uploadGoogleDriveBackup(name: string, blob: Blob, projectId?: string): Promise<GoogleDriveBackup> {
  const body = await jsonResponse<{ file: GoogleDriveBackup }>(fetch(
    `/api/drive/backup?name=${encodeURIComponent(name)}${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}`,
    { method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: blob },
  ));
  return body.file;
}

export async function downloadGoogleDriveBackup(id: string): Promise<Blob> {
  const response = await fetch(`/api/drive/download/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error((await response.json().catch(() => ({})) as { error?: string }).error || 'Google Drive download failed.');
  return response.blob();
}

export async function deleteGoogleDriveBackup(id: string): Promise<void> {
  await jsonResponse(fetch(`/api/drive/files/${encodeURIComponent(id)}`, { method: 'DELETE' }));
}

export async function cleanupGoogleDriveBackups(keep: GoogleDriveRetentionCount): Promise<{ deleted: number; kept: number }> {
  return jsonResponse(fetch(`/api/drive/cleanup?keep=${keep}`, { method: 'POST' }));
}

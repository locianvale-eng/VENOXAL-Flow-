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

export async function uploadGoogleDriveBackup(name: string, blob: Blob): Promise<GoogleDriveBackup> {
  const body = await jsonResponse<{ file: GoogleDriveBackup }>(fetch(
    `/api/drive/backup?name=${encodeURIComponent(name)}`,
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

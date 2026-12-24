import { IMPORT_ACCEPT } from '../engine/mediaImport';
import { MODEL_ACCEPT } from '../engine/modelLoader';
import React, { useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Box,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Palette,
  Search,
  Trash2,
  Trees,
  Upload,
} from 'lucide-react';
import type { DriveCategory, DriveFileRecord } from '../types/studio';
import { formatBytes } from '../engine/projectStorage';

interface CloudDriveViewProps {
  files: DriveFileRecord[];
  onUploadMediaFiles: (files: FileList) => void;
  onUpload3DModelFiles: (files: FileList) => void;
  onSpawn3DAsset: (file: DriveFileRecord) => void;
  onOpenPhotoInEditor: (file: DriveFileRecord) => void;
  onAddMediaToVideo: (file: DriveFileRecord) => void;
  onDownloadFile: (file: DriveFileRecord) => void;
  onDeleteFile: (id: string) => void;
}

const VAULT_CAPACITY_BYTES = 500 * 1024 * 1024; // 500 MB local vault quota visual

export const CloudDriveView: React.FC<CloudDriveViewProps> = ({
  files,
  onUploadMediaFiles,
  onUpload3DModelFiles,
  onSpawn3DAsset,
  onOpenPhotoInEditor,
  onAddMediaToVideo,
  onDownloadFile,
  onDeleteFile,
}) => {
  const [category, setCategory] = useState<'all' | DriveCategory>('all');
  const [query, setQuery] = useState('');
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const model3DInputRef = useRef<HTMLInputElement | null>(null);

  const totalUsedBytes = useMemo(
    () => files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0),
    [files]
  );
  const usedPct = Math.min(100, Math.max(2, Math.round((totalUsedBytes / VAULT_CAPACITY_BYTES) * 100)));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return files.filter((f) => {
      if (category !== 'all' && f.category !== category) return false;
      if (q && !f.name.toLowerCase().includes(q) && !(f.formatTag || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [files, category, query]);

  const counts = useMemo(
    () => ({
      all: files.length,
      '3d-model': files.filter((f) => f.category === '3d-model').length,
      video: files.filter((f) => f.category === 'video').length,
      photo: files.filter((f) => f.category === 'photo').length,
      audio: files.filter((f) => f.category === 'audio').length,
    }),
    [files]
  );

  return (
    <div
      data-testid="cloud-drive-view"
      className="flex-1 min-h-0 flex flex-col bg-[#090A0E] text-white overflow-hidden"
    >
      <input
        ref={mediaInputRef}
        type="file"
        multiple
        accept={IMPORT_ACCEPT}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onUploadMediaFiles(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={model3DInputRef}
        type="file"
        multiple
        accept={MODEL_ACCEPT}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onUpload3DModelFiles(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Top Drive Header */}
      <div className="shrink-0 bg-[#101218] border-b border-[#222631] px-4 sm:px-6 py-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-[#FF4D33]" />
              <span>Venoxal Cloud Drive &amp; 3D Vault</span>
            </h1>
            <p className="text-xs text-[#8E95A5]">
              Persistent storage for videos, photos, audio tracks, 3D trees &amp; custom .GLB/.OBJ models
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => model3DInputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl bg-[#1A1E28] hover:bg-[#232836] border border-[#2E3444] text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Trees className="w-3.5 h-3.5 text-[#A855F7]" />
              <span>Upload 3D Model (.GLB/.OBJ)</span>
            </button>
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center gap-1.5 shadow-[0_0_16px_rgba(255,77,51,0.3)]"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Media</span>
            </button>
          </div>
        </div>

        {/* Storage Meter + Search */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-5 p-3 rounded-xl bg-[#151821] border border-[#232733]">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="font-semibold text-[#CBD5E1]">Drive Storage Vault</span>
              <span className="font-mono text-white">
                {formatBytes(totalUsedBytes)} / 500 MB
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#222631] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#FF4D33] to-[#F59E0B]"
                style={{ width: `${usedPct}%` }}
              />
            </div>
          </div>

          <div className="lg:col-span-7 relative">
            <Search className="w-4 h-4 text-[#8E95A5] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Drive files, 3D trees, GLB models, photos, audio..."
              className="w-full bg-[#151821] border border-[#262A34] focus:border-[#FF4D33] rounded-xl pl-10 pr-4 py-2.5 text-xs text-white outline-none"
            />
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: `All Files (${counts.all})` },
              { id: '3d-model', label: `3D Models & Trees (${counts['3d-model']})` },
              { id: 'video', label: `Videos (${counts.video})` },
              { id: 'photo', label: `Photos (${counts.photo})` },
              { id: 'audio', label: `Audio (${counts.audio})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                category === tab.id
                  ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                  : 'bg-[#151821] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4556]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Drive File Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 sm:p-6">
        {filtered.length === 0 ? (
          <div className="max-w-md mx-auto py-16 text-center space-y-3">
            <FolderOpen className="w-10 h-10 text-[#475569] mx-auto" />
            <div className="text-sm font-semibold text-white">No files match this filter</div>
            <p className="text-xs text-[#8E95A5]">
              Upload videos, photos, audio, or .GLB/.OBJ 3D assets to keep them stored persistently in your Drive vault.
            </p>
          </div>
        ) : (
          <div className="max-w-6xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {filtered.map((file) => {
              const Icon =
                file.category === '3d-model'
                  ? file.builtInPropKind?.includes('tree')
                    ? Trees
                    : Box
                  : file.category === 'video'
                    ? Film
                    : file.category === 'photo'
                      ? ImageIcon
                      : AudioLines;

              const badgeColor =
                file.category === '3d-model'
                  ? 'bg-[#A855F7]/20 text-[#C084FC]'
                  : file.category === 'video'
                    ? 'bg-[#FF4D33]/20 text-[#FF7864]'
                    : file.category === 'photo'
                      ? 'bg-[#38BDF8]/20 text-[#7DD3FC]'
                      : 'bg-[#10B981]/20 text-[#6EE7B7]';

              return (
                <div
                  key={file.id}
                  className="rounded-2xl bg-[#13161E] border border-[#232733] hover:border-[#394054] overflow-hidden flex flex-col transition-colors"
                >
                  {/* Visual Preview Area */}
                  <div className="h-32 bg-[#0C0E14] relative flex items-center justify-center overflow-hidden border-b border-[#1E222D]">
                    {file.previewDataUrl ? (
                      <img
                        src={file.previewDataUrl}
                        alt={file.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-[#8E95A5]">
                        <Icon className="w-8 h-8 text-[#CBD5E1]" />
                        <span className="text-[10px] font-mono uppercase tracking-wider">
                          {file.formatTag || file.category}
                        </span>
                      </div>
                    )}
                    <span
                      className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${badgeColor}`}
                    >
                      {file.formatTag || file.category}
                    </span>
                    {file.builtIn && (
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#181B24]/90 text-[#CBD5E1] border border-[#2C3242]">
                        Built-in
                      </span>
                    )}
                  </div>

                  {/* Metadata & Actions */}
                  <div className="p-3 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-white truncate" title={file.name}>
                        {file.name}
                      </div>
                      <div className="text-[11px] text-[#8E95A5] mt-0.5 flex items-center justify-between">
                        <span>{formatBytes(file.sizeBytes)}</span>
                        <span>{new Date(file.createdAt).toLocaleDateString()}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {file.category === '3d-model' && (
                        <button
                          type="button"
                          onClick={() => onSpawn3DAsset(file)}
                          className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#FF4D33] hover:bg-[#FF624A] text-[11px] font-bold text-white flex items-center justify-center gap-1"
                        >
                          <Box className="w-3 h-3" />
                          <span>Open in 3D</span>
                        </button>
                      )}

                      {file.category === 'photo' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenPhotoInEditor(file)}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-[#1D2230] hover:bg-[#272D3F] text-[11px] font-semibold text-white flex items-center justify-center gap-1"
                          >
                            <Palette className="w-3 h-3 text-[#38BDF8]" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddMediaToVideo(file)}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-[#FF4D33] hover:bg-[#FF624A] text-[11px] font-bold text-white flex items-center justify-center gap-1"
                          >
                            <Film className="w-3 h-3" />
                            <span>To Video</span>
                          </button>
                        </>
                      )}

                      {(file.category === 'video' || file.category === 'audio') && (
                        <button
                          type="button"
                          onClick={() => onAddMediaToVideo(file)}
                          className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#FF4D33] hover:bg-[#FF624A] text-[11px] font-bold text-white flex items-center justify-center gap-1"
                        >
                          <Film className="w-3 h-3" />
                          <span>Add to Timeline</span>
                        </button>
                      )}

                      {!file.builtIn && (
                        <>
                          <button
                            type="button"
                            onClick={() => onDownloadFile(file)}
                            aria-label={`Download ${file.name}`}
                            className="p-1.5 rounded-lg bg-[#1B1F2A] hover:bg-[#252B3B] text-[#CBD5E1]"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteFile(file.id)}
                            aria-label={`Delete ${file.name}`}
                            className="p-1.5 rounded-lg bg-[#1B1F2A] hover:bg-[#252B3B] text-[#FF6B57]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

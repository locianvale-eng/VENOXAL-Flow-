import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Settings,
  Upload,
  Check,
  Cloud,
} from 'lucide-react';
import type { ActiveScreen, SaveStatus } from '../types/studio';

interface TopHeaderProps {
  title: string;
  onTitleChange: (title: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  saveStatus: SaveStatus;
  activeScreen: ActiveScreen;
  onBack: () => void;
  onOpenSettings: () => void;
  onOpenExport: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  title,
  onTitleChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  saveStatus,
  activeScreen,
  onBack,
  onOpenSettings,
  onOpenExport,
}) => {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftTitle(title);
  }, [title]);

  useEffect(() => {
    if (isEditingTitle && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditingTitle]);

  const commitTitle = () => {
    const cleaned = draftTitle.trim();
    if (cleaned) {
      onTitleChange(cleaned);
    } else {
      setDraftTitle(title);
    }
    setIsEditingTitle(false);
  };

  return (
    <header className="shrink-0 bg-[#0F1115] border-b border-[#262A34] px-2.5 sm:px-5 py-2 flex items-center justify-between gap-2 z-30">
      {/* Left Zone: Back + Editable Title (full width on row 1) + Undo/Redo & Save Status (row 2) */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={onBack}
          aria-label={activeScreen === 'filters' ? 'Back to timeline' : 'Project menu'}
          className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-xl flex items-center justify-center text-[#E2E8F0] hover:bg-[#181B21] active:scale-95 transition-all"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="min-w-0 flex-1 flex flex-col">
          <div className="flex items-center gap-1.5 min-w-0">
            {isEditingTitle ? (
              <div className="flex items-center gap-1.5 w-full max-w-[240px]">
                <input
                  ref={inputRef}
                  type="text"
                  aria-label="Project title"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTitle();
                    if (e.key === 'Escape') {
                      setDraftTitle(title);
                      setIsEditingTitle(false);
                    }
                  }}
                  className="bg-[#181B21] border border-[#FF4D33] rounded-md px-2 py-0.5 text-sm font-semibold text-white outline-none w-full"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={commitTitle}
                  aria-label="Save project title"
                  className="h-6 w-6 shrink-0 rounded bg-[#FF4D33] text-white flex items-center justify-center"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsEditingTitle(true)}
                title="Click to rename project"
                className="text-left text-[14px] sm:text-base font-semibold text-white tracking-tight truncate max-w-full hover:text-[#FF7864] transition-colors"
              >
                {title}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5 sm:gap-4 mt-0.5">
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                aria-label="Undo"
                title="Undo (Ctrl+Z)"
                className={`p-1 rounded-md transition-colors ${
                  canUndo
                    ? 'text-[#CBD5E1] hover:text-white hover:bg-[#181B21]'
                    : 'text-[#475569] cursor-not-allowed'
                }`}
              >
                <Undo2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                aria-label="Redo"
                title="Redo (Ctrl+Shift+Z)"
                className={`p-1 rounded-md transition-colors ${
                  canRedo
                    ? 'text-[#CBD5E1] hover:text-white hover:bg-[#181B21]'
                    : 'text-[#475569] cursor-not-allowed'
                }`}
              >
                <Redo2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>

            <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs text-[#8E95A5] whitespace-nowrap truncate">
              <Cloud className="w-3 h-3 text-[#8E95A5] hidden sm:inline shrink-0" />
              {saveStatus.label}
            </span>
          </div>
        </div>
      </div>

      {/* Right Zone: Settings + Export CTA */}
      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Project and export settings"
          title="Export & Project Settings"
          className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl flex items-center justify-center text-[#CBD5E1] hover:text-white hover:bg-[#181B21] active:scale-95 transition-all"
        >
          <Settings className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="h-9 sm:h-10 px-3 sm:px-5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] active:scale-[0.98] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 sm:gap-2 shadow-[0_0_20px_rgba(255,77,51,0.32)] transition-all whitespace-nowrap shrink-0"
        >
          <span>Export</span>
          <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
      </div>
    </header>
  );
};

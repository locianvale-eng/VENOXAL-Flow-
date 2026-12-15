import React from 'react';
import {
  Scissors,
  SlidersHorizontal,
  Gauge,
  Diamond,
  Layers,
  Type,
  AudioLines,
  Wand2,
  Palette,
} from 'lucide-react';
import type { ActiveScreen, BottomToolId } from '../types/studio';

interface BottomToolbarProps {
  activeScreen: ActiveScreen;
  activeTool: BottomToolId | null;
  onSelectTool: (tool: BottomToolId) => void;
}

const TOOLS: Array<{ id: BottomToolId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'split', label: 'Split', icon: Scissors },
  { id: 'trim', label: 'Trim', icon: SlidersHorizontal },
  { id: 'speed', label: 'Speed', icon: Gauge },
  { id: 'keyframe', label: 'Keyframe', icon: Diamond },
  { id: 'overlay', label: 'Overlay', icon: Layers },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'audio', label: 'Audio', icon: AudioLines },
  { id: 'effects', label: 'Effects', icon: Wand2 },
  { id: 'filters', label: 'Filters', icon: Palette },
];

export const BottomToolbar: React.FC<BottomToolbarProps> = ({
  activeScreen,
  activeTool,
  onSelectTool,
}) => {
  return (
    <nav
      aria-label="Editing tools"
      className="shrink-0 bg-[#12141A] border-t border-[#262A34] px-1 sm:px-4 py-1.5 z-30"
    >
      <div className="grid grid-cols-9 lg:flex lg:items-center lg:justify-center lg:gap-4">
        {TOOLS.map((tool) => {
          const Icon = tool.icon;
          const isActive =
            activeTool === tool.id ||
            (activeScreen === 'filters' && tool.id === 'filters' && activeTool !== 'effects') ||
            (activeScreen === 'filters' && tool.id === 'effects' && activeTool === 'effects');

          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              aria-pressed={isActive}
              className={`min-h-[46px] px-0.5 sm:px-3 py-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                isActive
                  ? 'text-[#FF4D33] bg-[#FF4D33]/10'
                  : 'text-[#CBD5E1] hover:text-white hover:bg-[#1B1F27]'
              }`}
            >
              <Icon className="w-[18px] h-[18px] sm:w-[19px] sm:h-[19px]" />
              <span className="text-[9.5px] sm:text-[11px] font-medium whitespace-nowrap leading-none">
                {tool.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

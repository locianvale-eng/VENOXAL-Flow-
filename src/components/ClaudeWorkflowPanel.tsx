import { useState } from 'react';
import { Copy, ExternalLink, Sparkles, X } from 'lucide-react';

interface ClaudeWorkflowPanelProps {
  projectTitle: string;
  onClose: () => void;
}

const workflows = [
  {
    title: 'Geography explainer',
    description: 'Map-led story with accurate places, narration and captions.',
    prompt:
      'Use Venoxal MCP to make a polished geography explainer about [PLACE OR TOPIC] for a YouTube audience. First inspect available scenes and assets. Build a clear story with map-led scenes, accurate place names and no invented statistics; use available narration, captions, music and titles. Keep the visual style consistent. Before rendering, use audit_geo_claims with checkCurrentProject=true, source URLs, evidence excerpts, data years and narration times. Fix any citation or map-alignment issues, then review the video and show me a preview before making a full export. Include asset credits. The audit checks supplied evidence and declared project scene alignment; it does not inspect rendered pixels or independently verify facts.',
  },
  {
    title: 'Make a video from my files',
    description: 'Find local clips, assemble a cut and check it before export.',
    prompt:
      'Use Venoxal MCP. List the media files in [FOLDER], import the selected footage and music, and make a polished [REEL / YOUTUBE VIDEO] about [TOPIC]. Keep the story easy to follow, add readable captions and a suitable title, then review the whole video and fix any problems. Show me a preview and wait for my approval before the full export.',
  },
  {
    title: 'Review this project',
    description: 'Check pacing, picture, sound and captions in the open project.',
    prompt:
      'Use Venoxal MCP to inspect the open project “{projectTitle}”. Check the timeline, review the full video, inspect a contact sheet and audio overview, and apply only the fixes you can justify. Do not remove or replace my media. Show me what changed and a preview; do not make a full export until I approve.',
  },
];

export function ClaudeWorkflowPanel({ projectTitle, onClose }: ClaudeWorkflowPanelProps) {
  const [selectedPrompt, setSelectedPrompt] = useState('');
  const [copyStatus, setCopyStatus] = useState('');

  const copyPrompt = async (prompt: string) => {
    const readyPrompt = prompt.replaceAll('{projectTitle}', projectTitle);
    setSelectedPrompt(readyPrompt);
    try {
      await navigator.clipboard.writeText(readyPrompt);
      setCopyStatus('Prompt copied. Paste it into your Claude chat.');
    } catch {
      setCopyStatus('Clipboard access is unavailable. Select and copy the prompt below.');
    }
  };

  return (
    <aside
      id="claude-workflow-panel"
      aria-label="Claude video workflows"
      className="fixed inset-x-0 bottom-[60px] z-40 flex max-h-[72dvh] flex-col border-t border-[#2A3242] bg-[#10141C] shadow-2xl lg:relative lg:inset-auto lg:z-20 lg:h-full lg:max-h-none lg:w-[340px] lg:shrink-0 lg:border-l lg:border-t-0"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#232A36] px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sparkles className="h-4 w-4 text-[#54C8E8]" />
            Claude workflows
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-[#9AA6B8]">
            Ready-to-copy requests for common video tasks.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Claude workflows"
          className="rounded-lg p-1.5 text-[#9AA6B8] hover:bg-[#202633] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 studio-scroll">
        {workflows.map((workflow) => {
          const prompt = workflow.prompt.replaceAll('{projectTitle}', projectTitle);
          return (
            <section
              key={workflow.title}
              className="rounded-xl border border-[#293244] bg-[#151B25] p-3"
            >
              <h3 className="text-xs font-semibold text-white">{workflow.title}</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[#9AA6B8]">
                {workflow.description}
              </p>
              <button
                type="button"
                onClick={() => void copyPrompt(prompt)}
                className="mt-3 inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#31516A] bg-[#112634] px-2.5 text-[11px] font-semibold text-[#8BE0F6] transition-colors hover:bg-[#17374A]"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy request
              </button>
            </section>
          );
        })}

        {selectedPrompt && (
          <div className="space-y-2 rounded-xl border border-[#293244] bg-[#0C1118] p-3">
            <p role="status" aria-live="polite" className="text-[11px] text-[#9AA6B8]">
              {copyStatus}
            </p>
            <textarea
              aria-label="Selected Claude request"
              readOnly
              value={selectedPrompt}
              rows={6}
              onFocus={(event) => event.currentTarget.select()}
              className="w-full resize-y rounded-lg border border-[#293244] bg-[#10141C] p-2 text-[11px] leading-relaxed text-[#D7DFEA] outline-none focus:border-[#54C8E8]"
            />
          </div>
        )}
      </div>

      <div className="border-t border-[#232A36] px-4 py-3">
        <p className="text-[10px] leading-relaxed text-[#8793A6]">
          Claude ko project par kaam karne ke liye MCP connection chahiye. Hosted Claude ko secure,
          reachable MCP server ki zaroorat hoti hai; local setup aur connection details:
        </p>
        <a
          href="https://github.com/locianvale-eng/VENOXAL-Flow-/blob/main/docs/claude-mcp.md"
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#8BE0F6] hover:text-white"
        >
          MCP setup guide <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </aside>
  );
}

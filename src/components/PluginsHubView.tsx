import React from 'react';
import { ArrowRight, Link2, Trash2 } from 'lucide-react';
import type { AppView, PluginItem } from '../types/studio';

/** What the app can do and what it can be connected to. Only things that really work are listed. */
export function PluginsHubView({ plugins, onUpdatePlugins, onLaunchView, onNotify }: { plugins: PluginItem[]; onUpdatePlugins: (p: PluginItem[]) => void; onLaunchView: (v: AppView) => void; onNotify: (m: string) => void }) {
  return (
    <div data-testid="plugins-hub-view" className="flex-1 min-h-0 overflow-y-auto studio-scroll bg-[#090A0E] text-white">
      <div className="px-4 sm:px-6 py-4 bg-[#101218] border-b border-[#222631]">
        <h1 className="text-lg font-bold">Tools and connections</h1>
        <p className="text-xs text-[#A6AEBF] mt-0.5">
          Built-in tools work locally. External services may need their own account, setup or API key.
        </p>
      </div>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-4">
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs leading-relaxed text-amber-100">
          <strong>Cloudflare safety:</strong> the share link is public to anyone who has it while the
          tunnel is running. The app keeps MCP and browser-control routes local-only by default;
          do not enable remote MCP without authentication.
        </div>
      </div>
      <ul className="max-w-3xl mx-auto divide-y divide-[#1C202B]">
        {plugins.map((p) => (
          <li key={p.id} className="px-4 sm:px-6 py-3.5 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold">{p.name}</div>
              <p className="text-xs text-[#A6AEBF] mt-0.5 break-words">{p.description}</p>
              {p.category === 'connectors' && (
                <p className="text-xs text-[#8E95A5] mt-1 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  {p.statusLabel}
                </p>
              )}
            </div>
            {p.targetView && <button type="button" onClick={() => onLaunchView(p.targetView!)} aria-label={`Open ${p.name}`} className="w-11 h-11 shrink-0 rounded-xl bg-[#1D2230] flex items-center justify-center"><ArrowRight className="w-4 h-4" /></button>}
            {p.id.startsWith('plugin_custom_') && <button type="button" onClick={() => { onUpdatePlugins(plugins.filter((x) => x.id !== p.id)); onNotify(`Removed "${p.name}"`); }} aria-label={`Remove ${p.name}`} className="w-11 h-11 shrink-0 rounded-xl bg-[#1D2230] text-[#FF7864] flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

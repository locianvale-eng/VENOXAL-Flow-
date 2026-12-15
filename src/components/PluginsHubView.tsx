import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Plug,
  Plus,
  Puzzle,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import type { AppView, PluginCategory, PluginItem } from '../types/studio';

interface PluginsHubViewProps {
  plugins: PluginItem[];
  onUpdatePlugins: (next: PluginItem[]) => void;
  onLaunchView: (view: AppView) => void;
  onNotify: (msg: string) => void;
}

const CATEGORIES: Array<{ id: 'all' | PluginCategory; label: string }> = [
  { id: 'all', label: 'All Plugins' },
  { id: 'ai', label: 'AI & Smart Tools' },
  { id: '3d-blender', label: '3D & Blender' },
  { id: 'cloud', label: 'Cloud Storage' },
  { id: 'effects', label: 'FX & Audio' },
  { id: 'connectors', label: 'App Connectors' },
];

export const PluginsHubView: React.FC<PluginsHubViewProps> = ({
  plugins,
  onUpdatePlugins,
  onLaunchView,
  onNotify,
}) => {
  const [category, setCategory] = useState<'all' | PluginCategory>('all');
  const [query, setQuery] = useState('');
  const [configPluginId, setConfigPluginId] = useState<string | null>(null);
  const [endpointDraft, setEndpointDraft] = useState('');

  // Custom app plugin modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newProvider, setNewProvider] = useState('');
  const [newEndpoint, setNewEndpoint] = useState('');
  const [newDesc, setNewDesc] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plugins.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.provider.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [plugins, category, query]);

  const installedCount = plugins.filter((p) => p.installed).length;
  const activeCount = plugins.filter((p) => p.installed && p.enabled).length;

  const toggleInstall = (id: string) => {
    const target = plugins.find((p) => p.id === id);
    if (!target) return;
    const nextInstalled = !target.installed;
    const next = plugins.map((p) =>
      p.id === id
        ? {
            ...p,
            installed: nextInstalled,
            enabled: nextInstalled,
            statusLabel: nextInstalled ? 'Active' : 'Available',
          }
        : p
    );
    onUpdatePlugins(next);
    onNotify(nextInstalled ? `Installed "${target.name}"` : `Removed "${target.name}"`);
  };

  const toggleEnable = (id: string) => {
    const target = plugins.find((p) => p.id === id);
    if (!target) return;
    const nextEnabled = !target.enabled;
    const next = plugins.map((p) =>
      p.id === id
        ? {
            ...p,
            enabled: nextEnabled,
            statusLabel: nextEnabled ? 'Active' : 'Paused',
          }
        : p
    );
    onUpdatePlugins(next);
    onNotify(nextEnabled ? `Enabled "${target.name}"` : `Paused "${target.name}"`);
  };

  const openConfig = (plugin: PluginItem) => {
    setConfigPluginId(plugin.id);
    setEndpointDraft(plugin.endpointUrl || 'https://connect.venoxal.studio/webhook');
  };

  const saveConfig = () => {
    if (!configPluginId) return;
    const next = plugins.map((p) =>
      p.id === configPluginId
        ? {
            ...p,
            endpointUrl: endpointDraft.trim(),
            statusLabel: p.enabled ? 'Connected' : 'Configured',
          }
        : p
    );
    onUpdatePlugins(next);
    setConfigPluginId(null);
    onNotify('Plugin connector endpoint updated');
  };

  const handleRegisterCustomPlugin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const custom: PluginItem = {
      id: `plugin_custom_${Date.now()}`,
      name: newName.trim(),
      provider: newProvider.trim() || 'Custom App Connector',
      category: 'connectors',
      description:
        newDesc.trim() || 'Custom external app plugin connected to Venoxal Flow workspace.',
      version: '1.0.0',
      installed: true,
      enabled: true,
      endpointUrl: newEndpoint.trim() || undefined,
      statusLabel: 'Connected',
    };
    onUpdatePlugins([custom, ...plugins]);
    setNewName('');
    setNewProvider('');
    setNewEndpoint('');
    setNewDesc('');
    setShowAddModal(false);
    onNotify(`Connected custom plugin "${custom.name}"`);
  };

  const deleteCustomPlugin = (id: string) => {
    onUpdatePlugins(plugins.filter((p) => p.id !== id));
    onNotify('Custom plugin removed');
  };

  const activeConfigPlugin = plugins.find((p) => p.id === configPluginId) || null;

  return (
    <div
      data-testid="plugins-hub-view"
      className="flex-1 min-h-0 flex flex-col bg-[#090A0E] text-white overflow-hidden"
    >
      {/* Header */}
      <div className="shrink-0 bg-[#101218] border-b border-[#222631] px-4 sm:px-6 py-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <Puzzle className="w-5 h-5 text-[#FF4D33]" />
              <span>App Plugin &amp; Cloud Ecosystem</span>
            </h1>
            <p className="text-xs text-[#8E95A5]">
              Connect external apps, Blender bridges, cloud pipelines &amp; studio modules · {activeCount} active / {installedCount} installed
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="px-3.5 py-2 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center gap-1.5 self-start sm:self-auto shadow-[0_0_16px_rgba(255,77,51,0.3)]"
          >
            <Plus className="w-4 h-4" />
            <span>Register Custom App Plugin</span>
          </button>
        </div>

        {/* Search + Category Pills */}
        <div className="flex flex-col md:flex-row gap-3 md:items-center">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#8E95A5] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search plugins, Blender tools, cloud connectors..."
              className="w-full bg-[#151821] border border-[#262A34] focus:border-[#FF4D33] rounded-xl pl-10 pr-4 py-2 text-xs text-white outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                  category === c.id
                    ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                    : 'bg-[#151821] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4556]'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Plugin Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 sm:p-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((plugin) => (
            <div
              key={plugin.id}
              className={`p-4 rounded-2xl bg-[#13161E] border flex flex-col justify-between gap-4 transition-colors ${
                plugin.installed && plugin.enabled
                  ? 'border-[#2E3548]'
                  : 'border-[#202430]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#FF4D33]/15 text-[#FF4D33] flex items-center justify-center shrink-0">
                      <Plug className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">{plugin.name}</div>
                      <div className="text-[11px] text-[#8E95A5] truncate">
                        {plugin.provider} · v{plugin.version}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                      plugin.installed && plugin.enabled
                        ? 'bg-[#10B981]/20 text-[#6EE7B7]'
                        : plugin.installed
                          ? 'bg-[#F59E0B]/20 text-[#FCD34D]'
                          : 'bg-[#232734] text-[#94A3B8]'
                    }`}
                  >
                    {plugin.statusLabel}
                  </span>
                </div>
                <p className="text-xs text-[#94A3B8] leading-relaxed">{plugin.description}</p>
                {plugin.endpointUrl && (
                  <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-[#0C0E14] border border-[#222631] text-[10px] font-mono text-[#8E95A5] truncate">
                    Endpoint: {plugin.endpointUrl}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E222D]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleInstall(plugin.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      plugin.installed
                        ? 'bg-[#1C202B] hover:bg-[#262B3A] text-[#CBD5E1]'
                        : 'bg-[#FF4D33] hover:bg-[#FF624A] text-white'
                    }`}
                  >
                    {plugin.installed ? 'Uninstall' : 'Install'}
                  </button>

                  {plugin.installed && (
                    <button
                      type="button"
                      onClick={() => toggleEnable(plugin.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        plugin.enabled
                          ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#6EE7B7]'
                          : 'bg-[#171A22] border-[#2C3242] text-[#8E95A5]'
                      }`}
                    >
                      {plugin.enabled ? 'Enabled' : 'Paused'}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {plugin.installed && (
                    <button
                      type="button"
                      onClick={() => openConfig(plugin)}
                      aria-label={`Configure ${plugin.name}`}
                      className="p-1.5 rounded-lg bg-[#1A1E28] hover:bg-[#252B3B] text-[#CBD5E1]"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {plugin.installed && plugin.enabled && plugin.targetView && (
                    <button
                      type="button"
                      onClick={() => onLaunchView(plugin.targetView!)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#FF4D33]/15 hover:bg-[#FF4D33]/25 text-[#FF7864] text-xs font-semibold flex items-center gap-1"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                  {plugin.id.startsWith('plugin_custom_') && (
                    <button
                      type="button"
                      onClick={() => deleteCustomPlugin(plugin.id)}
                      aria-label={`Delete ${plugin.name}`}
                      className="p-1.5 rounded-lg bg-[#1A1E28] hover:bg-[#252B3B] text-[#FF6B57]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Configure Connector Modal (non-secret endpoint / webhook preference) */}
      {activeConfigPlugin && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#13161E] border border-[#2C3242] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-white flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-[#FF4D33]" />
                <span>Configure {activeConfigPlugin.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setConfigPluginId(null)}
                className="p-1 rounded-lg text-[#8E95A5] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                App Connector / Webhook URL
              </label>
              <input
                type="text"
                value={endpointDraft}
                onChange={(e) => setEndpointDraft(e.target.value)}
                placeholder="https://your-app-bridge.example/hook"
                className="w-full bg-[#0C0E14] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
              />
              <p className="text-[11px] text-[#8E95A5] mt-1.5">
                Configure an external app connector URL or leave default for built-in local processing.
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfigPluginId(null)}
                className="px-3.5 py-2 rounded-xl bg-[#1C202B] text-xs font-semibold text-[#CBD5E1]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveConfig}
                className="px-4 py-2 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Save Connector</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Register Custom App Plugin Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleRegisterCustomPlugin}
            className="w-full max-w-md rounded-2xl bg-[#13161E] border border-[#2C3242] p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-white">Register Custom App Plugin</div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-lg text-[#8E95A5] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">Plugin / App Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Blender Live Link or Cloud Render App"
                className="w-full bg-[#0C0E14] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">Provider / Studio</label>
              <input
                type="text"
                value={newProvider}
                onChange={(e) => setNewProvider(e.target.value)}
                placeholder="e.g. Venoxal Custom Bridge"
                className="w-full bg-[#0C0E14] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">
                Connector Endpoint URL (Optional)
              </label>
              <input
                type="text"
                value={newEndpoint}
                onChange={(e) => setNewEndpoint(e.target.value)}
                placeholder="https://my-app.example/plugin (optional)"
                className="w-full bg-[#0C0E14] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">Description</label>
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Describe what this connected app does..."
                className="w-full bg-[#0C0E14] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-3.5 py-2 rounded-xl bg-[#1C202B] text-xs font-semibold text-[#CBD5E1]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white"
              >
                Connect Plugin
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

/** Pure helpers for scripts/setup.ts, kept apart so they can be tested. */
import path from 'path';

export const DEFAULT_PORT = 3000;

export interface Launch {
  command: string;
  args: string[];
}

/** How Claude starts the stdio bridge: this Node.js running tsx on scripts/mcp-stdio.ts, all absolute paths. */
export function stdioLaunch(root: string, nodePath: string): Launch {
  return {
    command: nodePath,
    args: [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(root, 'scripts', 'mcp-stdio.ts')],
  };
}

/** Where Claude Desktop keeps its settings, for this OS (the Microsoft Store app has its own folder). */
export function claudeDesktopConfigPaths(platform: string, env: Record<string, string | undefined>, home: string, storeDirs: string[] = []): string[] {
  const name = 'claude_desktop_config.json';
  if (platform === 'darwin') return [path.posix.join(home, 'Library', 'Application Support', 'Claude', name)];
  if (platform === 'win32') {
    const appData = env.APPDATA || path.win32.join(home, 'AppData', 'Roaming');
    const list = [path.win32.join(appData, 'Claude', name)];
    for (const d of storeDirs) list.push(path.win32.join(d, 'LocalCache', 'Roaming', 'Claude', name));
    return list;
  }
  return [path.posix.join(env.XDG_CONFIG_HOME || path.posix.join(home, '.config'), 'Claude', name)];
}

/** Adds or replaces the "venoxal" server in a Claude Desktop config, keeping everything else. */
export function mergeDesktopConfig(existing: string, launch: Launch): string {
  let config: Record<string, unknown> = {};
  if (existing.trim()) {
    const parsed = JSON.parse(existing);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) config = parsed;
    else throw new Error('Claude Desktop settings are not a JSON object.');
  }
  const servers = (config.mcpServers && typeof config.mcpServers === 'object' ? config.mcpServers : {}) as Record<string, unknown>;
  config.mcpServers = { ...servers, venoxal: { command: launch.command, args: launch.args } };
  return `${JSON.stringify(config, null, 2)}\n`;
}

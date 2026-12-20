import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { claudeDesktopConfigPaths, mergeDesktopConfig, stdioLaunch } from './setupHelpers';

const launch = { command: '/x/node', args: ['/app/node_modules/tsx/dist/cli.mjs', '/app/scripts/mcp-stdio.ts'] };

test('stdioLaunch points Claude at tsx and the stdio bridge', () => {
  const l = stdioLaunch('/app', '/x/node');
  assert.equal(l.command, '/x/node');
  assert.deepEqual(l.args, [path.join('/app', 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join('/app', 'scripts', 'mcp-stdio.ts')]);
});

test('Claude Desktop config paths per OS', () => {
  assert.deepEqual(claudeDesktopConfigPaths('darwin', {}, '/Users/a'), ['/Users/a/Library/Application Support/Claude/claude_desktop_config.json']);
  assert.deepEqual(claudeDesktopConfigPaths('win32', { APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'C:\\Users\\a', ['C:\\L\\Packages\\Claude_1']), [
    'C:\\Users\\a\\AppData\\Roaming\\Claude\\claude_desktop_config.json',
    'C:\\L\\Packages\\Claude_1\\LocalCache\\Roaming\\Claude\\claude_desktop_config.json',
  ]);
  assert.deepEqual(claudeDesktopConfigPaths('linux', {}, '/home/a'), ['/home/a/.config/Claude/claude_desktop_config.json']);
});

test('mergeDesktopConfig adds venoxal and keeps other settings and servers', () => {
  const before = JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' }, venoxal: { command: 'old' } } });
  const after = JSON.parse(mergeDesktopConfig(before, launch));
  assert.equal(after.theme, 'dark');
  assert.deepEqual(after.mcpServers.other, { command: 'x' });
  assert.deepEqual(after.mcpServers.venoxal, launch);
  assert.deepEqual(JSON.parse(mergeDesktopConfig('', launch)), { mcpServers: { venoxal: launch } });
  assert.throws(() => mergeDesktopConfig('[1]', launch), /not a JSON object/);
  assert.throws(() => mergeDesktopConfig('{broken', launch));
});

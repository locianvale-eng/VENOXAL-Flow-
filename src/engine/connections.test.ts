import assert from 'node:assert/strict';
import test from 'node:test';
import { getDefaultPlugins } from './projectStorage';

test('the connections page distinguishes local features from external setup', () => {
  const connections = getDefaultPlugins().filter((item) => item.category === 'connectors');
  const byId = new Map(connections.map((item) => [item.id, item]));

  assert.equal(byId.get('link_claude')?.statusLabel, 'MCP setup required');
  assert.equal(byId.get('link_youtube')?.statusLabel, 'Google authorization required');
  assert.equal(byId.get('link_cloudflare')?.statusLabel, 'Built-in share; not MCP');
  assert.match(byId.get('link_cloudflare')?.description ?? '', /Anyone with the link/);
  assert.match(byId.get('link_cloudflare')?.description ?? '', /local-only/);
  assert.equal(byId.get('link_canva')?.statusLabel, 'External client only');
  assert.match(byId.get('link_canva')?.description ?? '', /not directly connected/);
});

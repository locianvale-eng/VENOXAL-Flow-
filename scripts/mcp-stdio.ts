/**
 * Venoxal Flow for Claude Desktop and Claude Code, over stdio.
 *
 * Claude starts this script itself (setup registers it). It talks to the app
 * server on http://127.0.0.1:3000/mcp, and if the app is not running it starts
 * the server in this process first, so Claude can make videos without anyone
 * opening the app. Every tool is passed through unchanged.
 */
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

// stdout carries the MCP messages, so every log goes to stderr.
for (const level of ['log', 'info', 'warn', 'debug'] as const) console[level] = console.error;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root); // .env, exports/ and projects/ live in the app folder

const port = Number(process.env.PORT) || 3000;
const base = `http://127.0.0.1:${port}`;

async function appIsUp(): Promise<boolean> {
  try {
    const res = await fetch(`${base}/exports`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

let ownServer: { close: () => Promise<void> } | null = null;

async function ensureApp(): Promise<void> {
  if (await appIsUp()) return;
  const { startServer } = await import('../server');
  ownServer = await startServer({ port, host: '127.0.0.1', quiet: true });
  console.error(`[venoxal] started the app server at ${base}`);
}

let client: Client | null = null;

async function connect(): Promise<Client> {
  if (client) return client;
  await ensureApp();
  const c = new Client({ name: 'venoxal-stdio', version: '0.1.0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  client = c;
  return c;
}

/** Runs a call; if the app went away (closed window), starts it again once and retries. */
async function withApp<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  try {
    return await fn(await connect());
  } catch (err) {
    if (await appIsUp()) throw err;
    await client?.close().catch(() => {});
    client = null;
    return fn(await connect());
  }
}

const server = new Server({ name: 'venoxal', version: '0.1.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => withApp((c) => c.listTools()));
server.setRequestHandler(CallToolRequestSchema, async (req) =>
  withApp((c) => c.callTool(req.params, undefined, { timeout: 12 * 60 * 60_000, resetTimeoutOnProgress: true }))
);

async function shutdown() {
  await client?.close().catch(() => {});
  await ownServer?.close().catch(() => {});
  process.exit(0);
}
process.stdin.on('close', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await server.connect(new StdioServerTransport());

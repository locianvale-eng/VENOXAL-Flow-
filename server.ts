/**
 * Venoxal Flow server: serves the app and lets Claude drive it over MCP.
 *   dev:   npm run dev          (Vite in middleware mode)
 *   prod:  npm run build && npm start
 *
 * Connect Claude Code:  claude mcp add --transport http venoxal http://localhost:3000/mcp
 */
import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { registerBridgeRoutes } from './server/browserBridge';
import { registerMcpRoutes } from './server/mcpServer';
import { registerMediaRoutes } from './server/mediaFiles';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';
const EXPORT_DIR = path.resolve(process.env.VENOXAL_EXPORT_DIR || path.join(__dirname, 'exports'));

async function main() {
  const app = express();
  // Exports and frames come back from the browser as base64, so the bridge needs a large limit.
  app.use('/api/bridge', express.json({ limit: '80mb' }));
  app.use('/mcp', express.json({ limit: '4mb' }));

  registerBridgeRoutes(app);
  registerMediaRoutes(app);
  registerMcpRoutes(app, EXPORT_DIR);

  if (isProd) {
    const dist = path.resolve(__dirname, 'dist');
    app.use(express.static(dist));
    app.get(/^(?!\/(api|mcp)\b).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Venoxal Flow running on http://localhost:${PORT} (${isProd ? 'production' : 'dev'})`);
    console.log(`Claude MCP endpoint: http://localhost:${PORT}/mcp  (exports saved to ${EXPORT_DIR})`);
  });
}

main();

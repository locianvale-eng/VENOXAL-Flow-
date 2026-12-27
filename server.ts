/**
 * Venoxal Flow server: serves the app and lets Claude drive it over MCP.
 *   dev:   npm run dev          (Vite in middleware mode)
 *   prod:  npm run build && npm start
 *   phone: npm run share        (free Cloudflare link, see README)
 *
 * Connect Claude Code:  claude mcp add --transport http venoxal http://localhost:3000/mcp
 */
import 'dotenv/config';
import './scripts/lib/keys.mjs';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import type { AddressInfo } from 'net';
import { registerBridgeRoutes } from './server/browserBridge';
import { registerMcpRoutes } from './server/mcpServer';
import { closeHeadlessBrowser, configureHeadless } from './server/headlessBrowser';
import { registerExportsPage } from './server/exportsPage';
import { registerLibraryRoutes } from './server/libraryTools';
import { registerTileRoutes } from './server/tileRoutes';
import { localOnly } from './server/localOnly';
import { registerMediaRoutes } from './server/mediaFiles';
import { registerYouTubeRoutes, setYouTubeAppPort } from './server/youtube/tools';
import { registerGoogleDriveRoutes, setGoogleDriveAppPort } from './server/googleDrive/routes';
import { registerGeographyRoutes } from './server/geographyRoutes';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface StartOptions {
  port?: number;
  host?: string;
  exportDir?: string;
  /** Profile folder for the hidden browser tab (keeps its projects). */
  headlessProfileDir?: string;
  quiet?: boolean;
}

export interface RunningServer {
  url: string;
  port: number;
  exportDir: string;
  close: () => Promise<void>;
}

export async function startServer(opts: StartOptions = {}): Promise<RunningServer> {
  const isProd = process.env.NODE_ENV === 'production';
  const port = opts.port ?? (Number(process.env.PORT) || 3000);
  const host = opts.host ?? '0.0.0.0';
  const exportDir = path.resolve(
    opts.exportDir || process.env.VENOXAL_EXPORT_DIR || path.join(__dirname, 'exports')
  );

  const app = express();
  const httpServer = http.createServer(app);

  // Claude's endpoints only answer this computer, not the phone link or the network
  // (set VENOXAL_ALLOW_REMOTE=1 to change that).
  app.use(['/mcp', '/api/bridge'], localOnly);
  // Exports and frames come back from the browser as base64, so the bridge needs a large limit.
  app.use('/api/bridge', express.json({ limit: '80mb' }));
  app.use('/mcp', express.json({ limit: '4mb' }));

  registerBridgeRoutes(app);
  registerMediaRoutes(app);
  registerYouTubeRoutes(app);
  registerGoogleDriveRoutes(app);
  registerGeographyRoutes(app);
  registerLibraryRoutes(app);
  registerTileRoutes(app);
  registerMcpRoutes(app, exportDir);
  registerExportsPage(app, exportDir);

  let closeVite: (() => Promise<void>) | undefined;
  if (isProd) {
    const dist = path.resolve(__dirname, 'dist');
    app.use(express.static(dist));
    app.get(/^(?!\/(api|mcp|exports)\b).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        // Live reload over the same port, so it also works through the phone link.
        ws: { server: httpServer },
        allowedHosts: ['.trycloudflare.com'],
      },
      appType: 'spa',
      logLevel: opts.quiet ? 'warn' : 'info',
    });
    app.use(vite.middlewares);
    closeVite = () => vite.close();
  }

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => resolve());
  });
  const actualPort = (httpServer.address() as AddressInfo).port;
  const url = `http://localhost:${actualPort}`;
  setYouTubeAppPort(actualPort);
  setGoogleDriveAppPort(actualPort);

  configureHeadless({ appUrl: url, profileDir: opts.headlessProfileDir });

  if (!opts.quiet) {
    console.log(`Venoxal Flow running on ${url} (${isProd ? 'production' : 'dev'})`);
    console.log(`Claude MCP endpoint: ${url}/mcp  (exports saved to ${exportDir}, list at ${url}/exports)`);
  }

  return {
    url,
    port: actualPort,
    exportDir,
    close: async () => {
      await closeHeadlessBrowser();
      await closeVite?.();
      httpServer.closeAllConnections();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntry) {
  startServer().then((server) => {
    const stop = () => {
      server.close().finally(() => process.exit(0));
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
}

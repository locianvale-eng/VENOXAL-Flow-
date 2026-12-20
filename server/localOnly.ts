/**
 * Keeps Claude's endpoints (/mcp, /api/bridge) to this computer. Requests that
 * come through the phone link (Cloudflare tunnel), another device on the
 * network, or a web page pretending to be localhost get 403.
 * Set VENOXAL_ALLOW_REMOTE=1 to allow them anyway.
 */
import type { NextFunction, Request, Response } from 'express';

const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLocalRequest(req: {
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string };
}): boolean {
  if (!LOOPBACK_ADDRS.has(req.socket.remoteAddress ?? '')) return false;
  // Tunnels and proxies on this computer still add these headers.
  if (req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || req.headers['forwarded']) return false;
  const hostHeader = String(req.headers.host ?? '');
  const hostname = hostHeader.startsWith('[') ? hostHeader.slice(0, hostHeader.indexOf(']') + 1) : hostHeader.split(':')[0];
  return LOCAL_HOSTNAMES.has(hostname.toLowerCase());
}

export function localOnly(req: Request, res: Response, next: NextFunction): void {
  if (process.env.VENOXAL_ALLOW_REMOTE === '1' || isLocalRequest(req)) {
    next();
    return;
  }
  res.status(403).json({
    error: 'Claude endpoints only answer requests from this computer. Set VENOXAL_ALLOW_REMOTE=1 to allow others.',
  });
}

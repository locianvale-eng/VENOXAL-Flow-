/**
 * Browser end of the Claude bridge. The app server forwards Claude's MCP tool
 * calls here over Server-Sent Events; each result is posted back by request id.
 */
export interface BridgeMessage {
  requestId: string;
  command: string;
  args: Record<string, unknown>;
}

/** What a long command can use while it runs. */
export interface BridgeContext {
  /** Tell the server the work goes on, so it keeps waiting (sent at most every 5 s). */
  progress: (percent: number, stage: string) => void;
  /** Sends a big file in pieces and returns the id to put in the result. A result itself must stay small. */
  upload: (blob: Blob) => Promise<string>;
}

export type BridgeHandler = (command: string, args: Record<string, unknown>, ctx: BridgeContext) => Promise<unknown>;

const PROGRESS_EVERY_MS = 5_000;
const UPLOAD_PIECE_BYTES = 8 * 1024 * 1024;

function bridgeContext(requestId: string): BridgeContext {
  let last = 0;
  const progress = (percent: number, stage: string) => {
    if (Date.now() - last < PROGRESS_EVERY_MS) return;
    last = Date.now();
    void fetch('/api/bridge/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, percent, stage }),
    }).catch(() => undefined);
  };
  const upload = async (blob: Blob) => {
    let position = 0;
    do {
      const piece = blob.slice(position, position + UPLOAD_PIECE_BYTES);
      const res = await fetch(`/api/bridge/upload?id=${encodeURIComponent(requestId)}&position=${position}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: piece,
      });
      if (!res.ok) throw new Error(`The finished file could not be saved (${res.status}): ${(await res.text()).slice(0, 200)}`);
      position += piece.size;
    } while (position < blob.size);
    return requestId;
  };
  return { progress, upload };
}

export function connectClaudeBridge(
  handler: BridgeHandler,
  onStatus?: (connected: boolean) => void
): () => void {
  if (typeof EventSource === 'undefined') return () => {};
  // The server's hidden tab opens the app with ?bridge=headless so a visible tab wins.
  const headless =
    typeof location !== 'undefined' && new URLSearchParams(location.search).get('bridge') === 'headless';
  const source = new EventSource(`/api/bridge/events${headless ? '?mode=headless' : ''}`);
  source.onopen = () => onStatus?.(true);
  source.onerror = () => onStatus?.(false); // EventSource retries by itself

  source.onmessage = async (event) => {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    let payload: Record<string, unknown>;
    try {
      payload = { requestId: msg.requestId, ok: true, data: await handler(msg.command, msg.args ?? {}, bridgeContext(msg.requestId)) };
    } catch (err) {
      payload = { requestId: msg.requestId, ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    try {
      const send = (body: unknown) =>
        fetch('/api/bridge/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const res = await send(payload);
      // say so at once: a refused answer would leave Claude waiting until the time limit
      if (res.status === 413) await send({ requestId: msg.requestId, ok: false, error: `The answer to "${msg.command}" is too big to send.` });
    } catch {
      // server gone; it will time the request out
    }
  };

  return () => source.close();
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return btoa(binary);
}

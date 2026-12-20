/**
 * Browser end of the Claude bridge. The app server forwards Claude's MCP tool
 * calls here over Server-Sent Events; each result is posted back by request id.
 */
export interface BridgeMessage {
  requestId: string;
  command: string;
  args: Record<string, unknown>;
}

export type BridgeHandler = (command: string, args: Record<string, unknown>) => Promise<unknown>;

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
      payload = { requestId: msg.requestId, ok: true, data: await handler(msg.command, msg.args ?? {}) };
    } catch (err) {
      payload = { requestId: msg.requestId, ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    try {
      await fetch('/api/bridge/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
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

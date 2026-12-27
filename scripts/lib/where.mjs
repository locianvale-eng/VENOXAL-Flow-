// Where in the story file is the mistake? Adds "story.json line 12: ..." to messages that name a scene.
/** start and end of the values of a JSON text: {start, end, kids: Map(key | index -> node)} */
export function parseSpans(text) {
  let i = 0; const ws = () => { while (/\s/.test(text[i] ?? '')) i++; };
  const str = () => { const a = i++; while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1; i++; return JSON.parse(text.slice(a, i)); };
  const value = () => {
    ws(); const node = { start: i, end: i, kids: new Map() }, c = text[i];
    if (c === '{') { i++; for (ws(); i < text.length && text[i] !== '}'; ws()) { const from = i, k = str(); ws(); i++; const v = value(); v.from = from; node.kids.set(k, v); ws(); if (text[i] === ',') i++; } i++; }
    else if (c === '[') { i++; let n = 0; for (ws(); i < text.length && text[i] !== ']'; ws()) { node.kids.set(n++, value()); ws(); if (text[i] === ',') i++; } i++; }
    else if (c === '"') str(); else while (i < text.length && !/[,\]}\s]/.test(text[i])) i++;
    node.end = i; return node;
  };
  return value();
}
export const lineAt = (text, pos) => text.slice(0, pos).split('\n').length;
/** the best place for a message inside a scene: the field with its number ("keys[2]"), a name in quotes, else the scene */
function spot(node, text, msg) {
  const list = /\b([a-zA-Z]+)\[(\d+)\]/.exec(msg), deep = list && node.kids.get(list[1])?.kids.get(Number(list[2])); let hit = deep ?? node;
  const names = [...msg.matchAll(/"([^"]{1,60})"/g)].map((m) => m[1]);
  const find = (n) => { for (const [k, v] of n.kids) { if (names.includes(String(k)) && typeof k === 'string') return v; const t = text.slice(v.start, v.end); if (!v.kids.size && names.some((q) => t === JSON.stringify(q))) return v; const d = v.kids.size && find(v); if (d) return d; } return null; };
  hit = find(hit) ?? hit; return hit.from ?? hit.start;
}
/** message (one or more lines) with the line of the story file behind each scene that is named */
export function withLines(message, text, file = 'story.json') {
  if (!/scene \d+/i.test(message)) return message; let root; try { JSON.parse(text); root = parseSpans(text); } catch { return message; }
  const scenes = root.kids.get('scenes'); if (!scenes) return message; const lines = text.split('\n');
  return message.split('\n').map((m) => { const n = /^\W*scene (\d+)\b/i.exec(m)?.[1], s = n && scenes.kids.get(Number(n) - 1); if (!s || / line \d+: /.test(m)) return m; const l = lineAt(text, spot(s, text, m)), was = lines[l - 1].trim(); return `${m}\n   change ${file} line ${l}: ${was.length > 160 ? `${was.slice(0, 157)}...` : was}`; }).join('\n');
}
/** a JSON file that cannot be read: line, column and the line itself */
export function jsonProblem(text, e, file) { const p = /position (\d+)/.exec(e.message)?.[1], pos = p ? Number(p) : text.length, l = lineAt(text, pos); return `${file} is not valid JSON.\n   change ${file} line ${l}: ${text.split('\n')[l - 1]?.trim().slice(0, 160)}\n   reason: ${e.message.replace(/ in JSON.*| \(line.*$/, '')}`; }

// The nine Venoxal repositories: where they are on this computer, how the missing ones are fetched, and one real test for each.
// The list is venoxal.workspace.json. Used by scripts/repos.mjs, model.mjs, director.mjs and the MCP tools.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const workspace = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'venoxal.workspace.json'), 'utf8')).repos;
export const PYTHON = () => process.env.BLENDER_PYTHON || path.join(os.homedir(), '.venoxal/bpyenv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

/** Copies of the app's own, for a repository whose folder next to the app is on another branch: that folder is never touched. */
export const ownRepos = (env = process.env) => { const home = env.HOME ?? env.USERPROFILE; return home ? path.join(home, '.venoxal/repos') : null; };
/** Folder of a repository on this computer, or null. A git clone can be in lower case; a folder without its main file does not count. */
export function repoDir(key, { root = ROOT, env = process.env, list = workspace() } = {}) {
  const r = list[key];
  if (!r) throw new Error(`no repository "${key}" (there are ${Object.keys(list).join(', ')})`);
  if (key === 'flow') return root;
  const parent = env.VENOXAL_REPOS ? path.resolve(env.VENOXAL_REPOS) : path.dirname(path.resolve(root, r.localPath));
  const name = path.basename(r.localPath);
  const dirs = [key === 'library' && env.VENOXAL_3D_LIBRARY, path.join(parent, name), path.join(parent, name.toLowerCase()), !env.VENOXAL_REPOS && ownRepos(env) && path.join(ownRepos(env), name)].filter(Boolean);
  return dirs.find((d) => fs.existsSync(path.join(d, r.needs ?? '.'))) ?? null;
}

export function run(cmd, args, { cwd, timeout = 120000, input } = {}) {
  return new Promise((done) => {
    const c = spawn(cmd, args, { cwd, timeout, env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1', GIT_TERMINAL_PROMPT: '0' } });
    let out = '', err = '';
    c.stdout.on('data', (b) => { out += b; });
    c.stderr.on('data', (b) => { err += b; });
    c.on('error', (e) => done({ code: 1, out, err: e.message }));
    c.on('close', (code) => done({ code: code ?? 1, out, err }));
    c.stdin.on('error', () => {});
    c.stdin.end(input ?? '');
  });
}
const last = (t) => String(t).trim().split('\n').at(-1)?.slice(0, 200) ?? '';

/** Git commands that fetch one repository: newest state only, of Blender only the tools (its source is more than 1 GB). */
export function fetchSteps(r, dir) {
  const branch = r.branch ? ['-b', r.branch] : [], url = `https://github.com/${r.repo}`;
  if (!r.only) return [['clone', '-q', '--depth', '1', ...branch, url, dir]];
  return [['clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', ...branch, url, dir], ['-C', dir, 'sparse-checkout', 'set', '--no-cone', ...r.only], ['-C', dir, 'checkout', '-q']];
}
export async function fetchRepo(key, { root = ROOT, env = process.env } = {}) {
  const r = workspace()[key], have = repoDir(key, { root, env });
  if (have) return { dir: have, fetched: false };
  const name = path.basename(r.localPath), own = env.VENOXAL_REPOS ? null : ownRepos(env);
  let parent = env.VENOXAL_REPOS ? path.resolve(env.VENOXAL_REPOS) : path.dirname(path.resolve(root, r.localPath)), dir = path.join(parent, name);
  // the folder is there but on another branch (a cloud session clones main): it stays as it is, the app gets a copy of its own
  if ([name, name.toLowerCase()].some((n) => fs.existsSync(path.join(parent, n)))) {
    if (!own || fs.existsSync(path.join(own, name))) throw new Error(`${own && fs.existsSync(path.join(own, name)) ? path.join(own, name) : dir} is there, but without ${r.needs}${r.branch ? `: it is not on the branch ${r.branch}` : ''}`);
    parent = own; dir = path.join(own, name);
  }
  fs.mkdirSync(parent, { recursive: true });
  for (const step of fetchSteps(r, dir)) {
    const g = await run('git', step, { cwd: parent, timeout: 600000 });
    if (g.code) throw new Error(`${r.repo} could not be fetched${r.private ? ' (private repository: this computer needs access to it)' : ''}: ${last(g.err)}`);
  }
  return { dir, fetched: true };
}
/** sdf and build123d are Python packages: they go into the same Python as Blender. */
export async function installPython(key, dir) {
  const r = workspace()[key], py = PYTHON();
  if (!r.python) return false;
  if (!fs.existsSync(py)) throw new Error('needs the Blender Python: python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy');
  if (!(await run(py, ['-c', `import ${r.python}`])).code) return false;
  process.env.SETUPTOOLS_SCM_PRETEND_VERSION ??= '0.10.0';   // a clone without history has no version number of its own
  const p = await run(py, ['-m', 'pip', 'install', '-q', dir], { timeout: 600000 });
  if (p.code) throw new Error(`${r.python} could not be installed: ${last(p.err)}`);
  return true;
}

/** Entries of the awesome-blender list. Only the few fields used here are read, so no YAML package is needed. */
export function awesomeEntries(dir = repoDir('awesome')) {
  if (!dir) return [];
  const base = path.join(dir, 'data/sections'), out = [];
  for (const f of fs.readdirSync(base, { recursive: true }).map(String).filter((x) => x.endsWith('.yaml') && !path.basename(x).startsWith('_'))) {
    let e = null;
    for (const line of fs.readFileSync(path.join(base, f), 'utf8').split('\n')) {
      const start = line.match(/^(?: {2})?- id: (.+)/), field = line.match(/^(?: {2}){1,2}(title|url|description|license|paid): (.+)/);
      if (start) out.push(e = { id: start[1], section: f.replace(/\.yaml$/, '').replaceAll(path.sep, '/') });
      else if (e && field) e[field[1]] = field[2].replace(/^(['"])(.*)\1$/, '$2');
      else if (line && !line.startsWith(' ') && !start) e = null;
    }
  }
  return out.filter((x) => x.title && x.url);
}
/** Skills of blender-skills: name, what it is for, file. */
export function skillList(dir = repoDir('skills')) {
  if (!dir) return [];
  const base = path.join(dir, '.claude/skills');
  return fs.readdirSync(base).map((n) => path.join(base, n, 'SKILL.md')).filter((f) => fs.existsSync(f)).map((file) => {
    const head = fs.readFileSync(file, 'utf8').split('---')[1] ?? '';
    return { name: head.match(/^name: (.+)$/m)?.[1] ?? path.basename(path.dirname(file)), description: head.match(/^description: (.+)$/m)?.[1] ?? '', triggers: head.match(/triggers: (.+)$/m)?.[1] ?? '', file };
  });
}
const score = (words, ...fields) => words.reduce((n, w) => n + ([6, 3, 1][fields.findIndex((f) => f.toLowerCase().includes(w))] ?? 0), 0);   // in the name, in the key words, in the description
const best = (items, limit) => items.filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, limit).map(({ n, ...x }) => x);
/** Know-how and tools for a question like "ocean light": the best skills and the best entries of the list. */
export function blenderHelp(query, { limit = 4, skills = skillList(), awesome = awesomeEntries() } = {}) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return {
    skills: best(skills.map((s) => ({ ...s, n: score(words, s.name, s.triggers, s.description) })), limit),
    tools: best(awesome.map((a) => ({ ...a, n: score(words, `${a.title} ${a.id}`, a.section, a.description ?? '') })), limit),
  };
}

const must = (ok, why) => { if (!ok) throw new Error(why); };
/** One real test per repository: it does the thing the app needs it for. Returns one line. */
export const TESTS = {
  async flow() {
    const t = await run(process.execPath, [path.join(ROOT, 'scripts/scenes.mjs'), 'map.route']);
    must(!t.code && /map\.route/.test(t.out), last(t.err) || 'scenes.mjs gives nothing');
    return 'ready-made scenes answer';
  },
  async blender(dir) {
    const mcp = await run('python3', [path.join(dir, 'tools/claude/blender_mcp.py')], { timeout: 30000, input: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n' });
    const tools = (mcp.out.match(/"inputSchema"/g) ?? []).length;
    must(tools > 0, `the MCP server does not answer: ${last(mcp.err)}`);
    const b = await run(PYTHON(), ['-c', 'import bpy; bpy.ops.mesh.primitive_cube_add(); print("BPY", bpy.app.version_string, len(bpy.data.meshes))']);
    must(/BPY/.test(b.out), 'Blender (bpy) is not installed');
    return `Blender ${b.out.match(/BPY (\S+)/)[1]} works, MCP server with ${tools} tools`;
  },
  async library(dir) {
    const items = JSON.parse(fs.readFileSync(path.join(dir, 'assets/index.json'), 'utf8')).items, gone = items.filter((i) => !fs.existsSync(path.join(dir, 'assets', i.file)));
    must(items.length && !gone.length, `${gone.length} of ${items.length} files are missing`);
    return `${items.length} files with licence, ${fs.readdirSync(path.join(dir, 'catalogs')).length} catalogs`;
  },
  async vault(dir) {
    const { ideas } = JSON.parse(fs.readFileSync(path.join(dir, 'ideas.json'), 'utf8')), ready = ideas.filter((i) => i.blueprint);
    for (const i of ready) must(JSON.parse(fs.readFileSync(path.join(dir, i.blueprint), 'utf8')).scenes?.length, `${i.blueprint} has no scenes`);
    return `${ideas.length} ideas, ${ready.length} with a ready story`;
  },
  async skills(dir) {
    const t = await run('python3', [path.join(dir, 'scripts/validate-skills.py')], { cwd: dir }), n = skillList(dir).length;
    must(!t.code && n, last(t.out + t.err));
    return `${n} skills, its own check passes`;
  },
  async awesome(dir) {
    const all = awesomeEntries(dir);
    must(all.length > 100, `only ${all.length} entries could be read`);
    return `${all.length} tools and sources`;
  },
  async models(dir) {
    const { venoxalSources } = await import('./venoxalSources.mjs'), n = JSON.parse(fs.readFileSync(path.join(dir, 'catalog.json'), 'utf8')).length;
    const [m] = await venoxalSources.mint3d({ query: 'cargo ship', limit: 1 }), r = await fetch(m.download_url, { method: 'HEAD', signal: AbortSignal.timeout(20000) });
    must(r.ok, `a model answers HTTP ${r.status}`);
    return `${n} models in the list, download works`;
  },
  async sdf() { return (await makeShape('sdf', 'boulder', path.join(os.tmpdir(), `repos-${process.pid}.stl`))).line; },
  async build123d() { return (await makeShape('cad', 'arch_bridge', path.join(os.tmpdir(), `repos-${process.pid}.glb`))).line; },
};

/** Shapes of our own (scripts/blender/shapes.py); all others come from the generator in the blender repository. */
export const OWN_SHAPES = ['boulder', 'caisson', 'deep_pier'];
export async function makeShape(kind, name, out, { seed = 1 } = {}) {
  const own = OWN_SHAPES.includes(name), dir = own ? null : repoDir('blender');
  if (!own && !dir) throw new Error(`the shape "${name}" needs the blender repository: npm run repos`);
  const args = own ? [path.join(ROOT, 'scripts/blender/shapes.py'), name, out, String(seed)] : [path.join(dir, 'tools/claude/blender_gen.py'), kind, '--preset', name, '--out', out];
  const r = await run(PYTHON(), args);
  if (r.code || !fs.existsSync(out)) throw new Error(`${kind} ${name}: ${last(r.err) || last(r.out)}`);
  return { file: out, line: `${name} made, ${Math.round(fs.statSync(out).size / 1024)} KB` };
}
/** Gives every part of a GLB one colour: shapes out of sdf and build123d have none and would be plain white. */
export function colourGlb(buf, hex, rough = 0.85) {
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), rgb = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const size = buf.readUInt32LE(12), json = JSON.parse(buf.toString('utf8', 20, 20 + size)), rest = buf.subarray(20 + size);
  json.materials = [{ name: 'colour', pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: rough } }];
  for (const m of json.meshes ?? []) for (const p of m.primitives) p.material = 0;
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)]);
  const head = Buffer.from(buf.subarray(0, 20));
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  return Buffer.concat([head, text, rest]);
}
export async function testRepo(key, opts) {
  const dir = repoDir(key, opts);
  if (!dir) return { key, ok: false, note: 'not on this computer' };
  try { return { key, ok: true, note: await TESTS[key](dir) }; } catch (e) { return { key, ok: false, note: e.message }; }
}

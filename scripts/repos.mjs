#!/usr/bin/env node
// The nine Venoxal repositories: fetch what is missing, install, test each one.
//   npm run repos               fetch + test        npm run repos -- --check      only test
//   npm run repos -- sdf vault  only these          --json                        for programs
import './lib/brief.mjs';
import { fetchRepo, installPython, testRepo, workspace } from './lib/repos.mjs';

const args = process.argv.slice(2), list = workspace(), named = args.filter((a) => !a.startsWith('--')), keys = named.length ? named : Object.keys(list), notes = {}, failed = new Set();
const wrong = named.find((k) => !list[k]);
if (wrong) { console.error(`no repository "${wrong}": ${Object.keys(list).join(', ')}`); process.exit(2); }
if (!args.includes('--check')) for (const k of keys) try { const { dir, fetched } = await fetchRepo(k); if (fetched) notes[k] = 'fetched'; if (await installPython(k, dir)) notes[k] = 'installed'; } catch (e) { notes[k] = e.message; failed.add(k); }
const rows = await Promise.all(keys.map((k) => testRepo(k))), bad = rows.filter((r) => !r.ok);
if (args.includes('--json')) console.log(JSON.stringify(rows.map((r) => ({ ...r, repo: list[r.key].repo, what: notes[r.key] })), null, 1));
else {
  for (const r of rows) console.log(`${r.ok ? '✓' : '✗'} ${list[r.key].repo.split('/')[1].padEnd(20)} ${r.ok || !failed.has(r.key) ? r.note : notes[r.key]}`);
  console.log(bad.length ? `${rows.length - bad.length} of ${rows.length} work` : `all ${rows.length} work`);
}
process.exit(bad.length ? 1 : 0);

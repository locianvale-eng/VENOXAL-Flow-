// The story vault (Venoxal-story-vault): ideas with their hook and facts, some with a ready story.json. The director looks here before anything else.
import fs from 'node:fs';
import path from 'node:path';
import { wordsIn } from './find.mjs';
import { repoDir } from './repos.mjs';

/** { dir, ideas } or null when the repository is not on this computer */
export function openVault(dir = repoDir('vault')) { const f = dir && path.join(dir, 'ideas.json'); return f && fs.existsSync(f) ? { dir, ideas: JSON.parse(fs.readFileSync(f, 'utf8')).ideas ?? [] } : null; }
const SMALL = new Set('a an the of to in on at from for with and or if we what why how when is are was were do did does it its this that be been about video short story make'.split(' ').flatMap(wordsIn));
/** ideas that fit the words, best first: id and title count more than hook and facts; at least half of the words have to be there */
export function searchVault(text, vault = openVault()) {
  const w = [...new Set(wordsIn(text).filter((x) => !SMALL.has(x)))]; if (!vault || !w.length) return [];
  return vault.ideas.map((i) => { const name = new Set([...wordsIn(i.id), ...wordsIn(i.title)]), more = new Set(wordsIn([i.hook, ...(i.science ?? []), ...(i.assets_needed ?? [])].join(' '))); const inName = w.filter((x) => name.has(x)).length, inMore = w.filter((x) => !name.has(x) && more.has(x)).length; return { ...i, score: (inName * 3 + inMore) / w.length, hits: inName + inMore, named: inName }; })
    .filter((i) => i.named && i.hits >= w.length / 2).sort((a, b) => b.score - a.score || Number(!!b.blueprint) - Number(!!a.blueprint));
}
/** the ready story of an id or of plain words; null = the vault has none */
export function vaultStory(words, vault = openVault()) { if (!vault) return null; const i = vault.ideas.find((x) => x.id === words) ?? searchVault(words, vault)[0]; return i?.blueprint ? { idea: i, file: path.join(vault.dir, i.blueprint) } : null; }

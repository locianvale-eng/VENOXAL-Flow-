// One line per finished video in library/video-log.tsv: how much own code, how many commands and pictures it took. Goal: own code 0.
import fs from 'node:fs';
import path from 'node:path';
import { resetUsage, usage } from './brief.mjs';

const HEAD = ['date', 'title', 'seconds', 'story KB', 'own code KB', 'commands', 'pictures looked at', 'minutes', 'left to fix'];
/** hand-written drawings in a story (not ready-made scenes), and programs lying beside it, in KB */
export function ownCode(story, dir) {
  let b = 0; for (const s of story.scenes ?? []) for (const x of [s.visual?.spec, s.scene?.spec]) if (x) b += JSON.stringify(x).length;
  if (dir) for (const f of fs.readdirSync(dir)) if (/\.(py|m?js|ts|c|glsl)$/i.test(f)) b += fs.statSync(path.join(dir, f)).size;
  return +(b / 1000).toFixed(1);
}
export function logLine({ file, story, storyFile, seconds, minutes, problems, now = new Date() }) {
  const u = usage(), dir = path.dirname(path.resolve(storyFile)), row = [now.toISOString().slice(0, 10), String(story.title ?? path.basename(dir)).replace(/\s+/g, ' ').slice(0, 60), seconds.toFixed(1), (fs.statSync(storyFile).size / 1000).toFixed(1), ownCode(story, dir), u.commands.length, u.pictures, minutes.toFixed(1), problems];
  if (!fs.existsSync(file)) fs.writeFileSync(file, `${HEAD.join('\t')}\n`); fs.appendFileSync(file, `${row.join('\t')}\n`); resetUsage();
  return `own code ${row[4]} KB, ${row[5]} commands, ${row[6]} pictures to look at, story ${row[3]} KB`;
}

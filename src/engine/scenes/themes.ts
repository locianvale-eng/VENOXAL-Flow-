/**
 * Two complete styles for a whole video, story field "theme". A theme sets look, map, cuts, captions, sounds and music, and refuses
 * what belongs to the other one, so a video never mixes them. Pure data, no browser code.
 */
import type { Order } from './presets';
export interface Theme { name: string; what: string; look: string; maps: string[]; transition: string; transitions: string[]; /** below 1 = the camera arrives sooner */ pace: number; motion: 'lively' | 'calm'; /** kick and settle, see ../kick.ts */ cameraRhythm?: 'kick'; music: [string, string]; captions: Record<string, unknown>; sfxVolume: number; /** scenes that do not belong here, and why */ refuse: { test: RegExp; why: string }[] }
export const THEMES: Record<string, Theme> = {
  ggt: { name: 'ggt', what: 'Satellite Earth, bright yellow and red, playful and fast: hard zooms, whip cuts, big words', look: 'ggt', maps: ['satellite', 'terrain', 'night'], transition: 'whip', transitions: ['whip', 'zoom', 'flash', 'punch', 'glitch', 'dissolve', 'dive', 'ink', 'none'], pace: 0.8, motion: 'lively', cameraRhythm: 'kick', music: ['playful', 'action'],
    captions: { font: 'Montserrat', highlight: '#FFE100', strokeWidth: 5 }, sfxVolume: 1, refuse: [] },
  knowledgia: { name: 'knowledgia', what: 'Shaded relief map with slate-blue sea and heraldic colours, serif letters, slow orchestral story', look: 'knowledgia', maps: ['relief', 'vintage'], transition: 'dissolve', transitions: ['dissolve', 'dip', 'luma', 'ink', 'none'], pace: 1.25, motion: 'calm', music: ['mysterious', 'epic'],
    captions: { font: 'Martel', highlight: '#F2C14E', strokeWidth: 4 }, sfxVolume: 0.75,
    refuse: [{ test: /^(cut|shot|film)\./, why: 'realistic scenes belong to the theme ggt' }, { test: /^map\.(skydive|orbit)$/, why: 'it needs satellite pictures from close by (theme ggt); use map.place' }, { test: /^hook\.(zoom|countdown)$/, why: 'too loud for this theme; use hook.border, hook.missing, hook.scale or hook.beforeafter' }] },
};
/** every scene that would mix two styles, in one message; '' when all fits */
export function checkTheme(name: string, scenes: (Order & { transition?: any })[], story: { look?: unknown; transition?: any } = {}): string {
  const t = THEMES[name]; if (!t) return `Unknown theme "${name}". Use one of: ${Object.keys(THEMES).join(', ')}.`; const bad: string[] = [], other = Object.values(THEMES).filter((x) => x !== t), type = (x: any) => (typeof x === 'string' ? x : x?.type);
  if (typeof story.look === 'string' && story.look !== t.look) bad.push(`"look": "${story.look}" does not go with the theme ${name}. Leave "look" out.`); if (story.transition && !t.transitions.includes(type(story.transition))) bad.push(`transition "${type(story.transition)}" does not go with the theme ${name}. Use one of: ${t.transitions.join(', ')}.`);
  scenes.forEach((s, i) => { const at = `Scene ${i + 1} (${s.use ?? 'scene'}): `, r = t.refuse.find((x) => x.test.test(String(s.use)));
    if (r) bad.push(`${at}${r.why}.`); if (typeof s.look === 'string' && s.look !== t.look) bad.push(`${at}look "${s.look}" is another style. Leave "look" out.`);
    if (typeof s.style === 'string' && !t.maps.includes(s.style)) bad.push(`${at}map style "${s.style}" is not part of the theme ${name}. Use one of: ${t.maps.join(', ')}.`); if (s.close && other.length && !t.maps.includes('satellite')) bad.push(`${at}"close" shows satellite pictures, they belong to the theme ggt.`);
    if (s.transition && !t.transitions.includes(type(s.transition))) bad.push(`${at}transition "${type(s.transition)}" does not go with the theme ${name}. Use one of: ${t.transitions.join(', ')}.`); });
  return bad.join('\n');
}

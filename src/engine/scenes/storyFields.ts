/** Fields for a whole story (most work on one scene too): one line each for `node scripts/scenes.mjs` and one example for `scenes.mjs <name>`. */
export const STORY_FIELDS: Record<string, { what: string; example: unknown; file?: string }> = {
  guide: { what: 'nobody gets lost, dizzy or left behind: ring on the target before a dive, small globe on another continent, calm camera, a light that leads the eye, one star at a time, texts long enough to read; true, or parts switched off (where, mini, comfort, path, star, read)', example: { guide: { star: false } }, file: 'examples/story-guide.json' },
};

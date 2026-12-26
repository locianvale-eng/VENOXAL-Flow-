/** Fields for a whole story (most work on one scene too): one line each for `node scripts/scenes.mjs` and one example for `scenes.mjs <name>`. */
export const STORY_FIELDS: Record<string, { what: string; example: unknown; file?: string }> = {
  guide: { what: 'nobody gets lost, dizzy or left behind: ring on the target before a dive, small globe on another continent, calm camera, a light that leads the eye, one star at a time, texts long enough to read; true, or parts switched off (where, mini, comfort, path, star, read)', example: { guide: { star: false } }, file: 'examples/story-guide.json' },
  soundPlace: { what: 'sounds come from where things are on the map: left, right, passing by; far things quieter and duller; the voice stays in the middle, a phone with one speaker loses nothing', example: { soundPlace: true }, file: 'examples/story-sound.json' },
  air: { what: 'the background follows the height of the camera: almost silent in space, wind in the clouds, birds, waves or a city on the ground', example: { air: true }, file: 'examples/story-sound.json' },
  hush: { what: '0.4 s without effects and background before the biggest moment, then one deep soft hit, once per video; true or the word it comes before', example: { hush: { word: 'gone' } }, file: 'examples/story-sound.json' },
  motif: { what: 'four notes of a real piano on the biggest moment, in the key of the music: the same notes in every video of the channel; own notes: {"notes": [...]}', example: { motif: { notes: ['A3', 'E4', 'C5', 'B4'] } }, file: 'examples/story-sound.json' },
};

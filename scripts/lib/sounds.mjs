// What a sound means -> where to look for it. Folder names of the sound packs are tags, the best match first; a real recording
// always wins, `synth` is the stand-in from our own pack (none: the moment stays quiet when no recording is there).
//   vol: loudness, gap: seconds before the same meaning may sound again, max: seconds of the file that are used,
//   bed: a background sound that lasts as long as the event does.
export const KIND = {
  // camera and cuts, by size
  cut: { tags: ['whoosh', 'swoosh-fast', 'transition-swish', 'swoosh-short'], synth: 'whoosh_s', vol: 0.5, gap: 0.3, max: 1.2 },
  'move:s': { tags: ['swoosh-short', 'whoosh', 'swoosh-fast', 'transition-swish'], synth: 'whoosh_s', vol: 0.45, gap: 0.5, max: 1.2 },
  'move:m': { tags: ['whoosh', 'air-rush', 'whoosh-air', 'swoosh-fast'], synth: 'whoosh_m', vol: 0.55, gap: 0.5, max: 1.8 },
  'move:l': { tags: ['whoosh-big', 'air-rush', 'zoom-out', 'zoom-in'], synth: 'whoosh_l', vol: 0.65, gap: 0.5, max: 3 },
  // words, numbers, marks
  pop: { tags: ['pop', 'bubble-pop'], synth: 'pop', vol: 0.5, gap: 0.12, max: 0.8 },
  key: { tags: ['click', 'ui-click', 'mouse-click', 'button-press'], synth: 'click', vol: 0.5, gap: 0.12, max: 0.5 },
  type: { tags: ['click', 'ui-click', 'mouse-click'], synth: 'click', vol: 0.3, gap: 0.045, max: 0.2 },
  tick: { tags: ['tick'], synth: 'tick', vol: 0.3, gap: 0.05, max: 0.2 },
  clock: { tags: ['clock-tick', 'ticking', 'clock-chime'], synth: 'tick', vol: 0.55, gap: 0.5, max: 0.9 },
  ding: { tags: ['ding', 'bell', 'success-chime', 'notification-chime'], synth: 'ding', vol: 0.4, gap: 0.3, max: 2 },
  wrong: { tags: ['buzzer', 'error-buzzer'], synth: 'thud', vol: 0.4, gap: 0.8, max: 1.2 },
  draw: { tags: ['pen-writing', 'quill', 'pencil', 'scratch'], synth: 'whoosh_s', vol: 0.4, gap: 0.8, max: 2.5 },
  stamp: { tags: ['stamp', 'rubber-stamp', 'stamp-ink'], synth: 'thud', vol: 0.65, gap: 0.3, max: 1 },
  paper: { tags: ['map-paper', 'paper', 'paper-rustle', 'page', 'page-turn', 'scroll-unroll'], synth: 'whoosh_s', vol: 0.45, gap: 0.5, max: 1.5 },
  flag: { tags: ['flag-snap', 'flag', 'flag-flapping'], synth: 'whoosh_s', vol: 0.45, gap: 0.6, max: 1.6 },
  // drama
  thud: { tags: ['thud', 'stone-drop', 'impact'], synth: 'thud', vol: 0.65, gap: 0.3, max: 1.5 },
  hit: { tags: ['cinematic-impact', 'impact', 'timpani-hit', 'orchestra-hit', 'sub'], synth: 'boom', vol: 0.65, gap: 1, max: 3 },
  boom: { tags: ['explosion', 'boom', 'deep-boom', 'cannon'], synth: 'boom', vol: 0.75, gap: 1, max: 4 },
  riser: { tags: ['riser', 'cinematic-riser'], synth: 'riser', vol: 0.45, gap: 2, max: 3 },
  drum: { tags: ['war-drum', 'wardrum', 'drum', 'timpani-hit'], synth: 'thud', vol: 0.6, gap: 0.5, max: 2.5 },
  rumble: { tags: ['rumble', 'earthquake', 'volcano'], synth: 'boom', vol: 0.55, gap: 2, max: 4 },
  crack: { tags: ['map-crack', 'ice-crack', 'crack'], synth: 'thud', vol: 0.55, gap: 0.5, max: 1.5 },
  thunder: { tags: ['thunder', 'lightning', 'thunderstorm'], synth: 'boom', vol: 0.6, gap: 2, max: 4 },
  splash: { tags: ['splash', 'water-splash', 'splash-big', 'water-throw'], synth: 'splash', vol: 0.5, gap: 0.5, max: 2 },
  drop: { tags: ['melt', 'bubbles', 'water-drop'], synth: null, vol: 0.4, gap: 1, max: 1.5 },
  sonar: { tags: ['submarine-sonar', 'ping'], synth: 'ding', vol: 0.4, gap: 1.5, max: 3 },
  coin: { tags: ['coin', 'coins', 'cash', 'coins-pour'], synth: 'ding', vol: 0.45, gap: 0.5, max: 1.5 },
  cheer: { tags: ['cheer-small', 'crowd-cheer', 'applause'], synth: null, vol: 0.4, gap: 3, max: 3 },
  // vehicles and people
  plane: { tags: ['jet-flyby', 'airplane-flyby', 'jet', 'plane', 'jet-takeoff'], synth: 'whoosh_l', vol: 0.5, gap: 1, max: 6 },
  helicopter: { tags: ['helicopter'], synth: 'whoosh_l', vol: 0.45, gap: 1, max: 6 },
  horn: { tags: ['ship-horn', 'harbor-ships'], synth: null, vol: 0.4, gap: 2, max: 3 },
  train: { tags: ['steam-train', 'train', 'train-passing', 'chug'], synth: 'whoosh_m', vol: 0.45, gap: 1, max: 6 },
  car: { tags: ['car-pass', 'car-pass-by', 'motor', 'truck'], synth: 'whoosh_m', vol: 0.45, gap: 1, max: 4 },
  truck: { tags: ['truck', 'motor', 'car-pass'], synth: 'whoosh_m', vol: 0.45, gap: 1, max: 5 },
  submarine: { tags: ['submarine-sonar', 'ping', 'underwater'], synth: 'ding', vol: 0.4, gap: 1, max: 4 },
  rocket: { tags: ['rocket-launch', 'jet-takeoff', 'jet'], synth: 'boom', vol: 0.5, gap: 1, max: 6 },
  camel: { tags: ['camel', 'footsteps-sand'], synth: null, vol: 0.4, gap: 2, max: 3 },
  horse: { tags: ['horse-gallop', 'gallop'], synth: null, vol: 0.45, gap: 2, max: 5 },
  steps: { tags: ['footsteps', 'footsteps-gravel', 'footsteps-sand', 'snowstep'], synth: null, vol: 0.4, gap: 1, max: 4 },
  march: { tags: ['march', 'marching-soldiers'], synth: 'thud', vol: 0.45, gap: 2, max: 6 },
  // backgrounds
  'bed:sea': { tags: ['waves', 'ocean-waves', 'wave-crash', 'windsea'], synth: null, vol: 0.28, gap: 0, bed: true },
  'bed:rain': { tags: ['rain', 'heavy-rain', 'storm', 'thunderstorm'], synth: null, vol: 0.3, gap: 0, bed: true },
  'bed:under': { tags: ['underwater', 'underwater-ambience', 'bubbles'], synth: null, vol: 0.3, gap: 0, bed: true },
  'bed:wind': { tags: ['wind', 'wind2', 'wind-howling', 'mountain-wind'], synth: null, vol: 0.22, gap: 0, bed: true },
  'bed:ice': { tags: ['arctic-wind', 'wind', 'wind2', 'snowstorm'], synth: null, vol: 0.25, gap: 0, bed: true },
  'bed:desert': { tags: ['desert-wind', 'wind', 'wind2', 'sandstorm'], synth: null, vol: 0.22, gap: 0, bed: true },
  'bed:lava': { tags: ['lava-bubbling', 'volcano', 'rumble', 'fire'], synth: null, vol: 0.35, gap: 0, bed: true },
  'bed:cave': { tags: ['cave-drip', 'cave-ambience', 'deep'], synth: null, vol: 0.3, gap: 0, bed: true },
  'bed:water': { tags: ['water-throw', 'waves', 'ocean-waves'], synth: null, vol: 0.3, gap: 0, bed: true },
  'bed:fire': { tags: ['fire', 'fire-crackle'], synth: null, vol: 0.35, gap: 0, bed: true },
  'bed:crowd': { tags: ['crowd', 'chatter', 'crowd-murmur', 'market-ambience'], synth: null, vol: 0.22, gap: 0, bed: true },
  'bed:battle': { tags: ['battle-distant', 'battlefield-ambience', 'wardrum'], synth: null, vol: 0.3, gap: 0, bed: true },
  'bed:forest': { tags: ['forest-birds', 'dawnbird', 'jungle-ambience', 'rainforest'], synth: null, vol: 0.25, gap: 0, bed: true },
};
/** the sound of a vehicle or model by its name ("cargo_ship" -> the ship's sounds) */
export function vehicleSound(name) {
  const n = String(name ?? '').toLowerCase();
  if (/heli|chopper/.test(n)) return 'helicopter'; if (/plane|jet|aircraft|airliner|boeing/.test(n)) return 'plane'; if (/submarine|u-?boat/.test(n)) return 'submarine';
  if (/ship|boat|ferry|vessel|tanker|container|galleon|sail/.test(n)) return 'horn'; if (/train|locomotive|rail/.test(n)) return 'train'; if (/truck|lorry|tank|convoy|bus/.test(n)) return 'truck';
  if (/rocket|missile/.test(n)) return 'rocket'; if (/camel/.test(n)) return 'camel'; if (/horse|cavalry/.test(n)) return 'horse'; if (/soldier|army|troop/.test(n)) return 'march'; if (/car|jeep|van|taxi/.test(n)) return 'car'; if (/walk|person|man|woman|people/.test(n)) return 'steps';
  return null;
}

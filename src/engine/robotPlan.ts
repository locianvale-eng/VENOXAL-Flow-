/** What the robot check (scripts/robot.mjs) needs from the engine, as one module so that the map data is loaded once. */
export { things } from './guidePlan';
export { planMap } from './scenes/mapScene';
export { framePoints, readMapsWith, resolvePlace } from './scenes/places';
export { cameraAtKeys } from './mapCamera';
export { guideScene } from './guidePlan';
export { badGuide } from './guide';

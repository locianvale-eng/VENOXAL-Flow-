/** Four pictures of a model with an arrow that shows where the app thinks its front is (scripts/model-check.mjs). */
import { loadModel } from '../engine/modelLoader';
import { measurePose } from '../engine/modelMeasure';
import { type Axis, type ModelKind, type ModelPose } from '../engine/modelPose';
import { builtInVehicle, fileVehicle, vehiclePicture, type Vehicle, type Vehicle3D } from '../engine/vehicles3d';

export interface ModelCheck { url?: string; name: string; vehicle?: Vehicle; kind?: ModelKind; front?: Axis; up?: Axis; lengthM?: number; ground?: number }
export async function modelCheck(o: ModelCheck): Promise<{ pose: ModelPose | null; clips: string[]; png: string }> {
  let v: Vehicle3D, pose: ModelPose | null = null, clips: string[] = [];
  if (o.vehicle) v = builtInVehicle(o.vehicle);
  else {
    const m = await loadModel({ url: o.url!, name: o.name }); clips = m.animations.map((a) => a.name); pose = measurePose(m.object, o.name, o);
    v = await fileVehicle(o.url!, pose);
  }
  const S = 420, c = document.createElement('canvas'); c.width = S * 2; c.height = S * 2 + 70; const x = c.getContext('2d')!; x.fillStyle = '#dfe6ec'; x.fillRect(0, 0, c.width, c.height);
  const views: [string, [number, number], number][] = [['From above', [1, 0], 0], ['Side', [1, 0], 86], ['Seen from the front', [0, 1], 80], ['On a tilted map', [0.8, -0.6], 48]];
  x.font = '600 22px "Noto Sans", sans-serif'; views.forEach(([label, dir, tilt], i) => {
    const X = (i % 2) * S, Y = Math.floor(i / 2) * S; x.strokeStyle = '#b9c4ce'; x.strokeRect(X, Y, S, S); x.drawImage(vehiclePicture(v, { dir, tilt, t: 0.3, size: S / 1.6 - 20 }), X, Y, S, S); x.fillStyle = '#22303c'; x.fillText(label, X + 14, Y + 30);
    const L = 60, cx = X + S / 2 - 30 * dir[0], cy = Y + S - 40, dy = dir[1] * Math.cos((tilt * Math.PI) / 180); if (i === 2) return;
    x.strokeStyle = x.fillStyle = '#e02020'; x.lineWidth = 6; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + dir[0] * L, cy + dy * L); x.stroke(); const an = Math.atan2(dy, dir[0]); x.save(); x.translate(cx + dir[0] * L, cy + dy * L); x.rotate(an); x.beginPath(); x.moveTo(22, 0); x.lineTo(-4, -12); x.lineTo(-4, 12); x.fill(); x.restore();
  });
  x.fillStyle = '#22303c'; x.fillText(`${o.name}${pose ? `   front ${pose.front}, up ${pose.up}, ${pose.lengthM} m, ${pose.kind}, sure ${Math.round(pose.sure * 100)} %` : `   ${v.lengthM} m`}`, 14, S * 2 + 44); return { pose, clips, png: c.toDataURL('image/png') };
}

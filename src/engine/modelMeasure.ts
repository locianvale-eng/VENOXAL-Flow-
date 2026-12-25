/** Reads the shape and bones of a loaded model and finds its front, up side and size (see modelPose.ts). Used by model-check and for model files that were never checked. */
import * as THREE from 'three';
import { detectPose, frontFromBones, kindOf, type Axis, type ModelKind, type ModelPose } from './modelPose';

export interface PoseHints { kind?: ModelKind; front?: Axis; up?: Axis; lengthM?: number; ground?: number }
export function measurePose(object: THREE.Object3D, name: string, o: PoseHints = {}): ModelPose {
  const pts: number[] = [], p = new THREE.Vector3(); object.updateMatrixWorld(true);
  object.traverse((c) => { const me = c as THREE.SkinnedMesh; if (!me.isMesh) return; const a = me.geometry.getAttribute('position'), step = Math.max(1, Math.floor(a.count / 6000)); for (let i = 0; i < a.count; i += step) { me.getVertexPosition(i, p).applyMatrix4(me.matrixWorld); pts.push(p.x, p.y, p.z); } });
  const unit = Number(object.userData.fileScale) || 1; if (unit !== 1) for (let i = 0; i < pts.length; i++) pts[i] *= unit;
  const bones: { name: string; at: number[] }[] = []; object.traverse((c) => { if ((c as THREE.Bone).isBone) bones.push({ name: c.name, at: c.getWorldPosition(p).toArray() }); });
  const pose = detectPose(pts, o.kind ?? kindOf(name), { front: o.front ?? frontFromBones(bones, o.up) ?? undefined, up: o.up, lengthM: o.lengthM }); if (o.ground !== undefined) pose.ground = o.ground;
  return pose;
}

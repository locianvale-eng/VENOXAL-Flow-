import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import {
  Camera,
  Layers,
  RotateCcw,
  Sun,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Upload,
  Grid3x3,
  Axis3d,
  Move,
  RotateCw,
  Maximize2,
  Box,
  Trees,
  Copy,
  FlipHorizontal2,
  Download,
  ArrowDownToLine,
  User,
  Shirt,
  Shapes,
} from 'lucide-react';
import type {
  Camera3DPreset,
  Lighting3DMood,
  Material3DPreset,
  Prop3DItem,
  Prop3DKind,
  Scene3DState,
  Shading3DMode,
  Transform3DMode,
} from '../types/studio';
import {
  BLENDER_CATALOG,
  MATERIAL_3D_PRESETS,
  buildBlenderAssetMesh,
  serializeObject3DToObj,
  type BlenderAssetCategory,
} from '../engine/blenderMeshes';

interface ThreeSceneStageProps {
  mode: 'scene' | 'assets' | 'blender';
  scene3D: Scene3DState;
  onUpdateScene3D: (next: Scene3DState) => void;
  onCaptureToTimeline: (dataUrl: string, name: string, targetTrack: 'video' | 'overlay') => void;
  onUpload3DModelFile?: (file: File) => Promise<{ url: string; format: 'glb' | 'gltf' | 'obj'; driveFileId?: string } | null>;
}

const LIGHTING_PRESETS: Record<
  Lighting3DMood,
  {
    label: string;
    sky: number;
    fog: number;
    keyColor: number;
    keyIntensity: number;
    hemiSky: number;
    hemiGround: number;
    accent: number;
  }
> = {
  'golden-dusk': {
    label: 'Golden Dusk',
    sky: 0x3b2a3e,
    fog: 0x4b3344,
    keyColor: 0xffb36b,
    keyIntensity: 2.6,
    hemiSky: 0xd992a6,
    hemiGround: 0x2d3228,
    accent: 0xff6b45,
  },
  moonlit: {
    label: 'Moonlit Night',
    sky: 0x101726,
    fog: 0x151e30,
    keyColor: 0x9ec5ff,
    keyIntensity: 1.9,
    hemiSky: 0x456091,
    hemiGround: 0x121620,
    accent: 0x57a0ff,
  },
  'cyber-neon': {
    label: 'Cyber Neon',
    sky: 0x140f24,
    fog: 0x1d1233,
    keyColor: 0xff4d7a,
    keyIntensity: 2.4,
    hemiSky: 0x4ce0ff,
    hemiGround: 0x1b1029,
    accent: 0x00f0ff,
  },
  'misty-dawn': {
    label: 'Misty Dawn',
    sky: 0x4a5568,
    fog: 0x5f6b7e,
    keyColor: 0xffe4c4,
    keyIntensity: 2.2,
    hemiSky: 0xcbd5e1,
    hemiGround: 0x333c34,
    accent: 0xf4a261,
  },
};

const CAMERA_PRESETS: Record<
  Camera3DPreset,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  hero: { label: 'Hero Wide', pos: [0.6, 2.3, 7.2], target: [0, 1.5, 0] },
  'low-angle': { label: 'Low Angle', pos: [2.2, 0.9, 5.2], target: [0, 2.0, 0] },
  aerial: { label: 'Orbital Aerial', pos: [5.4, 5.8, 6.2], target: [0, 1.0, 0] },
  closeup: { label: 'Close-Up', pos: [-1.4, 1.8, 3.6], target: [0, 1.6, 0] },
};

export const PROP_CATALOG = BLENDER_CATALOG;

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createProceduralStoneTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#474c45';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 600; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, y, 4 + (i % 6), 4 + (i % 5));
  }
  ctx.strokeStyle = 'rgba(20, 22, 24, 0.35)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function applyShadingToGroup(group: THREE.Object3D, shading: Shading3DMode, item: Prop3DItem) {
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material || mesh.userData.isContactShadow) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((mat) => {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.wireframe = shading === 'wireframe';
        if (shading === 'solid') {
          if (!mat.userData.origColor) mat.userData.origColor = mat.color.getHex();
          mat.color.setHex(0xb8beca);
          mat.roughness = 0.72;
          mat.metalness = 0.05;
        } else {
          if (mat.userData.origColor !== undefined) {
            mat.color.setHex(mat.userData.origColor);
          }
          if (typeof item.roughness === 'number' && mat.userData.isAccentMat) {
            mat.roughness = item.roughness;
          }
          if (typeof item.metalness === 'number' && mat.userData.isAccentMat) {
            mat.metalness = item.metalness;
          }
        }
        mat.needsUpdate = true;
      }
    });
  });
}

/**
 * Builds composite 5-12 part procedural 3D meshes pivoted at bottom-center (y=0).
 */
function buildCompositeProp(
  item: Prop3DItem,
  contactTex: THREE.CanvasTexture,
  shading: Shading3DMode
): THREE.Group {
  const blenderMesh = buildBlenderAssetMesh(item, contactTex);
  if (blenderMesh) {
    blenderMesh.name = item.id;
    blenderMesh.position.set(item.x, item.y, item.z);
    blenderMesh.scale.set(
      item.scale * (item.scaleX ?? 1),
      item.scale * (item.scaleY ?? 1),
      item.scale * (item.scaleZ ?? 1)
    );
    blenderMesh.rotation.set(
      ((item.rotationX || 0) * Math.PI) / 180,
      (item.rotationY * Math.PI) / 180,
      ((item.rotationZ || 0) * Math.PI) / 180
    );
    blenderMesh.visible = item.visible;
    applyShadingToGroup(blenderMesh, shading, item);
    return blenderMesh;
  }

  const group = new THREE.Group();
  group.name = item.id;
  const accent = new THREE.Color(item.accentColor || '#FF4D33');
  const rough = typeof item.roughness === 'number' ? item.roughness : 0.45;
  const metal = typeof item.metalness === 'number' ? item.metalness : 0.12;

  // Ground contact shadow plane
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 2.2),
    new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
    })
  );
  shadowPlane.userData.isContactShadow = true;
  shadowPlane.userData.isShadowDisc = true;
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.02;
  group.add(shadowPlane);

  if (item.kind === 'sakura-tree') {
    const bark = new THREE.MeshStandardMaterial({ color: 0x4c362c, roughness: 0.9, metalness: 0.02 });
    const blossomMain = new THREE.MeshStandardMaterial({ color: accent, roughness: Math.max(0.55, rough), metalness: 0.02 });
    blossomMain.userData.isAccentMat = true;
    const blossomLight = new THREE.MeshStandardMaterial({ color: 0xffd9e8, roughness: 0.78, metalness: 0.0 });

    // Root flare + main curved trunk
    const rootFlare = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 0.45, 9), bark);
    rootFlare.position.y = 0.22;
    group.add(rootFlare);

    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.35, 0),
      new THREE.Vector3(0.14, 1.05, 0.06),
      new THREE.Vector3(-0.08, 1.85, -0.05),
      new THREE.Vector3(0.05, 2.45, 0),
    ]);
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 14, 0.13, 8, false), bark);
    trunk.castShadow = true;
    group.add(trunk);

    // 3 primary limbs
    const branchSpecs: Array<{ pts: [number, number, number][]; r: number }> = [
      { pts: [[0.04, 1.6, 0], [0.55, 2.15, 0.25], [0.95, 2.35, 0.4]], r: 0.065 },
      { pts: [[-0.04, 1.75, 0], [-0.62, 2.2, -0.22], [-1.05, 2.5, -0.35]], r: 0.06 },
      { pts: [[0, 1.9, 0], [0.15, 2.4, -0.58], [0.25, 2.75, -0.88]], r: 0.055 },
    ];
    branchSpecs.forEach((b) => {
      const c = new THREE.CatmullRomCurve3(b.pts.map((p) => new THREE.Vector3(...p)));
      const bm = new THREE.Mesh(new THREE.TubeGeometry(c, 10, b.r, 6, false), bark);
      group.add(bm);
    });

    // Multi-cluster sakura canopy
    const clusters: Array<[number, number, number, number, boolean]> = [
      [0, 2.85, 0, 0.82, false],
      [0.85, 2.48, 0.35, 0.65, true],
      [-0.88, 2.58, -0.28, 0.7, false],
      [0.24, 2.88, -0.72, 0.62, true],
      [-0.35, 2.42, 0.58, 0.56, false],
      [0.45, 3.05, 0.1, 0.55, true],
    ];
    clusters.forEach(([x, y, z, rad, isLight]) => {
      const foliage = new THREE.Mesh(
        new THREE.DodecahedronGeometry(rad, 1),
        isLight ? blossomLight : blossomMain
      );
      foliage.position.set(x, y, z);
      foliage.scale.set(1.15, 0.72, 1.05);
      foliage.castShadow = true;
      group.add(foliage);
    });
  } else if (item.kind === 'pine-tree') {
    const bark = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.92, metalness: 0.02 });
    const needlesDark = new THREE.MeshStandardMaterial({ color: accent, roughness: Math.max(0.65, rough), metalness: 0.02 });
    needlesDark.userData.isAccentMat = true;
    const needlesTip = new THREE.MeshStandardMaterial({ color: 0x40916c, roughness: 0.78, metalness: 0.02 });

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.21, 1.4, 8), bark);
    trunk.position.y = 0.7;
    trunk.castShadow = true;
    group.add(trunk);

    // 4 tiered conifer foliage cones
    const tiers: Array<[number, number, number, boolean]> = [
      [1.25, 1.15, 1.1, false],
      [1.9, 0.95, 1.0, true],
      [2.5, 0.72, 0.9, false],
      [3.02, 0.45, 0.75, true],
    ];
    tiers.forEach(([y, r, h, light]) => {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(r, h, 8),
        light ? needlesTip : needlesDark
      );
      cone.position.y = y;
      cone.castShadow = true;
      group.add(cone);
    });
  } else if (item.kind === 'torii-gate') {
    const vermilion = new THREE.MeshStandardMaterial({ color: accent, roughness: rough, metalness: metal });
    vermilion.userData.isAccentMat = true;
    const darkCap = new THREE.MeshStandardMaterial({ color: 0x26262e, roughness: 0.65, metalness: 0.18 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.88, metalness: 0.04 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xe3b857, roughness: 0.22, metalness: 0.85 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xc9a975, roughness: 0.9, metalness: 0 });

    for (const sx of [-1.25, 1.25]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.35, 12), stone);
      base.position.set(sx, 0.175, 0);
      group.add(base);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.75, 16), vermilion);
      pillar.position.set(sx, 1.65, 0);
      pillar.castShadow = true;
      group.add(pillar);
    }

    const nuki = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.18, 0.16), vermilion);
    nuki.position.set(0, 2.48, 0);
    group.add(nuki);

    const shimaki = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.2, 0.26), vermilion);
    shimaki.position.set(0, 3.02, 0);
    group.add(shimaki);

    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.16, 0.34), darkCap);
    kasagi.position.set(0, 3.18, 0);
    group.add(kasagi);

    for (const sx of [-2.12, 2.12]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.32), darkCap);
      tip.position.set(sx, 3.24, 0);
      tip.rotation.z = sx > 0 ? 0.24 : -0.24;
      group.add(tip);
    }

    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.08), darkCap);
    plaque.position.set(0, 2.76, 0.06);
    group.add(plaque);
    const plaqueTrim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.44, 0.095), gold);
    plaqueTrim.position.set(0, 2.76, 0.06);
    group.add(plaqueTrim);

    const ropeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.2, 2.38, 0.12),
      new THREE.Vector3(-0.55, 2.12, 0.15),
      new THREE.Vector3(0, 2.04, 0.16),
      new THREE.Vector3(0.55, 2.12, 0.15),
      new THREE.Vector3(1.2, 2.38, 0.12),
    ]);
    const rope = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 18, 0.055, 8, false), ropeMat);
    group.add(rope);
  } else if (item.kind === 'stone-lantern') {
    const stone = new THREE.MeshStandardMaterial({ color: 0x6f7378, roughness: 0.88, metalness: 0.05 });
    const darkStone = new THREE.MeshStandardMaterial({ color: 0x44484f, roughness: 0.78, metalness: 0.1 });
    const glow = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    glow.userData.isAccentMat = true;

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.46, 0.24, 6), darkStone);
    base.position.y = 0.12;
    group.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.9, 8), stone);
    shaft.position.y = 0.68;
    group.add(shaft);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.2, 0.18, 6), darkStone);
    collar.position.y = 1.22;
    group.add(collar);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.34, 6), glow);
    core.position.y = 1.48;
    group.add(core);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.32, 6), darkStone);
    roof.position.y = 1.8;
    group.add(roof);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), stone);
    finial.position.y = 2.0;
    group.add(finial);
  } else if (item.kind === 'katana-stand') {
    const lacquer = new THREE.MeshStandardMaterial({ color: 0x1c171a, roughness: 0.22, metalness: 0.15 });
    const steel = new THREE.MeshStandardMaterial({ color: accent, roughness: Math.min(0.35, rough), metalness: Math.max(0.75, metal) });
    steel.userData.isAccentMat = true;
    const gold = new THREE.MeshStandardMaterial({ color: 0xd4a448, roughness: 0.28, metalness: 0.88 });
    const wrap = new THREE.MeshStandardMaterial({ color: 0x7c2529, roughness: 0.82, metalness: 0.04 });

    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.36), lacquer);
    foot.position.y = 0.04;
    group.add(foot);
    for (const sx of [-0.4, 0.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.52, 0.14), lacquer);
      post.position.set(sx, 0.32, 0);
      group.add(post);
    }
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.055, 0.025), steel);
    blade.position.set(0.18, 0.62, 0);
    blade.rotation.z = 0.03;
    group.add(blade);
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 12), gold);
    tsuba.rotation.z = Math.PI / 2;
    tsuba.position.set(-0.54, 0.6, 0);
    group.add(tsuba);
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.46, 10), wrap);
    hilt.rotation.z = Math.PI / 2;
    hilt.position.set(-0.79, 0.59, 0);
    group.add(hilt);
  } else if (item.kind === 'sakura-orb') {
    const bronze = new THREE.MeshStandardMaterial({ color: 0x9b754e, roughness: 0.28, metalness: 0.86 });
    const coreMat = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 1.4,
      roughness: rough,
      metalness: metal,
    });
    coreMat.userData.isAccentMat = true;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.22, 16), bronze);
    base.position.y = 0.11;
    group.add(base);
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.035, 10, 32), bronze);
    ring1.position.y = 1.0;
    ring1.rotation.x = 0.45;
    group.add(ring1);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.028, 10, 28), bronze);
    ring2.position.y = 1.0;
    ring2.rotation.y = 0.9;
    ring2.rotation.x = -0.5;
    group.add(ring2);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 2), coreMat);
    orb.position.y = 1.0;
    group.add(orb);
  } else if (item.kind === 'hologram-cube') {
    const chrome = new THREE.MeshStandardMaterial({ color: 0x2e3545, roughness: 0.25, metalness: 0.88 });
    const holo = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 1.5,
      roughness: rough,
      metalness: metal,
      transparent: true,
      opacity: 0.72,
    });
    holo.userData.isAccentMat = true;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 0.14, 12), chrome);
    pad.position.y = 0.07;
    group.add(pad);
    const outerCube = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), holo);
    outerCube.position.y = 0.92;
    outerCube.rotation.set(0.4, 0.6, 0.2);
    group.add(outerCube);
    const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), chrome);
    inner.position.y = 0.92;
    group.add(inner);
  } else if (item.kind === 'cinema-camera') {
    const matteBody = new THREE.MeshStandardMaterial({ color: 0x20242d, roughness: 0.58, metalness: 0.3 });
    const lensMetal = new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.2, metalness: 0.85 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.08, metalness: 0.9 });
    const tally = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 2.0 });
    tally.userData.isAccentMat = true;

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, 0.75, 10), matteBody);
    stand.position.y = 0.375;
    group.add(stand);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.68), matteBody);
    body.position.set(0, 0.95, 0);
    group.add(body);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.38, 16), lensMetal);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.94, 0.48);
    group.add(lens);
    const frontElement = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 16), glass);
    frontElement.rotation.x = Math.PI / 2;
    frontElement.position.set(0, 0.94, 0.68);
    group.add(frontElement);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.45), lensMetal);
    handle.position.set(0, 1.24, 0);
    group.add(handle);
    const tallyLight = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), tally);
    tallyLight.position.set(0.16, 1.15, 0.3);
    group.add(tallyLight);
  }

  group.position.set(item.x, item.y, item.z);
  group.scale.set(
    item.scale * (item.scaleX ?? 1),
    item.scale * (item.scaleY ?? 1),
    item.scale * (item.scaleZ ?? 1)
  );
  group.rotation.set(
    ((item.rotationX || 0) * Math.PI) / 180,
    (item.rotationY * Math.PI) / 180,
    ((item.rotationZ || 0) * Math.PI) / 180
  );
  group.visible = item.visible;
  applyShadingToGroup(group, shading, item);
  return group;
}

export const ThreeSceneStage: React.FC<ThreeSceneStageProps> = ({
  mode,
  scene3D,
  onUpdateScene3D,
  onCaptureToTimeline,
  onUpload3DModelFile,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modelFileInputRef = useRef<HTMLInputElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const propsGroupRef = useRef<THREE.Group | null>(null);
  const envGroupRef = useRef<THREE.Group | null>(null);
  const gridHelperRef = useRef<THREE.GridHelper | null>(null);
  const axesHelperRef = useRef<THREE.AxesHelper | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const contactTexRef = useRef<THREE.CanvasTexture | null>(null);
  const customModelsCacheRef = useRef<Map<string, THREE.Object3D>>(new Map());
  const requestRenderRef = useRef<() => void>(() => {});

  const [selectedPropId, setSelectedPropId] = useState<string>(scene3D.props[0]?.id || '');
  const [transformMode, setTransformMode] = useState<Transform3DMode>('translate');
  const [blenderSubPanel, setBlenderSubPanel] = useState<'objects' | 'lighting'>('objects');
  const [libraryCategory, setLibraryCategory] = useState<BlenderAssetCategory>(
    mode === 'blender' ? 'characters' : 'scene'
  );
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const shadingMode: Shading3DMode = scene3D.shadingMode || 'rendered';
  const showGrid = scene3D.showGrid ?? true;
  const showAxes = scene3D.showAxes ?? true;

  // Mount Three.js WebGLRenderer once with software-WebGL on-demand guard
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(260, container.clientWidth);
    const height = Math.max(200, container.clientHeight);

    const scene = new THREE.Scene();
    const mood = LIGHTING_PRESETS[scene3D.lightingMood];
    scene.background = new THREE.Color(mood.sky);
    scene.fog = new THREE.FogExp2(mood.fog, 0.032);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 120);
    const camPreset = CAMERA_PRESETS[scene3D.cameraPreset];
    camera.position.set(...camPreset.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(mood.hemiSky, mood.hemiGround, 0.9);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(mood.keyColor, mood.keyIntensity);
    key.position.set(6, 7, 5);
    key.castShadow = !isSoftwareGl;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    scene.add(key);

    const rim = new THREE.DirectionalLight(mood.accent, 1.1);
    rim.position.set(-5, 4, -6);
    scene.add(rim);

    // Outdoor Shrine Environment Group
    const envGroup = new THREE.Group();
    const stoneTex = createProceduralStoneTexture();
    const groundMat = new THREE.MeshStandardMaterial({
      map: stoneTex,
      roughness: 0.92,
      metalness: 0.02,
      color: 0x4e5948,
    });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(36, 36), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    envGroup.add(ground);

    const pathMat = new THREE.MeshStandardMaterial({ color: 0x8f8276, roughness: 0.85, metalness: 0.04 });
    const pathMesh = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.04, 16), pathMat);
    pathMesh.position.set(0, 0.015, 1.5);
    pathMesh.receiveShadow = true;
    envGroup.add(pathMesh);

    const mtnMat = new THREE.MeshStandardMaterial({ color: 0x3b3545, roughness: 0.95, metalness: 0 });
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      const dist = 16 + (i % 3) * 4;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5 + (i % 3), 5.5 + (i % 4) * 1.4, 7), mtnMat);
      cone.position.set(Math.cos(ang) * dist, 2.2, Math.sin(ang) * dist - 4);
      envGroup.add(cone);
    }

    const petalGeo = new THREE.PlaneGeometry(0.14, 0.1);
    const petalMat = new THREE.MeshStandardMaterial({
      color: 0xf9b4c9,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    const petals = new THREE.InstancedMesh(petalGeo, petalMat, 36);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 36; i++) {
      dummy.position.set(
        ((i * 1.7) % 10) - 5,
        0.7 + ((i * 0.63) % 3.6),
        ((i * 2.1) % 8) - 4
      );
      dummy.rotation.set(i * 0.5, i * 0.8, i * 0.3);
      dummy.scale.setScalar(0.85 + (i % 4) * 0.12);
      dummy.updateMatrix();
      petals.setMatrixAt(i, dummy.matrix);
    }
    petals.computeBoundingSphere();
    envGroup.add(petals);
    scene.add(envGroup);

    // Blender-style Grid Floor & World Axes Gizmo
    const grid = new THREE.GridHelper(24, 24, 0xff4d33, 0x394152);
    grid.position.y = 0.04;
    grid.visible = showGrid;
    scene.add(grid);

    const axes = new THREE.AxesHelper(2.4);
    axes.position.y = 0.05;
    axes.visible = showAxes;
    scene.add(axes);

    const propsGroup = new THREE.Group();
    scene.add(propsGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...camPreset.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 2.0;
    controls.maxDistance = 18;
    controls.update();

    const contactTex = createContactShadowTexture();
    contactTexRef.current = contactTex;
    sceneRef.current = scene;
    cameraRef.current = camera;
    rendererRef.current = renderer;
    controlsRef.current = controls;
    propsGroupRef.current = propsGroup;
    envGroupRef.current = envGroup;
    gridHelperRef.current = grid;
    axesHelperRef.current = axes;
    keyLightRef.current = key;
    hemiLightRef.current = hemi;

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) {
          frameId = window.setTimeout(done, 45);
        } else {
          done();
        }
      });
    };

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    const onResize = () => {
      if (!mountRef.current || disposed) return;
      const w = Math.max(240, mountRef.current.clientWidth);
      const h = Math.max(180, mountRef.current.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    requestRender();

    return () => {
      disposed = true;
      ro.disconnect();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      controls.dispose();
      envRT.dispose();
      stoneTex.dispose();
      contactTex.dispose();
      renderer.dispose();
    };
    // Mount WebGL once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync Lighting, Fog, Shading, Grid/Axes, Procedural Props & Uploaded GLB/OBJ Models
  useEffect(() => {
    const scene = sceneRef.current;
    const key = keyLightRef.current;
    const hemi = hemiLightRef.current;
    const propsGroup = propsGroupRef.current;
    const contactTex = contactTexRef.current;
    if (!scene || !key || !hemi || !propsGroup || !contactTex) return;

    const mood = LIGHTING_PRESETS[scene3D.lightingMood];
    scene.background = new THREE.Color(mood.sky);
    scene.fog = new THREE.FogExp2(mood.fog, (scene3D.fogDensity / 100) * 0.065);

    key.color.setHex(mood.keyColor);
    key.intensity = mood.keyIntensity;
    const elevRad = (scene3D.sunElevation * Math.PI) / 180;
    key.position.set(Math.cos(elevRad) * 9, Math.sin(elevRad) * 9 + 1.5, 5);

    hemi.color.setHex(mood.hemiSky);
    hemi.groundColor.setHex(mood.hemiGround);

    if (gridHelperRef.current) gridHelperRef.current.visible = showGrid;
    if (axesHelperRef.current) axesHelperRef.current.visible = showAxes;

    while (propsGroup.children.length > 0) {
      propsGroup.remove(propsGroup.children[0]);
    }

    for (const prop of scene3D.props) {
      if (prop.kind === 'custom-model' && prop.customModelUrl) {
        const cached = customModelsCacheRef.current.get(prop.customModelUrl);
        if (cached) {
          const clone = cached.clone(true);
          clone.position.set(prop.x, prop.y, prop.z);
          clone.scale.setScalar(prop.scale);
          clone.rotation.set(
            ((prop.rotationX || 0) * Math.PI) / 180,
            (prop.rotationY * Math.PI) / 180,
            ((prop.rotationZ || 0) * Math.PI) / 180
          );
          clone.visible = prop.visible;
          applyShadingToGroup(clone, shadingMode, prop);
          propsGroup.add(clone);
        } else {
          // Load GLB/GLTF or OBJ asynchronously and cache normalized root
          const url = prop.customModelUrl;
          const normalizeAndAdd = (obj: THREE.Object3D) => {
            const box = new THREE.Box3().setFromObject(obj);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(0.001, size.x, size.y, size.z);
            const normScale = 2.4 / maxDim;

            const wrapper = new THREE.Group();
            obj.position.set(-center.x, -box.min.y, -center.z);
            obj.scale.setScalar(normScale);
            wrapper.add(obj);

            customModelsCacheRef.current.set(url, wrapper);
            const clone = wrapper.clone(true);
            clone.position.set(prop.x, prop.y, prop.z);
            clone.scale.setScalar(prop.scale);
            clone.rotation.set(
              ((prop.rotationX || 0) * Math.PI) / 180,
              (prop.rotationY * Math.PI) / 180,
              ((prop.rotationZ || 0) * Math.PI) / 180
            );
            clone.visible = prop.visible;
            applyShadingToGroup(clone, shadingMode, prop);
            propsGroup.add(clone);
            requestRenderRef.current();
          };

          if (prop.customModelFormat === 'obj') {
            new OBJLoader().load(
              url,
              (obj) => normalizeAndAdd(obj),
              undefined,
              () => {
                // fallback visible placeholder
              }
            );
          } else {
            new GLTFLoader().load(
              url,
              (gltf) => normalizeAndAdd(gltf.scene),
              undefined,
              () => {
                // fallback
              }
            );
          }
        }
      } else {
        propsGroup.add(buildCompositeProp(prop, contactTex, shadingMode));
      }
    }

    requestRenderRef.current();
  }, [scene3D, shadingMode, showGrid, showAxes]);

  const applyCameraPreset = (preset: Camera3DPreset) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (cam && ctrl) {
      const spec = CAMERA_PRESETS[preset];
      cam.position.set(...spec.pos);
      ctrl.target.set(...spec.target);
      ctrl.update();
      requestRenderRef.current();
    }
    onUpdateScene3D({ ...scene3D, cameraPreset: preset });
  };

  const handleCapture = (transparentOverlay: boolean) => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const envGroup = envGroupRef.current;
    const grid = gridHelperRef.current;
    const axes = axesHelperRef.current;
    if (!renderer || !scene || !camera || !envGroup) return;

    const prevBg = scene.background;
    const prevFog = scene.fog;
    const prevEnvVis = envGroup.visible;
    const prevGrid = grid?.visible ?? false;
    const prevAxes = axes?.visible ?? false;

    if (grid) grid.visible = false;
    if (axes) axes.visible = false;

    if (transparentOverlay) {
      scene.background = null;
      scene.fog = null;
      envGroup.visible = false;
      renderer.setClearColor(0x000000, 0);
    }

    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');

    if (grid) grid.visible = prevGrid;
    if (axes) axes.visible = prevAxes;
    if (transparentOverlay) {
      scene.background = prevBg;
      scene.fog = prevFog;
      envGroup.visible = prevEnvVis;
    }
    renderer.render(scene, camera);

    onCaptureToTimeline(
      dataUrl,
      transparentOverlay
        ? `3D_Overlay_${scene3D.lightingMood}`
        : `3D_Render_${scene3D.cameraPreset}`,
      transparentOverlay ? 'overlay' : 'video'
    );
  };

  const handleSpawnProp = (kind: Prop3DKind) => {
    const meta = BLENDER_CATALOG.find((p) => p.kind === kind) || BLENDER_CATALOG[0];
    const preset = meta.materialPreset ? MATERIAL_3D_PRESETS[meta.materialPreset] : null;
    const spawnCoords: Array<[number, number]> = [
      [0, 1.35],
      [-0.95, 1.55],
      [0.95, 1.55],
      [-0.5, 2.05],
      [0.5, 2.05],
    ];
    const customCount = scene3D.props.filter(
      (p) => !['prop_torii_hero', 'prop_lantern_left', 'prop_katana_right'].includes(p.id)
    ).length;
    const [spawnX, spawnZ] = spawnCoords[customCount % spawnCoords.length];
    const newProp: Prop3DItem = {
      id: `prop_${kind}_${Date.now()}`,
      kind,
      name: meta.name,
      visible: true,
      x: spawnX,
      y: 0,
      z: spawnZ,
      scale: meta.category === 'characters' || meta.category === 'clothing' ? 1.15 : 1.0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      rotationX: 0,
      rotationY: 0,
      rotationZ: 0,
      roughness: preset?.roughness ?? 0.45,
      metalness: preset?.metalness ?? 0.12,
      emissiveIntensity: preset?.emissiveIntensity ?? 0,
      materialPreset: meta.materialPreset ?? 'standard',
      accentColor: meta.accentColor,
      secondaryColor: meta.secondaryColor,
    };
    onUpdateScene3D({
      ...scene3D,
      props: [...scene3D.props, newProp],
    });
    setSelectedPropId(newProp.id);
  };

  const handleDuplicateSelected = () => {
    if (!selectedProp) return;
    const dup: Prop3DItem = {
      ...selectedProp,
      id: `prop_dup_${Date.now()}`,
      name: `${selectedProp.name} Copy`,
      x: Number((selectedProp.x + 0.85).toFixed(2)),
    };
    onUpdateScene3D({
      ...scene3D,
      props: [...scene3D.props, dup],
    });
    setSelectedPropId(dup.id);
    setUploadStatus(`Duplicated ${selectedProp.name}`);
    setTimeout(() => setUploadStatus(null), 1800);
  };

  const handleMirrorSelected = () => {
    if (!selectedProp) return;
    updateSelectedProp({
      x: Number((-selectedProp.x).toFixed(2)),
      rotationY: -selectedProp.rotationY,
    });
  };

  const handleExportObj = () => {
    const propsGroup = propsGroupRef.current;
    if (!propsGroup) return;
    const objContent = serializeObject3DToObj(propsGroup, 'Venoxal_3D_Design');
    const blob = new Blob([objContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Venoxal_3D_Design_${Date.now()}.obj`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setUploadStatus('Exported 3D Scene (.OBJ)');
    setTimeout(() => setUploadStatus(null), 2200);
  };

  const handleCustom3DFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase();
    const format: 'glb' | 'gltf' | 'obj' =
      ext === 'obj' ? 'obj' : ext === 'gltf' ? 'gltf' : 'glb';

    setUploadStatus(`Loading ${file.name}...`);
    try {
      let url = URL.createObjectURL(file);
      let driveFileId: string | undefined;

      if (onUpload3DModelFile) {
        const res = await onUpload3DModelFile(file);
        if (res) {
          url = res.url;
          driveFileId = res.driveFileId;
        }
      }

      const newProp: Prop3DItem = {
        id: `prop_custom_${Date.now()}`,
        kind: 'custom-model',
        name: file.name.replace(/\.(glb|gltf|obj)$/i, ''),
        visible: true,
        x: 0,
        y: 0,
        z: 1.2,
        scale: 1,
        rotationX: 0,
        rotationY: 0,
        rotationZ: 0,
        roughness: 0.5,
        metalness: 0.2,
        accentColor: '#FF4D33',
        customModelUrl: url,
        customModelFormat: format,
        driveFileId,
      };
      onUpdateScene3D({
        ...scene3D,
        props: [...scene3D.props, newProp],
      });
      setSelectedPropId(newProp.id);
      setUploadStatus(`Imported ${file.name}`);
      setTimeout(() => setUploadStatus(null), 2600);
    } catch {
      setUploadStatus('Failed to load 3D file');
      setTimeout(() => setUploadStatus(null), 2600);
    }
  };

  const selectedProp =
    scene3D.props.find((p) => p.id === selectedPropId) || scene3D.props[0] || null;

  const updateSelectedProp = (patch: Partial<Prop3DItem>) => {
    if (!selectedProp) return;
    onUpdateScene3D({
      ...scene3D,
      props: scene3D.props.map((p) => (p.id === selectedProp.id ? { ...p, ...patch } : p)),
    });
  };

  const showObjectsTab =
    mode === 'assets' || (mode === 'blender' && blenderSubPanel === 'objects');
  const showLightingTab =
    mode === 'scene' || (mode === 'blender' && blenderSubPanel === 'lighting');

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-[#090A0E] overflow-hidden">
      <input
        ref={modelFileInputRef}
        type="file"
        accept=".glb,.gltf,.obj"
        onChange={handleCustom3DFileChange}
        className="hidden"
        aria-hidden="true"
      />

      {/* Live Interactive Three.js WebGL Viewport */}
      <div
        className={`relative bg-[#07080B] border-b lg:border-b-0 lg:border-r border-[#222631] shrink-0 overflow-hidden ${
          mode === 'blender'
            ? 'h-[320px] sm:h-[400px] lg:h-auto lg:flex-1'
            : 'h-[220px] sm:h-[260px] lg:h-auto lg:flex-1'
        }`}
      >
        <div
          ref={mountRef}
          data-testid="threejs-viewport"
          className="w-full h-full touch-none"
        />

        {/* Top-Left Blender Viewport Spec & Shading Bar (Solid dark surface — zero backdrop-blur over WebGL) */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="px-2.5 py-1 rounded-lg bg-[#101218]/90 border border-[#262A34] text-[11px] font-mono text-white pointer-events-auto flex items-center gap-2">
            <Box className="w-3.5 h-3.5 text-[#FF4D33]" />
            <span>
              Three.js PBR · {scene3D.props.filter((p) => p.visible).length} Objects
            </span>
          </div>

          {/* Blender Shading & Viewport Overlays */}
          <div className="flex items-center gap-1 bg-[#101218]/90 border border-[#262A34] rounded-lg p-1 pointer-events-auto">
            {(
              [
                { id: 'rendered', label: 'Rendered' },
                { id: 'solid', label: 'Solid' },
                { id: 'wireframe', label: 'Wire' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onUpdateScene3D({ ...scene3D, shadingMode: s.id })}
                className={`px-2 py-0.5 rounded text-[10.5px] font-semibold transition-colors ${
                  shadingMode === s.id
                    ? 'bg-[#FF4D33] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
            <span className="w-px h-3.5 bg-[#262A34] mx-0.5" />
            <button
              type="button"
              onClick={() => onUpdateScene3D({ ...scene3D, showGrid: !showGrid })}
              aria-label="Toggle 3D grid floor"
              title="Toggle Grid Floor"
              className={`p-1 rounded ${
                showGrid ? 'text-[#FF4D33] bg-[#FF4D33]/15' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Grid3x3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateScene3D({ ...scene3D, showAxes: !showAxes })}
              aria-label="Toggle 3D world axes"
              title="Toggle XYZ Axes"
              className={`p-1 rounded ${
                showAxes ? 'text-[#FF4D33] bg-[#FF4D33]/15' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Axis3d className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Upload status badge */}
        {uploadStatus && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1 rounded-lg bg-[#13161C] border border-[#FF4D33]/60 text-xs text-white font-medium pointer-events-none">
            {uploadStatus}
          </div>
        )}

        {/* Capture Actions Bottom-Right */}
        <div className="absolute bottom-2.5 right-2.5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => handleCapture(false)}
            className="px-3 py-1.5 rounded-lg bg-[#FF4D33] hover:bg-[#FF624A] text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Capture to Video Track</span>
          </button>
          <button
            type="button"
            onClick={() => handleCapture(true)}
            className="px-3 py-1.5 rounded-lg bg-[#13161C] hover:bg-[#1E222B] border border-[#2D323E] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5 text-[#FF4D33]" />
            <span>Send 3D Overlay</span>
          </button>
        </div>
      </div>

      {/* Right / Bottom Inspector Panel (Blender Outliner, Transform, Materials, Trees, GLB/OBJ Upload, Lighting) */}
      <div className="flex-1 lg:flex-none lg:w-[400px] xl:w-[430px] min-h-0 flex flex-col bg-[#0F1116] overflow-hidden">
        {mode === 'blender' && (
          <div className="shrink-0 grid grid-cols-2 border-b border-[#222631] bg-[#13161C]">
            <button
              type="button"
              onClick={() => setBlenderSubPanel('objects')}
              className={`py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                blenderSubPanel === 'objects'
                  ? 'border-[#FF4D33] text-white'
                  : 'border-transparent text-[#8E95A5] hover:text-white'
              }`}
            >
              Objects, Characters &amp; 3D Design
            </button>
            <button
              type="button"
              onClick={() => setBlenderSubPanel('lighting')}
              className={`py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                blenderSubPanel === 'lighting'
                  ? 'border-[#FF4D33] text-white'
                  : 'border-transparent text-[#8E95A5] hover:text-white'
              }`}
            >
              World Lighting &amp; Camera
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3.5 space-y-4">
          {showLightingTab && (
            <>
              <div>
                <div className="text-xs font-semibold text-white mb-2 flex items-center justify-between">
                  <span>World Lighting Mood</span>
                  <button
                    type="button"
                    onClick={() => applyCameraPreset('hero')}
                    className="text-[11px] text-[#94A3B8] hover:text-white flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Camera</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(LIGHTING_PRESETS) as Lighting3DMood[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onUpdateScene3D({ ...scene3D, lightingMood: m })}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border text-left transition-colors ${
                        scene3D.lightingMood === m
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                          : 'bg-[#151820] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4554]'
                      }`}
                    >
                      {LIGHTING_PRESETS[m].label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-white mb-2">3D Camera Angles</div>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(CAMERA_PRESETS) as Camera3DPreset[]).map((cp) => (
                    <button
                      key={cp}
                      type="button"
                      onClick={() => applyCameraPreset(cp)}
                      className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
                        scene3D.cameraPreset === cp
                          ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-white'
                          : 'bg-[#151820] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4554]'
                      }`}
                    >
                      {CAMERA_PRESETS[cp].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 bg-[#151820] border border-[#262A34] rounded-xl p-3">
                <div className="flex items-center gap-2.5">
                  <Sun className="w-3.5 h-3.5 text-[#FF4D33] shrink-0" />
                  <label htmlFor="sun-elev" className="text-xs text-[#CBD5E1] w-24 shrink-0">
                    Sun Elevation
                  </label>
                  <input
                    id="sun-elev"
                    type="range"
                    min={8}
                    max={78}
                    value={scene3D.sunElevation}
                    onChange={(e) =>
                      onUpdateScene3D({ ...scene3D, sunElevation: Number(e.target.value) })
                    }
                    className="flex-1 studio-slider"
                  />
                  <span className="font-mono text-xs text-white w-9 text-right">
                    {scene3D.sunElevation}°
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <label htmlFor="fog-dens" className="text-xs text-[#CBD5E1] w-[114px] shrink-0">
                    Atmosphere Fog
                  </label>
                  <input
                    id="fog-dens"
                    type="range"
                    min={0}
                    max={100}
                    value={scene3D.fogDensity}
                    onChange={(e) =>
                      onUpdateScene3D({ ...scene3D, fogDensity: Number(e.target.value) })
                    }
                    className="flex-1 studio-slider"
                  />
                  <span className="font-mono text-xs text-white w-9 text-right">
                    {scene3D.fogDensity}%
                  </span>
                </div>
              </div>
            </>
          )}

          {showObjectsTab && (
            <>
              {/* Import & Export 3D Models (.GLB / .GLTF / .OBJ) */}
              <div className="bg-[#151820] border border-[#262A34] rounded-xl p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Trees className="w-3.5 h-3.5 text-[#FF4D33]" />
                    <span>Import / Export 3D</span>
                  </div>
                  <div className="text-[10.5px] text-[#8E95A5]">
                    Upload .GLB/.OBJ or export your design
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => modelFileInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#FF4D33] hover:bg-[#FF624A] text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportObj}
                    className="px-2.5 py-1.5 rounded-lg bg-[#1E222D] hover:bg-[#282D3C] border border-[#2E3444] text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>.OBJ</span>
                  </button>
                </div>
              </div>

              {/* Categorized Blender 3D Library: Characters, Clothing, Build 3D, Scene */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-white">
                    Create &amp; Spawn 3D Assets (Free)
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#151820] border border-[#262A34] mb-2.5">
                  {(
                    [
                      { id: 'characters', label: 'Characters', icon: User },
                      { id: 'clothing', label: 'Clothing', icon: Shirt },
                      { id: 'modeling', label: 'Build 3D', icon: Shapes },
                      { id: 'scene', label: 'Scene', icon: Trees },
                    ] as const
                  ).map((cat) => {
                    const Icon = cat.icon;
                    const active = libraryCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setLibraryCategory(cat.id)}
                        className={`py-1.5 px-1 rounded-lg text-[10.5px] font-semibold flex flex-col items-center gap-0.5 transition-colors ${
                          active
                            ? 'bg-[#FF4D33] text-white'
                            : 'text-[#94A3B8] hover:text-white hover:bg-[#1E222D]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {BLENDER_CATALOG.filter((c) => c.category === libraryCategory).map((item) => (
                    <button
                      key={item.kind}
                      type="button"
                      onClick={() => handleSpawnProp(item.kind)}
                      className="p-2.5 rounded-xl bg-[#151820] hover:bg-[#1E222B] border border-[#262A34] hover:border-[#FF4D33] text-left transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-white truncate">{item.name}</span>
                        <Plus className="w-3.5 h-3.5 text-[#FF4D33] shrink-0" />
                      </div>
                      <div className="text-[10.5px] text-[#8E95A5] mt-0.5 line-clamp-1">
                        {item.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Blender Scene Outliner */}
              <div>
                <div className="text-xs font-semibold text-white mb-2">
                  Scene Outliner ({scene3D.props.length})
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto studio-scroll pr-0.5">
                  {scene3D.props.map((prop) => (
                    <div
                      key={prop.id}
                      className={`px-2.5 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                        selectedProp?.id === prop.id
                          ? 'bg-[#1E222B] border-[#FF4D33]'
                          : 'bg-[#151820] border-[#262A34]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedPropId(prop.id)}
                        className="text-left text-xs font-medium text-white truncate flex-1"
                      >
                        {prop.name}
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Toggle ${prop.name} visibility`}
                          onClick={() =>
                            onUpdateScene3D({
                              ...scene3D,
                              props: scene3D.props.map((p) =>
                                p.id === prop.id ? { ...p, visible: !p.visible } : p
                              ),
                            })
                          }
                          className="p-1 rounded text-[#94A3B8] hover:text-white"
                        >
                          {prop.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${prop.name}`}
                          onClick={() =>
                            onUpdateScene3D({
                              ...scene3D,
                              props: scene3D.props.filter((p) => p.id !== prop.id),
                            })
                          }
                          className="p-1 rounded text-[#94A3B8] hover:text-[#FF4D33]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Blender Transform (Move / Rotate / Scale) & PBR Material Inspector */}
              {selectedProp && (
                <div className="bg-[#151820] border border-[#262A34] rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-white truncate">
                      Inspector: {selectedProp.name}
                    </span>
                    <div className="inline-flex p-0.5 rounded-lg bg-[#0E1015] border border-[#262A34]">
                      {(
                        [
                          { id: 'translate', label: 'Move', icon: Move },
                          { id: 'rotate', label: 'Rot', icon: RotateCw },
                          { id: 'scale', label: 'Scale', icon: Maximize2 },
                        ] as const
                      ).map((t) => {
                        const Icon = t.icon;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setTransformMode(t.id)}
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold flex items-center gap-1 ${
                              transformMode === t.id
                                ? 'bg-[#FF4D33] text-white'
                                : 'text-[#94A3B8] hover:text-white'
                            }`}
                          >
                            <Icon className="w-3 h-3" />
                            <span>{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {transformMode === 'translate' && (
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { key: 'x', label: 'Loc X', min: -5, max: 5, step: 0.1 },
                          { key: 'y', label: 'Loc Y', min: 0, max: 4, step: 0.1 },
                          { key: 'z', label: 'Loc Z', min: -5, max: 5, step: 0.1 },
                        ] as const
                      ).map((axis) => (
                        <div key={axis.key}>
                          <div className="flex justify-between text-[10px] text-[#94A3B8]">
                            <span>{axis.label}</span>
                            <span className="font-mono text-white">
                              {selectedProp[axis.key].toFixed(1)}
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label={`3D prop ${axis.label}`}
                            min={axis.min}
                            max={axis.max}
                            step={axis.step}
                            value={selectedProp[axis.key]}
                            onChange={(e) =>
                              updateSelectedProp({ [axis.key]: parseFloat(e.target.value) })
                            }
                            className="w-full studio-slider"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {transformMode === 'rotate' && (
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { key: 'rotationX', label: 'Rot X' },
                          { key: 'rotationY', label: 'Rot Y' },
                          { key: 'rotationZ', label: 'Rot Z' },
                        ] as const
                      ).map((axis) => {
                        const val = selectedProp[axis.key] || 0;
                        return (
                          <div key={axis.key}>
                            <div className="flex justify-between text-[10px] text-[#94A3B8]">
                              <span>{axis.label}</span>
                              <span className="font-mono text-white">{val}°</span>
                            </div>
                            <input
                              type="range"
                              aria-label={`3D prop ${axis.label}`}
                              min={-180}
                              max={180}
                              step={5}
                              value={val}
                              onChange={(e) =>
                                updateSelectedProp({ [axis.key]: Number(e.target.value) })
                              }
                              className="w-full studio-slider"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {transformMode === 'scale' && (
                    <div className="space-y-2">
                      <div>
                        <div className="flex justify-between text-[10px] text-[#94A3B8]">
                          <span>Uniform Scale</span>
                          <span className="font-mono text-white">{selectedProp.scale.toFixed(2)}x</span>
                        </div>
                        <input
                          type="range"
                          aria-label="3D prop scale"
                          min={0.25}
                          max={2.4}
                          step={0.05}
                          value={selectedProp.scale}
                          onChange={(e) =>
                            updateSelectedProp({ scale: parseFloat(e.target.value) })
                          }
                          className="w-full studio-slider"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { key: 'scaleX', label: 'Width X' },
                            { key: 'scaleY', label: 'Height Y' },
                            { key: 'scaleZ', label: 'Depth Z' },
                          ] as const
                        ).map((axis) => {
                          const val = selectedProp[axis.key] ?? 1;
                          return (
                            <div key={axis.key}>
                              <div className="flex justify-between text-[10px] text-[#94A3B8]">
                                <span>{axis.label}</span>
                                <span className="font-mono text-white">{val.toFixed(1)}</span>
                              </div>
                              <input
                                type="range"
                                aria-label={`3D prop ${axis.label}`}
                                min={0.3}
                                max={2.5}
                                step={0.1}
                                value={val}
                                onChange={(e) =>
                                  updateSelectedProp({ [axis.key]: parseFloat(e.target.value) })
                                }
                                className="w-full studio-slider"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Quick Modeling Actions (Duplicate, Mirror X, Ground Snap) */}
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={handleDuplicateSelected}
                      className="py-1.5 px-2 rounded-lg bg-[#0E1015] hover:bg-[#1E222D] border border-[#262A34] text-[10.5px] font-semibold text-white flex items-center justify-center gap-1"
                    >
                      <Copy className="w-3 h-3 text-[#FF4D33]" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleMirrorSelected}
                      className="py-1.5 px-2 rounded-lg bg-[#0E1015] hover:bg-[#1E222D] border border-[#262A34] text-[10.5px] font-semibold text-white flex items-center justify-center gap-1"
                    >
                      <FlipHorizontal2 className="w-3 h-3 text-[#38BDF8]" />
                      <span>Mirror X</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSelectedProp({ y: 0 })}
                      className="py-1.5 px-2 rounded-lg bg-[#0E1015] hover:bg-[#1E222D] border border-[#262A34] text-[10.5px] font-semibold text-white flex items-center justify-center gap-1"
                    >
                      <ArrowDownToLine className="w-3 h-3 text-[#10B981]" />
                      <span>Ground</span>
                    </button>
                  </div>

                  {/* Material Finish Presets (Clay, Fabric, Silk, Metal, Plastic, Neon, Glass) */}
                  <div className="pt-2 border-t border-[#232732] space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                      Material &amp; Fabric Finish
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(Object.keys(MATERIAL_3D_PRESETS) as Material3DPreset[]).map((mp) => {
                        const active = (selectedProp.materialPreset || 'standard') === mp;
                        const spec = MATERIAL_3D_PRESETS[mp];
                        return (
                          <button
                            key={mp}
                            type="button"
                            onClick={() =>
                              updateSelectedProp({
                                materialPreset: mp,
                                roughness: spec.roughness,
                                metalness: spec.metalness,
                                emissiveIntensity: spec.emissiveIntensity,
                              })
                            }
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors ${
                              active
                                ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                                : 'bg-[#0E1015] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4554]'
                            }`}
                          >
                            {spec.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* PBR Roughness / Metalness / Primary + Secondary Color */}
                    <div className="grid grid-cols-[1fr_1fr_auto_auto] gap-2 items-center">
                      <div>
                        <div className="flex justify-between text-[10px] text-[#94A3B8]">
                          <span>Rough</span>
                          <span className="font-mono text-white">
                            {(selectedProp.roughness ?? 0.45).toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Material roughness"
                          min={0.05}
                          max={1}
                          step={0.05}
                          value={selectedProp.roughness ?? 0.45}
                          onChange={(e) =>
                            updateSelectedProp({ roughness: parseFloat(e.target.value) })
                          }
                          className="w-full studio-slider"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[10px] text-[#94A3B8]">
                          <span>Metal</span>
                          <span className="font-mono text-white">
                            {(selectedProp.metalness ?? 0.12).toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Material metalness"
                          min={0}
                          max={1}
                          step={0.05}
                          value={selectedProp.metalness ?? 0.12}
                          onChange={(e) =>
                            updateSelectedProp({ metalness: parseFloat(e.target.value) })
                          }
                          className="w-full studio-slider"
                        />
                      </div>
                      <div className="flex flex-col items-center">
                        <span className="text-[9px] text-[#94A3B8]">Main</span>
                        <input
                          type="color"
                          aria-label="Primary material color"
                          value={selectedProp.accentColor}
                          onChange={(e) => updateSelectedProp({ accentColor: e.target.value })}
                          className="w-7 h-7 rounded bg-transparent border border-[#262A34] cursor-pointer"
                        />
                      </div>
                      <div className="flex flex-col items-center">
                        <span className="text-[9px] text-[#94A3B8]">Trim</span>
                        <input
                          type="color"
                          aria-label="Secondary trim color"
                          value={selectedProp.secondaryColor || '#1E2430'}
                          onChange={(e) => updateSelectedProp({ secondaryColor: e.target.value })}
                          className="w-7 h-7 rounded bg-transparent border border-[#262A34] cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

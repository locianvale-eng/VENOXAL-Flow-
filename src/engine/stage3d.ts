/** The 3D stage's look, shared by the 3D screens and by 3D clips on the timeline: lights, cameras, ground, props. */
import * as THREE from 'three';
import type { Camera3DPreset, Lighting3DMood, Prop3DItem, Shading3DMode } from '../types/studio';
import { buildBlenderAssetMesh } from './blenderMeshes';

export const LIGHTING_PRESETS: Record<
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

export const CAMERA_PRESETS: Record<
  Camera3DPreset,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  hero: { label: 'Hero Wide', pos: [0.6, 2.3, 7.2], target: [0, 1.5, 0] },
  'low-angle': { label: 'Low Angle', pos: [2.2, 0.9, 5.2], target: [0, 2.0, 0] },
  aerial: { label: 'Orbital Aerial', pos: [5.4, 5.8, 6.2], target: [0, 1.0, 0] },
  closeup: { label: 'Close-Up', pos: [-1.4, 1.8, 3.6], target: [0, 1.6, 0] },
};


export function detectSoftwareGl(): boolean {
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

export function createContactShadowTexture(): THREE.CanvasTexture {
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

export function applyShadingToGroup(group: THREE.Object3D, shading: Shading3DMode, item: Prop3DItem) {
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
export function buildCompositeProp(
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

/** The ground, path, mountains and petals around the stage. */
export function buildStageEnvironment(): { group: THREE.Group; stoneTex: THREE.CanvasTexture } {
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
  return { group: envGroup, stoneTex };
}

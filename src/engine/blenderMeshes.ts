import * as THREE from 'three';
import { Material3DPreset, Prop3DItem, Prop3DKind } from '../types/studio';

export type BlenderAssetCategory = 'characters' | 'clothing' | 'modeling' | 'scene';

export interface BlenderCatalogEntry {
  kind: Prop3DKind;
  name: string;
  desc: string;
  category: BlenderAssetCategory;
  accentColor: string;
  secondaryColor?: string;
  materialPreset?: Material3DPreset;
}

export const MATERIAL_3D_PRESETS: Record<
  Material3DPreset,
  {
    label: string;
    roughness: number;
    metalness: number;
    emissiveIntensity: number;
    opacity: number;
  }
> = {
  standard: { label: 'Standard', roughness: 0.48, metalness: 0.14, emissiveIntensity: 0, opacity: 1 },
  clay: { label: 'Clay', roughness: 0.88, metalness: 0.02, emissiveIntensity: 0, opacity: 1 },
  fabric: { label: 'Fabric', roughness: 0.92, metalness: 0.0, emissiveIntensity: 0, opacity: 1 },
  silk: { label: 'Silk', roughness: 0.28, metalness: 0.18, emissiveIntensity: 0.06, opacity: 1 },
  metal: { label: 'Metal', roughness: 0.2, metalness: 0.9, emissiveIntensity: 0, opacity: 1 },
  plastic: { label: 'Plastic', roughness: 0.3, metalness: 0.04, emissiveIntensity: 0, opacity: 1 },
  neon: { label: 'Neon', roughness: 0.22, metalness: 0.15, emissiveIntensity: 1.5, opacity: 1 },
  glass: { label: 'Glass', roughness: 0.08, metalness: 0.12, emissiveIntensity: 0.08, opacity: 0.58 },
};

export const BLENDER_CATALOG: BlenderCatalogEntry[] = [
  // Pre-built 3D Characters
  {
    kind: 'char-ronin',
    name: 'Anime Ronin Hero',
    desc: 'Stylized warrior with haori coat & dual sash',
    category: 'characters',
    accentColor: '#D94336',
    secondaryColor: '#1E2430',
    materialPreset: 'fabric',
  },
  {
    kind: 'char-avatar',
    name: 'Fashion Mannequin',
    desc: 'Base 3D body ready for fitting custom outfits',
    category: 'characters',
    accentColor: '#E8C5B0',
    secondaryColor: '#2B3140',
    materialPreset: 'clay',
  },
  {
    kind: 'char-cyber-pilot',
    name: 'Cyber Mecha Pilot',
    desc: 'Armored sci-fi suit with glowing visor',
    category: 'characters',
    accentColor: '#38BDF8',
    secondaryColor: '#1E293B',
    materialPreset: 'metal',
  },
  {
    kind: 'char-chibi',
    name: 'Chibi Studio Mascot',
    desc: 'Cute stylized character with headphones',
    category: 'characters',
    accentColor: '#F472B6',
    secondaryColor: '#FEF08A',
    materialPreset: 'plastic',
  },

  // Pre-built 3D Clothing & Fashion
  {
    kind: 'cloth-hoodie',
    name: 'Streetwear Hoodie',
    desc: 'Oversized 3D hoodie with hood & sleeves',
    category: 'clothing',
    accentColor: '#2563EB',
    secondaryColor: '#E2E8F0',
    materialPreset: 'fabric',
  },
  {
    kind: 'cloth-cape',
    name: 'Royal Cape & Cloak',
    desc: 'Draped flowing mantle with gold collar clasp',
    category: 'clothing',
    accentColor: '#991B1B',
    secondaryColor: '#F59E0B',
    materialPreset: 'silk',
  },
  {
    kind: 'cloth-armor',
    name: 'Samurai Armor Vest',
    desc: 'Layered chest plates & shoulder pauldrons',
    category: 'clothing',
    accentColor: '#B91C1C',
    secondaryColor: '#D4AF37',
    materialPreset: 'metal',
  },
  {
    kind: 'cloth-dress',
    name: 'Evening Gown Dress',
    desc: 'Sculpted pleated skirt & satin bodice',
    category: 'clothing',
    accentColor: '#EC4899',
    secondaryColor: '#FCE7F3',
    materialPreset: 'silk',
  },
  {
    kind: 'cloth-jacket',
    name: 'Cyber Tech Jacket',
    desc: 'High-collar bomber with neon trim stripes',
    category: 'clothing',
    accentColor: '#0F172A',
    secondaryColor: '#22D3EE',
    materialPreset: 'plastic',
  },
  {
    kind: 'cloth-crown',
    name: 'Crown & Hero Visor',
    desc: 'Sculpted royal diadem headpiece on stand',
    category: 'clothing',
    accentColor: '#F59E0B',
    secondaryColor: '#38BDF8',
    materialPreset: 'metal',
  },

  // 3D Modeling Primitives (Build Any Custom Design)
  {
    kind: 'mesh-cube',
    name: 'Beveled Cube',
    desc: 'Chamfered block for walls, furniture & props',
    category: 'modeling',
    accentColor: '#94A3B8',
    secondaryColor: '#475569',
    materialPreset: 'clay',
  },
  {
    kind: 'mesh-sphere',
    name: 'UV Sphere',
    desc: 'Smooth orb for heads, lamps & planets',
    category: 'modeling',
    accentColor: '#38BDF8',
    secondaryColor: '#0EA5E9',
    materialPreset: 'plastic',
  },
  {
    kind: 'mesh-cylinder',
    name: 'Cylinder Pillar',
    desc: 'Column, bottle, wheel or torso base mesh',
    category: 'modeling',
    accentColor: '#E2E8F0',
    secondaryColor: '#64748B',
    materialPreset: 'clay',
  },
  {
    kind: 'mesh-cone',
    name: 'Sculpt Cone',
    desc: 'Spire, roof, hat or spotlight beam shape',
    category: 'modeling',
    accentColor: '#F97316',
    secondaryColor: '#FDBA74',
    materialPreset: 'standard',
  },
  {
    kind: 'mesh-torus',
    name: 'Torus Ring',
    desc: 'Halo, portal frame, bracelet or tire mesh',
    category: 'modeling',
    accentColor: '#A855F7',
    secondaryColor: '#E9D5FF',
    materialPreset: 'neon',
  },
  {
    kind: 'mesh-arch',
    name: 'Studio Archway',
    desc: 'Architectural arch for doors & stage sets',
    category: 'modeling',
    accentColor: '#D6D3D1',
    secondaryColor: '#78716C',
    materialPreset: 'clay',
  },
  {
    kind: 'mesh-prism',
    name: 'Crystal Hex Prism',
    desc: 'Faceted gem & architectural podium mesh',
    category: 'modeling',
    accentColor: '#2DD4BF',
    secondaryColor: '#99F6E4',
    materialPreset: 'glass',
  },
  {
    kind: 'mesh-platform',
    name: 'Stage Platform',
    desc: 'Circular pedestal for showcasing characters',
    category: 'modeling',
    accentColor: '#334155',
    secondaryColor: '#FF4D33',
    materialPreset: 'metal',
  },

  // Scene & Trees
  {
    kind: 'sakura-tree',
    name: 'Sakura Blossom Tree',
    desc: 'Procedural gnarled trunk & pink petal canopy',
    category: 'scene',
    accentColor: '#F8A8C8',
  },
  {
    kind: 'pine-tree',
    name: 'Alpine Pine Tree',
    desc: 'Layered stylized evergreen cedar foliage',
    category: 'scene',
    accentColor: '#2D6A4F',
  },
  {
    kind: 'torii-gate',
    name: 'Torii Gate',
    desc: 'Vermilion lacquered shrine gate',
    category: 'scene',
    accentColor: '#C83E2B',
  },
  {
    kind: 'stone-lantern',
    name: 'Stone Lantern',
    desc: 'Carved granite Toro with warm core',
    category: 'scene',
    accentColor: '#FFAE42',
  },
  {
    kind: 'katana-stand',
    name: 'Katana Stand',
    desc: 'Lacquered sword rack with steel blade',
    category: 'scene',
    accentColor: '#FF4D33',
  },
  {
    kind: 'sakura-orb',
    name: 'Celestial Orb',
    desc: 'Floating bronze rings & glowing core',
    category: 'scene',
    accentColor: '#FF758F',
  },
  {
    kind: 'hologram-cube',
    name: 'Hologram Cube',
    desc: 'Sci-fi glowing glass projection rig',
    category: 'scene',
    accentColor: '#38BDF8',
  },
  {
    kind: 'cinema-camera',
    name: 'Cinema Camera Rig',
    desc: 'Studio camera on matte tripod',
    category: 'scene',
    accentColor: '#F97316',
  },
];

function makePrimaryMaterial(item: Prop3DItem): THREE.MeshStandardMaterial {
  const preset = item.materialPreset ? MATERIAL_3D_PRESETS[item.materialPreset] : null;
  const roughness = item.roughness ?? preset?.roughness ?? 0.45;
  const metalness = item.metalness ?? preset?.metalness ?? 0.14;
  const emissiveIntensity = item.emissiveIntensity ?? preset?.emissiveIntensity ?? 0;
  const opacity = preset?.opacity ?? 1;
  const color = new THREE.Color(item.accentColor || '#FF4D33');

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive: emissiveIntensity > 0 ? color : new THREE.Color(0x000000),
    emissiveIntensity,
    transparent: opacity < 1,
    opacity,
    side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide,
  });
  mat.userData.isAccentMat = true;
  return mat;
}

function makeSecondaryMaterial(item: Prop3DItem, fallbackHex: string): THREE.MeshStandardMaterial {
  const color = new THREE.Color(item.secondaryColor || fallbackHex);
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: Math.min(1, (item.roughness ?? 0.45) + 0.1),
    metalness: Math.max(0, (item.metalness ?? 0.14) * 0.75),
  });
  mat.userData.isSecondaryMat = true;
  return mat;
}

function addShadowDisc(group: THREE.Group, contactTex: THREE.CanvasTexture, radius: number) {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  shadow.userData.isShadowDisc = true;
  group.add(shadow);
}

/**
 * Builds rich composite 3D Characters, Clothing, and Modeling Primitives
 * grounded at y = 0. Returns null for legacy shrine kinds handled in ThreeSceneStage.
 */
export function buildBlenderAssetMesh(
  item: Prop3DItem,
  contactTex: THREE.CanvasTexture
): THREE.Group | null {
  const isBlenderKind =
    item.kind.startsWith('char-') ||
    item.kind.startsWith('cloth-') ||
    item.kind.startsWith('mesh-');
  if (!isBlenderKind) return null;

  const group = new THREE.Group();
  const primaryMat = makePrimaryMaterial(item);
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e222b, roughness: 0.65, metalness: 0.15 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1cbb5, roughness: 0.62, metalness: 0.02 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.24, metalness: 0.88 });

  if (item.kind === 'char-ronin') {
    const secondaryMat = makeSecondaryMaterial(item, '#1E2430');
    addShadowDisc(group, contactTex, 0.9);

    // Boots & hakama legs
    for (const side of [-0.18, 0.18]) {
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.28), darkMat);
      boot.position.set(side, 0.12, 0.04);
      group.add(boot);

      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.66, 12), secondaryMat);
      leg.position.set(side, 0.56, 0);
      group.add(leg);
    }

    // Torso & Haori coat
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.23, 0.68, 14), primaryMat);
    torso.position.set(0, 1.22, 0);
    group.add(torso);

    const obiSash = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.26, 0.18, 14), goldMat);
    obiSash.position.set(0, 0.94, 0);
    group.add(obiSash);

    // Draped haori shoulder mantle
    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.16, 0.34), primaryMat);
    shoulders.position.set(0, 1.5, 0);
    group.add(shoulders);

    // Articulated arms & sleeves
    for (const side of [-1, 1]) {
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.44, 6, 10), primaryMat);
      sleeve.position.set(side * 0.38, 1.22, 0.02);
      sleeve.rotation.z = side * 0.16;
      group.add(sleeve);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), skinMat);
      hand.position.set(side * 0.43, 0.93, 0.04);
      group.add(hand);
    }

    // Head, hair & ronin hat
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.12, 10), skinMat);
    neck.position.set(0, 1.62, 0);
    group.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 14), skinMat);
    head.position.set(0, 1.82, 0);
    group.add(head);

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), darkMat);
    hair.position.set(0, 1.85, -0.02);
    group.add(hair);

    const kasaHat = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.18, 18), secondaryMat);
    kasaHat.position.set(0, 2.02, 0);
    group.add(kasaHat);

    // Back katana scabbard
    const scabbard = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.15, 10), darkMat);
    scabbard.position.set(-0.08, 1.28, -0.24);
    scabbard.rotation.z = -0.58;
    group.add(scabbard);
  } else if (item.kind === 'char-avatar') {
    const jointMat = makeSecondaryMaterial(item, '#2B3140');
    addShadowDisc(group, contactTex, 0.75);

    // Base studio pedestal
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 20), jointMat);
    stand.position.y = 0.04;
    group.add(stand);

    // Proportioned mannequin legs
    for (const side of [-0.15, 0.15]) {
      const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.36, 6, 10), primaryMat);
      calf.position.set(side, 0.32, 0);
      group.add(calf);

      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.074, 10, 10), jointMat);
      knee.position.set(side, 0.56, 0);
      group.add(knee);

      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.34, 6, 10), primaryMat);
      thigh.position.set(side, 0.8, 0);
      group.add(thigh);
    }

    // Pelvis & sculpted torso
    const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.2, 16), jointMat);
    hips.position.set(0, 1.02, 0);
    group.add(hips);

    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.52, 16), primaryMat);
    waist.position.set(0, 1.36, 0);
    group.add(waist);

    // Shoulders & arms in relaxed A-pose (ideal for fitting clothing)
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), jointMat);
      shoulder.position.set(side * 0.29, 1.56, 0);
      group.add(shoulder);

      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.54, 6, 10), primaryMat);
      arm.position.set(side * 0.38, 1.24, 0);
      arm.rotation.z = side * 0.22;
      group.add(arm);
    }

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.13, 12), jointMat);
    neck.position.set(0, 1.68, 0);
    group.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.175, 16, 16), primaryMat);
    head.scale.set(0.92, 1.1, 0.96);
    head.position.set(0, 1.9, 0);
    group.add(head);
  } else if (item.kind === 'char-cyber-pilot') {
    const armorDark = makeSecondaryMaterial(item, '#1E293B');
    const visorMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(item.accentColor || '#38BDF8'),
      emissive: new THREE.Color(item.accentColor || '#38BDF8'),
      emissiveIntensity: 1.8,
      roughness: 0.15,
      metalness: 0.7,
    });
    visorMat.userData.isAccentMat = true;
    addShadowDisc(group, contactTex, 0.9);

    for (const side of [-0.19, 0.19]) {
      const greave = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.78, 0.24), armorDark);
      greave.position.set(side, 0.39, 0);
      group.add(greave);
      const kneeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.26), visorMat);
      kneeGlow.position.set(side, 0.5, 0.01);
      group.add(kneeGlow);
    }

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.66, 0.34), armorDark);
    chest.position.set(0, 1.16, 0);
    group.add(chest);

    const arcCore = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 16), visorMat);
    arcCore.rotation.x = Math.PI / 2;
    arcCore.position.set(0, 1.24, 0.17);
    group.add(arcCore);

    // Pauldrons & arms
    for (const side of [-1, 1]) {
      const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.32), primaryMat);
      pauldron.position.set(side * 0.4, 1.44, 0);
      group.add(pauldron);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.54, 0.17), armorDark);
      arm.position.set(side * 0.42, 1.08, 0);
      group.add(arm);
    }

    // Jetpack
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.48, 0.18), primaryMat);
    pack.position.set(0, 1.22, -0.24);
    group.add(pack);

    // Helmet & neon visor
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 14), armorDark);
    helmet.position.set(0, 1.74, 0);
    group.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.16), visorMat);
    visor.position.set(0, 1.75, 0.14);
    group.add(visor);
  } else if (item.kind === 'char-chibi') {
    const secondaryMat = makeSecondaryMaterial(item, '#FEF08A');
    addShadowDisc(group, contactTex, 0.72);

    // Cute short legs
    for (const side of [-0.14, 0.14]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.18, 6, 10), secondaryMat);
      leg.position.set(side, 0.18, 0);
      group.add(leg);
    }

    // Round stylized hoodie body
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 14), primaryMat);
    body.scale.set(1, 1.12, 0.92);
    body.position.set(0, 0.62, 0);
    group.add(body);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.22, 6, 10), primaryMat);
      arm.position.set(side * 0.36, 0.64, 0);
      arm.rotation.z = side * 0.55;
      group.add(arm);
    }

    // Oversized expressive head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 18, 16), skinMat);
    head.position.set(0, 1.28, 0);
    group.add(head);

    // Eyes
    for (const side of [-0.13, 0.13]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), darkMat);
      eye.position.set(side, 1.28, 0.34);
      group.add(eye);
    }

    // Studio headphones
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.04, 10, 24, Math.PI), secondaryMat);
    band.position.set(0, 1.3, 0);
    group.add(band);
    for (const side of [-0.41, 0.41]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14), primaryMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side, 1.28, 0);
      group.add(cup);
    }
  } else if (item.kind === 'cloth-hoodie') {
    const trimMat = makeSecondaryMaterial(item, '#E2E8F0');
    addShadowDisc(group, contactTex, 0.85);

    // Invisible mannequin stand pole so clothing floats at wearable height
    const standPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 8), darkMat);
    standPole.position.y = 0.425;
    group.add(standPole);
    const standBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.06, 16), darkMat);
    standBase.position.y = 0.03;
    group.add(standBase);

    // Hoodie torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.78, 18), primaryMat);
    torso.scale.set(1.05, 1, 0.72);
    torso.position.set(0, 1.18, 0);
    group.add(torso);

    // Hem rib cuff
    const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.33, 0.1, 18), trimMat);
    hem.scale.set(1.05, 1, 0.72);
    hem.position.set(0, 0.78, 0);
    group.add(hem);

    // Kangaroo front pocket
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.09), primaryMat);
    pocket.position.set(0, 0.96, 0.22);
    group.add(pocket);

    // Sleeves + cuffs
    for (const side of [-1, 1]) {
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.48, 8, 12), primaryMat);
      sleeve.position.set(side * 0.44, 1.2, 0);
      sleeve.rotation.z = side * 0.34;
      group.add(sleeve);

      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.09, 12), trimMat);
      cuff.position.set(side * 0.56, 0.92, 0);
      cuff.rotation.z = side * 0.34;
      group.add(cuff);
    }

    // Hood & drawstrings
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.1, 12, 20), primaryMat);
    hood.rotation.x = Math.PI / 2.2;
    hood.position.set(0, 1.62, -0.06);
    group.add(hood);

    for (const side of [-0.07, 0.07]) {
      const string = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.28, 6), trimMat);
      string.position.set(side, 1.4, 0.24);
      group.add(string);
    }
  } else if (item.kind === 'cloth-cape') {
    const claspMat = makeSecondaryMaterial(item, '#F59E0B');
    addShadowDisc(group, contactTex, 0.95);

    // Flowing open cape via LatheGeometry (half-circle arc)
    const points = [
      new THREE.Vector2(0.72, 0.08),
      new THREE.Vector2(0.62, 0.48),
      new THREE.Vector2(0.5, 0.96),
      new THREE.Vector2(0.38, 1.42),
      new THREE.Vector2(0.26, 1.62),
    ];
    const capeGeo = new THREE.LatheGeometry(points, 22, Math.PI * 0.18, Math.PI * 1.64);
    const capeMat = primaryMat.clone();
    capeMat.side = THREE.DoubleSide;
    capeMat.userData.isAccentMat = true;
    const cape = new THREE.Mesh(capeGeo, capeMat);
    cape.rotation.y = Math.PI;
    group.add(cape);

    // Royal mantle collar + gold clasp
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.055, 10, 22), claspMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.62, 0);
    group.add(collar);

    const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), claspMat);
    clasp.position.set(0, 1.56, 0.26);
    group.add(clasp);
  } else if (item.kind === 'cloth-armor') {
    const trimMat = makeSecondaryMaterial(item, '#D4AF37');
    addShadowDisc(group, contactTex, 0.85);

    const rack = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.3, 0.72, 12), darkMat);
    rack.position.y = 0.36;
    group.add(rack);

    // Layered cuirass plates
    for (let i = 0; i < 4; i++) {
      const plate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3 - i * 0.012, 0.32 - i * 0.01, 0.16, 14),
        primaryMat
      );
      plate.scale.set(1.1, 1, 0.72);
      plate.position.set(0, 0.86 + i * 0.16, 0);
      group.add(plate);

      const trim = new THREE.Mesh(
        new THREE.TorusGeometry(0.3 - i * 0.01, 0.018, 6, 18),
        trimMat
      );
      trim.scale.set(1.1, 0.72, 1);
      trim.rotation.x = Math.PI / 2;
      trim.position.set(0, 0.79 + i * 0.16, 0);
      group.add(trim);
    }

    // Layered Sode shoulder pauldrons
    for (const side of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const sode = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.32), primaryMat);
        sode.position.set(side * (0.44 + j * 0.04), 1.48 - j * 0.11, 0);
        sode.rotation.z = side * -0.25;
        group.add(sode);
      }
    }

    // Emblem crest on chest
    const crest = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 8, 16), trimMat);
    crest.position.set(0, 1.32, 0.24);
    group.add(crest);
  } else if (item.kind === 'cloth-dress') {
    const sashMat = makeSecondaryMaterial(item, '#FCE7F3');
    addShadowDisc(group, contactTex, 0.92);

    // Sculpted flowing evening skirt via LatheGeometry
    const skirtPts = [
      new THREE.Vector2(0.66, 0.04),
      new THREE.Vector2(0.54, 0.36),
      new THREE.Vector2(0.36, 0.76),
      new THREE.Vector2(0.21, 1.05),
      new THREE.Vector2(0.26, 1.44),
      new THREE.Vector2(0.22, 1.56),
    ];
    const dressMat = primaryMat.clone();
    dressMat.side = THREE.DoubleSide;
    dressMat.userData.isAccentMat = true;
    const gown = new THREE.Mesh(new THREE.LatheGeometry(skirtPts, 28), dressMat);
    group.add(gown);

    // Satin waist ribbon + bow accent
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.036, 10, 24), sashMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.set(0, 1.05, 0);
    group.add(belt);

    for (const side of [-0.1, 0.1]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.22), sashMat);
      strap.position.set(side * 1.4, 1.58, 0);
      group.add(strap);
    }
  } else if (item.kind === 'cloth-jacket') {
    const neonTrim = makeSecondaryMaterial(item, '#22D3EE');
    neonTrim.emissive = new THREE.Color(item.secondaryColor || '#22D3EE');
    neonTrim.emissiveIntensity = 1.2;
    addShadowDisc(group, contactTex, 0.85);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.26, 0.78, 12), darkMat);
    pole.position.y = 0.39;
    group.add(pole);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.74, 0.36), primaryMat);
    torso.position.set(0, 1.18, 0);
    group.add(torso);

    // High tech collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.22, 14, 1, true), primaryMat);
    collar.position.set(0, 1.62, 0);
    group.add(collar);

    const collarGlow = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 8, 22), neonTrim);
    collarGlow.rotation.x = Math.PI / 2;
    collarGlow.position.set(0, 1.72, 0);
    group.add(collarGlow);

    // Sleeves with glowing side stripes
    for (const side of [-1, 1]) {
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.48, 6, 12), primaryMat);
      sleeve.position.set(side * 0.44, 1.2, 0);
      sleeve.rotation.z = side * 0.28;
      group.add(sleeve);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, 0.05), neonTrim);
      stripe.position.set(side * 0.54, 1.2, 0);
      stripe.rotation.z = side * 0.28;
      group.add(stripe);
    }

    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.72, 0.04), neonTrim);
    zip.position.set(0, 1.18, 0.185);
    group.add(zip);
  } else if (item.kind === 'cloth-crown') {
    const gemMat = makeSecondaryMaterial(item, '#38BDF8');
    gemMat.emissive = new THREE.Color(item.secondaryColor || '#38BDF8');
    gemMat.emissiveIntensity = 0.8;
    addShadowDisc(group, contactTex, 0.65);

    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 0.2, 20), darkMat);
    cushion.position.y = 0.1;
    group.add(cushion);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.29, 0.22, 24, 1, true), primaryMat);
    band.material = primaryMat.clone();
    (band.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    band.material.userData.isAccentMat = true;
    band.position.y = 0.34;
    group.add(band);

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 6), primaryMat);
      spike.position.set(Math.cos(ang) * 0.3, 0.56, Math.sin(ang) * 0.3);
      group.add(spike);

      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), gemMat);
      gem.position.set(Math.cos(ang) * 0.32, 0.34, Math.sin(ang) * 0.32);
      group.add(gem);
    }
  } else if (item.kind === 'mesh-cube') {
    addShadowDisc(group, contactTex, 0.8);
    const shape = new THREE.Shape();
    shape.moveTo(-0.46, -0.46);
    shape.lineTo(0.46, -0.46);
    shape.lineTo(0.46, 0.46);
    shape.lineTo(-0.46, 0.46);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.92,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 3,
    });
    geo.center();
    const mesh = new THREE.Mesh(geo, primaryMat);
    mesh.position.y = 0.54;
    group.add(mesh);
  } else if (item.kind === 'mesh-sphere') {
    addShadowDisc(group, contactTex, 0.72);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.55, 28, 20), primaryMat);
    mesh.position.y = 0.55;
    group.add(mesh);
  } else if (item.kind === 'mesh-cylinder') {
    addShadowDisc(group, contactTex, 0.72);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 1.35, 24), primaryMat);
    mesh.position.y = 0.675;
    group.add(mesh);
  } else if (item.kind === 'mesh-cone') {
    addShadowDisc(group, contactTex, 0.78);
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.56, 1.35, 24), primaryMat);
    mesh.position.y = 0.675;
    group.add(mesh);
  } else if (item.kind === 'mesh-torus') {
    addShadowDisc(group, contactTex, 0.85);
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.16, 18, 36), primaryMat);
    mesh.position.y = 0.74;
    group.add(mesh);
  } else if (item.kind === 'mesh-arch') {
    const trimMat = makeSecondaryMaterial(item, '#78716C');
    addShadowDisc(group, contactTex, 1.05);
    const outer = new THREE.Shape();
    outer.moveTo(-0.78, 0);
    outer.lineTo(-0.78, 1.1);
    outer.absarc(0, 1.1, 0.78, Math.PI, 0, true);
    outer.lineTo(0.78, 0);
    outer.lineTo(0.5, 0);
    outer.lineTo(0.5, 1.1);
    outer.absarc(0, 1.1, 0.5, 0, Math.PI, false);
    outer.lineTo(-0.5, 0);
    outer.closePath();

    const geo = new THREE.ExtrudeGeometry(outer, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -0.17);
    const archMesh = new THREE.Mesh(geo, primaryMat);
    group.add(archMesh);

    for (const side of [-0.64, 0.64]) {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.44), trimMat);
      plinth.position.set(side, 0.07, 0);
      group.add(plinth);
    }
  } else if (item.kind === 'mesh-prism') {
    addShadowDisc(group, contactTex, 0.72);
    const prism = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 1.25, 6), primaryMat);
    prism.position.y = 0.78;
    group.add(prism);

    const capTop = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.35, 6), primaryMat);
    capTop.position.y = 1.58;
    group.add(capTop);

    const capBot = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.35, 6), primaryMat);
    capBot.rotation.x = Math.PI;
    capBot.position.y = 0.16;
    group.add(capBot);
  } else if (item.kind === 'mesh-platform') {
    const ringMat = makeSecondaryMaterial(item, '#FF4D33');
    ringMat.emissive = new THREE.Color(item.secondaryColor || '#FF4D33');
    ringMat.emissiveIntensity = 0.9;
    addShadowDisc(group, contactTex, 1.35);

    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.28, 0.16, 32), primaryMat);
    tier1.position.y = 0.08;
    group.add(tier1);

    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.02, 0.12, 32), primaryMat);
    tier2.position.y = 0.22;
    group.add(tier2);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.025, 10, 36), ringMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.28;
    group.add(rim);
  }

  return group;
}

/**
 * Pure Three.js BufferGeometry -> Wavefront .OBJ serializer so users can
 * export any 3D character, outfit, or custom scene they build as a real .OBJ file.
 */
export function serializeObject3DToObj(root: THREE.Object3D, objectName = 'Venoxal_3D_Design'): string {
  root.updateMatrixWorld(true);
  const lines: string[] = [
    `# Venoxal Flow Blender 3D Studio OBJ Export`,
    `o ${objectName.replace(/\s+/g, '_')}`,
  ];
  let vertexOffset = 1;
  const v = new THREE.Vector3();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
    if (obj.userData?.isShadowDisc) return;

    const geo = obj.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position');
    if (!pos) return;

    lines.push(`g ${(obj.name || 'part').replace(/\s+/g, '_')}`);
    const worldMat = obj.matrixWorld;

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(worldMat);
      lines.push(`v ${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)}`);
    }

    const index = geo.getIndex();
    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i) + vertexOffset;
        const b = index.getX(i + 1) + vertexOffset;
        const c = index.getX(i + 2) + vertexOffset;
        lines.push(`f ${a} ${b} ${c}`);
      }
    } else {
      for (let i = 0; i < pos.count; i += 3) {
        const a = i + vertexOffset;
        const b = i + 1 + vertexOffset;
        const c = i + 2 + vertexOffset;
        lines.push(`f ${a} ${b} ${c}`);
      }
    }

    vertexOffset += pos.count;
  });

  return lines.join('\n') + '\n';
}

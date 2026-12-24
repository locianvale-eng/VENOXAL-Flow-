import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  Clapperboard,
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

import {
  CAMERA_PRESETS,
  LIGHTING_PRESETS,
  applyShadingToGroup,
  buildCompositeProp,
  buildStageEnvironment,
  createContactShadowTexture,
  detectSoftwareGl,
} from '../engine/stage3d';

import { instantiateModel, loadModel, MODEL_ACCEPT, propModelRef } from '../engine/modelLoader';
import type { StoredModel } from '../engine/modelFiles';
import type { Scene3DSpec } from '../engine/scene3dRenderer';
import { ModelAnimationControls, useAnimationNames } from './Clip3DPanel';

export const PROP_CATALOG = BLENDER_CATALOG;

interface ThreeSceneStageProps {
  mode: 'scene' | 'assets' | 'blender';
  scene3D: Scene3DState;
  onUpdateScene3D: (next: Scene3DState) => void;
  onCaptureToTimeline: (dataUrl: string, name: string, targetTrack: 'video' | 'overlay') => void;
  onUpload3DModelFile: (files: File[]) => Promise<StoredModel>;
  onAdd3DClip: (spec: Scene3DSpec, name: string, targetTrack: 'video' | 'overlay') => void;
}

export const ThreeSceneStage: React.FC<ThreeSceneStageProps> = ({
  mode,
  scene3D,
  onUpdateScene3D,
  onCaptureToTimeline,
  onUpload3DModelFile,
  onAdd3DClip,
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
  const playersRef = useRef<((t: number) => void)[]>([]);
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

    const { group: envGroup, stoneTex } = buildStageEnvironment();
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
        for (const play of playersRef.current) play(performance.now() / 1000);
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if ((renderDirty || playersRef.current.length) && !disposed) requestRender();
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

    let stale = false; // a newer state replaced this one while a model was loading
    playersRef.current = [];
    while (propsGroup.children.length > 0) {
      propsGroup.remove(propsGroup.children[0]);
    }

    for (const prop of scene3D.props) {
      if (prop.kind === 'custom-model') {
        if (!prop.visible) continue;
        void loadModel(propModelRef(prop)).then(
          (model) => {
            if (stale) return;
            const inst = instantiateModel(model);
            const holder = new THREE.Group();
            holder.add(inst.object);
            holder.position.set(prop.x, prop.y, prop.z);
            holder.scale.set(prop.scale * (prop.scaleX ?? 1), prop.scale * (prop.scaleY ?? 1), prop.scale * (prop.scaleZ ?? 1));
            holder.rotation.set(
              ((prop.rotationX || 0) * Math.PI) / 180,
              (prop.rotationY * Math.PI) / 180,
              ((prop.rotationZ || 0) * Math.PI) / 180
            );
            applyShadingToGroup(holder, shadingMode, prop);
            propsGroup.add(holder);
            const play = inst.play({ clip: prop.animClip, speed: prop.animSpeed, loop: prop.animLoop });
            if (play) playersRef.current.push(play);
            requestRenderRef.current();
          },
          (e) => {
            if (!stale) setUploadStatus(e instanceof Error ? e.message : String(e));
          }
        );
      } else {
        propsGroup.add(buildCompositeProp(prop, contactTex, shadingMode));
      }
    }

    requestRenderRef.current();
    return () => {
      stale = true;
    };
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

  /** The whole stage as a live clip: animated, with a moving camera that starts from the view on screen. */
  const handleAdd3DClip = (transparent: boolean) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    onAdd3DClip(
      {
        stage: structuredClone(scene3D),
        camera: [],
        objects: [],
        move: 'orbit',
        transparent,
        view: { pos: cam.position.toArray(), look: ctrl.target.toArray(), fov: cam.fov },
      },
      '3D scene',
      transparent ? 'overlay' : 'video'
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
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    const file = files[0];
    if (!file) return;

    setUploadStatus(`Loading ${file.name}...`);
    try {
      // read and stored first: "Imported" is only said once the model can really be shown
      const model = await onUpload3DModelFile(files);
      const newProp: Prop3DItem = {
        id: `prop_custom_${Date.now()}`,
        kind: 'custom-model',
        name: model.name,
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
        customModelFormat: model.format,
        driveFileId: model.driveFileId,
      };
      onUpdateScene3D({
        ...scene3D,
        props: [...scene3D.props, newProp],
      });
      setSelectedPropId(newProp.id);
      setUploadStatus(`Imported ${file.name}`);
      setTimeout(() => setUploadStatus(null), 2600);
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : String(err));
      setTimeout(() => setUploadStatus(null), 9000);
    }
  };

  const selectedProp =
    scene3D.props.find((p) => p.id === selectedPropId) || scene3D.props[0] || null;

  const animationNames = useAnimationNames(selectedProp?.driveFileId, selectedProp?.name, selectedProp?.customModelFormat);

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
        accept={MODEL_ACCEPT}
        multiple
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
        <div className="absolute bottom-2.5 right-2.5 left-2.5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            data-testid="add-3d-clip"
            onClick={() => handleAdd3DClip(false)}
            className="px-3 py-1.5 rounded-lg bg-[#FF4D33] hover:bg-[#FF624A] text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            <span>Add moving 3D clip</span>
          </button>
          <button
            type="button"
            onClick={() => handleAdd3DClip(true)}
            className="px-3 py-1.5 rounded-lg bg-[#13161C] hover:bg-[#1E222B] border border-[#2D323E] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5 text-[#FF4D33]" />
            <span>3D clip over video</span>
          </button>
          <button
            type="button"
            onClick={() => handleCapture(false)}
            className="px-3 py-1.5 rounded-lg bg-[#13161C] hover:bg-[#1E222B] border border-[#2D323E] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Still picture</span>
          </button>
          <button
            type="button"
            onClick={() => handleCapture(true)}
            className="px-3 py-1.5 rounded-lg bg-[#13161C] hover:bg-[#1E222B] border border-[#2D323E] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5 text-[#FF4D33]" />
            <span>Still overlay</span>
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
                    GLB, GLTF, FBX, OBJ or ZIP; or export your design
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

                  <ModelAnimationControls
                    names={animationNames}
                    clip={selectedProp.animClip}
                    speed={selectedProp.animSpeed}
                    loop={selectedProp.animLoop}
                    onChange={(p) =>
                      updateSelectedProp({
                        ...(p.clip !== undefined ? { animClip: p.clip } : {}),
                        ...(p.speed !== undefined ? { animSpeed: p.speed } : {}),
                        ...(p.loop !== undefined ? { animLoop: p.loop } : {}),
                      })
                    }
                  />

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

/**
 * MODULE: render/stage
 * Purpose: Owns the renderer, scene, camera, lights, sky and post-processing.
 * Use case: One Stage per page; levels add and remove their own content under `stage.level`.
 *
 * WebGPURenderer picks WebGPU when available and falls back to WebGL 2 on its own,
 * so the same TSL node graph (sky + selective bloom) runs on both backends.
 */

import * as THREE from 'three/webgpu';
import { color, emissive, mix, mrt, normalize, output, pass, positionLocal, pow, max, dot, smoothstep, vec3 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export const PALETTE = {
  zenith: 0x4f86d9,
  horizon: 0xffe0c2,
  abyss: 0x6d6fb8,
  fog: 0xd7e2f2,
  sun: 0xfff1d6,
  grass: 0x8fd16a,
  grassDark: 0x6fb556,
  earth: 0xb98762,
  rock: 0x8b7d8f,
  stone: 0xc9c0b3,
  wood: 0xd59a5c,
  playerBody: 0xfff6e6,
  playerCore: 0xffa23d,
  echo: 0x6fe6ff,
  rewind: 0xff8ad8,
  links: [0xffc94a, 0xff6fae, 0x8f7dff, 0x5df2a0] as const,
};

export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** Per-level content lives here and is cleared on level change. */
  readonly level = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  private readonly pipeline: THREE.RenderPipeline;
  /** Plain scene colour (no bloom), kept so a downgrade can drop bloom at runtime. */
  private readonly plainOutput: THREE.Node;
  /** 0 = full (bloom + shadows), 1 = no bloom, 2 = no shadows and DPR 1, 3 = DPR 0.75. */
  tier: number;
  readonly backend: 'WebGPU' | 'WebGL2';

  private constructor(
    readonly canvas: HTMLCanvasElement,
    renderer: THREE.WebGPURenderer,
    readonly quality: 'high' | 'low',
    tier: number,
  ) {
    this.tier = tier;
    this.renderer = renderer;
    const isWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
    this.backend = isWebGPU ? 'WebGPU' : 'WebGL2';

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
    this.scene.fog = new THREE.Fog(PALETTE.fog, 45, 150);
    this.scene.add(this.level);

    // Lighting: warm sun + cool sky fill gives the soft "storybook" look without textures.
    const hemi = new THREE.HemisphereLight(0xdfeaff, 0x8a7a9a, 1.25);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(PALETTE.sun, 2.6);
    sun.position.set(-14, 22, 10);
    sun.castShadow = quality === 'high';
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -22;
    sc.right = 22;
    sc.top = 22;
    sc.bottom = -22;
    sc.near = 1;
    sc.far = 80;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.scene.add(sun, sun.target);

    this.scene.add(makeSky(sun.position.clone().normalize()));

    // Selective bloom: only what writes `emissive` glows (cores, plates, doors, the goal).
    // `?quality=low` skips bloom and shadows: for weak GPUs and software renderers (CI).
    const scenePass = pass(this.scene, this.camera);
    this.pipeline = new THREE.RenderPipeline(renderer);
    if (quality === 'high') {
      scenePass.setMRT(mrt({ output, emissive }));
      const colorTex = scenePass.getTextureNode('output');
      const emissiveTex = scenePass.getTextureNode('emissive');
      const glow = bloom(emissiveTex, 1.1, 0.45, 0);
      this.plainOutput = colorTex;
      this.pipeline.outputNode = tier === 0 ? colorTex.add(glow) : colorTex;
    } else {
      this.plainOutput = scenePass;
      this.pipeline.outputNode = scenePass;
    }
    if (tier >= 2) this.setShadows(false);
  }

  /**
   * Steps quality down one tier (called when the frame rate stays low).
   * @return {boolean} false when already at the lowest tier.
   */
  downgrade(): boolean {
    if (this.tier >= 3) return false;
    this.tier++;
    if (this.tier === 1) {
      this.pipeline.outputNode = this.plainOutput;
      this.pipeline.needsUpdate = true;
    } else if (this.tier === 2) {
      this.setShadows(false);
      this.renderer.setPixelRatio(1);
    } else {
      this.renderer.setPixelRatio(0.75);
    }
    this.resize();
    return true;
  }

  private setShadows(on: boolean): void {
    this.renderer.shadowMap.enabled = on;
    this.sun.castShadow = on;
    // Materials compiled with shadow sampling must rebuild without it.
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true;
    });
  }

  /**
   * Creates and initialises the renderer (async because WebGPU adapter setup is async).
   * @param {HTMLCanvasElement} canvas
   * @return {Promise<Stage>}
   */
  static async create(canvas: HTMLCanvasElement, savedTier = 0): Promise<Stage> {
    const params = new URLSearchParams(location.search);
    const forceWebGL = params.has('webgl');
    const quality = params.get('quality') === 'low' ? 'low' : 'high';
    // `?quality=` overrides the tier this device settled on last time.
    const tier = params.has('quality') ? (quality === 'low' ? 2 : 0) : Math.max(0, Math.min(3, savedTier));
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL });
    renderer.setPixelRatio(quality === 'low' || tier >= 2 ? (tier >= 3 ? 0.75 : 1) : Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = quality === 'high';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    await renderer.init();
    const stage = new Stage(canvas, renderer, quality, tier);
    stage.resize();
    return stage;
  }

  /** Keeps the shadow frustum centred on the action so a small shadow map stays sharp. */
  followShadow(x: number, z: number): void {
    const offset = new THREE.Vector3(-14, 22, 10);
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x + offset.x, offset.y, z + offset.z);
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(): void {
    this.pipeline.render();
  }

  /**
   * Removes and disposes all per-level content (geometries and materials).
   * Edge case: shared materials are disposed once; double-dispose is harmless in three.js.
   * @return {void}
   */
  clearLevel(): void {
    this.level.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) {
        m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat.dispose();
      }
    });
    this.level.clear();
  }
}

/** Gradient sky dome with a soft sun glow, drawn with a TSL colour node. */
function makeSky(sunDir: THREE.Vector3): THREE.Mesh {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const dir = normalize(positionLocal);
  const y = dir.y;
  const below = mix(color(PALETTE.abyss), color(PALETTE.horizon), smoothstep(-0.45, 0.02, y));
  const sky = mix(below, color(PALETTE.zenith), smoothstep(0.0, 0.65, y));
  const sunAmt = pow(max(dot(dir, vec3(sunDir.x, sunDir.y, sunDir.z)), 0), 48);
  mat.colorNode = sky.add(color(PALETTE.sun).mul(sunAmt.mul(0.9)));
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

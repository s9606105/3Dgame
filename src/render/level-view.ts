/**
 * MODULE: render/level-view
 * Purpose: Builds the visible world for a LevelDef and syncs it to simulation snapshots.
 * Use case: new LevelView(stage, level); view.update(prev, curr, alpha, time) every frame.
 *
 * Purely visual: nothing here feeds back into the simulation. Decorations are placed with a
 * seeded RNG so a level always looks the same.
 */

import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { LevelDef } from '../sim/levels';
import type { ActorPose, Snapshot } from '../sim/types';
import { type Actor, makeActor } from './actors';
import { PALETTE, type Stage } from './stage';

/**
 * A shape per colour group (○ △ □ ◇), so links read without relying on hue alone
 * (yellow/pink/purple/green are hard to tell apart with common colour-vision deficiencies).
 * Lies in the XY plane; rotate for flat use.
 */
export function linkEmblem(link: number, size: number, color: number): THREE.Mesh {
  const k = link % 4;
  const geo =
    k === 0
      ? new THREE.CircleGeometry(size, 28)
      : k === 1
        ? new THREE.CircleGeometry(size * 1.1, 3, Math.PI / 2)
        : k === 2
          ? new THREE.CircleGeometry(size * 1.05, 4, Math.PI / 4)
          : new THREE.CircleGeometry(size * 1.15, 4, Math.PI / 2);
  if (k === 3) geo.scale(0.7, 1, 1); // narrow diamond, clearly not the square
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: color === 0xffffff ? 1.2 : 0, side: THREE.DoubleSide, roughness: 0.6 });
  return new THREE.Mesh(geo, mat);
}

const flat = (m: THREE.Mesh, y: number): THREE.Mesh => {
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
};

/** mulberry32: tiny deterministic PRNG for decoration placement. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

const std = (hex: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, ...extra });

export class LevelView {
  player: Actor;
  private ghost: Actor | null = null;
  private readonly echoes: Actor[] = [];
  private readonly boxes: THREE.Object3D[] = [];
  private readonly doors: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  private readonly platforms: THREE.Object3D[] = [];
  private readonly plates: { pad: THREE.Mesh; mat: THREE.MeshStandardMaterial; glow: number; clock: THREE.Mesh | null }[] = [];
  private readonly pads: { top: THREE.Object3D; arrows: THREE.Object3D; squash: number }[] = [];
  private readonly crumbles: { mesh: THREE.Object3D; base: THREE.Vector3 }[] = [];
  private readonly belts: { arrows: THREE.Object3D[]; len: number; dir: THREE.Vector2; mat: THREE.MeshStandardMaterial; phase: number }[] = [];
  private readonly portals: { swirls: THREE.Object3D[]; mat: THREE.MeshStandardMaterial; power: number }[] = [];
  private readonly fans: {
    rotor: THREE.Object3D;
    streaks: THREE.Mesh[];
    column: THREE.MeshStandardMaterial;
    hub: THREE.MeshStandardMaterial;
    power: number;
    spin: number;
    height: number;
  }[] = [];
  private readonly goal: THREE.Group;
  private readonly clouds: THREE.Object3D[] = [];
  /** Static meshes the camera should not clip through. */
  readonly cameraBlockers: THREE.Object3D[] = [];

  constructor(
    private readonly stage: Stage,
    private readonly def: LevelDef,
  ) {
    const root = stage.level;
    const rand = rng(hashString(def.id));

    for (const b of def.blocks) this.buildBlock(root, b, rand);
    this.buildBackdrop(root, rand);

    def.plates.forEach((p) => {
      const base = new THREE.Mesh(new RoundedBoxGeometry(p.half.x * 2 + 0.2, 0.14, p.half.z * 2 + 0.2, 2, 0.05), std(0x6f6680));
      base.position.set(p.pos.x, p.pos.y + 0.02, p.pos.z);
      base.receiveShadow = true;
      const hex = PALETTE.links[p.link % PALETTE.links.length]!;
      const mat = std(hex, { emissive: hex, emissiveIntensity: 0.25, roughness: 0.4 });
      // Switches (toggle plates) are round with a white pip, so they read differently from hold plates.
      const r = Math.min(p.half.x, p.half.z);
      const pad = p.toggle
        ? new THREE.Mesh(new THREE.CylinderGeometry(r - 0.05, r - 0.05, 0.12, 32), mat)
        : new THREE.Mesh(new RoundedBoxGeometry(p.half.x * 2 - 0.1, 0.12, p.half.z * 2 - 0.1, 2, 0.04), mat);
      pad.position.set(p.pos.x, p.pos.y + 0.08, p.pos.z);
      pad.receiveShadow = true;
      // Switches are round with a white emblem; hold/timer plates are square with a dark one.
      pad.add(flat(linkEmblem(p.link, r * 0.32, p.toggle ? 0xffffff : 0x2a2440), 0.065));
      root.add(base, pad);
      // Timer plates carry a ring of light that drains while the countdown runs.
      let clock: THREE.Mesh | null = null;
      if (p.timer !== undefined) {
        // A dim rim marks the plate as timed; a bright ring above it shrinks to the centre as time runs out.
        const rimR = Math.max(p.half.x, p.half.z) + 0.25;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.05, 6, 48), std(0xd8d0ff, { emissive: 0xd8d0ff, emissiveIntensity: 0.35 }));
        rim.rotation.x = -Math.PI / 2;
        rim.position.set(p.pos.x, p.pos.y + 0.1, p.pos.z);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.07, 6, 48), std(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1.8 }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(p.pos.x, p.pos.y + 0.22, p.pos.z);
        ring.scale.setScalar(0.001);
        root.add(rim, ring);
        clock = ring;
        for (let k = 0; k < 4; k++) {
          const tick = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.3), std(0x5a5170));
          const a = (k * Math.PI) / 2;
          const r = Math.max(p.half.x, p.half.z) + 0.25;
          tick.position.set(p.pos.x + Math.cos(a) * r, p.pos.y + 0.1, p.pos.z + Math.sin(a) * r);
          tick.rotation.y = -a;
          root.add(tick);
        }
      }
      this.plates.push({ pad, mat, glow: 0, clock });
    });

    for (const d of def.doors) {
      const hex = PALETTE.links[d.link % PALETTE.links.length]!;
      const mat = std(hex, {
        emissive: hex,
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0.78,
        roughness: 0.15,
        metalness: 0.1,
      });
      const mesh = new THREE.Mesh(new RoundedBoxGeometry(d.size.x, d.size.y, d.size.z, 2, 0.08), mat);
      mesh.position.set(d.center.x, d.center.y, d.center.z);
      mesh.castShadow = true;
      // Rune band across the door, reads as "locked by the plate of this colour".
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(d.size.x * 0.7, 0.12, d.size.z + 0.04),
        std(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1.6 }),
      );
      band.position.y = 0.35;
      mesh.add(band);
      // Colour-group emblem on both faces (doors may span x or z).
      const across = d.size.x >= d.size.z;
      for (const side of [1, -1]) {
        const em = linkEmblem(d.link, 0.26, 0xffffff);
        if (across) em.position.set(0, -0.3, side * (d.size.z / 2 + 0.03));
        else {
          em.rotation.y = Math.PI / 2;
          em.position.set(side * (d.size.x / 2 + 0.03), -0.3, 0);
        }
        mesh.add(em);
      }
      if (d.invert) {
        // Reversed doors carry a cross: "closes when the plate is pressed".
        band.rotation.z = 0.5;
        const band2 = band.clone();
        band2.rotation.z = -0.5;
        mesh.add(band2);
      }
      root.add(mesh);
      this.doors.push({ mesh, mat });
    }

    for (const p of def.platforms) {
      const hex = PALETTE.links[p.link % PALETTE.links.length]!;
      const g = new THREE.Group();
      const slab = new THREE.Mesh(new RoundedBoxGeometry(p.size.x, p.size.y, p.size.z, 2, 0.1), std(PALETTE.stone));
      slab.castShadow = true;
      slab.receiveShadow = true;
      const rim = new THREE.Mesh(
        new THREE.BoxGeometry(p.size.x + 0.06, 0.08, p.size.z + 0.06),
        std(hex, { emissive: hex, emissiveIntensity: 1.4 }),
      );
      rim.position.y = -p.size.y / 2 + 0.06;
      const crystal = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.3, 6), std(hex, { emissive: hex, emissiveIntensity: 0.9, flatShading: true }));
      crystal.rotation.x = Math.PI;
      crystal.position.y = -p.size.y / 2 - 0.65;
      g.add(slab, rim, crystal);
      g.position.set(p.from.x, p.from.y, p.from.z);
      root.add(g);
      this.platforms.push(g);
    }

    for (const b of def.boxes) {
      const g = new THREE.Group();
      const crate = new THREE.Mesh(new RoundedBoxGeometry(b.size, b.size, b.size, 2, 0.06), std(PALETTE.wood));
      crate.castShadow = true;
      crate.receiveShadow = true;
      g.add(crate);
      const strapMat = std(0x8a5a35);
      for (const r of [0, Math.PI / 2]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(b.size + 0.02, b.size * 0.16, b.size + 0.02), strapMat);
        strap.rotation.y = r;
        g.add(strap);
      }
      g.position.set(b.center.x, b.center.y, b.center.z);
      root.add(g);
      this.boxes.push(g);
    }

    for (const pd of def.pads) {
      const g = new THREE.Group();
      g.position.set(pd.pos.x, pd.pos.y, pd.pos.z);
      const w = pd.half.x * 2;
      const d = pd.half.z * 2;
      const base = new THREE.Mesh(new RoundedBoxGeometry(w + 0.2, 0.16, d + 0.2, 2, 0.06), std(0x5a5170));
      base.position.y = 0.03;
      base.receiveShadow = true;
      const spring = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(w, d) * 0.28, Math.min(w, d) * 0.28, 0.18, 16), std(0xd8d2e8, { metalness: 0.4, roughness: 0.3 }));
      spring.position.y = 0.16;
      const top = new THREE.Group();
      const disc = new THREE.Mesh(
        new RoundedBoxGeometry(w - 0.1, 0.1, d - 0.1, 2, 0.04),
        std(0x5df2a0, { emissive: 0x5df2a0, emissiveIntensity: 0.6, roughness: 0.35 }),
      );
      top.add(disc);
      top.position.y = 0.27;
      const arrows = new THREE.Group();
      const chev = std(0xffffff, { emissive: 0xc8ffe0, emissiveIntensity: 1.8 });
      for (let k = 0; k < 3; k++) {
        const a = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.22, 4), chev);
        a.position.y = 0.55 + k * 0.42;
        a.rotation.y = Math.PI / 4;
        arrows.add(a);
      }
      g.add(base, spring, top, arrows);
      root.add(g);
      this.pads.push({ top, arrows, squash: 0 });
    }

    for (const f of def.fans) this.buildFan(root, f);
    for (const pt of def.portals) this.buildPortal(root, pt);
    for (const c of def.crumbles) this.buildCrumble(root, c);
    for (const c of def.conveyors) this.buildBelt(root, c);

    this.goal = this.buildGoal(root);

    this.player = makeActor('player');
    root.add(this.player.root);
  }

  /** A cracked sandstone tile: looks fragile on purpose. */
  private buildCrumble(root: THREE.Group, c: LevelDef['crumbles'][number]): void {
    const g = new THREE.Group();
    const tile = new THREE.Mesh(new RoundedBoxGeometry(c.size.x - 0.06, c.size.y, c.size.z - 0.06, 2, 0.08), std(0xd9b98a, { flatShading: true }));
    tile.castShadow = true;
    tile.receiveShadow = true;
    const crackMat = std(0x7a5a3a);
    for (let k = 0; k < 3; k++) {
      const crack = new THREE.Mesh(new THREE.BoxGeometry(c.size.x * (0.3 + k * 0.2), 0.02, 0.05), crackMat);
      crack.position.set((k - 1) * 0.2, c.size.y / 2 + 0.005, (k - 1) * c.size.z * 0.25);
      crack.rotation.y = 0.6 - k * 0.5;
      tile.add(crack);
    }
    const under = new THREE.Mesh(new THREE.ConeGeometry(Math.min(c.size.x, c.size.z) * 0.45, 0.9, 5), std(PALETTE.rock, { flatShading: true }));
    under.rotation.x = Math.PI;
    under.position.y = -c.size.y / 2 - 0.45;
    g.add(tile, under);
    g.position.set(c.center.x, c.center.y, c.center.z);
    root.add(g);
    this.crumbles.push({ mesh: g, base: new THREE.Vector3(c.center.x, c.center.y, c.center.z) });
  }

  /** Conveyor belt: dark rubber, end rollers, and chevrons that slide in the belt's direction. */
  private buildBelt(root: THREE.Group, c: LevelDef['conveyors'][number]): void {
    const tint = PALETTE.links[c.link % PALETTE.links.length]!;
    const g = new THREE.Group();
    g.position.set(c.center.x, c.center.y, c.center.z);
    const belt = new THREE.Mesh(new RoundedBoxGeometry(c.size.x, c.size.y, c.size.z, 2, 0.08), std(0x3c3650, { roughness: 0.9 }));
    belt.castShadow = true;
    belt.receiveShadow = true;
    g.add(belt);
    this.cameraBlockers.push(belt);
    const along = Math.abs(c.vel.x) > Math.abs(c.vel.z) ? 'x' : 'z';
    const len = along === 'x' ? c.size.x : c.size.z;
    const width = along === 'x' ? c.size.z : c.size.x;
    const dir = new THREE.Vector2(c.vel.x, c.vel.z).normalize();
    const mat = std(tint, { emissive: tint, emissiveIntensity: 0.6 });
    const arrows: THREE.Object3D[] = [];
    const n = Math.max(2, Math.floor(len / 1.2));
    for (let k = 0; k < n; k++) {
      const a = new THREE.Mesh(new THREE.ConeGeometry(width * 0.22, 0.5, 3), mat);
      a.rotation.x = -Math.PI / 2; // lie flat, pointing along -z before the group turn
      a.scale.set(1, 1, 0.25);
      const holder = new THREE.Group();
      holder.rotation.y = Math.atan2(-dir.x, -dir.y);
      holder.add(a);
      holder.userData.k = k / n;
      holder.position.y = c.size.y / 2 + 0.02;
      arrows.push(holder);
      g.add(holder);
    }
    root.add(g);
    this.belts.push({ arrows, len, dir, mat, phase: 0 });
  }

  /** A pair of glowing gates; each pad has a floor disc and an arch. */
  private buildPortal(root: THREE.Group, pt: LevelDef['portals'][number]): void {
    const tint = PALETTE.links[pt.link % PALETTE.links.length]!;
    const mat = std(tint, { emissive: tint, emissiveIntensity: 0.4, transparent: true, opacity: 0.85, roughness: 0.3 });
    const swirls: THREE.Object3D[] = [];
    const r = Math.min(pt.half.x, pt.half.z);
    for (const end of [pt.a, pt.b]) {
      const g = new THREE.Group();
      g.position.set(end.x, end.y, end.z);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.15, r + 0.25, 0.14, 32), std(0x5a5170));
      rim.position.y = 0.02;
      rim.receiveShadow = true;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.05, r - 0.05, 0.05, 32), mat);
      disc.position.y = 0.1;
      const swirl = new THREE.Group();
      swirl.position.y = 0.14;
      for (let k = 0; k < 3; k++) {
        const arm = new THREE.Mesh(new THREE.TorusGeometry(r * (0.35 + k * 0.2), 0.03, 6, 24, Math.PI * 1.2), std(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1.4 }));
        arm.rotation.x = Math.PI / 2;
        arm.rotation.z = k * 2.1;
        swirl.add(arm);
      }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(r + 0.1, 0.09, 10, 40, Math.PI), mat);
      arch.position.y = 0.05;
      arch.castShadow = true;
      const em = linkEmblem(pt.link, 0.18, 0xffffff);
      em.position.y = r + 0.45;
      g.add(rim, disc, swirl, arch, em);
      root.add(g);
      swirls.push(swirl);
    }
    this.portals.push({ swirls, mat, power: 0 });
  }

  /** Grated fan in the floor, a spinning rotor, and a column of rising wind streaks. */
  private buildFan(root: THREE.Group, f: LevelDef['fans'][number]): void {
    const tint = PALETTE.links[f.link % PALETTE.links.length]!;
    const g = new THREE.Group();
    g.position.set(f.pos.x, f.pos.y, f.pos.z);
    const w = f.half.x * 2;
    const d = f.half.z * 2;
    const r = Math.min(w, d) * 0.46;
    const rim = new THREE.Mesh(new RoundedBoxGeometry(w + 0.2, 0.14, d + 0.2, 2, 0.06), std(0x5a5170));
    rim.position.y = 0.02;
    rim.receiveShadow = true;
    const well = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 32), std(0x2c2840, { roughness: 1 }));
    well.position.y = 0.07;
    const hub = std(tint, { emissive: tint, emissiveIntensity: 0.3, metalness: 0.3, roughness: 0.4 });
    if (f.plates.length) g.add(flat(linkEmblem(f.link, 0.14, 0xffffff), 0.22));
    const rotor = new THREE.Group();
    rotor.position.y = 0.12;
    rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.22, 0.08, 16), hub));
    const bladeMat = std(0xd8d2e8, { metalness: 0.4, roughness: 0.35 });
    for (let k = 0; k < 4; k++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(r * 0.85, 0.03, r * 0.3), bladeMat);
      b.position.x = r * 0.5;
      b.rotation.x = 0.35;
      const arm = new THREE.Group();
      arm.rotation.y = (k * Math.PI) / 2;
      arm.add(b);
      rotor.add(arm);
    }
    const column = new THREE.MeshStandardMaterial({
      color: tint,
      emissive: tint,
      emissiveIntensity: 0.4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, f.height, 24, 1, true), column);
    tube.position.y = f.height / 2;
    const streakMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.2,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const streaks: THREE.Mesh[] = [];
    const rand = rng(hashString(`${this.def.id}:fan:${f.pos.x},${f.pos.z}`));
    for (let k = 0; k < 14; k++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.7 + rand() * 0.6, 0.035), streakMat);
      const a = rand() * Math.PI * 2;
      const rr = rand() * r * 0.85;
      s.position.set(Math.cos(a) * rr, rand() * f.height, Math.sin(a) * rr);
      streaks.push(s);
      g.add(s);
    }
    g.add(rim, well, rotor, tube);
    root.add(g);
    this.fans.push({ rotor, streaks, column, hub, power: 0, spin: 0, height: f.height });
  }

  private buildBlock(root: THREE.Group, b: LevelDef['blocks'][number], rand: () => number): void {
    const { center: c, size: s } = b;
    const top = c.y + s.y / 2;
    const isStone = b.style === 'stone';
    const body = new THREE.Mesh(
      new RoundedBoxGeometry(s.x, s.y, s.z, 2, 0.18),
      std(isStone ? PALETTE.stone : PALETTE.earth, { flatShading: false }),
    );
    body.position.set(c.x, c.y, c.z);
    body.castShadow = true;
    body.receiveShadow = true;
    root.add(body);
    this.cameraBlockers.push(body);

    const grass = new THREE.Mesh(new RoundedBoxGeometry(s.x + 0.12, 0.3, s.z + 0.12, 2, 0.12), std(PALETTE.grass));
    grass.position.set(c.x, top - 0.13, c.z);
    grass.receiveShadow = true;
    root.add(grass);

    // Hanging rock mass under the island.
    const rockMat = std(PALETTE.rock, { flatShading: true });
    const big = Math.min(s.x, s.z);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(big * 0.5, big * 0.9 + 1.5, 7), rockMat);
    cone.rotation.x = Math.PI;
    cone.position.set(c.x, c.y - s.y / 2 - (big * 0.9 + 1.5) / 2 + 0.2, c.z);
    cone.scale.set(s.x / big, 1, s.z / big);
    root.add(cone);
    const n = Math.max(2, Math.round((s.x * s.z) / 25));
    for (let i = 0; i < n; i++) {
      const r = 0.4 + rand() * big * 0.22;
      const h = r * (2 + rand() * 2);
      const k = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), rockMat);
      k.rotation.x = Math.PI;
      k.position.set(
        c.x + (rand() - 0.5) * (s.x - r * 2),
        c.y - s.y / 2 - h / 2 + 0.1,
        c.z + (rand() - 0.5) * (s.z - r * 2),
      );
      root.add(k);
    }

    // Tufts and flowers along the edges, away from the walking line and the plates.
    const tuftMat = std(PALETTE.grassDark, { flatShading: true });
    const flowerHexes = [0xffffff, 0xffd36b, 0xff8fb8, 0xa8b6ff];
    const count = Math.round((s.x * s.z) / 4);
    for (let i = 0; i < count; i++) {
      const x = c.x + (rand() - 0.5) * (s.x - 0.4);
      const z = c.z + (rand() - 0.5) * (s.z - 0.4);
      if (Math.abs(x) < 2) continue;
      const near = (p: { pos: { x: number; z: number }; half: { x: number; z: number } }) =>
        Math.abs(p.pos.x - x) < p.half.x + 0.4 && Math.abs(p.pos.z - z) < p.half.z + 0.4;
      const nearPortal = this.def.portals.some((pt) => near({ pos: pt.a, half: pt.half }) || near({ pos: pt.b, half: pt.half }));
      if (this.def.plates.some(near) || this.def.pads.some(near) || this.def.fans.some(near) || nearPortal) continue;
      if (rand() < 0.75) {
        const t = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.28 + rand() * 0.2, 4), tuftMat);
        t.position.set(x, top + 0.1, z);
        t.rotation.z = (rand() - 0.5) * 0.4;
        root.add(t);
      } else {
        const fm = std(flowerHexes[Math.floor(rand() * flowerHexes.length)]!, { roughness: 0.6 });
        const f = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), fm);
        f.position.set(x, top + 0.07, z);
        root.add(f);
      }
    }
  }

  private buildBackdrop(root: THREE.Group, rand: () => number): void {
    // Distant islands with little trees: depth and scale without gameplay cost.
    const rockMat = std(PALETTE.rock, { flatShading: true });
    const grassMat = std(PALETTE.grass);
    const leafMat = std(0x5fae5a, { flatShading: true });
    const trunkMat = std(0x8a6043);
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + rand() * 0.3;
      const dist = 55 + rand() * 45;
      const r = 3 + rand() * 6;
      const x = Math.sin(a) * dist;
      const z = Math.cos(a) * dist - 10;
      const y = -12 + rand() * 22;
      const g = new THREE.Group();
      const top = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.92, 0.8, 9), grassMat);
      const under = new THREE.Mesh(new THREE.ConeGeometry(r * 0.95, r * 2.2, 8), rockMat);
      under.rotation.x = Math.PI;
      under.position.y = -r * 1.1 - 0.3;
      g.add(top, under);
      const trees = 1 + Math.floor(rand() * 3);
      for (let t = 0; t < trees; t++) {
        const tx = (rand() - 0.5) * r;
        const tz = (rand() - 0.5) * r;
        const h = 1.5 + rand() * 1.5;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, h, 6), trunkMat);
        trunk.position.set(tx, 0.4 + h / 2, tz);
        const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9 + rand() * 0.6, 0), leafMat);
        leaves.position.set(tx, 0.4 + h + 0.5, tz);
        g.add(trunk, leaves);
      }
      g.position.set(x, y, z);
      g.rotation.y = rand() * Math.PI;
      root.add(g);
    }

    const cloudMat = std(0xffffff, { roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.05 });
    const puff = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 14; i++) {
      const g = new THREE.Group();
      const parts = 3 + Math.floor(rand() * 4);
      for (let k = 0; k < parts; k++) {
        const m = new THREE.Mesh(puff, cloudMat);
        const sc = 1.2 + rand() * 1.8;
        m.scale.set(sc * 1.3, sc * 0.8, sc);
        m.position.set(k * 1.6 - parts * 0.8, rand() * 0.8, (rand() - 0.5) * 1.5);
        g.add(m);
      }
      g.position.set((rand() - 0.5) * 160, -16 + rand() * 40, -100 + rand() * 150);
      if (Math.abs(g.position.x) < 14 && g.position.y > -6 && g.position.y < 8) g.position.y -= 18;
      root.add(g);
      this.clouds.push(g);
    }
  }

  private buildGoal(root: THREE.Group): THREE.Group {
    const g = new THREE.Group();
    const gold = 0xffd27a;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.09, 12, 48),
      std(gold, { emissive: gold, emissiveIntensity: 2.2, metalness: 0.3, roughness: 0.3 }),
    );
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(0.86, 40),
      new THREE.MeshStandardMaterial({
        color: 0xfff4da,
        emissive: 0xffe2a8,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.2, 24), std(PALETTE.stone));
    base.position.y = -0.95;
    base.receiveShadow = true;
    g.add(ring, inner, base);
    const light = new THREE.PointLight(gold, 6, 8, 2);
    g.add(light);
    g.position.set(this.def.goal.x, this.def.goal.y + 1.05, this.def.goal.z);
    root.add(g);
    return g;
  }

  /** Plays the squash animation on the pad nearest to a point. */
  bouncePad(x: number, z: number): void {
    let best = -1;
    let bd = Infinity;
    this.def.pads.forEach((p, i) => {
      const d = (p.pos.x - x) ** 2 + (p.pos.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    const pd = this.pads[best];
    if (pd) pd.squash = 1;
  }

  /**
   * Shows the challenge ghost at a pose, or hides it with null.
   * @param {ActorPose | null} p
   * @param {number} time
   */
  setGhost(p: ActorPose | null, time: number): void {
    if (!p) {
      if (this.ghost) this.ghost.root.visible = false;
      return;
    }
    if (!this.ghost) {
      this.ghost = makeActor('ghost');
      this.stage.level.add(this.ghost.root);
    }
    this.ghost.root.visible = true;
    this.ghost.pose(p.x, p.y, p.z, p.yaw, p.speed, 0, p.grounded, time);
    this.ghost.setDim(0.75);
  }

  /**
   * Rebuilds the player, echoes and ghost with the current character (picked mid-level).
   * Echo and ghost meshes are recreated lazily by update() / setGhost().
   */
  refreshCharacter(): void {
    const old = this.player.root;
    this.player = makeActor('player');
    this.player.root.position.copy(old.position);
    this.player.root.rotation.copy(old.rotation);
    old.parent?.add(this.player.root);
    old.removeFromParent();
    for (const e of this.echoes) e.root.removeFromParent();
    this.echoes.length = 0;
    this.ghost?.root.removeFromParent();
    this.ghost = null;
  }

  /** World position of the goal ring centre (for particles). */
  goalPosition(): THREE.Vector3 {
    return this.goal.position;
  }

  /**
   * Interpolates every dynamic object between two sim snapshots.
   * @param {Snapshot} prev
   * @param {Snapshot} curr
   * @param {number} alpha 0..1 position between prev and curr.
   * @param {number} time Seconds since start, for idle animation.
   * Time: O(entities) / Space: O(1) amortised
   */
  update(prev: Snapshot, curr: Snapshot, alpha: number, time: number, dt: number): void {
    // Never interpolate across a rewind: everything teleports back to the start.
    const a = prev.epoch === curr.epoch ? alpha : 1;
    const P = prev.epoch === curr.epoch ? prev : curr;

    // A portal jump moves several metres in one tick: snap instead of streaking across.
    const jumped = (p: { x: number; z: number }, c: { x: number; z: number }) => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 > 4;
    const cp = curr.player;
    const pp = jumped(P.player, cp) ? cp : P.player;
    this.player.pose(
      lerp(pp.x, cp.x, a),
      lerp(pp.y, cp.y, a),
      lerp(pp.z, cp.z, a),
      lerpAngle(pp.yaw, cp.yaw, a),
      cp.speed,
      cp.vy,
      cp.grounded,
      time,
    );

    while (this.echoes.length < curr.echoes.length) {
      const e = makeActor(curr.echoes[this.echoes.length]!.reverse ? 'rewind' : 'echo');
      this.stage.level.add(e.root);
      this.echoes.push(e);
    }
    this.echoes.forEach((e, i) => {
      const c = curr.echoes[i];
      e.root.visible = c !== undefined;
      if (!c) return;
      const p0 = P.echoes[i] ?? c;
      const p = jumped(p0, c) ? c : p0;
      e.pose(lerp(p.x, c.x, a), lerp(p.y, c.y, a), lerp(p.z, c.z, a), lerpAngle(p.yaw, c.yaw, a), c.speed, 0, c.grounded, time + i);
      e.setDim(c.playing ? 1 : 0.55 + Math.sin(time * 2.5 + i) * 0.08);
    });

    curr.boxes.forEach((c, i) => {
      const p = P.boxes[i] ?? c;
      this.boxes[i]?.position.set(lerp(p.x, c.x, a), lerp(p.y, c.y, a), lerp(p.z, c.z, a));
    });
    curr.platforms.forEach((c, i) => {
      const p = P.platforms[i] ?? c;
      const g = this.platforms[i];
      if (g) g.position.set(lerp(p.x, c.x, a), lerp(p.y, c.y, a) + Math.sin(time * 1.6 + i) * 0.0, lerp(p.z, c.z, a));
    });
    curr.doors.forEach((c, i) => {
      const p = P.doors[i] ?? c;
      const d = this.doors[i];
      if (!d) return;
      d.mesh.position.y = lerp(p.y, c.y, a);
      d.mat.emissiveIntensity = 0.7 + Math.sin(time * 3) * 0.15 + c.open * 0.8;
    });
    curr.plates.forEach((pressed, i) => {
      const pl = this.plates[i];
      if (!pl) return;
      pl.glow += ((pressed ? 1 : 0) - pl.glow) * Math.min(1, dt * 10);
      pl.mat.emissiveIntensity = 0.25 + pl.glow * 2.2;
      pl.pad.position.y = this.def.plates[i]!.pos.y + 0.08 - pl.glow * 0.05;
      if (pl.clock) {
        const left = curr.plateTimers[i] ?? 0;
        const on = pressed && left === 0 ? 1 : left;
        pl.clock.scale.setScalar(Math.max(0.001, on));
        pl.clock.visible = on > 0;
      }
    });

    for (let i = 0; i < this.pads.length; i++) {
      const pd = this.pads[i]!;
      pd.squash = Math.max(0, pd.squash - dt * 3);
      pd.top.position.y = 0.27 - Math.sin(pd.squash * Math.PI) * 0.12;
      pd.arrows.children.forEach((a, k) => {
        a.position.y = 0.55 + ((k * 0.42 + time * 0.9) % 1.26);
        a.scale.setScalar(1 - ((k * 0.42 + time * 0.9) % 1.26) / 1.6);
      });
    }

    curr.crumbles.forEach((c, i) => {
      const t = this.crumbles[i];
      if (!t) return;
      const p = P.crumbles[i] ?? c;
      const jitter = c.shake > 0 && c.drop === 0 ? Math.sin(time * 70 + i) * 0.04 * c.shake : 0;
      t.mesh.position.set(t.base.x + jitter, t.base.y - lerp(p.drop, c.drop, a), t.base.z - jitter);
      t.mesh.visible = c.drop < 40;
    });

    for (let i = 0; i < this.belts.length; i++) {
      const b = this.belts[i]!;
      const on = curr.conveyors[i] === true;
      const speed = Math.hypot(this.def.conveyors[i]!.vel.x, this.def.conveyors[i]!.vel.z);
      if (on) b.phase = (b.phase + (dt * speed) / b.len) % 1;
      b.mat.emissiveIntensity = on ? 1.2 : 0.25;
      for (const h of b.arrows) {
        const u = ((h.userData.k as number) + b.phase) % 1;
        const off = (u - 0.5) * (b.len - 0.6);
        h.position.x = b.dir.x * off;
        h.position.z = b.dir.y * off;
      }
    }

    for (let i = 0; i < this.portals.length; i++) {
      const pt = this.portals[i]!;
      pt.power += ((curr.portals[i] ? 1 : 0) - pt.power) * Math.min(1, dt * 4);
      pt.mat.emissiveIntensity = 0.3 + pt.power * 1.8;
      for (const sw of pt.swirls) {
        sw.rotation.y += dt * (0.3 + pt.power * 4);
        sw.visible = pt.power > 0.05;
        sw.scale.setScalar(0.6 + pt.power * 0.4);
      }
    }

    for (let i = 0; i < this.fans.length; i++) {
      const f = this.fans[i]!;
      const on = curr.fans[i] === true;
      // Spin-up and spin-down are eased so the fan reads as machinery, not a light switch.
      f.power += ((on ? 1 : 0) - f.power) * Math.min(1, dt * (on ? 3 : 1.5));
      f.spin += dt * (1.5 + f.power * 22);
      f.rotor.rotation.y = f.spin;
      f.hub.emissiveIntensity = 0.3 + f.power * 2;
      f.column.opacity = f.power * 0.12;
      for (let k = 0; k < f.streaks.length; k++) {
        const s = f.streaks[k]!;
        s.visible = f.power > 0.05;
        s.position.y = (s.position.y + dt * (6 + (k % 4)) * f.power) % f.height;
        s.scale.y = 0.3 + f.power * 0.7;
      }
    }

    this.goal.rotation.y = time * 0.8;
    this.goal.position.y = this.def.goal.y + 1.05 + Math.sin(time * 1.7) * 0.08;
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i]!;
      c.position.x += dt * (0.4 + (i % 3) * 0.15);
      if (c.position.x > 90) c.position.x = -90;
    }
  }
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

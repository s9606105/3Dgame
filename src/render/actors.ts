/**
 * MODULE: render/actors
 * Purpose: The character mesh (current pick from render/characters), for the player and,
 *          ghosted, for echoes and a friend's challenge ghost: your echoes look like you.
 * Use case: makeActor() once per actor; call actor.pose() every frame with interpolated data.
 */

import * as THREE from 'three/webgpu';
import { character } from './characters';
import { PALETTE } from './stage';

export interface Actor {
  root: THREE.Group;
  /** Applies a pose plus procedural animation (bob, lean, squash). */
  pose(x: number, y: number, z: number, yaw: number, speed: number, vy: number, grounded: boolean, time: number): void;
  setDim(dim: number): void;
}

// Shared geometry: built once, reused by every actor.
const BODY = new THREE.CapsuleGeometry(0.35, 0.62, 8, 20);
const EYE = new THREE.SphereGeometry(0.055, 12, 8);
const CORE = new THREE.SphereGeometry(0.09, 16, 12);
const STALK = new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6);
const BULB = new THREE.SphereGeometry(0.07, 14, 10);
const SCARF = new THREE.TorusGeometry(0.33, 0.06, 8, 24);

/**
 * Builds an actor.
 * @param {'player' | 'echo' | 'rewind' | 'ghost'} kind Echoes are cyan, reversed echoes pink, a
 *        challenge ghost gold.
 * @return {Actor}
 */
export function makeActor(kind: 'player' | 'echo' | 'rewind' | 'ghost'): Actor {
  const ch = character();
  const ghost = kind !== 'player';
  const tint = kind === 'ghost' ? 0xffc94a : kind === 'rewind' ? PALETTE.rewind : PALETTE.echo;
  const bodyMat = ghost
    ? new THREE.MeshStandardMaterial({
        color: tint,
        emissive: tint,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        roughness: 0.4,
      })
    : new THREE.MeshStandardMaterial({ color: ch.body, roughness: 0.55 });
  const eyeMat = ghost
    ? new THREE.MeshBasicMaterial({ color: 0xffffff })
    : new THREE.MeshStandardMaterial({ color: 0x2b2640, roughness: 0.3 });
  const glow = ghost ? 0xffffff : ch.core;
  const glowMat = new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: ghost ? 1.2 : 2.2 });
  const scarfMat = ghost ? bodyMat : new THREE.MeshStandardMaterial({ color: ch.scarf, roughness: 0.7 });

  const root = new THREE.Group();
  const rig = new THREE.Group(); // animated child: lean / squash without touching root transform
  root.add(rig);

  const body = new THREE.Mesh(BODY, bodyMat);
  body.position.y = 0.7;
  body.castShadow = !ghost;
  rig.add(body);

  const scarf = new THREE.Mesh(SCARF, scarfMat);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 0.78;
  scarf.scale.set(1.05, 1.05, 0.9);
  rig.add(scarf);

  for (const sx of [-0.13, 0.13]) {
    const eye = new THREE.Mesh(EYE, eyeMat);
    eye.position.set(sx, 1.05, -0.31);
    eye.scale.set(1, 1.35, 0.6);
    rig.add(eye);
  }

  const core = new THREE.Mesh(CORE, glowMat);
  core.position.set(0, 0.6, -0.33);
  rig.add(core);

  const stalk = new THREE.Mesh(STALK, scarfMat === bodyMat ? bodyMat : new THREE.MeshStandardMaterial({ color: 0x6b5a7a }));
  stalk.position.set(0, 1.47, 0.02);
  stalk.rotation.x = -0.2;
  const bulb = new THREE.Mesh(BULB, glowMat);
  bulb.position.set(0, 1.6, 0.05);
  if (ch.antenna) rig.add(stalk, bulb);

  // Accessories: real colours on the player, the translucent echo/ghost look otherwise.
  const extras = new THREE.Group();
  ch.extras?.(extras, (color, lit) => (ghost ? (lit ? glowMat : bodyMat) : new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...(lit ? { emissive: color, emissiveIntensity: 1.2 } : {}) })));
  extras.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = !ghost;
  });
  rig.add(extras);

  if (ghost) {
    for (const m of [body, scarf, core, bulb]) m.renderOrder = 2;
    extras.traverse((o) => void (o.renderOrder = 2));
  }

  let squash = 1;
  let lastGrounded = true;

  return {
    root,
    pose(x, y, z, yaw, speed, vy, grounded, time) {
      root.position.set(x, y, z);
      root.rotation.y = yaw;
      const moving = Math.min(1, speed / 5.2);
      // Bob and lean while walking.
      const bob = grounded ? Math.abs(Math.sin(time * 11)) * 0.07 * moving : 0;
      rig.position.y = bob;
      rig.rotation.x = -0.16 * moving;
      // Stretch when rising, squash on landing, ease back to 1.
      if (grounded && !lastGrounded) squash = 0.78;
      lastGrounded = grounded;
      const target = grounded ? 1 : 1 + Math.max(-0.12, Math.min(0.14, vy * 0.016));
      squash += (target - squash) * 0.2;
      rig.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
      bulb.position.x = Math.sin(time * 3.1) * 0.02;
      bulb.position.z = 0.05 + moving * 0.08;
    },
    setDim(dim) {
      if (!ghost) return;
      (bodyMat as THREE.MeshStandardMaterial).opacity = 0.5 * dim;
      (bodyMat as THREE.MeshStandardMaterial).emissiveIntensity = 0.55 * dim;
      glowMat.emissiveIntensity = 1.2 * dim;
    },
  };
}

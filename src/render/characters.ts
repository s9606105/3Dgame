/**
 * MODULE: render/characters
 * Purpose: The selectable characters: colours plus a few accessory meshes on the shared body.
 * Use case: makeActor() reads the current character; setCharacter() switches it.
 *
 * Why looks only: every character uses the same capsule collider, speed and jump. The sim never
 * sees the choice, so built-in solutions, share links and friends' ghosts stay valid whoever
 * plays them (and a character can never be "the strong one").
 */

import * as THREE from 'three/webgpu';

export interface CharacterDef {
  id: string;
  name: string;
  blurb: string;
  body: number;
  scarf: number;
  core: number;
  /** Swatch colour in the picker. */
  swatch: string;
  /** False hides the antenna (characters with their own headgear). */
  antenna: boolean;
  /** Adds accessory meshes to the rig. `mat` makes a material that follows the ghost/echo look. */
  extras?: (rig: THREE.Group, mat: (color: number, glow?: boolean) => THREE.Material) => void;
}

const cone = (r: number, h: number, seg = 4) => new THREE.ConeGeometry(r, h, seg);

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: 'light',
    name: '光行者',
    blurb: '島上的旅人，頭上的燈泡會跟著心情晃。',
    body: 0xf4efe6,
    scarf: 0xff7a59,
    core: 0xffd27a,
    swatch: '#f4efe6',
    antenna: true,
  },
  {
    id: 'fox',
    name: '小狐',
    blurb: '跑得不比別人快，但看起來很快。',
    body: 0xff9b4a,
    scarf: 0x3d3355,
    core: 0xfff1d6,
    swatch: '#ff9b4a',
    antenna: false,
    extras(rig, mat) {
      for (const sx of [-0.18, 0.18]) {
        const ear = new THREE.Mesh(cone(0.11, 0.26, 4), mat(0xff9b4a));
        ear.position.set(sx, 1.4, 0);
        ear.rotation.z = -sx * 0.9;
        const tip = new THREE.Mesh(cone(0.05, 0.1, 4), mat(0x3d3355));
        tip.position.y = 0.09;
        ear.add(tip);
        rig.add(ear);
      }
      const tail = new THREE.Mesh(cone(0.13, 0.5, 8), mat(0xff9b4a));
      tail.position.set(0, 0.45, 0.42);
      tail.rotation.x = -1.1;
      const tip = new THREE.Mesh(cone(0.07, 0.16, 8), mat(0xffffff));
      tip.position.y = 0.2;
      tail.add(tip);
      rig.add(tail);
    },
  },
  {
    id: 'robot',
    name: '小鐵',
    blurb: '機器人，回聲對它來說只是備份檔。',
    body: 0x9aa7b8,
    scarf: 0x2f3a4a,
    core: 0x6fe6ff,
    swatch: '#9aa7b8',
    antenna: true,
    extras(rig, mat) {
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.08), mat(0x6fe6ff, true));
      visor.position.set(0, 1.05, -0.3);
      rig.add(visor);
      for (const sx of [-0.36, 0.36]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 10), mat(0x5a6577));
        bolt.rotation.z = Math.PI / 2;
        bolt.position.set(sx, 1.0, 0);
        rig.add(bolt);
      }
    },
  },
  {
    id: 'snow',
    name: '雪糰',
    blurb: '從雲上掉下來的雪精靈，頭上戴著冰晶。',
    body: 0xffffff,
    scarf: 0x5fa8ff,
    core: 0xbfe6ff,
    swatch: '#dff1ff',
    antenna: false,
    extras(rig, mat) {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(cone(0.05, 0.22, 4), mat(0xbfe6ff, true));
        spike.position.set(Math.cos(a) * 0.16, 1.43, Math.sin(a) * 0.16);
        spike.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
        rig.add(spike);
      }
      for (const sx of [-0.2, 0.2]) {
        const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mat(0xffb3c7));
        cheek.position.set(sx, 0.94, -0.3);
        cheek.scale.set(1, 0.6, 0.4);
        rig.add(cheek);
      }
    },
  },
  {
    id: 'shroom',
    name: '小菇',
    blurb: '森林來的蘑菇，帽子很大，脾氣很好。',
    body: 0xf3e2c7,
    scarf: 0x7a5a3a,
    core: 0xfff1d6,
    swatch: '#e2483d',
    antenna: false,
    extras(rig, mat) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xe2483d));
      cap.position.y = 1.28;
      cap.scale.set(1, 0.62, 1);
      rig.add(cap);
      const spots = [
        [0, 0.3, 0],
        [0.3, 0.12, 0.2],
        [-0.28, 0.14, -0.18],
        [0.12, 0.16, -0.32],
        [-0.2, 0.1, 0.32],
      ];
      for (const [x, y, z] of spots) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0xffffff));
        dot.position.set(x!, 1.28 + y!, z!);
        dot.scale.set(1, 0.4, 1);
        rig.add(dot);
      }
    },
  },
];

const KEY = 'echo-isles-character';
let current: CharacterDef = CHARACTERS[0]!;
try {
  current = CHARACTERS.find((c) => c.id === localStorage.getItem(KEY)) ?? current;
} catch {
  /* storage blocked: default character */
}

export function character(): CharacterDef {
  return current;
}

/** Selects a character for every actor built from now on, and remembers it. */
export function setCharacter(id: string): CharacterDef {
  current = CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
  try {
    localStorage.setItem(KEY, current.id);
  } catch {
    /* not remembered */
  }
  return current;
}

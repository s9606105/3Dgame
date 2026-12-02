/**
 * MODULE: render/fx
 * Purpose: Pooled glowing particles (sparkles, echo trails, bursts) on instanced meshes.
 * Use case: fx.burst(...) / fx.emit(...) from game events; fx.update(dt) once per frame.
 *
 * One InstancedMesh per colour keeps bloom working (bloom reads material emissive, which
 * instance colours do not affect) and keeps the whole system at a handful of draw calls.
 * Fixed-size pools: no allocation per particle, so no GC churn during play.
 */

import * as THREE from 'three/webgpu';

const MAX_PER_POOL = 400;
const GEO = new THREE.IcosahedronGeometry(0.06, 0);

interface Pool {
  mesh: THREE.InstancedMesh;
  pos: Float32Array;
  vel: Float32Array;
  life: Float32Array;
  maxLife: Float32Array;
  size: Float32Array;
  count: number;
}

export class Fx {
  readonly group = new THREE.Group();
  private readonly pools = new Map<number, Pool>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();

  private pool(hex: number): Pool {
    let pool = this.pools.get(hex);
    if (!pool) {
      const mat = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 2.5, roughness: 1 });
      const mesh = new THREE.InstancedMesh(GEO, mat, MAX_PER_POOL);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      pool = {
        mesh,
        pos: new Float32Array(MAX_PER_POOL * 3),
        vel: new Float32Array(MAX_PER_POOL * 3),
        life: new Float32Array(MAX_PER_POOL),
        maxLife: new Float32Array(MAX_PER_POOL),
        size: new Float32Array(MAX_PER_POOL),
        count: 0,
      };
      this.pools.set(hex, pool);
    }
    return pool;
  }

  /**
   * Spawns one particle. Silently drops it if the pool is full.
   * @param {number} hex Colour.
   * Time: O(1) / Space: O(1)
   */
  emit(hex: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size = 1): void {
    const pl = this.pool(hex);
    if (pl.count >= MAX_PER_POOL) return;
    const i = pl.count++;
    pl.pos[i * 3] = x;
    pl.pos[i * 3 + 1] = y;
    pl.pos[i * 3 + 2] = z;
    pl.vel[i * 3] = vx;
    pl.vel[i * 3 + 1] = vy;
    pl.vel[i * 3 + 2] = vz;
    pl.life[i] = life;
    pl.maxLife[i] = life;
    pl.size[i] = size;
  }

  /** A radial burst of n particles. */
  burst(hex: number, x: number, y: number, z: number, n: number, speed: number, life = 0.8, size = 1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - u * u);
      const sp = speed * (0.4 + Math.random() * 0.6);
      this.emit(hex, x, y, z, Math.cos(a) * r * sp, Math.abs(u) * sp + 0.5, Math.sin(a) * r * sp, life * (0.6 + Math.random() * 0.4), size);
    }
  }

  /**
   * Integrates and uploads all particles.
   * @param {number} dt Seconds.
   * Time: O(live particles) / Space: O(1)
   */
  update(dt: number): void {
    for (const pl of this.pools.values()) {
      let i = 0;
      while (i < pl.count) {
        pl.life[i]! -= dt;
        if (pl.life[i]! <= 0) {
          // Swap-remove keeps the live range dense.
          const last = --pl.count;
          pl.pos.copyWithin(i * 3, last * 3, last * 3 + 3);
          pl.vel.copyWithin(i * 3, last * 3, last * 3 + 3);
          pl.life[i] = pl.life[last]!;
          pl.maxLife[i] = pl.maxLife[last]!;
          pl.size[i] = pl.size[last]!;
          continue;
        }
        const drag = Math.exp(-2.2 * dt);
        pl.vel[i * 3]! *= drag;
        pl.vel[i * 3 + 1] = pl.vel[i * 3 + 1]! * drag - 0.6 * dt;
        pl.vel[i * 3 + 2]! *= drag;
        pl.pos[i * 3]! += pl.vel[i * 3]! * dt;
        pl.pos[i * 3 + 1]! += pl.vel[i * 3 + 1]! * dt;
        pl.pos[i * 3 + 2]! += pl.vel[i * 3 + 2]! * dt;
        const t = pl.life[i]! / pl.maxLife[i]!;
        const sc = pl.size[i]! * Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5);
        this.p.set(pl.pos[i * 3]!, pl.pos[i * 3 + 1]!, pl.pos[i * 3 + 2]!);
        this.s.setScalar(sc);
        this.m.compose(this.p, this.q, this.s);
        pl.mesh.setMatrixAt(i, this.m);
        i++;
      }
      pl.mesh.count = pl.count;
      pl.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  clear(): void {
    for (const pl of this.pools.values()) {
      pl.count = 0;
      pl.mesh.count = 0;
    }
  }
}

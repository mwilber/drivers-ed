import type RAPIER from '@dimforge/rapier3d-compat';
import type { DamageEvent } from './vehicle-damage.ts';
import type { Tree } from './world-layout.ts';
import type { ROAD_POSTS } from './traffic-layout.ts';

type Post = typeof ROAD_POSTS[number];
type Support = { post: Post; collider: RAPIER.Collider };
type Bend = Support & { x: number; z: number; angle: number; target: number; rate: number };
export interface Burst {
  age: number; strength: number; point: DamageEvent['point']; normal: DamageEvent['normal'];
  material: string; tree?: Tree;
}

/** Driven only by confirmed vehicle impacts. Timer and spring use simulation seconds. */
export class EnvironmentImpacts {
  private readonly supports = new Map<number, Support>();
  readonly trees = new Map<number, Tree>();
  readonly bends = new Map<Post, Bend>();
  readonly bursts: Burst[] = [];
  revision = 0;

  registerPost(post: Post, collider: RAPIER.Collider) {
    this.supports.set(collider.handle, { post, collider });
  }

  hit = (event: DamageEvent) => {
    const { obstacle, material, point, normal, severity } = event;
    const support = this.supports.get(obstacle), tree = this.trees.get(obstacle);
    if (!support && !tree && material !== 'masonry' && material !== 'hedge' && material !== 'concrete') return;
    const strength = 0.15 + 0.85 * severity;
    if (this.bursts.length === 8) this.bursts.shift();
    this.bursts.push({ age: 0, point, normal, strength, material, tree });
    // Signal gantries stay rigid. Lightweight signposts yield around their footing.
    const horizontal = Math.hypot(normal.x, normal.z);
    if (!support || support.post.height > 4 || horizontal < 0.2) return;
    const bend = this.bends.get(support.post) ?? { ...support, angle: 0, rate: 0, target: 0,
      x: normal.x / horizontal, z: normal.z / horizontal };
    const alignment = (bend.x * normal.x + bend.z * normal.z) / horizontal;
    bend.target = Math.max(-1.12, Math.min(1.12, bend.target + alignment * severity * 1.25));
    bend.rate += alignment * strength * 5;
    this.bends.set(support.post, bend);
  };

  private apply(b: Bend) {
    const { post, collider, angle, x, z } = b;
    const half = post.height / 2, s = Math.sin(angle / 2);
    collider.setRotation({ x: z * s, y: 0, z: -x * s, w: Math.cos(angle / 2) });
    collider.setTranslation({ x: post.x + x * half * Math.sin(angle), y: half * Math.cos(angle), z: post.z + z * half * Math.sin(angle) });
    this.revision++;
  }

  step(dt: number) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      if ((this.bursts[i].age += dt) >= 2.5) this.bursts.splice(i, 1);
    }
    for (const b of this.bends.values()) {
      if (b.angle === b.target && b.rate === 0) continue;
      b.rate += ((b.target - b.angle) * 190 - b.rate * 15) * dt;
      b.angle += b.rate * dt;
      if (Math.abs(b.target - b.angle) + Math.abs(b.rate) < 0.0001) {
        b.angle = b.target;
        b.rate = 0;
      }
      this.apply(b);
    }
  }

  reset() {
    for (const b of this.bends.values()) { b.angle = 0; this.apply(b); }
    this.bends.clear();
    this.bursts.length = 0;
  }
}

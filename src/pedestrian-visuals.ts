import * as THREE from 'three';
import type { Pedestrian } from './pedestrians.ts';
import { pedestrianModels } from './pedestrian-model.ts';

export function createPedestrianVisuals(scene: THREE.Scene) {
  const models = pedestrianModels();
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });

  function create() {
    const group = new THREE.Group(), hips = new THREE.Group();
    group.add(hips);
    scene.add(group);
    const parts: { key: keyof typeof models[number]; mesh: THREE.Mesh }[] = [];
    function part(parent: THREE.Object3D, key: keyof typeof models[number], x: number, y: number) {
      const mesh = new THREE.Mesh(models[0][key], cloth);
      mesh.name = key;
      mesh.position.set(x, y, 0);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      parts.push({ key, mesh });
      return mesh;
    }
    const torso = part(hips, 'torso', 0, 0);
    const head = part(torso, 'head', 0, 0.58);
    const limbs = [-1, 1].map(side => {
      const arm = part(torso, 'arm', side * 0.203, 0.445);
      const forearm = part(arm, 'forearm', 0, -0.298);
      const thigh = part(hips, 'thigh', side * 0.09, 0.022);
      const shin = part(thigh, 'shin', 0, -0.4);
      const foot = part(shin, 'foot', 0, -0.387);
      return { side, arm, forearm, thigh, shin, foot };
    });
    return { group, hips, torso, head, limbs, parts, actor: undefined as Pedestrian | undefined };
  }
  const pool: ReturnType<typeof create>[] = [];

  function pose(entry: ReturnType<typeof create>, p: Pedestrian, seconds: number) {
    const { group, hips, torso, head, limbs } = entry;
    const pos = p.body.translation(), q = p.body.rotation();
    group.position.set(pos.x, pos.y, pos.z);
    group.quaternion.set(q.x, q.y, q.z, q.w);
    const m = p.motion;
    const fallen = p.state === 'fallen';
    const fall = fallen ? 1 - Math.exp(-p.fallenFor * 8) : 0;
    const stride = m.stride * (1 - fall);
    const swing = Math.sin(m.phase) * stride;
    const idle = fallen ? 0 : (1 - stride) * Math.sin(seconds * 1.6 + p.id * 2);
    // The local directions of world up distinguish landing face up, down or on a side.
    const upX = 2 * (q.x * q.y + q.w * q.z);
    const upZ = 2 * (q.y * q.z - q.w * q.x);
    const sideDown = Math.abs(upX);
    const tuck = fall * (0.16 + 0.61 * sideDown) + m.flex;
    hips.position.y = -0.047 * swing ** 2;
    torso.rotation.set(-0.075 * stride - 0.21 * m.flex, -0.12 * swing + 0.25 * m.roll, 0.045 * swing + 0.23 * m.roll + 0.065 * upX * fall);
    head.rotation.set(0.055 * stride - 0.35 * m.pitch - 0.22 * tuck, 0.38 * idle + 0.11 * swing + 0.35 * fall * upZ, -0.43 * m.roll + 0.29 * upX * fall);
    for (const { side, arm, forearm, thigh, shin, foot } of limbs) {
      const forward = side * swing;
      const lift = Math.max(0, side * Math.cos(m.phase)) ** 2 * stride;
      const free = Math.max(0, side * upX);
      const underneath = Math.max(0, -side * upX) * fall;
      const spread = fall * (1 - sideDown);
      const bend = tuck * (0.65 + 0.34 * free + 0.13 * side);
      // Opposed arm swing, a flexed knee on the returning foot and a level stance foot.
      const knee = -0.69 * lift - 0.075 * stride;
      const hip = 0.38 * forward - knee * 0.54;
      thigh.rotation.set(hip + bend * (0.53 + free * 0.44) + 0.49 * m.pitch - 0.075 * upZ * fall, 0,
        side * (0.025 + 0.065 * underneath + spread * (0.14 + 0.055 * side)) - 0.31 * m.roll);
      shin.rotation.x = knee - bend;
      foot.rotation.x = -hip - knee - 0.31 * lift - 0.23 * fall;
      // Tuck the weight-bearing shoulder and free the opposite arm on a side landing.
      arm.position.x = side * (0.203 - 0.062 * underneath);
      arm.rotation.set(-0.42 * forward - 0.06 + 0.67 * m.pitch + fall * (0.46 * free - 0.18 * upZ + 0.83 * underneath),
        0, side * (0.098 - 0.15 * underneath + spread * (0.49 + side * 0.18) + m.flex * 0.5) + m.roll);
      forearm.rotation.x = 0.21 + 0.19 * stride + 0.98 * tuck + 0.28 * free * fall;
    }
  }

  return {
    update(people: readonly Pedestrian[], seconds: number) {
      for (const entry of pool) entry.group.visible = false;
      people.forEach((p, i) => {
        const entry = pool[i] ?? (pool[i] = create());
        if (entry.actor !== p) {
          entry.actor = p;
          const model = models[p.id % models.length];
          for (const { mesh, key } of entry.parts) mesh.geometry = model[key];
        }
        entry.group.visible = true;
        pose(entry, p, seconds);
      });
    },
  };
}

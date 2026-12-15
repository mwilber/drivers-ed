import { createPerson, posePerson } from './person-rig.ts';
import * as THREE from 'three';
import type { Pedestrian } from './pedestrians.ts';
import { pedestrianModels } from './pedestrian-model.ts';

export function createPedestrianVisuals(scene: THREE.Scene) {
  const models = pedestrianModels();
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });

  function create() {
    const person = createPerson(models, cloth);
    scene.add(person.group);
    return { ...person, actor: undefined as Pedestrian | undefined };
  }
  const pool: ReturnType<typeof create>[] = [];

  function pose(entry: ReturnType<typeof create>, p: Pedestrian, seconds: number) {
    const { group } = entry;
    const pos = p.body.translation(), q = p.body.rotation();
    group.position.set(pos.x, pos.y, pos.z);
    group.quaternion.set(q.x, q.y, q.z, q.w);
    const m = p.motion;
    const fallen = p.state === 'fallen';
    const fall = fallen ? 1 - Math.exp(-p.fallenFor * 8) : 0;
    const stride = m.stride * (1 - fall);
    const idle = fallen ? 0 : (1 - stride) * Math.sin(seconds * 1.6 + p.id * 2);
    posePerson(entry, m, fall, stride, m.phase, idle);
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

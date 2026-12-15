import * as THREE from 'three';
import { bicycleModel, crank, crankLength, grip, pedalWidth } from './bicycle-model.ts';
import type { CyclistBody } from './cyclist-physics.ts';
import type { TimeOfDay, Weather } from './driving-conditions.ts';
import { cyclistModels } from './pedestrian-model.ts';
import { createPerson, posePerson } from './person-rig.ts';

// Solve in the bicycle's vertical plane. Knees point forward, elbows back.
function reach(y: number, z: number, upper: number, lower: number, direction: number) {
  const bend = direction * Math.acos(THREE.MathUtils.clamp((y ** 2 + z ** 2 - upper ** 2 - lower ** 2) / (2 * upper * lower), -1, 1));
  const angle = Math.atan2(-z, -y) - Math.atan2(lower * Math.sin(bend), upper + lower * Math.cos(bend));
  return { angle, bend };
}

function poseRider(person: ReturnType<typeof createPerson>, entry: CyclistBody, pedals: THREE.Mesh[]) {
  const { hips, torso, head, limbs } = person;
  const fall = 1 - Math.exp(-entry.fallenFor * 9);
  posePerson(person, entry.motion, fall);
  // Blend from the last crank position into the impact and resting pose.
  const mounted = 1 - fall;
  const hipY = 0.405, hipZ = 0.20;
  hips.position.set(0, (hipY - 0.8) * mounted, (hipZ - 0.12) * mounted);
  const lean = -0.7 + 0.022 * Math.cos(2 * entry.pedalAngle);
  function blend(mesh: THREE.Mesh, x: number) {
    const r = mesh.rotation;
    r.set(x * mounted + r.x * fall, r.y * fall, r.z * fall);
  }
  blend(torso, lean);
  blend(head, -lean - 0.12);
  const arms = reach(grip.y - hipY - 0.445 * Math.cos(lean), grip.z - hipZ - 0.445 * Math.sin(lean), 0.298, 0.298, 1);
  limbs.forEach(({ side, arm, forearm, thigh, shin, foot }, i) => {
    blend(arm, arms.angle - lean);
    blend(forearm, arms.bend);
    const pedal = pedals[i].position;
    pedal.set(side * pedalWidth, crank.y + side * crankLength * Math.cos(entry.pedalAngle),
      crank.z - side * crankLength * Math.sin(entry.pedalAngle));
    thigh.position.x = side * (pedalWidth * mounted + 0.09 * fall);
    const leg = reach(pedal.y + 0.098 - hipY - thigh.position.y, pedal.z + 0.075 - hipZ, 0.4, 0.387, -1);
    blend(thigh, leg.angle);
    blend(shin, leg.bend);
    blend(foot, -leg.angle - leg.bend);
  });
}

export function createCyclistVisuals(scene: THREE.Scene) {
  const bike = bicycleModel(), models = cyclistModels();
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.28, roughness: 0.48 });
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
  const lights = [0xfff6dd, 0xeb301e].map(color => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2 }));
  const lens = new THREE.SphereGeometry(0.035, 10, 8);
  function create() {
    const bicycle = new THREE.Group(), person = createPerson(models, cloth);
    function mesh(name: string, geometry: THREE.BufferGeometry, position = new THREE.Vector3(), material = metal) {
      const m = new THREE.Mesh(geometry, material);
      m.name = name;
      m.position.copy(position);
      m.castShadow = m.receiveShadow = true;
      bicycle.add(m);
      return m;
    }
    mesh('frame', bike.frame);
    const wheels = bike.axles.map(p => mesh('wheel', bike.wheel, p));
    const arms = mesh('crank', bike.arms, crank);
    const pedals = [-1, 1].map(() => mesh('pedal', bike.pedal));
    const lamps = [mesh('headlight', lens, new THREE.Vector3(0, grip.y, grip.z - 0.025), lights[0]),
      mesh('taillight', lens, new THREE.Vector3(0, 0.29, 0.33), lights[1])];
    scene.add(bicycle, person.group);
    return { bicycle, person, wheels, arms, pedals, lamps, actor: undefined as CyclistBody['actor'] | undefined };
  }
  const pool: ReturnType<typeof create>[] = [];
  return {
    update(riders: readonly CyclistBody[], _seconds: number, timeOfDay: TimeOfDay = 'day', weather: Weather = 'dry') {
      for (const e of pool) e.bicycle.visible = e.person.group.visible = false;
      riders.forEach((entry, i) => {
        const e = pool[i] ?? (pool[i] = create());
        if (e.actor !== entry.actor) {
          e.actor = entry.actor;
          const model = models[entry.actor.id % models.length];
          for (const { mesh, key } of e.person.parts) mesh.geometry = model[key];
        }
        for (const [group, body] of [[e.bicycle, entry.bicycle], [e.person.group, entry.rider]] as const) {
          const p = body.translation(), q = body.rotation();
          group.visible = true;
          group.position.copy(p);
          group.quaternion.copy(q);
        }
        e.wheels.forEach(w => { w.rotation.x = -entry.wheelAngle; });
        e.arms.rotation.x = -entry.pedalAngle;
        poseRider(e.person, entry, e.pedals);
        for (const lamp of e.lamps) lamp.visible = timeOfDay !== 'day' || weather === 'rain';
      });
    },
  };
}

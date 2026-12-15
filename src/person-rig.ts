import * as THREE from 'three';
import type { pedestrianModels } from './pedestrian-model.ts';
import type { impactMotion } from './pedestrian-motion.ts';

// Object-space grain follows the clothing through joint rotations. Materials
// belong to the pooled rig, leaving the shared outfit geometries untouched.
function wornCloth(base: THREE.Material) {
  const material = base.clone();
  const wear = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.fabricWear = wear;
    shader.vertexShader = 'varying vec3 clothPoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nclothPoint = position;');
    shader.fragmentShader = 'varying vec3 clothPoint; uniform float fabricWear;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      if (fabricWear > 0.0) {
        vec3 p = clothPoint;
        vec3 cell = fract(floor(p * 155.0) * vec3(0.1031, 0.1137, 0.1379));
        cell += dot(cell, cell.yzx + 19.19);
        float grain = fract((cell.x + cell.y) * cell.z);
        float streak = sin(p.y * 370.0 + p.x * 81.0 + p.z * 44.0);
        float patchiness = sin(23.0*p.y + 9.0*p.x + sin(p.z*41.0)) + cos(19.0*p.z - 17.0*p.x + sin(p.y*31.0));
        float abrasion = smoothstep(1.4 - fabricWear, 3.3 - fabricWear, patchiness + grain * 0.98);
        vec3 dirt = mix(vec3(0.085,0.066,0.052), vec3(0.49,0.44,0.36), smoothstep(1.25,1.9,grain+streak));
        diffuseColor.rgb = mix(diffuseColor.rgb, dirt, abrasion * 0.82 * sqrt(fabricWear));
      }`);
  };
  return { material, wear };
}

export function createPerson(models: ReturnType<typeof pedestrianModels>, cloth: THREE.Material) {
  const group = new THREE.Group(), hips = new THREE.Group();
  group.add(hips);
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
  const jacket = wornCloth(cloth);
  const torso = part(hips, 'torso', 0, 0);
  torso.material = jacket.material;
  const head = part(torso, 'head', 0, 0.58);
  const limbs = [-1, 1].map(side => {
    const arm = part(torso, 'arm', side * 0.203, 0.445);
    const forearm = part(arm, 'forearm', 0, -0.298);
    const thigh = part(hips, 'thigh', side * 0.09, 0.022);
    const shin = part(thigh, 'shin', 0, -0.4);
    const foot = part(shin, 'foot', 0, -0.387);
    const fabric = wornCloth(cloth);
    arm.material = thigh.material = shin.material = fabric.material;
    return { side, arm, forearm, thigh, shin, foot, fabric };
  });
  return { group, hips, torso, head, limbs, parts, jacket };
}
export function posePerson(entry: ReturnType<typeof createPerson>, m: ReturnType<typeof impactMotion>,
  fall: number, stride = 0, phase = 0, idle = 0) {
  const { hips, torso, head, limbs } = entry;
  const q = entry.group.quaternion;
  const swing = Math.sin(phase) * stride;
  // The local directions of world up distinguish landing face up, down or on a side.
  const upX = 2 * (q.x * q.y + q.w * q.z);
  const upZ = 2 * (q.y * q.z - q.w * q.x);
  const sideDown = Math.abs(upX);
  entry.jacket.wear.value = Math.max(m.leftWear, m.rightWear);
  const tuck = fall * (0.16 + 0.61 * sideDown) + m.flex;
  hips.position.y = -0.047 * swing ** 2;
  torso.rotation.set(-0.075 * stride - 0.21 * m.flex, -0.12 * swing + 0.25 * m.roll, 0.045 * swing + 0.23 * m.roll + 0.065 * upX * fall);
  head.rotation.set(0.055 * stride - 0.35 * m.pitch - 0.22 * tuck, 0.38 * idle + 0.11 * swing + 0.35 * fall * upZ, -0.43 * m.roll + 0.29 * upX * fall);
  for (const { side, arm, forearm, thigh, shin, foot, fabric } of limbs) {
    const wear = side < 0 ? m.leftWear : m.rightWear;
    fabric.wear.value = wear;
    const guard = wear * fall;
    const forward = side * swing;
    const lift = Math.max(0, side * Math.cos(phase)) ** 2 * stride;
    const free = Math.max(0, side * upX);
    const underneath = Math.max(0, -side * upX) * fall;
    const spread = fall * (1 - sideDown);
    const bend = guard * 0.36 + tuck * (0.65 + 0.34 * free + 0.13 * side);
    // Opposed arm swing, a flexed knee on the returning foot and a level stance foot.
    const knee = -0.69 * lift - 0.075 * stride;
    const hip = 0.38 * forward - knee * 0.54;
    thigh.rotation.set(hip + bend * (0.53 + free * 0.44) + 0.49 * m.pitch - 0.075 * upZ * fall, 0,
      side * (0.025 + 0.065 * underneath + spread * (0.14 + 0.055 * side)) - 0.31 * m.roll);
    shin.rotation.x = knee - bend;
    foot.rotation.x = -hip - knee - 0.31 * lift - 0.23 * fall;
    // Tuck the weight-bearing shoulder and free the opposite arm on a side landing.
    arm.position.x = side * (0.203 - 0.062 * underneath);
    arm.rotation.set(0.31 * guard - 0.42 * forward - 0.06 + 0.67 * m.pitch + fall * (0.46 * free - 0.18 * upZ + 0.83 * underneath),
      0, side * (0.098 - 0.15 * underneath + spread * (0.49 + side * 0.18) + m.flex * 0.5) + m.roll);
    forearm.rotation.x = 0.68 * guard + 0.21 + 0.19 * stride + 0.98 * tuck + 0.28 * free * fall;
  }
}

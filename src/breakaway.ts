import * as THREE from 'three';
import type { PartLoss, VehicleDamage } from './vehicle-damage.ts';
import { ROAD_HEIGHT } from './world-layout.ts';

const up = new THREE.Vector3(0, 1, 0);
const life = 12;
const limit = 48;

// Each piece is a snapshot of the dented assembly at separation. The world
// transform stays independent of subsequent motion and pooled car reassignment.
function launch(source: THREE.Mesh, car: THREE.Group, hit: PartLoss, speed: number) {
  const geometry = source.geometry.toNonIndexed();
  geometry.scale(source.scale.x, source.scale.y, source.scale.z);
  geometry.computeBoundingBox();
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  geometry.translate(-center.x, -center.y, -center.z);
  const material = (source.material as THREE.MeshStandardMaterial).clone();
  material.side = THREE.DoubleSide;
  material.emissiveIntensity = 0;
  const piece = new THREE.Mesh(geometry, material);
  piece.name = 'detached ' + source.name;
  piece.castShadow = piece.receiveShadow = true;
  const origin = center.add(source.position);
  const side = Math.abs(origin.x) > 0.45 ? Math.sign(origin.x) : hit.side;
  const end = Math.sign(origin.z);
  const hood = source.name === 'hood';
  const light = source.name.includes('light');
  const grille = source.name === 'grille' || source.name === 'plate';
  const sill = source.name.includes('sill');
  const power = Math.min(hit.speed, 28);
  const rotation = car.getWorldQuaternion(new THREE.Quaternion());
  const start = car.localToWorld(origin);
  const velocity = new THREE.Vector3(
    side * (hood ? 1.7 : light ? 4.8 : sill ? 5 : grille ? -2 : 2.9),
    (hood ? 6.5 : light ? 4.7 : grille ? 4.1 : 3) + power * 0.125,
    (hood ? 2.2 : end * (light ? 4 : 2)) - THREE.MathUtils.clamp(speed, -20, 25) * 0.6,
  ).applyQuaternion(rotation);
  const axis = new THREE.Vector3(hood ? -1 : 0.6, side * 0.27, side * (sill ? 0.2 : 0.57)).normalize();
  const spin = (hood ? 4 : light ? 12 : grille ? 10 : 7) + power * 0.15;
  const ground = ROAD_HEIGHT + 0.004;
  const vertical = new THREE.Vector3(), local = new THREE.Vector3();
  const vertices = geometry.attributes.position!;
  const drop = Math.max(0, start.y - ground);
  const impact = Math.sqrt(velocity.y ** 2 + 19.62 * drop);
  const flight = (velocity.y + impact) / 9.81;
  const bounce = impact * 0.31;
  const bounceTime = 2 * bounce / 9.81;
  const flat = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(velocity.x, velocity.z) + side * 0.72);
  if (!hood && !sill) flat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
  const localRotation = new THREE.Quaternion();
  let settled = false;
  function pose(t: number) {
    if (settled) return;
    const after = Math.max(0, t - flight);
    const travel = Math.min(t, flight) + 0.26 * (1 - Math.exp(-Math.min(after, 2) * 2.7));
    piece.position.copy(start).addScaledVector(velocity, travel);
    piece.position.y = t < flight ? start.y + velocity.y * t - 4.905 * t * t
      : ground + Math.max(0, after * (bounce - 4.905 * after));
    piece.quaternion.setFromAxisAngle(axis, spin * (Math.min(t, flight) + after * 0.35)).premultiply(rotation);
    piece.quaternion.slerp(flat, THREE.MathUtils.smoothstep(after, 0, bounceTime));
    // A rotating corner may touch down before the center of mass.
    if (piece.position.y < ground + 1.3) {
      vertical.copy(up).applyQuaternion(localRotation.copy(piece.quaternion).invert());
      let bottom = 0;
      for (let i = 0; i < vertices.count; i++) bottom = Math.min(bottom, local.fromBufferAttribute(vertices, i).dot(vertical));
      piece.position.y = Math.max(piece.position.y, ground - bottom);
    }
    settled = after > 2;
  }
  return { piece, pose, hit };
}

export function createBreakaway(scene: THREE.Scene) {
  const flying = new Map<THREE.Mesh, { owner: VehicleDamage; flight: ReturnType<typeof launch> }>();
  const launched = new WeakSet<PartLoss>();
  function remove(piece: THREE.Mesh) {
    scene.remove(piece);
    piece.geometry.dispose();
    (piece.material as THREE.Material).dispose();
    flying.delete(piece);
  }
  return {
    update(owner: VehicleDamage, car: THREE.Group, speed: number, parts: THREE.Mesh[]) {
      for (const source of parts) {
        const lamp = source.name === 'headlight' || source.name === 'tail light' || source.name === 'indicator';
        const key = lamp ? (source.position.z < 0 ? 'front' : 'rear') + ' lamp ' + Math.sign(source.position.x) : source.name;
        const hit = owner.lostParts.get(key);
        if (source.name !== 'indicator') source.visible = !hit;
        if (!hit) continue;
        source.visible = false;
        if (source.name === 'indicator' || launched.has(hit) || owner.seconds - hit.time >= life) continue;
        launched.add(hit);
        if (flying.size >= limit) remove(flying.keys().next().value!);
        const flight = launch(source, car, hit, speed);
        scene.add(flight.piece);
        flying.set(flight.piece, { owner, flight });
      }
    },
    step(active: readonly VehicleDamage[]) {
      for (const [piece, { owner, flight }] of flying) {
        const age = owner.seconds - flight.hit.time;
        if (!active.includes(owner) || !owner.lostParts.size || age >= life) remove(piece);
        else flight.pose(age);
      }
    },
  };
}

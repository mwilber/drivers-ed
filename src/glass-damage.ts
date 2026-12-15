import * as THREE from 'three';
import type { VehicleDamage } from './vehicle-damage.ts';

// Radial fractures and short connecting arcs on the inside of the windshield.
export function windshieldFractures() {
  const vertices: number[] = [];
  let seed = 46;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const previous: THREE.Vector3[] = [];
  for (let i = 0; i < 15; i++) {
    let p = new THREE.Vector3();
    const angle = (i + random() * 0.65) * 2 * Math.PI / 15;
    const length = 4 + Math.floor(random() * 7);
    for (let j = 0; j < length; j++) {
      const a = angle + random() - 0.5;
      const next = p.clone().add(new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(0.013 + j * 0.003));
      vertices.push(...p.toArray(), ...next.toArray());
      if (i && j < 4 && random() < 0.56) vertices.push(...next.toArray(), ...previous[j].toArray());
      previous[j] = p = next;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xe2f1f5, transparent: true, opacity: 0.72, depthWrite: false }));
  lines.name = 'windshield fractures';
  lines.visible = false;
  lines.raycast = () => {}; // Transparent markings never obstruct cockpit sightline queries.
  lines.rotation.x = Math.atan2(0.42, 0.55);
  function update(damage: VehicleDamage) {
    let strength = 0;
    for (const hit of damage.strikes) {
      if ((hit.panel !== 'front' && hit.panel !== 'roof') || hit.depth <= Math.max(strength, 0.32)) continue;
      strength = hit.depth;
      lines.position.set(THREE.MathUtils.clamp(hit.point.x, -0.49, 0.49), 1.295, -0.848);
      lines.scale.setScalar(0.28 + 0.85 * strength);
    }
    lines.visible = strength > 0;
  }
  return { lines, update };
}

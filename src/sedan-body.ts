import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from './vehicle-config.ts';

type Point = [number, number, number];

// Join successive cross sections, sharing normals along the bodywork.
function loft(rows: Point[][], reverse = false, cap = false) {
  const width = rows[0].length;
  const indices: number[] = [];
  for (let row = 1; row < rows.length; row++) {
    for (let col = 1; col < width; col++) {
      const i = row * width + col;
      indices.push(i - width - 1, i - 1, i, i - width - 1, i, i - width);
    }
  }
  if (cap) {
    // Duplicate the perimeter for a crisp edge between the hood and fascia.
    const start = rows.length * width;
    rows.push(rows.at(-1)!.slice());
    for (let i = 1; i < width - 1; i++) indices.push(start, start + i + 1, start + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  geometry.setIndex(reverse ? indices.reverse() : indices);
  geometry.computeVertexNormals();
  return geometry;
}

function section(z: number, side: number): Point[] {
  const end = Math.max(0, (Math.abs(z) - 1.92) / 0.33);
  const w = 0.9 - 0.15 * end ** 2;
  const top = z < 0 ? 0.96 - 0.09 * Math.max(0, -z - 1.05) - 0.06 * end ** 3 : 0.96 - 0.04 * end ** 3;
  const dz = Math.abs(z) - CAR.wheelbase / 2;
  const arch = Math.abs(dz) <= 0.36 ? CAR.tireRadius + Math.sqrt(Math.max(0, 0.36 ** 2 - dz ** 2)) : 0.22;
  const lip = Math.max(0.27, arch);
  const profile = [
    [0, top], [w - 0.30, top - 0.012], [w - 0.21, top - 0.005],
    [w - 0.085, top - 0.035], [w - 0.016, top - 0.093],
    [w, top - 0.13], [w - 0.005, top - 0.155],
    [w - 0.018, lip + 0.055], [w - 0.035, lip], [0.64, lip - 0.02], [0, 0.19],
  ];
  return profile.map(([x, y]) => [side * x, y, z]);
}

export function doors(side: number, openCabin = false) {
  // Traffic has opaque glass. In the player's car the shoulder must end at
  // the window sill, leaving an open footwell and space for the dashboard.
  return loft([-0.95, -0.29, 0.29, 0.95].map(z => section(z, side).slice(openCabin ? 3 : 0)), side < 0);
}

export function fenders(end: number) {
  const axle = CAR.wheelbase / 2;
  const stations = [0.95, ...Array.from({ length: 11 }, (_, i) => axle - 0.36 * Math.cos(i * Math.PI / 10)),
    1.75, 1.92, 2.07, 2.17, 2.225, 2.25];
  const rows = stations.map(distance => {
    const z = distance * end;
    return [...section(z, -1).reverse().slice(0, -1), ...section(z, 1)];
  });
  return loft(rows, end < 0, true);
}

export function roof(height: number) {
  const rows = [-0.52, -0.47, -0.32, 0.2, 0.7, 0.89, 0.96].map(z => {
    const y = height - 0.085 * ((z - 0.22) / 0.74) ** 2;
    return [-0.69, -0.67, -0.59, 0, 0.59, 0.67, 0.69].map((x): Point =>
      [x, y - 0.026 * (x / 0.69) ** 2 - (Math.abs(x) === 0.69 ? 0.052 : 0), z]);
  });
  return loft(rows);
}

// Shared inset engine bay, drawn only after a hood comes off.
const engineParts = [
  new THREE.BoxGeometry(1.42, 0.23, 1.24).translate(0, 0.01, 0.22),
  new THREE.BoxGeometry(0.66, 0.14, 0.54).translate(-0.05, 0.19, 0.19),
  new THREE.BoxGeometry(0.32, 0.12, 0.41).translate(0.47, 0.17, 0.17),
  new THREE.BoxGeometry(1.36, 0.25, 0.08).translate(0, 0.18, 0.65),
  new THREE.BoxGeometry(1.18, 0.1, 0.08).translate(0, 0.16, -0.3),
  ...[-2, -1, 0, 1, 2].map(i => new THREE.BoxGeometry(0.035, 0.022, 0.39).translate(i * 0.1 - 0.05, 0.27, 0.19)),
  new THREE.CylinderGeometry(0.055, 0.055, 0.061, 10).translate(-0.51, 0.19, 0.15),
  ...[-1, 1].map(side => new THREE.BoxGeometry(0.095, 0.32, 1.06).translate(side * 0.67, 0.192, 0.2)),
];
engineParts.forEach((g, i) => {
  const tint = new THREE.Color(i === 10 ? 0xdbaf40 : i >= 4 && i < 10 ? 0x81878a : i === 1 ? 0x363a3c : 0x181a1e);
  const colors = new THREE.BufferAttribute(new Float32Array(g.attributes.position!.count * 3), 3);
  for (let j = 0; j < colors.count; j++) colors.setXYZ(j, tint.r, tint.g, tint.b);
  g.setAttribute('color', colors);
});
const engineGeometry = mergeGeometries(engineParts)!;
const engineMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.23 });
export function engineBay() {
  const engine = new THREE.Mesh(engineGeometry, engineMaterial);
  engine.name = 'engine bay';
  engine.visible = false;
  return engine;
}

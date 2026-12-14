import * as THREE from 'three';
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

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const outfits = [
  { skin: 0x995d40, hair: 0x261c1c, coat: 0xe39735, pants: 0x263950, accent: 0xece2cf },
  { skin: 0xe0aa85, hair: 0x593423, coat: 0x287b81, pants: 0x373437, accent: 0xe6b85c },
  { skin: 0xbb7958, hair: 0x342624, coat: 0x99414b, pants: 0x486483, accent: 0xd7e3e2 },
];

type Ring = [height: number, width: number, depth: number, offset?: number];

// Elliptical cross sections, measured from each joint. Forward is local -Z.
function contour(color: number, rings: Ring[], segments = 10) {
  const vertices: number[] = [], indices: number[] = [];
  rings.forEach(([y, width, depth, offset = 0], row) => {
    for (let j = 0; j < segments; j++) {
      const a = j * Math.PI * 2 / segments;
      vertices.push(width * Math.sin(a), y, offset + depth * Math.cos(a));
      if (!row) continue;
      const i = (row - 1) * segments + j, next = (row - 1) * segments + (j + 1) % segments;
      indices.push(i, next, i + segments, next, next + segments, i + segments);
    }
  });
  for (let i = 1; i < segments - 1; i++) {
    const last = (rings.length - 1) * segments;
    indices.push(0, i + 1, i, last, last + i, last + i + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const rgb = new THREE.Color(color);
  const colors = new THREE.BufferAttribute(new Float32Array(vertices.length), 3);
  for (let i = 0; i < colors.count; i++) colors.setXYZ(i, rgb.r, rgb.g, rgb.b);
  geometry.setAttribute('color', colors);
  return geometry;
}

function oval(color: number, x: number, y: number, z: number, w: number, h: number, d: number, segments = 8) {
  return contour(color, [[-h, w * 0.28, d * 0.28], [-h * 0.6, w * 0.83, d * 0.83], [0, w, d],
    [h * 0.65, w * 0.79, d * 0.79], [h, w * 0.23, d * 0.23]], segments).translate(x, y, z);
}

// One draw per moving segment, with the same buffers for both sides and pool reuse.
function join(...parts: THREE.BufferGeometry[]) {
  const geometry = mergeGeometries(parts)!;
  parts.forEach(part => part.dispose());
  return geometry;
}

function pedestrianModel(index: number, cycling = false) {
  const { skin, hair, coat: jacketColor, pants, accent } = outfits[index % outfits.length];
  const coat = cycling ? [0xf0712d, 0xc2db39, 0x2788ba][index] : jacketColor;
  const dark = 0x23272c, sole = 0xd3cec3;
  const face = [
    contour(skin, [[0.018, 0.039, 0.052, -0.031], [0.061, 0.076, 0.087, -0.014],
      [0.131, 0.092, 0.105], [0.201, 0.087, 0.095], [0.237, 0.053, 0.061]], 12),
    oval(skin, 0, 0.102, -0.105, 0.016, 0.023, 0.019),
    oval(0x804239, 0, 0.064, -0.102, 0.022, 0.004, 0.003),
    oval(hair, 0, 0.195, 0.012, 0.103, 0.071, 0.112, 12),
    oval(hair, 0, 0.14, 0.061, 0.095, 0.088, 0.065),
  ];
  const jacket = [
    contour(coat, [[-0.016, 0.179, 0.124], [0.075, 0.18, 0.127], [0.2, 0.155, 0.109],
      [0.36, 0.191, 0.131], [0.46, 0.205, 0.113], [0.505, 0.169, 0.097], [0.535, 0.08, 0.078]], 12),
    contour(skin, [[0.49, 0.064, 0.061], [0.635, 0.061, 0.062]]),
    oval(accent, 0, 0.532, 0, 0.099, 0.043, 0.099),
    oval(pants, 0, 0.002, 0.008, 0.164, 0.106, 0.11),
    contour(dark, [[0.015, 0.006, 0.004, -0.128], [0.075, 0.006, 0.004, -0.13],
      [0.2, 0.006, 0.004, -0.112], [0.36, 0.006, 0.004, -0.134], [0.49, 0.006, 0.004, -0.106]], 4),
  ];
  for (const side of [-1, 1]) {
    face.push(oval(skin, side * 0.091, 0.108, 0, 0.014, 0.028, 0.018, 6),
      oval(dark, side * 0.037, 0.129, -0.097, 0.009, 0.006, 0.005, 6),
      oval(hair, side * 0.037, 0.147, -0.096, 0.021, 0.004, 0.005, 6));
    if (index === 0) jacket.push(oval(dark, side * 0.126, 0.4, -0.087, 0.022, 0.113, 0.027));
  }
  if (index === 0) jacket.push(oval(0x384759, 0, 0.289, 0.127, 0.153, 0.215, 0.084));
  if (cycling) {
    face.push(oval(dark, 0, 0.2, 0.012, 0.119, 0.057, 0.146, 12),
      oval(index === 1 ? 0x28405a : 0xf7f4e7, 0, 0.232, 0.015, 0.121, 0.082, 0.154, 16),
      oval(dark, 0, 0.192, -0.103, 0.098, 0.009, 0.072));
    for (const side of [-1, 1]) {
      face.push(oval(dark, side * 0.046, 0.299, 0.013, 0.014, 0.013, 0.082),
        oval(dark, side * 0.105, 0.252, 0.02, 0.015, 0.012, 0.079),
        oval(dark, 0, 0, 0, 0.009, 0.098, 0.009).rotateX(0.22).rotateZ(-side * 0.29)
          .translate(side * 0.083, 0.11, -0.04));
    }
    jacket.push(contour(0xe7ece5, [[0.305, 0.183, 0.128], [0.347, 0.193, 0.135]], 12));
  } else if (index === 1) face.push(oval(hair, 0, 0.202, 0.127, 0.063, 0.063, 0.062));
  else if (index === 2) face.push(oval(dark, 0, 0.215, 0, 0.109, 0.063, 0.12, 12),
    oval(dark, 0, 0.19, -0.098, 0.096, 0.012, 0.088));
  return {
    torso: join(...jacket), head: join(...face),
    arm: contour(coat, [[-0.319, 0.057, 0.059], [-0.26, 0.061, 0.067], [-0.06, 0.077, 0.082], [0.025, 0.064, 0.069], [0.055, 0.026, 0.03]]),
    forearm: join(contour(coat, [[-0.237, 0.043, 0.045], [-0.15, 0.054, 0.057], [-0.048, 0.064, 0.066], [0.03, 0.052, 0.056]]),
      contour(accent, [[-0.241, 0.044, 0.046], [-0.224, 0.048, 0.05]]), oval(skin, 0, -0.298, 0, 0.033, 0.078, 0.046),
      oval(skin, 0, -0.285, -0.039, 0.023, 0.04, 0.019, 6)),
    thigh: contour(pants, [[-0.44, 0.038, 0.042], [-0.4, 0.071, 0.078], [-0.34, 0.075, 0.081], [-0.113, 0.089, 0.1], [-0.043, 0.072, 0.082], [0.035, 0.053, 0.063]]),
    shin: contour(pants, [[-0.389, 0.059, 0.062], [-0.325, 0.064, 0.069], [-0.147, 0.074, 0.082, 0.015], [-0.025, 0.068, 0.073], [0.032, 0.055, 0.064]]),
    foot: join(oval(dark, 0, -0.032, -0.045, 0.067, 0.051, 0.132),
      contour(sole, [[-0.085, 0.066, 0.13, -0.045], [-0.063, 0.069, 0.137, -0.045]])),
  };
}

export const pedestrianModels = () => outfits.map((_, i) => pedestrianModel(i));
export const cyclistModels = () => outfits.map((_, i) => pedestrianModel(i, true));

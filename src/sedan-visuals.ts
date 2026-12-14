import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from './vehicle-config.ts';

/** Decorative sedan parts only: metres above the road, forward along -Z. */
export const SEDAN_DETAIL = { enter: 45, leave: 60 } as const;
export const TRAFFIC_VISUAL_BUDGET = { cars: 16, drawCalls: 640, triangles: 60_000, geometryBytes: 2 * 1024 * 1024 } as const;

function box(width: number, height: number, depth: number, x: number, y: number, z: number) {
  return new THREE.BoxGeometry(width, height, depth).translate(x, y, z);
}
function beam(start: THREE.Vector3, end: THREE.Vector3, width: number) {
  const geometry = new THREE.BoxGeometry(width, start.distanceTo(end), width);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(start).normalize()));
  return geometry.translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
}
// Shear the posts between horizontal cuts so their ends sit flush with the
// shoulder and roof even on the steeply raked front and rear windows.
function windowPost(base: THREE.Vector3, top: THREE.Vector3, width: number) {
  const geometry = new THREE.BoxGeometry(0.068, 1, width);
  const points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const upper = points.getY(i) > 0;
    const center = upper ? top : base;
    points.setXYZ(i, center.x + points.getX(i), center.y + (upper ? 0.022 : 0),
      center.z + points.getZ(i) * (upper ? 0.68 : 1));
  }
  geometry.computeVertexNormals();
  return geometry;
}
function merge(parts: THREE.BufferGeometry[]) {
  const result = mergeGeometries(parts)!;
  parts.forEach(part => part.dispose());
  result.computeBoundingSphere();
  return result;
}

// Sweep the outer end of each lens around the rounded corner of the fender.
function lensStrip(width: number, height: number, depth: number) {
  const geometry = new THREE.BoxGeometry(width, height, depth, 4, 1, 1);
  const points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const column = Math.round((points.getX(i) / width + 0.5) * 4);
    const t = [0, 0.4, 0.77, 0.91, 1][column];
    const setback = [0, 0, 0, 0.037, 0.094][column];
    const y = points.getY(i);
    points.setXYZ(i, (t - 0.5) * width - (y < 0 ? 0.02 * (1 - t) : 0), y + t * 0.058, points.getZ(i) - setback);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// A soft contact patch keeps traffic grounded even when shadow maps are off.
function contactShadow() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (i % size + 0.5) / size * 2 - 1;
    const z = (Math.floor(i / size) + 0.5) / size * 2 - 1;
    pixels[i * 4 + 3] = 185 * Math.max(0, 1 - x ** 4 - z ** 6) ** 2;
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.Mesh(new THREE.PlaneGeometry(2.64, 5.36).rotateX(-Math.PI / 2).translate(0, 0.009, 0),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
}

/** One set per scene; every pooled sedan and the player reuse these buffers/materials. */
export function createSedanResources() {
  const shadow = contactShadow();
  const lens = lensStrip(0.374, 0.091, 0.021);
  const signal = box(0.115, 0.029, 0.018, 0, 0, 0);
  const dark = new THREE.MeshStandardMaterial({ color: 0x14191e, roughness: 0.58 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xd2d9de, roughness: 0.28, metalness: 0.35 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x191b1d, roughness: 0.95 });
  const glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.17, side: THREE.DoubleSide });
  // Separate assemblies keep their trim when torn away.
  const finish = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.47 });
  function assembly(base: THREE.BufferGeometry, accents: THREE.BufferGeometry[] = []) {
    const parts = [base, ...accents];
    for (const part of parts) {
      const color = part === base ? dark.color : metal.color;
      const colors = new THREE.Float32BufferAttribute(new Float32Array(part.attributes.position!.count * 3), 3);
      for (let i = 0; i < colors.count; i++) colors.setXYZ(i, color.r, color.g, color.b);
      part.setAttribute('color', colors);
    }
    return merge(parts);
  }
  const detachable = {
    'front bumper': assembly(box(1.3, 0.12, 0.07, 0, 0.337, -2.216),
      [-1, 1].map(side => box(0.19, 0.017, 0.006, side * 0.527, 0.365, -2.2495))),
    'rear bumper': assembly(box(1.34, 0.105, 0.07, 0, 0.305, 2.216),
      [-1, 1].map(side => box(0.13, 0.026, 0.006, side * 0.532, 0.303, 2.2495))),
    grille: assembly(box(0.88, 0.23, 0.03, 0, 0.59, -2.236), [
      box(0.102, 0.065, 0.006, 0, 0.608, -2.2495),
      ...[0.51, 0.56, 0.61, 0.66, 0.7].map(y => box(0.86, 0.009, 0.004, 0, y, -2.250)),
    ]),
    plate: assembly(box(0.56, 0.17, 0.012, 0, 0.56, 2.245), [box(0.44, 0.126, 0.006, 0, 0.56, 2.249)]),
    'left sill': assembly(box(0.07, 0.065, 1.96, -0.848, 0.256, 0)),
    'right sill': assembly(box(0.07, 0.065, 1.96, 0.848, 0.256, 0)),
  };
  const trim = [box(1.32, 0.25, 3.94, 0, 0.31, 0)];
  const seams: THREE.BufferGeometry[] = [];
  const bright = [box(1.32, 0.02, 0.006, 0, 0.72, 2.249)];
  for (const side of [-1, 1]) {
    bright.push(box(0.012, 0.015, 2.69, side * 0.833, 0.922, 0.18));
    for (const z of [-0.91, 0.19, 0.93]) {
      const joint = box(0.006, 0.51, 0.008, 0, 0, 0);
      seams.push(joint.rotateZ(-side * 0.027).translate(side * 0.89, 0.555, z));
    }
    for (const z of [0, 0.76]) bright.push(box(0.024, 0.032, 0.155, side * 0.895, 0.75, z));
    for (const end of [-1, 1]) {
      const surround = lensStrip(0.39, 0.14, 0.038).scale(side, 1, end);
      // Reflections in two axes preserve winding, a single reflection reverses it.
      if (side !== end) surround.index!.array.reverse();
      trim.push(surround.translate(side * 0.65, 0.632, end * 2.233));
    }
  }
  const trimGeometry = merge(trim), seamGeometry = merge(seams), brightGeometry = merge(bright);

  // Raked glass meets the crowned roof along the upper window frame.
  const vertices: number[] = [], colors: number[] = [];
  const frameParts: THREE.BufferGeometry[] = [], pillarParts: THREE.BufferGeometry[] = [];
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const sill = [v(-0.82, 0.91, -1.18), v(0.82, 0.91, -1.18), v(0.82, 0.91, 1.54), v(-0.82, 0.91, 1.54)];
  const rail = [v(-0.68, 1.39, -0.52), v(0.68, 1.39, -0.52), v(0.68, 1.39, 0.96), v(-0.68, 1.39, 0.96)];
  const skyTint = new THREE.Color(0x678495), lowerTint = new THREE.Color(0x0b1923);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    // Bow the front and rear glass outward, with the center tucked under the roof.
    const bow = i === 0 ? -0.095 : i === 2 ? 0.095 : 0;
    const panes = bow ? 5 : 1;
    let bottom = sill[i], top = rail[i];
    for (let k = 1; k <= panes; k++) {
      const t = k / panes;
      const crown = 4 * t * (1 - t);
      const nextBottom = sill[i].clone().lerp(sill[j], t);
      nextBottom.z += bow * crown;
      const nextTop = rail[i].clone().lerp(rail[j], t);
      nextTop.y += 0.025 * crown;
      for (const point of [bottom, top, nextTop, bottom, nextTop, nextBottom]) {
        vertices.push(...point.toArray());
        colors.push(...(point.y > 1 ? skyTint : lowerTint).toArray());
      }
      bottom = nextBottom;
      top = nextTop;
    }
    frameParts.push(windowPost(sill[i], rail[i], i >= 2 ? 0.185 : 0.105));
    frameParts.push(beam(rail[i], rail[j], bow ? 0.053 : 0.069));
    pillarParts.push(beam(sill[i], sill[j], 0.028));
  }
  for (const side of [-1, 1]) {
    pillarParts.push(beam(v(side * 0.826, 0.92, 0.19), v(side * 0.685, 1.4, 0.19), 0.077));
    pillarParts.push(box(0.12, 0.078, 0.155, side * 0.844, 1.002, -0.89));
    pillarParts.push(box(0.08, 0.065, 0.095, side * 0.804, 0.957, -0.87));
  }
  const windowGeometry = new THREE.BufferGeometry();
  windowGeometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  windowGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  windowGeometry.computeVertexNormals();
  const frameGeometry = merge(frameParts), pillarGeometry = merge(pillarParts);
  const tireGeometry = new THREE.CylinderGeometry(CAR.tireRadius, CAR.tireRadius, 0.208, 24).rotateZ(Math.PI / 2);
  // Only the outboard face needs the alloy wheel. Mirror it on the left side.
  const hubParts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.054, 0.054, 0.018, 8, 1, true).rotateZ(Math.PI / 2).translate(0.112, 0, 0),
    new THREE.RingGeometry(0.187, 0.209, 24).rotateY(Math.PI / 2).translate(0.111, 0, 0),
  ];
  hubParts.push(new THREE.CircleGeometry(0.054, 8).rotateY(Math.PI / 2).translate(0.121, 0, 0));
  for (let i = 0; i < 5; i++) {
    for (const angle of [-0.18, 0.18]) {
      const spoke = box(0.012, 0.171, 0.024, 0, 0.083, 0);
      spoke.rotateX(angle).translate(0.111, 0.031, 0).rotateX(i * Math.PI * 2 / 5);
      hubParts.push(spoke);
    }
  }
  const hubGeometry = merge(hubParts);
  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, name: string) {
    const result = new THREE.Mesh(geometry, material);
    result.name = name; result.castShadow = result.receiveShadow = true;
    return result;
  }
  return {
    shadow: () => shadow.clone(),
    lamp(x: number, end: number, material: THREE.Material, indicator = false) {
      const light = mesh(indicator ? signal : lens, material, indicator ? 'indicator' : end < 0 ? 'headlight' : 'tail light');
      light.scale.set(Math.sign(x), 1, end);
      light.position.set(Math.sign(x) * (indicator ? 0.661 : 0.65), indicator ? 0.621 : 0.64, end * (indicator ? 2.27 : 2.255));
      return light;
    },
    exterior() {
      const group = new THREE.Group(), detail = new THREE.Group();
      group.name = 'sedan exterior'; detail.name = 'sedan close detail';
      group.add(mesh(trimGeometry, dark, 'bumpers and sills'));
      detail.add(mesh(seamGeometry, dark, 'door seams and grille'), mesh(brightGeometry, metal, 'handles and grille trim'));
      group.add(detail);
      const parts = Object.entries(detachable).map(([name, geometry]) => mesh(geometry, finish, name));
      group.add(...parts);
      return { group, detail, parts };
    },
    cabin(paint: number) {
      const group = new THREE.Group(); group.name = 'traffic cabin';
      group.add(mesh(windowGeometry, glass, 'sloped windows'));
      group.add(mesh(frameGeometry, new THREE.MeshStandardMaterial({ color: paint, roughness: 0.32, metalness: 0.16 }), 'window frames'));
      const pillars = mesh(pillarGeometry, dark, 'window dividers'); group.add(pillars);
      return { group, pillars };
    },
    wheel(x = 1) {
      const group = new THREE.Group(); group.name = 'sedan wheel'; group.scale.x = Math.sign(x);
      group.add(mesh(tireGeometry, tire, 'tire'), mesh(hubGeometry, metal, 'wheel rim and spokes'));
      return group;
    },
  };
}

/** Counts authored draws per view and retained buffers, including hidden pool entries. Excludes materials and GPU driver overhead. */
export function visualStats(roots: readonly THREE.Object3D[]) {
  const geometries = new Set<THREE.BufferGeometry>();
  let drawCalls = 0, triangles = 0, geometryBytes = 0;
  function visit(node: THREE.Object3D, visible: boolean) {
    visible &&= node.visible;
    if (node instanceof THREE.Mesh) {
      geometries.add(node.geometry);
      if (node instanceof THREE.InstancedMesh) geometryBytes += node.instanceMatrix.array.byteLength;
      if (visible) { drawCalls++; triangles += (node.geometry.index?.count ?? node.geometry.getAttribute('position').count) / 3 * (node instanceof THREE.InstancedMesh ? node.count : 1); }
    }
    node.children.forEach(child => visit(child, visible));
  }
  roots.forEach(root => visit(root, true));
  for (const geometry of geometries) {
    for (const attribute of Object.values(geometry.attributes)) geometryBytes += attribute.array.byteLength;
    geometryBytes += geometry.index?.array.byteLength ?? 0;
  }
  return { drawCalls, triangles, geometryBytes };
}

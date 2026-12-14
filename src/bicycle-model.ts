import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CYCLIST } from './cyclist-config.ts';

const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rubber = 0x192027, silver = 0xa4adb1, alloy = 0x465159, paint = 0x158494;
export const crank = point(0, -0.265, 0.055), grip = point(0.203, 0.46, -0.50);
export const crankLength = 0.16, pedalWidth = 0.115;

// Bake static parts together, keeping the wheels, cranks and pedal platforms independent.
export function bicycleModel() {
  const parts: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, color: number, center: THREE.Vector3) {
    g.translate(center.x, center.y, center.z);
    const colors = new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3);
    const c = new THREE.Color(color);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', colors);
    parts.push(g);
  }
  function finish() {
    const geometry = mergeGeometries(parts)!;
    parts.splice(0).forEach(g => g.dispose());
    return geometry;
  }
  function tube(a: THREE.Vector3, b: THREE.Vector3, radius: number, color: number) {
    const g = new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), radius < 0.005 ? 4 : 10);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(point(0, 1, 0), b.clone().sub(a).normalize()));
    add(g, color, a.clone().lerp(b, 0.5));
  }
  function ring(center: THREE.Vector3, r: number, thickness: number, color: number) {
    add(new THREE.TorusGeometry(r, thickness, 8, 40).rotateY(Math.PI / 2), color, center);
  }
  const origin = point(0, 0, 0), radius = CYCLIST.wheelRadius;
  ring(origin, radius - 0.023, 0.023, rubber);
  ring(origin, radius - 0.05, 0.01, silver);
  tube(point(-0.062, 0, 0), point(0.062, 0, 0), 0.024, alloy);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    tube(point(i % 2 ? 0.04 : -0.04, 0, 0), point(0, Math.cos(a), Math.sin(a)).multiplyScalar(radius - 0.05), 0.0018, silver);
  }
  add(new THREE.BoxGeometry(0.012, 0.026, 0.074), 0xf39d30, point(0, 0.23, 0));
  const wheel = finish();
  const axles = [-1, 1].map(side => point(0, radius - 0.6, side * CYCLIST.wheelbase / 2));
  const seat = point(0, 0.16, 0.17), neck = point(0, 0.28, -0.395), fork = point(0, 0.105, -0.45);
  tube(crank, seat, 0.023, paint);
  tube(seat, neck, 0.024, paint);
  tube(crank, fork, 0.031, paint);
  tube(fork, neck, 0.031, paint);
  tube(seat, point(0, 0.30, 0.21), 0.017, silver);
  add(new THREE.SphereGeometry(1, 14, 8).scale(0.092, 0.035, 0.152), rubber, point(0, 0.29, 0.18));
  tube(neck, point(0, 0.44, -0.35), 0.019, alloy);
  tube(point(0, 0.44, -0.35), point(0, grip.y, grip.z), 0.019, alloy);
  for (const side of [-1, 1]) {
    const x = side * 0.055;
    const [front, rear] = axles.map(a => point(x, a.y, a.z));
    tube(front, point(x, fork.y, fork.z), 0.016, alloy);
    tube(point(x, fork.y, fork.z), fork, 0.018, alloy);
    tube(rear, seat, 0.012, paint);
    tube(rear, crank, 0.014, paint);
    tube(point(0, grip.y, grip.z), point(side * 0.32, grip.y, grip.z), 0.013, silver);
    tube(point(side * 0.16, grip.y, grip.z), point(side * 0.324, grip.y, grip.z), 0.023, rubber);
    tube(point(side * 0.15, grip.y, grip.z), point(side * 0.27, 0.425, -0.57), 0.008, alloy);
    tube(point(0.065, crank.y + side * 0.09, crank.z), point(0.065, rear.y + side * 0.04, rear.z), 0.005, alloy);
  }
  ring(point(0.065, axles[1].y, axles[1].z), 0.034, 0.009, silver);
  const frame = finish();
  ring(point(0.065, 0, 0), 0.083, 0.009, silver);
  for (const side of [-1, 1]) {
    const x = side * 0.078;
    tube(point(x, 0, 0), point(x, side * crankLength, 0), 0.014, alloy);
    tube(point(x, side * crankLength, 0), point(side * pedalWidth, side * crankLength, 0), 0.01, silver);
  }
  tube(point(-0.08, 0, 0), point(0.08, 0, 0), 0.022, alloy);
  const arms = finish();
  add(new THREE.BoxGeometry(0.09, 0.026, 0.08), rubber, origin);
  add(new THREE.BoxGeometry(0.068, 0.014, 0.084), 0xe58c20, origin);
  return { frame, axles, wheel, arms, pedal: finish() };
}

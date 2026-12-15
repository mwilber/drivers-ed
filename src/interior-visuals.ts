import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from './vehicle-config.ts';
import type { CarState } from './simulation.ts';
import { createInstruments } from './instruments.ts';

const leather = 0x242b32, soft = 0x373e44, black = 0x10151a, alloy = 0xadb8bd, graphite = 0x606d74;
const driver = -0.38;

/** Bake the static trim into one draw per finish, retaining separate steering and display meshes. */
function trim(parent: THREE.Group) {
  const batches = new Map<number, THREE.BufferGeometry[]>();
  function add(color: number, geometry: THREE.BufferGeometry) {
    if (!batches.has(color)) batches.set(color, []);
    batches.get(color)!.push(geometry.index ? geometry.toNonIndexed() : geometry);
    if (geometry.index) geometry.dispose();
  }
  function pad(color: number, w: number, h: number, d: number, radius: number, x: number, y: number, z: number, pitch = 0, roll = 0) {
    const part = radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new THREE.BoxGeometry(w, h, d);
    add(color, part.rotateX(pitch).rotateZ(roll).translate(x, y, z));
  }
  function finish() {
    for (const [color, parts] of batches) {
      const metal = color === alloy || color === graphite;
      const material = new THREE.MeshStandardMaterial({ color, roughness: metal ? 0.34 : 0.79,
        metalness: metal ? 0.37 : 0, emissive: color, emissiveIntensity: metal ? 0.12 : 0.19 });
      if (color === leather || color === soft) {
        // Fine molded grain anchored to the trim, including the rotating rim.
        material.onBeforeCompile = shader => {
          shader.vertexShader = 'varying vec3 trimPoint;\n' + shader.vertexShader.replace(
            '#include <begin_vertex>', '#include <begin_vertex>\ntrimPoint = position;');
          shader.fragmentShader = 'varying vec3 trimPoint;\n' + shader.fragmentShader.replace(
            '#include <color_fragment>', `#include <color_fragment>
            vec3 cell = fract(floor(trimPoint * 480.0) * vec3(.1031, .1030, .0973));
            cell += dot(cell, cell.yzx + 33.33);
            float grain = fract((cell.x + cell.y) * cell.z);
            diffuseColor.rgb *= 0.88 + 0.24 * grain;`);
        };
      }
      const mesh = new THREE.Mesh(mergeGeometries(parts)!, material);
      parent.add(mesh);
      parts.forEach(part => part.dispose());
    }
  }
  return { pad, add, finish };
}

export function createInterior(car: THREE.Group, screens = createInstruments()) {
  const cabin = new THREE.Group();
  cabin.name = 'Player interior';
  car.add(cabin);
  const { pad, add, finish } = trim(cabin);
  // Upholstered headliner, visors and rubber window seals.
  pad(soft, 1.75, 0.065, 1.96, 0.026, 0, 1.595, 0.35);
  for (const side of [-1, 1]) {
    pad(leather, 0.59, 0.034, 0.24, 0.015, side * 0.394, 1.547, -0.46, -0.08);
    pad(black, 0.085, 0.88, 0.083, 0.02, side * 0.82, 1.225, -0.80, 0.49);
    pad(soft, 0.074, 0.87, 0.067, 0.023, side * 0.805, 1.225, -0.78, 0.49);
    pad(soft, 0.103, 0.8, 0.11, 0.026, side * 0.82, 1.225, 1.275, -0.198);
    pad(leather, 0.105, 0.61, 1.98, 0.033, side * 0.838, 0.66, 0);
    pad(soft, 0.135, 0.092, 1.97, 0.032, side * 0.83, 0.935, 0);
    pad(alloy, 0.013, 0.01, 1.86, 0, side * 0.765, 0.908, 0);
    pad(black, 0.038, 0.085, 0.26, 0.018, side * 0.778, 0.835, -0.19);
    pad(alloy, 0.031, 0.025, 0.163, 0.009, side * 0.761, 0.847, -0.19);
    pad(soft, 0.165, 0.078, 0.75, 0.035, side * 0.76, 0.705, 0.1);
  }
  pad(black, 1.68, 0.11, 1.94, 0, 0, 0.326, 0);
  pad(soft, 1.57, 0.41, 0.25, 0.065, 0, 0.736, 0.899);
  pad(leather, 1.63, 0.069, 0.46, 0.03, 0, 0.95, 1.087);

  // Recessed rear head restraints stay below the lowest supported eye position.
  for (const side of [-1, 1]) {
    const x = side * 0.452;
    pad(leather, 0.326, 0.164, 0.135, 0.049, x, 0.997, 0.927, 0.16);
    pad(soft, 0.282, 0.127, 0.06, 0.028, x, 1.003, 0.874, 0.16);
    pad(graphite, 0.044, 0.01, 0.09, 0.003, side * 0.707, 0.986, 1.024);
    pad(black, 0.039, 0.28, 0.008, 0, side * 0.704, 0.84, 0.762, 0, side * 0.15);
  }
  pad(black, 0.26, 0.045, 0.115, 0.019, 0, 0.996, 1.22);
  for (let i = -3; i <= 3; i++) pad(black, 0.29, 0.003, 0.005, 0, 0, 0.985, 1.053 + i * 0.012);

  // A continuous dash from the base of the windshield to the glove compartment.
  pad(leather, 1.69, 0.39, 0.52, 0.061, 0, 0.734, -0.72);
  pad(soft, 1.69, 0.094, 0.55, 0.036, 0, 0.932, -0.728);
  pad(graphite, 1.64, 0.069, 0.04, 0.01, 0, 0.847, -0.46);
  pad(alloy, 1.62, 0.009, 0.019, 0, 0, 0.883, -0.432);
  pad(black, 1.61, 0.012, 0.022, 0, 0, 0.809, -0.439);
  pad(soft, 0.51, 0.2, 0.064, 0.029, 0.5, 0.681, -0.484);
  pad(black, 0.132, 0.02, 0.015, 0.007, 0.5, 0.75, -0.447);
  for (const x of [-0.694, 0.268, 0.682]) {
    pad(alloy, 0.162, 0.083, 0.044, 0.016, x, 0.862, -0.431);
    pad(black, 0.151, 0.072, 0.038, 0.014, x, 0.862, -0.423);
    for (let j = -2; j <= 2; j++) pad(soft, 0.136, 0.005, 0.01, 0, x, 0.862 + j * 0.012, -0.401);
    pad(graphite, 0.034, 0.012, 0.019, 0.004, x, 0.862, -0.399);
  }
  for (const x of [-0.66, -0.15, 0.4]) {
    for (let j = 0; j < 4; j++) pad(black, 0.205, 0.003, 0.007, 0, x, 0.98, -0.89 + j * 0.016);
  }
  const binnacle = new THREE.Group();
  cabin.add(binnacle);
  const housing = trim(binnacle);
  const panel = (parent: THREE.Group, surround: typeof pad, x: number, y: number, z: number, w: number, h: number, material: THREE.Material, name: string) => {
    const pitch = -0.295;
    surround(graphite, w + 0.037, h + 0.036, 0.072, 0.017, x, y - 0.011, z - 0.037, pitch);
    surround(black, w + 0.029, h + 0.028, 0.04, 0.014, x, y - 0.006, z - 0.02, pitch);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    screen.rotation.x = pitch;
    screen.position.set(x, y, z);
    screen.name = name;
    parent.add(screen);
  };
  housing.pad(leather, 0.542, 0.125, 0.364, 0.051, driver, 0.971, -0.612);
  panel(binnacle, housing.pad, driver, 0.917, -0.408, 0.43, 0.144, screens.cluster, 'Instrument cluster');
  housing.finish();
  panel(cabin, pad, 0.018, 0.899, -0.406, 0.217, 0.1085, screens.consoleScreen, 'Drive information');
  pad(black, 0.294, 0.24, 0.12, 0.024, 0.038, 0.67, -0.411, -0.31);
  pad(leather, 0.282, 0.241, 0.6, 0.036, 0.038, 0.53, -0.104);
  for (const x of [-0.046, 0.122]) {
    add(alloy, new THREE.CylinderGeometry(0.031, 0.031, 0.028, 24).rotateX(Math.PI / 2).translate(x, 0.743, -0.352));
    add(black, new THREE.CylinderGeometry(0.026, 0.026, 0.03, 24).rotateX(Math.PI / 2).translate(x, 0.743, -0.348));
    pad(alloy, 0.003, 0.009, 0.004, 0, x, 0.761, -0.332);
  }
  // Wheel column and stalks remain fixed when the rim turns.
  pad(black, 0.117, 0.14, 0.267, 0.038, driver, 0.788, -0.348, -0.31);
  for (const side of [-1, 1]) {
    pad(black, 0.212, 0.025, 0.032, 0.011, driver + side * 0.143, 0.855, -0.312, 0, side * 0.21);
    pad(leather, 0.07, 0.039, 0.043, 0.015, driver + side * 0.235, 0.875, -0.312, 0, side * 0.21);
  }
  finish();

  const wheel = new THREE.Group();
  wheel.name = 'Steering wheel';
  wheel.position.set(driver, 0.898, -0.24);
  wheel.rotation.x = -0.29;
  cabin.add(wheel);
  const rim = trim(wheel);
  rim.add(leather, new THREE.TorusGeometry(0.197, 0.021, 12, 72));
  rim.add(black, new THREE.TorusGeometry(0.183, 0.002, 5, 72).translate(0, 0, 0.015));
  for (let i = 0; i < 108; i++) {
    const angle = i * Math.PI / 54;
    const stitch = new THREE.BoxGeometry(0.0016, 0.006, 0.001);
    rim.add(graphite, stitch.translate(0.183, 0, 0.017).rotateZ(angle));
  }
  rim.add(alloy, new THREE.TorusGeometry(0.197, 0.0215, 12, 3, 0.051).rotateZ(Math.PI / 2 - 0.0255));
  for (const side of [-1, 1]) {
    rim.pad(alloy, 0.154, 0.062, 0.032, 0.014, side * 0.116, -0.007, 0, 0, side * 0.13);
    rim.pad(black, 0.103, 0.049, 0.027, 0.012, side * 0.122, -0.004, 0.01, 0, side * 0.13);
    rim.pad(soft, 0.032, 0.032, 0.016, 0.008, side * 0.127, -0.003, 0.022);
    for (const dy of [-0.007, 0.007]) rim.pad(alloy, 0.013, 0.002, 0.002, 0, side * 0.127, dy - 0.003, 0.03);
    rim.pad(graphite, 0.031, 0.158, 0.031, 0.01, side * 0.035, -0.116, 0, 0, -side * 0.19);
  }
  rim.pad(leather, 0.159, 0.124, 0.075, 0.036, 0, -0.018, 0.015);
  rim.add(alloy, new THREE.TorusGeometry(0.021, 0.0025, 8, 32).scale(1.4, 0.8, 1).translate(0, 0, 0.054));
  for (const side of [-1, 1]) rim.pad(alloy, 0.023, 0.0035, 0.003, 0, 0.009 * side, 0, 0.055, 0, side * 0.57);
  rim.finish();
  return (state: CarState, eyeHeight: number) => {
    // Lower the adjustable column with a low seat to preserve the road sightline.
    const drop = Math.min(0, eyeHeight - CAR.eyeHeight);
    wheel.position.y = 0.898 + drop;
    binnacle.position.y = drop * 0.48;
    wheel.rotation.z = state.steering * 2.8;
    screens.update(state);
  };
}

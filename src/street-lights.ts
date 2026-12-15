import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STREET_LIGHTS, SIDEWALK_HEIGHT } from './world-layout.ts';
import type { TimeOfDay } from './driving-conditions.ts';
import type { Point } from './road-network.ts';

const reach = 2.65, height = 7.12;
const heads = STREET_LIGHTS.map(p => new THREE.Vector3(p.x + p.inwardX * reach, height, p.z + p.inwardZ * reach));

// One channel, one metre per texel. All road materials sample the same field,
// including paint and curb cuts so that the pool follows the actual surfaces.
function pavementLighting(group: THREE.Group) {
  const size = 512, pixels = new Uint8Array(size * size);
  for (const p of heads) {
    for (let x = Math.floor(p.x) - 15; x <= p.x + 15; x++) {
      for (let z = Math.floor(p.z) - 15; z <= p.z + 15; z++) {
        const index = (z + 128) * size + x + 192;
        const r = ((x + 0.5 - p.x) ** 2 + (z + 0.5 - p.z) ** 2) / 196;
        pixels[index] = Math.min(255, pixels[index] + Math.round(255 * Math.max(0, 1 - r) ** 3 / (1 + r * 3)));
      }
    }
  }
  const map = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const strength = { value: 0 };
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.InstancedMesh)) continue;
    const material: THREE.MeshStandardMaterial = mesh.material;
    const prepare = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => 'street-lit-' + key;
    material.onBeforeCompile = (shader, renderer) => {
      prepare(shader, renderer);
      shader.uniforms.streetMap = { value: map };
      shader.uniforms.streetStrength = strength;
      shader.vertexShader = 'varying vec2 streetUV;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        streetUV = ((modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz + vec2(192.,128.)) / 512.;
        #include <project_vertex>`);
      shader.fragmentShader = 'varying vec2 streetUV; uniform sampler2D streetMap; uniform float streetStrength;\n' +
        shader.fragmentShader.replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.,0.71,0.40) * streetStrength * texture2D(streetMap, streetUV).r;`);
    };
  }
  return strength;
}

export function createStreetLights(scene: THREE.Scene, pavement: THREE.Group) {
  const strength = pavementLighting(pavement);
  const group = new THREE.Group();
  group.name = 'Street lights';
  scene.add(group);
  const steel = new THREE.MeshStandardMaterial({ color: 0x566067, metalness: 0.42, roughness: 0.46 });
  const lens = new THREE.MeshStandardMaterial({ color: 0xf9f1d8, emissive: 0xffdda3, roughness: 0.27 });
  const shaft = new THREE.CylinderGeometry(0.064, 0.116, 6.22, 9).translate(0, SIDEWALK_HEIGHT + 3.11, 0);
  const base = new THREE.CylinderGeometry(0.138, 0.165, 0.62, 9).translate(0, SIDEWALK_HEIGHT + 0.31, 0);
  const collar = new THREE.CylinderGeometry(0.112, 0.14, 0.13, 9).translate(0, 0.9, 0);
  const arm = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 6.43, 0), new THREE.Vector3(0, 7.24, 0), new THREE.Vector3(2.53, 7.24, 0)), 6, 0.059, 6);
  const housing = new THREE.SphereGeometry(1, 10, 6).scale(0.59, 0.148, 0.25).translate(reach, 7.22, 0);
  const body = mergeGeometries([shaft, base, collar, arm, housing])!;
  const diffuser = new THREE.SphereGeometry(1, 10, 5).scale(0.49, 0.085, 0.205).translate(reach, height, 0);
  function batch(name: string, geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(geometry, material, heads.length);
    mesh.name = name;
    group.add(mesh);
    return mesh;
  }
  const poles = batch('Streetlight poles', body, steel);
  poles.castShadow = poles.receiveShadow = true;
  const bulbs = batch('Streetlight lenses', diffuser, lens);
  const haze = new THREE.MeshBasicMaterial({ color: 0xffcf82, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, toneMapped: false });
  // Camera-facing soft halos use the current pass's view, including side mirrors.
  haze.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.,0.,0.,1.);
      mvPosition.xy += position.xy;
      gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float radius = length(vUv - 0.5) * 2.;
      diffuseColor.a *= pow(max(0., 1. - radius), 3.) / (1. + 8. * radius);
      #include <opaque_fragment>`);
  };
  haze.defines = { USE_UV: '' };
  const halos = batch('Streetlight glow', new THREE.PlaneGeometry(4.6, 4.6), haze);
  const matrix = new THREE.Matrix4();
  STREET_LIGHTS.forEach((p, i) => {
    matrix.makeRotationY(Math.atan2(-p.inwardZ, p.inwardX)).setPosition(p.x, 0, p.z);
    poles.setMatrixAt(i, matrix);
    bulbs.setMatrixAt(i, matrix);
    halos.setMatrixAt(i, matrix.makeTranslation(heads[i].x, height - 0.07, heads[i].z));
  });
  // Fixed count across day/night and block changes. Fade before reassignment.
  const lights = [0, 1].map(() => new THREE.PointLight(0xffdb9d, 0, 16, 2));
  group.add(...lights);
  function update(viewer: Point, time: TimeOfDay) {
    const level = time === 'night' ? 1 : time === 'dusk' ? 0.7 : 0;
    strength.value = level * 0.48;
    lens.emissiveIntensity = 6 * level;
    haze.opacity = 0.92 * level;
    halos.visible = level > 0;
    let first = 0, second = 0, near = Infinity, next = Infinity, third = Infinity;
    for (let i = 0; i < heads.length; i++) {
      const d = (heads[i].x - viewer.x) ** 2 + (heads[i].z - viewer.z) ** 2;
      if (d < near) { third = next; second = first; next = near; first = i; near = d; }
      else if (d < next) { third = next; second = i; next = d; }
      else if (d < third) third = d;
    }
    lights[0].position.copy(heads[first]);
    lights[1].position.copy(heads[second]);
    // At junctions a third lamp can be within range. Cross the selection
    // boundary at zero contribution so no bright pool jumps across the road.
    const cutoff = Math.min(324, third);
    lights[0].intensity = 82 * level * (1 - THREE.MathUtils.smoothstep(near, 64, cutoff));
    lights[1].intensity = 82 * level * (1 - THREE.MathUtils.smoothstep(next, 64, cutoff));
  }
  return { group, update, lights, lens, halos };
}

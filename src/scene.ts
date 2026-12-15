import { createStreetLights } from './street-lights.ts';
import { createBreakaway } from './breakaway.ts';
import * as THREE from 'three';
import { createImpactVisuals, createSky, surfaceDetail } from './environment-visuals.ts';
import { createSceneryVisuals } from './scenery-visuals.ts';
import { createPavementVisuals } from './pavement-visuals.ts';
import { createRoadVisuals } from './road-visuals.ts';
import { createInterior } from './interior-visuals.ts';
import { createDamageVisuals } from './damage-visuals.ts';
import { createSedanResources } from './sedan-visuals.ts';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { indicatorLit, type CarState } from './simulation.ts';
import type { VehiclePhysics } from './vehicle-physics.ts';
import { CAR, SUSPENSION } from './vehicle-config.ts';
import { createTrafficVisuals } from './traffic-visuals.ts';
import type { TrafficCar } from './vehicle-traffic.ts';
import { createCyclistVisuals } from './cyclist-visuals.ts';
import type { CyclistBody } from './cyclist-physics.ts';
import { createPedestrianVisuals } from './pedestrian-visuals.ts';
import { createDrivingLighting } from './driving-lighting.ts';
import type { TimeOfDay } from './driving-conditions.ts';
import type { Weather } from './driving-conditions.ts';
import { createWeatherVisuals } from './weather-visuals.ts';
import { WindshieldRain } from './windshield-rain.ts';
import type { Pedestrian } from './pedestrians.ts';
import { MIRRORS, MIRROR_BUDGET, MirrorSchedule, mirrorGeometry, placeDriverCamera, placeMirrorCamera, type ViewSettings } from './cockpit.ts';
import { BOUNDARY_OBSTACLES, rampVertices, ROAD_HEIGHT, TEST_CURB, TEST_RAMP } from './world-layout.ts';

const materials = new Map<number, THREE.MeshStandardMaterial>();
function material(color: number): THREE.MeshStandardMaterial {
  if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.92 }));
  return materials.get(color)!;
}

function box(parent: THREE.Object3D, width: number, height: number, depth: number, x: number, y: number, z: number, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function createScene(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  const scene = new THREE.Scene();
  const lighting = createDrivingLighting(scene);

  const sky = createSky(scene), debris = createImpactVisuals(scene);
  surfaceDetail(material(0x879e6b), 'grass');
  surfaceDetail(material(0x617a50), 'leaves');
  box(scene, 1800, 0.15, 1800, 0, -0.075, 0, 0x879e6b);
  const pavement = createPavementVisuals(scene);
  const streetLights = createStreetLights(scene, pavement.group);
  const vertices = rampVertices();
  const points = [];
  for (let i = 0; i < vertices.length; i += 3) points.push(new THREE.Vector3(vertices[i], vertices[i + 1], vertices[i + 2]));
  const ramp = new THREE.Mesh(new ConvexGeometry(points), material(0xb2aa8b));
  ramp.castShadow = true;
  ramp.receiveShadow = true;
  scene.add(ramp);
  box(scene, TEST_CURB.width, TEST_CURB.height, TEST_CURB.depth, TEST_CURB.x, ROAD_HEIGHT + TEST_CURB.height / 2, TEST_CURB.z, 0xc9c8b9);
  for (const [text, x, z] of [['RAMP', TEST_RAMP.x, -124], ['CURB', TEST_CURB.x, -132]] as const) {
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 512;
    labelCanvas.height = 128;
    const context = labelCanvas.getContext('2d')!;
    context.fillStyle = '#ede5bd';
    context.textAlign = 'center';
    context.font = 'bold 80px sans-serif';
    context.fillText(text, 256, 95);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(8, 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(labelCanvas), transparent: true, depthWrite: false }));
    label.rotation.x = -Math.PI / 2;
    label.position.set(x, ROAD_HEIGHT + 0.01, z);
    scene.add(label);
  }
  const roadVisuals = createRoadVisuals(scene);
  const sedan = createSedanResources();
  const trafficVisuals = createTrafficVisuals(scene, sedan);
  const cyclistVisuals = createCyclistVisuals(scene);
  const pedestrianVisuals = createPedestrianVisuals(scene);

  const scenery = createSceneryVisuals(scene);
  // Low hedges make the sandbox's collision boundary visible.
  for (const boundary of BOUNDARY_OBSTACLES) box(scene, boundary.halfWidth * 2, 1.6, boundary.halfDepth * 2, boundary.x, 0.8, boundary.z, 0x617a50);

  const chassis = new THREE.Group();
  scene.add(chassis);
  const car = new THREE.Group();
  car.position.y = -SUSPENSION.centerOfMassHeight;
  chassis.add(car);
  // Shared exterior/wheels surround the validated open cockpit and damage panels.
  const paint = 0xc8cec8;
  const damageVisuals = createDamageVisuals(paint, true);
  car.add(damageVisuals.group);
  const exterior = sedan.exterior();
  car.add(exterior.group);
  const headlightMaterials: THREE.MeshStandardMaterial[] = [];
  const rearLampMaterials: THREE.MeshStandardMaterial[] = [];
  const signalMaterials: { side: 'left' | 'right'; paint: THREE.MeshStandardMaterial }[] = [];
  for (const x of [-0.68, 0.68]) {
    const lensPaint = new THREE.MeshStandardMaterial({ color: 0xd8dfd2, emissive: 0xfff4ce, emissiveIntensity: 0 });
    car.add(sedan.lamp(x, -1, lensPaint));
    headlightMaterials.push(lensPaint);
    const rearPaint = new THREE.MeshStandardMaterial({ color: 0x651b1a, emissive: 0xff2410, emissiveIntensity: 0 });
    car.add(sedan.lamp(x, 1, rearPaint));
    rearLampMaterials.push(rearPaint);
    for (const end of [-1, 1]) {
      const signalPaint = new THREE.MeshStandardMaterial({ color: 0x8c6b32, emissive: 0xffa51f, emissiveIntensity: 0 });
      car.add(sedan.lamp(x, end, signalPaint, true));
      signalMaterials.push({ side: x < 0 ? 'left' : 'right', paint: signalPaint });
    }
  }
  const lenses = car.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
  damageVisuals.bindTrim(exterior.group, ...lenses);
  const breakaway = createBreakaway(scene);
  const parts = [...exterior.parts, damageVisuals.lid, ...lenses];
  // Keep the two detached-material variants cached even after debris expires.
  // These templates share geometry and are compiled without being drawn.
  const detached = new THREE.Group();
  for (const source of [damageVisuals.lid, exterior.parts[0]]) {
    const material = source.material.clone();
    material.side = THREE.DoubleSide;
    detached.add(new THREE.Mesh(source.geometry, material));
  }
  let preparedLights = '';
  const updateInterior = createInterior(car);
  const wheelMeshes: THREE.Group[] = [];
  for (const z of [-CAR.wheelbase / 2, CAR.wheelbase / 2]) {
    for (const x of [-SUSPENSION.trackWidth / 2, SUSPENSION.trackWidth / 2]) {
      const wheel = sedan.wheel(x);
      wheel.position.set(x, -SUSPENSION.restLength, z);
      chassis.add(wheel);
      wheelMeshes.push(wheel);
    }
  }
  const camera = new THREE.PerspectiveCamera(68, 1, 0.035, 900);
  const weatherVisuals = createWeatherVisuals(scene, car);
  const emptyWindshield = new WindshieldRain();
  scene.add(camera);
  const mirrorScene = new THREE.Scene();
  const mirrorOverlay = new THREE.OrthographicCamera(0, window.innerWidth, window.innerHeight, 0, -1, 1);
  const mirrorSchedule = new MirrorSchedule();
  const mirrors = MIRRORS.map(definition => {
    const target = new THREE.WebGLRenderTarget(1, 1, { generateMipmaps: false });
    const geometry = mirrorGeometry();
    const surface = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: target.texture, depthTest: false, depthWrite: false, toneMapped: false }));
    mirrorScene.add(surface);
    return { definition, target, surface, camera: new THREE.PerspectiveCamera(definition.fov, 2, 0.1, 220), element: document.querySelector<HTMLElement>(`#mirror-${definition.id}`)! };
  });
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const mirrorStrip = document.querySelector<HTMLElement>('#mirrors')!;
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    mirrorOverlay.right = window.innerWidth;
    mirrorOverlay.top = window.innerHeight;
    mirrorOverlay.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);
  return {
    audioListenerPose() {
      return { point: camera.position.clone(), forward: camera.getWorldDirection(new THREE.Vector3()), up: new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion) };
    },
    render(state: CarState, physics: VehiclePhysics, view: ViewSettings, headYaw: number, time: number, trafficTime = 0, traffic: readonly TrafficCar[] = [], pedestrians: readonly Pedestrian[] = [], timeOfDay: TimeOfDay = 'day', weather: Weather = 'dry', windshield = emptyWindshield, cyclists: readonly CyclistBody[] = []) {
      scenery.update(physics.position, timeOfDay, physics.environment.bursts);
      pavement.update(physics.position, weather);
      streetLights.update(physics.position, timeOfDay);
      lighting.update(timeOfDay, state.headlights, physics.position, physics.rotation, weather, physics.damage.lostParts);
      const lightKey = `${lighting.sun.castShadow}/${state.headlights}`;
      if (preparedLights !== lightKey) {
        renderer.compile(damageVisuals.group, camera, scene);
        renderer.compile(detached, camera, scene);
        preparedLights = lightKey;
      }
      weatherVisuals.update(weather, trafficTime, physics.position, windshield);
      roadVisuals.update(trafficTime, physics.environment);
      sky(timeOfDay, weather, lighting.sun);
      debris(physics.environment);
      trafficVisuals.update(traffic, trafficTime, timeOfDay, weather, physics.position);
      pedestrianVisuals.update(pedestrians, trafficTime);
      cyclistVisuals.update(cyclists, trafficTime, timeOfDay, weather);
      damageVisuals.update(physics.damage);
      for (const lens of headlightMaterials) lens.emissiveIntensity = state.headlights ? 2 : 0;
      for (const lamp of rearLampMaterials) lamp.emissiveIntensity = state.brake > 0.05 ? 2 : state.headlights ? 0.6 : 0;
      for (const signal of signalMaterials) signal.paint.emissiveIntensity = indicatorLit(state) && (state.indicator === signal.side || state.indicator === 'hazards') ? 3 : 0;
      chassis.position.copy(physics.position);
      chassis.quaternion.copy(physics.rotation);
      for (const lens of lenses) lens.visible = true;
      breakaway.update(physics.damage, car, state.speed, parts);
      breakaway.step([physics.damage]);
      for (let i = 0; i < wheelMeshes.length; i++) {
        const pose = physics.wheels[i]!;
        const wheel = wheelMeshes[i]!;
        wheel.position.set(pose.x, pose.y, pose.z);
        wheel.rotation.y = pose.steering;
        for (const part of wheel.children) part.rotation.x = pose.rotation;
      }
      updateInterior(state, view.eyeHeight);
      position.copy(physics.position);
      rotation.copy(physics.rotation);
      placeDriverCamera(camera, position, rotation, state.heading, view, headYaw);
      // Main pass updates shadows once. Mirror passes reuse them and omit the player's shell.
      renderer.render(scene, camera);
      mirrorStrip.hidden = view.mirrors === 'off';
      if (view.mirrors === 'off') return;
      if (mirrorSchedule.due(time, view.mirrors)) {
        const budget = MIRROR_BUDGET[view.mirrors];
        renderer.shadowMap.autoUpdate = false;
        chassis.visible = false;
        try {
          for (const mirror of mirrors) {
            if (mirror.target.width !== budget.width) mirror.target.setSize(budget.width, budget.height);
            placeMirrorCamera(mirror.camera, mirror.definition, position, rotation);
            renderer.setRenderTarget(mirror.target);
            renderer.render(scene, mirror.camera);
          }
        } finally {
          chassis.visible = true;
          renderer.setRenderTarget(null);
          renderer.shadowMap.autoUpdate = true;
        }
      }
      for (const mirror of mirrors) {
        const rect = mirror.element.getBoundingClientRect();
        mirror.surface.position.set(rect.left + rect.width / 2, window.innerHeight - rect.top - rect.height / 2, 0);
        mirror.surface.scale.set(rect.width, rect.height, 1);
      }
      renderer.autoClear = false;
      renderer.render(mirrorScene, mirrorOverlay);
      renderer.autoClear = true;
    },
  };
}

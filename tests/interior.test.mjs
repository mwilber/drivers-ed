import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createInterior } from '../src/interior-visuals.ts';
import { createDamageVisuals } from '../src/damage-visuals.ts';
import { readings } from '../src/instruments.ts';
import { createCar } from '../src/simulation.ts';
import { DEFAULT_VIEW, VIEW_LIMITS } from '../src/cockpit.ts';

function fixture() {
  const car = new THREE.Group();
  car.add(createDamageVisuals(0xc8cec8, true).group);
  const update = createInterior(car, { cluster: new THREE.MeshBasicMaterial(), consoleScreen: new THREE.MeshBasicMaterial(), update() {} });
  return { car, update };
}

test('player shell leaves the instruments and steering wheel exposed to the driver', () => {
  const { car, update } = fixture();
  const screen = car.getObjectByName('Instrument cluster');
  const wheel = car.getObjectByName('Steering wheel');
  for (const eye of [DEFAULT_VIEW.eyeHeight, ...VIEW_LIMITS.eyeHeight]) {
    for (const seat of [DEFAULT_VIEW.seatZ, ...VIEW_LIMITS.seatZ]) {
      update(createCar(), eye);
      car.updateMatrixWorld(true);
      const origin = new THREE.Vector3(-0.38, eye, seat);
      function first(target) {
        return new THREE.Raycaster(origin, target.clone().sub(origin).normalize(), 0, origin.distanceTo(target) + 0.001)
          .intersectObject(car, true)[0]?.object;
      }
      assert.equal(first(screen.getWorldPosition(new THREE.Vector3()))?.name, screen.name);
      assert.equal(first(wheel.localToWorld(new THREE.Vector3(0, 0.197, 0)))?.parent?.name, wheel.name);
      for (const x of [-2.5, 0, 2.5]) assert.equal(first(new THREE.Vector3(x, 0, -12)), undefined);
      for (const x of [-8, 8]) assert.equal(first(new THREE.Vector3(x, 1.22, 3)), undefined);
      assert.equal(first(new THREE.Vector3(0, 1.22, 12)), undefined);
    }
  }
});

test('instrument readings and steering motion follow the current car', () => {
  const { car, update } = fixture();
  const state = { ...createCar(), selectedGear: 'D', gear: 3, speed: 10, engineRpm: 2450,
    steering: 0.25, throttle: 0.4, indicator: 'hazards', headlights: true };
  update(state, DEFAULT_VIEW.eyeHeight);
  assert.equal(car.getObjectByName('Steering wheel').rotation.z, 0.7);
  assert.deepEqual(readings(state), { mph: 22, gear: 'D3', rpm: 2450, left: true, right: true,
    lights: true, park: false, power: 8, brake: 0 });
  Object.assign(state, { selectedGear: 'R', speed: -2, indicatorTime: 0.6, brake: 1 });
  assert.equal(readings(state).gear, 'R');
  assert.equal(readings(state).mph, 4);
  assert.equal(readings(state).brake, 20);
  assert.equal(readings(state).left, false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STREETS, CROSSINGS } from '../src/road-network.ts';
import { ROAD_POSTS } from '../src/traffic-layout.ts';
import { STREET_LIGHTS, SIDEWALKS, OBSTACLES, isOnRoad } from '../src/world-layout.ts';
import { createStreetLights } from '../src/street-lights.ts';
import { createPavementVisuals } from '../src/pavement-visuals.ts';

test('streetlights cover neighborhood blocks and leave driveways, crossings and parking clear', () => {
  assert.deepEqual(new Set(STREET_LIGHTS.map(p => p.streetId)), new Set(STREETS.filter(s => s.id !== 'lot-access').map(s => s.id)));
  for (const p of STREET_LIGHTS) {
    assert.ok(SIDEWALKS.some(s => Math.abs(s.x-p.x) <= s.width/2 && Math.abs(s.z-p.z) <= s.depth/2));
    assert.ok(!isOnRoad(p.x, p.z));
    assert.ok(isOnRoad(p.x + 2.65*p.inwardX, p.z + 2.65*p.inwardZ));
    assert.ok(CROSSINGS.every(c => Math.abs(c.x-p.x) > c.width/2 + 1 || Math.abs(c.z-p.z) > c.depth/2 + 1));
    assert.ok(ROAD_POSTS.every(sign => Math.hypot(p.x-sign.x, p.z-sign.z) >= 3));
    assert.ok(OBSTACLES.some(o => o.x === p.x && o.z === p.z));
  }
});

test('lamps illuminate at dusk and night using the same batches and two unshadowed lights', () => {
  const scene = new THREE.Scene(), pavement = createPavementVisuals(scene);
  const lamps = createStreetLights(scene, pavement.group);
  const batches = lamps.group.children.filter(o => o.isInstancedMesh);
  assert.equal(batches.length, 3);
  assert.ok(batches.every(mesh => mesh.count === STREET_LIGHTS.length));
  const bulbs = lamps.lights.slice();
  for (const p of STREET_LIGHTS) {
    lamps.update(p, 'dusk');
    const dusk = lamps.lights[0].intensity;
    assert.ok(dusk > 0 && lamps.halos.visible);
    lamps.update(p, 'night');
    assert.ok(lamps.lights[0].intensity > dusk);
    assert.ok(lamps.lights[0].position.distanceTo(new THREE.Vector3(p.x,7.12,p.z)) < 3);
    lamps.update(p, 'day');
    assert.equal(lamps.lens.emissiveIntensity, 0);
    assert.equal(lamps.halos.visible, false);
    assert.equal(lamps.lights.length, 2);
    assert.ok(lamps.lights.every((l,i) => l === bulbs[i] && !l.castShadow && l.intensity === 0));
  }
});

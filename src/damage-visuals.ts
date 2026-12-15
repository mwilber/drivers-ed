import * as THREE from 'three';
import { DAMAGE_PANELS, type DamagePanel, type VehicleDamage } from './vehicle-damage.ts';
import { SUSPENSION } from './vehicle-config.ts';
import { windshieldFractures } from './glass-damage.ts';
import { doors, engineBay, fenders, roof } from './sedan-body.ts';

/** Each panel owns its material and original geometry; repairs never accumulate transforms. */
export function createDamageVisuals(paint = 0xc8cec8, openCabin = false) {
  const roofHeight = openCabin ? 1.67 : 1.5;
  const group = new THREE.Group();
  const panels = new Map<DamagePanel, { meshes: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; original: Float32Array }[]; marks: THREE.Group }>();
  for (const panel of DAMAGE_PANELS) panels.set(panel, { meshes: [], marks: new THREE.Group() });
  function addPanel(panel: DamagePanel, geometry: THREE.BufferGeometry, x: number, y: number, z: number) {
    geometry.translate(-x, -y, -z);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: paint, roughness: 0.32, metalness: 0.16 }));
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    panels.get(panel)!.meshes.push({ mesh, original: new Float32Array(mesh.geometry.attributes.position!.array) });
  }
  // Independent body panels retain the original dimensions and collider footprint.
  addPanel('front', fenders(-1), 0, 0.51, -1.6);
  addPanel('rear', fenders(1), 0, 0.51, 1.6);
  addPanel('left', doors(-1, openCabin), -0.45, 0.51, 0);
  addPanel('right', doors(1, openCabin), 0.45, 0.51, 0);
  addPanel('roof', roof(roofHeight), 0, roofHeight - 0.1, 0.22);
  // Split the broad upper strip of the front loft from its two fenders.
  const front = panels.get('front')!.meshes[0].mesh;
  const intact = front.geometry.index!;
  const hoodIndices: number[] = [], remaining: number[] = [];
  const vertices = front.geometry.attributes.position!;
  for (let i = 0; i < intact.count; i += 3) {
    const face = [intact.getX(i), intact.getX(i + 1), intact.getX(i + 2)];
    const top = face.every(v => vertices.getY(v) > 0.27 && Math.abs(vertices.getX(v)) < 0.71);
    (top ? hoodIndices : remaining).push(...face);
  }
  const exposed = new THREE.Uint16BufferAttribute(remaining, 1);
  const hood = new THREE.BufferGeometry();
  hood.setAttribute('position', vertices);
  hood.setAttribute('normal', front.geometry.attributes.normal!);
  hood.setIndex(hoodIndices);
  // This template shares the live dented vertices and never draws on the car.
  const lid = new THREE.Mesh(hood, front.material);
  lid.name = 'hood';
  lid.position.copy(front.position);
  const engine = engineBay();
  front.add(engine);
  const glass = openCabin ? windshieldFractures() : undefined;
  if (glass) group.add(glass.lines);
  const markMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, side: THREE.DoubleSide });
  const scratchGeometry = new THREE.PlaneGeometry(1, 0.009);
  for (const { marks } of panels.values()) {
    const scratches = new THREE.InstancedMesh(scratchGeometry, markMaterial, 7);
    for (let i = 0; i < 7; i++) scratches.setColorAt(i, new THREE.Color([0x393839, 0xb4afa5, 0x615b55][i % 3]));
    scratches.count = 0;
    marks.visible = false;
    marks.add(scratches);
    group.add(marks);
  }
  // Project the worn paint onto the deformed bodywork in car space.
  const ray = new THREE.Raycaster(), pose = new THREE.Object3D();
  const surface = new THREE.Mesh(undefined, markMaterial);
  function placeScratches(panel: DamagePanel, damage: VehicleDamage) {
    const site = damage.scrapes.get(panel);
    const side = panel === 'left' || panel === 'right';
    const roof = panel === 'roof';
    const scratches = panels.get(panel)!.marks.children[0] as THREE.InstancedMesh;
    scratches.count = Math.ceil(damage.panels[panel].scratch * 7);
    const direction = side ? new THREE.Vector3(panel === 'left' ? 1 : -1, 0, 0)
      : roof ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(0, 0, panel === 'front' ? 1 : -1);
    const target = side && Math.abs(site?.z ?? 0) > 0.95 ? (site!.z < 0 ? 'front' : 'rear') : panel;
    const { mesh } = panels.get(target)!.meshes[0];
    surface.geometry = mesh.geometry;
    surface.matrixWorld.makeTranslation(mesh.position.x, mesh.position.y, mesh.position.z);
    for (let i = 0; i < scratches.count; i++) {
      const u = (i % 3 - 1) * 0.085;
      const y = THREE.MathUtils.clamp((site?.y ?? 0) + SUSPENSION.centerOfMassHeight, 0.4, 0.68) + (i - 3) * 0.017;
      const origin = new THREE.Vector3(side ? 0 : THREE.MathUtils.clamp((site?.x ?? 0) + u, -0.56, 0.56),
        roof ? 0 : y, side ? THREE.MathUtils.clamp((site?.z ?? 0) + u, -2, 2) : roof ? 0.22 + (i - 3) * 0.02 : 0);
      ray.set(origin.addScaledVector(direction, -3), direction);
      const hit = ray.intersectObject(surface, false)[0];
      pose.scale.setScalar(0);
      if (hit?.face) {
        pose.position.copy(hit.point).addScaledVector(direction, -0.004);
        pose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hit.face.normal);
        pose.rotateZ(0.055 + 0.03 * (i % 3));
        pose.scale.set(0.13 + i * 0.027, 0.65 + i % 2, 1);
      }
      pose.updateMatrix();
      scratches.setMatrixAt(i, pose.matrix);
    }
    scratches.instanceMatrix.needsUpdate = true;
    scratches.computeBoundingSphere();
  }
  function deform(mesh: THREE.Mesh, original: ArrayLike<number>, damage: VehicleDamage, panel?: DamagePanel) {
    // Panel-only damage can also be supplied without individual contact samples.
    const generic = panel && !damage.strikes.some(hit => hit.panel === panel) ? damage.panels[panel].dent : 0;
    const positions = mesh.geometry.attributes.position!;
    for (let i = 0; i < positions.count; i++) {
      const x = original[i * 3]!, y = original[i * 3 + 1]!, z = original[i * 3 + 2]!;
      const px = x * mesh.scale.x + mesh.position.x, py = y + mesh.position.y, pz = z * mesh.scale.z + mesh.position.z;
      let dx = 0, dy = -generic * 0.12 * Math.max(0, 1 - Math.abs(x)) * Math.max(0, 1 - Math.abs(z)), dz = 0;
      for (const { panel: face, point, depth } of damage.strikes) {
        if ((face === 'roof') !== (panel === 'roof')) continue;
        const side = face === 'left' || face === 'right';
        const height = face === 'roof' ? roofHeight : THREE.MathUtils.clamp(point.y + SUSPENSION.centerOfMassHeight, 0.42, 0.8);
        const distance = Math.hypot(px - point.x, (py - height) * 0.83, pz - point.z);
        const weight = Math.max(0, 1 - distance / (0.62 + depth * 0.72));
        let crush = depth * weight ** 2 * (3 - 2 * weight);
        // The fascia, grille and light strips have different tessellation.
        // Use a common tilted plane at the bumper so the layers stay together.
        if (!side && face !== 'roof' && Math.abs(pz) > 1.94 && pz * point.z > 0) {
          const tilt = THREE.MathUtils.clamp(point.x / 0.7, -1, 1);
          const fascia = depth * (0.94 - 0.38 * Math.abs(tilt) + 0.62 * tilt * px);
          crush += (fascia - crush) * THREE.MathUtils.smoothstep(Math.abs(pz), 1.94, 2.16);
        }
        if (side) dx += (face === 'left' ? 1 : -1) * crush * 0.23;
        else if (face === 'roof') dy -= crush * 0.19;
        else dz += (face === 'front' ? 1 : -1) * crush * 0.31;
        // Sharp folds along the upper skin around the compressed area.
        if (py > 0.68 && face !== 'roof') dy += crush * (0.115 * Math.sin(22 * distance) - 0.038);
      }
      positions.setXYZ(i, x + mesh.scale.x * THREE.MathUtils.clamp(dx, -0.24, 0.24),
        y + THREE.MathUtils.clamp(dy, -0.21, 0.13), z + mesh.scale.z * THREE.MathUtils.clamp(dz, -0.32, 0.32));
    }
    positions.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
  }
  const trim: { mesh: THREE.Mesh; source: THREE.BufferGeometry }[] = [];
  let revision = -1;
  let lastDamage: VehicleDamage | undefined;
  return {
    group, lid,
    // Trim and mirrored lenses share source geometry until the first dent.
    bindTrim(...parts: THREE.Object3D[]) {
      for (const part of parts) part.traverse(mesh => {
        if (mesh instanceof THREE.Mesh) trim.push({ mesh, source: mesh.geometry });
      });
    },
    snapshotBytes: [...panels.values()].reduce((sum, panel) => sum + panel.meshes.reduce((bytes, entry) => bytes + entry.original.byteLength, 0), 0),
    update(damage: VehicleDamage) {
      if (lastDamage === damage && revision === damage.revision) return;
      lastDamage = damage;
      revision = damage.revision;
      front.geometry.setIndex(intact);
      for (const panel of DAMAGE_PANELS) {
        const { dent, scratch } = damage.panels[panel];
        const visual = panels.get(panel)!;
        for (const { mesh, original } of visual.meshes) {
          deform(mesh, original, damage, panel);
          mesh.material.roughness = 0.32 + 0.36 * scratch;
          mesh.material.color.set(paint).lerp(new THREE.Color(0x7c8177), dent * 0.55);
        }
        visual.marks.visible = scratch > 0;
        if (!scratch) (visual.marks.children[0] as THREE.InstancedMesh).count = 0;
      }
      for (const panel of DAMAGE_PANELS) if (damage.panels[panel].scratch) placeScratches(panel, damage);
      for (const { mesh, source } of trim) {
        if (!damage.strikes.length && mesh.geometry === source) continue;
        if (mesh.geometry === source) mesh.geometry = source.clone();
        deform(mesh, source.attributes.position!.array, damage);
      }
      engine.visible = damage.lostParts.has('hood');
      if (engine.visible) front.geometry.setIndex(exposed);
      glass?.update(damage);
    },
  };
}

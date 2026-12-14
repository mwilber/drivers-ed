import * as THREE from 'three';
import { DAMAGE_PANELS, type DamagePanel, type VehicleDamage } from './vehicle-damage.ts';
import { doors, fenders, roof } from './sedan-body.ts';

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
  const markMaterial = new THREE.MeshBasicMaterial({ color: 0x574c3f, side: THREE.DoubleSide });
  const scratchGeometry = new THREE.PlaneGeometry(1, 0.008);
  for (const panel of DAMAGE_PANELS) {
    const marks = panels.get(panel)!.marks;
    if (panel === 'front') marks.position.set(0, 0.922, -1.54);
    if (panel === 'rear') marks.position.set(0, 0.963, 1.8);
    if (panel === 'roof') marks.position.set(0, roofHeight + 0.003, 0.22);
    if (panel === 'front' || panel === 'rear' || panel === 'roof') marks.rotation.x = -Math.PI / 2;
    if (panel === 'left' || panel === 'right') {
      marks.position.set(panel === 'left' ? -0.89 : 0.89, 0.55, 0);
      marks.rotation.y = Math.PI / 2;
    }
    const scratches = new THREE.InstancedMesh(scratchGeometry, markMaterial, 7);
    const pose = new THREE.Object3D();
    for (let i = 0; i < 7; i++) {
      pose.position.set((i % 3 - 1) * 0.24, (Math.floor(i / 3) - 1) * 0.055, 0.001);
      pose.rotation.z = 0.12 + (i % 2) * 0.15;
      pose.scale.x = 0.24 + i * 0.025; pose.updateMatrix(); scratches.setMatrixAt(i, pose.matrix);
    }
    scratches.computeBoundingSphere(); marks.add(scratches);
    group.add(marks);
  }
  let revision = -1;
  let lastDamage: VehicleDamage | undefined;
  return {
    group,
    snapshotBytes: [...panels.values()].reduce((sum, panel) => sum + panel.meshes.reduce((bytes, entry) => bytes + entry.original.byteLength, 0), 0),
    update(damage: VehicleDamage) {
      if (lastDamage === damage && revision === damage.revision) return;
      lastDamage = damage;
      revision = damage.revision;
      for (const panel of DAMAGE_PANELS) {
        const { dent, scratch } = damage.panels[panel];
        const visual = panels.get(panel)!;
        for (const { mesh, original } of visual.meshes) {
          const positions = mesh.geometry.attributes.position!;
          for (let i = 0; i < positions.count; i++) {
            const x = original[i * 3]!, y = original[i * 3 + 1]!, z = original[i * 3 + 2]!;
            const patch = Math.max(0, 1 - Math.abs(x) / 0.8) * Math.max(0, 1 - Math.abs(z) / 0.9);
            positions.setXYZ(i, x, y - dent * 0.12 * patch * (y > 0 ? 1 : 0.2), z);
          }
          positions.needsUpdate = true;
          mesh.geometry.computeVertexNormals();
          mesh.material.color.set(paint).lerp(new THREE.Color(0x7c8177), dent * 0.55);
        }
        visual.marks.visible = scratch > 0;
        (visual.marks.children[0] as THREE.InstancedMesh).count = Math.ceil(scratch * 7);
      }
    },
  };
}

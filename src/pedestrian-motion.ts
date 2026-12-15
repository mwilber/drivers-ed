import type { Pedestrian } from './pedestrians.ts';

const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

/** Secondary motion runs on the same fixed clock as the contact solver. */
export function impactMotion() {
  return {
    lastVelocity: { x: 0, y: 0, z: 0 },
    leftWear: 0, rightWear: 0,
    pitch: 0, roll: 0, pitchRate: 0, rollRate: 0, flex: 0, flexRate: 0,
  };
}

export function pedestrianMotion() {
  return { ...impactMotion(), phase: 0, stride: 0 };
}

export function advanceMotion(p: Pedestrian, dt: number, distance: number, v: { x: number; y: number; z: number }) {
  const m = p.motion;
  if (p.state !== 'fallen') {
    m.phase = (m.phase + distance * 2 * Math.PI / 1.42) % (2 * Math.PI);
    const target = p.state === 'crossing' ? Math.min(1, p.speed / 1.2) : 0;
    m.stride += (target - m.stride) * (1 - Math.exp(-14 * dt));
    m.lastVelocity = v;
  } else {
    advanceImpact(m, p.body.rotation(), v, dt);
  }
}

export function advanceImpact(m: ReturnType<typeof impactMotion>, q: ReturnType<Pedestrian['body']['rotation']>,
  v: typeof m.lastVelocity, dt: number) {
  // Resolve the solver's change in velocity in the person's frame. A second
  // contact (for example landing) can excite the joints again without a new event.
  const dx = v.x - m.lastVelocity.x, dy = v.y - m.lastVelocity.y, dz = v.z - m.lastVelocity.z;
  const lateral = dx * (1 - 2 * (q.y ** 2 + q.z ** 2)) + dy * 2 * (q.x * q.y + q.w * q.z) + dz * 2 * (q.x * q.z - q.w * q.y);
  const fore = dx * 2 * (q.x * q.z + q.w * q.y) + dy * 2 * (q.y * q.z - q.w * q.x) + dz * (1 - 2 * (q.x ** 2 + q.y ** 2));
  // Ignore gradual acceleration and tiny resting-contact corrections.
  const change = Math.hypot(dx, dy, dz);
  const shock = Math.max(0, change - 14.4 * dt);
  const response = change > 0 ? shock / change : 0;
  // An impulse from the left accelerates the body to the right. Road
  // contact during a tumble can abrade the opposite side as well.
  const wear = Math.max(0, shock - 0.22) / 8;
  const side = change > 0 ? lateral / change : 0;
  m.leftWear = Math.min(1, m.leftWear + wear * (0.68 + 0.32 * side));
  m.rightWear = Math.min(1, m.rightWear + wear * (0.68 - 0.32 * side));
  m.pitchRate += clamp(fore * response * 1.5, -13, 13);
  m.rollRate -= clamp(lateral * response * 1.5, -13, 13);
  m.flexRate += Math.min(14, shock * 1.8);
  m.pitchRate -= (100 * m.pitch + 10 * m.pitchRate) * dt;
  m.rollRate -= (100 * m.roll + 10 * m.rollRate) * dt;
  m.flexRate -= (65 * m.flex + 11 * m.flexRate) * dt;
  m.pitch = clamp(m.pitch + dt * m.pitchRate, -0.78, 0.78);
  m.roll = clamp(m.roll + dt * m.rollRate, -0.78, 0.78);
  m.flex = clamp(m.flex + dt * m.flexRate, 0, 0.95);
  m.lastVelocity = v;
}

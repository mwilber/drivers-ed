import * as THREE from 'three';
import { indicatorLit, type CarState } from './simulation.ts';
import { TRANSMISSION } from './vehicle-config.ts';
import { speedZoneAt } from './traffic-layout.ts';
import { isOnRoad } from './world-layout.ts';

export function readings(state: CarState) {
  const blink = indicatorLit(state);
  return {
    mph: Math.round(Math.abs(state.speed) * 2.236936),
    gear: state.selectedGear === 'D' ? 'D' + state.gear : state.selectedGear,
    rpm: Math.round(state.engineRpm / 50) * 50,
    power: Math.round(state.throttle * 20), brake: Math.round(state.brake * 20),
    left: blink && state.indicator !== 'right', right: blink && state.indicator !== 'left',
    park: state.parkingBrake, lights: state.headlights,
  };
}

function screen(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.minFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  return { canvas, context, material, map };
}

const white = '#edf5f6', teal = '#64e5d1', dim = '#a1b4bf', red = '#ff644f';
const angle = (fraction: number) => Math.PI * (0.76 + 1.48 * fraction);
function label(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color = white) {
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '600 ' + size + 'px system-ui, sans-serif';
  c.fillStyle = color;
  c.fillText(text, x, y);
}

function dial(c: CanvasRenderingContext2D, x: number, tach: boolean) {
  c.save();
  c.translate(x, 162);
  c.scale(0.94, 0.94);
  const gradient = c.createRadialGradient(0, 0, 38, 0, 0, 141);
  gradient.addColorStop(0, '#0a1017');
  gradient.addColorStop(1, '#253640');
  c.beginPath(); c.arc(0, 0, 141, 0, 2 * Math.PI);
  c.fillStyle = gradient; c.fill();
  c.lineWidth = 4; c.strokeStyle = '#64747a'; c.stroke();
  const divisions = tach ? 40 : 60;
  for (let i = 0; i <= divisions; i++) {
    const a = angle(i / divisions), major = i % 5 === 0;
    const hot = tach && i / divisions >= TRANSMISSION.redlineRpm / 8000;
    c.strokeStyle = hot ? red : major ? white : '#8eabae';
    c.lineWidth = major ? 5 : 2;
    const r = major ? 108 : 119;
    c.beginPath(); c.moveTo(r * Math.cos(a), r * Math.sin(a)); c.lineTo(130 * Math.cos(a), 130 * Math.sin(a)); c.stroke();
    if (major && (tach || i % 10 === 0)) {
      label(c, String(tach ? i / 5 : i * 2), 89 * Math.cos(a), 89 * Math.sin(a), 25, hot ? red : white);
    }
  }
  label(c, tach ? 'RPM × 1000' : 'MPH', 0, 76, 19, dim);
  c.restore();
}

function needle(c: CanvasRenderingContext2D, x: number, fraction: number) {
  c.save(); c.translate(x, 162); c.scale(0.94, 0.94); c.rotate(angle(Math.min(1, fraction)));
  c.beginPath(); c.moveTo(-21, -6); c.lineTo(125, -2); c.lineTo(125, 2); c.lineTo(-21, 6);
  c.fillStyle = red; c.fill();
  c.beginPath(); c.arc(0, 0, 14, 0, Math.PI * 2); c.fillStyle = '#bccece'; c.fill();
  c.restore();
}

export function createInstruments() {
  const cluster = screen(960, 320), consoleScreen = screen(540, 270);
  const c = cluster.context;
  c.fillStyle = '#080e14'; c.fillRect(0, 0, 960, 320);
  dial(c, 201, true); dial(c, 759, false);
  const background = document.createElement('canvas');
  background.width = 960; background.height = 320;
  background.getContext('2d')!.drawImage(cluster.canvas, 0, 0);
  let last = '', lastZone = '';
  function update(state: CarState) {
    const r = readings(state);
    const key = Object.values(r).join('/');
    if (key !== last) {
      last = key;
      c.drawImage(background, 0, 0);
      needle(c, 201, r.rpm / 8000); needle(c, 759, r.mph / 120);
      label(c, String(r.mph), 480, 114, 109);
      label(c, 'MPH', 480, 178, 25, dim);
      label(c, r.gear, 480, 36, 44, teal);
      if (r.left) label(c, '◀', 367, 42, 42, teal);
      if (r.right) label(c, '▶', 593, 42, 42, teal);
      if (r.park) label(c, 'BRAKE', 381, 173, 20, red);
      if (r.lights) label(c, 'LIGHTS', 579, 173, 20, teal);
      for (const [text, value, y, color] of [['PWR', r.power, 220, teal], ['BRK', r.brake, 250, red]] as const) {
        label(c, text, 386, y, 20, dim);
        c.fillStyle = '#394550'; c.fillRect(429, y - 6, 165, 12);
        c.fillStyle = color; c.fillRect(429, y - 6, 165 * value / 20, 12);
      }
      cluster.map.needsUpdate = true;
    }
    const zone = isOnRoad(state.x, state.z) ? speedZoneAt(state) : undefined;
    const heading = ['N', 'NW', 'W', 'SW', 'S', 'SE', 'E', 'NE'][(Math.round(state.heading * 4 / Math.PI) % 8 + 8) % 8];
    const zoneKey = heading + zone?.id;
    if (zoneKey !== lastZone) {
      lastZone = zoneKey;
      const d = consoleScreen.context;
      d.fillStyle = '#101c24'; d.fillRect(0, 0, 540, 270);
      d.fillStyle = '#28414b'; d.fillRect(0, 0, 540, 56);
      label(d, 'DRIVE INFO', 107, 29, 27); label(d, heading, 482, 29, 30, teal);
      label(d, zone?.name.replace(' neighborhood', '') ?? 'Off road', 350, 138, 39);
      label(d, zone ? 'Speed limit' : 'Return to a street', 350, 192, 30, dim);
      if (zone) {
        d.fillStyle = white; d.beginPath(); d.roundRect(36, 82, 140, 160, 12); d.fill();
        label(d, String(zone.mph), 106, 144, 78, '#112027');
        label(d, 'MPH', 106, 209, 28, '#112027');
      }
      consoleScreen.map.needsUpdate = true;
    }
  }
  return { cluster: cluster.material, consoleScreen: consoleScreen.material, update };
}

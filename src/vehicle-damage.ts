import { CAR, DAMAGE } from './vehicle-config.ts';

export const DAMAGE_PANELS = ['front', 'rear', 'left', 'right', 'roof'] as const;
export type DamagePanel = typeof DAMAGE_PANELS[number];
export interface DamageVector { x: number; y: number; z: number }
export interface PanelDamage { dent: number; scratch: number }
export interface DamageContact {
  obstacle: number;
  point: DamageVector;
  localPoint: DamageVector; // Chassis coordinates; forward is -Z.
  normal: DamageVector;
  localNormal?: DamageVector;
  closingSpeed: number;
  tangentSpeed: number;
  impulse: number;
  material: string;
}
export interface DamageEvent {
  /** Stable contact identity, so simultaneous scrapes can end independently. */
  obstacle: number;
  kind: 'impact' | 'scrape-start' | 'scrape' | 'scrape-end';
  time: number;
  panel: DamagePanel;
  severity: number;
  point: DamageVector;
  normal: DamageVector;
  material: string;
}
interface ContactHistory { armed: boolean; lastImpact: number; lastScrape: number; scrape?: DamageEvent }
const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function damagePanelAt(point: DamageVector, normal?: DamageVector): DamagePanel {
  if (normal) {
    if (Math.abs(normal.y) > 0.7 && point.y > 0.8) return 'roof';
    if (Math.abs(normal.z) > Math.abs(normal.x)) return point.z < 0 ? 'front' : 'rear';
    return point.x < 0 ? 'left' : 'right';
  }
  if (point.y > 0.8) return 'roof';
  return Math.abs(point.z) / (CAR.length / 2) > Math.abs(point.x) / (CAR.width / 2)
    ? point.z < 0 ? 'front' : 'rear'
    : point.x < 0 ? 'left' : 'right';
}

/** Persistent damage; transient contacts and bounded audio events are simulation-time based. */
export interface PartLoss { speed: number; side: number; time: number }
export class VehicleDamage {
  readonly lostParts = new Map<string, PartLoss>();
  get seconds() { return this.time; }

  private breakParts(panel: DamagePanel, hit: DamageContact) {
    const speed = hit.closingSpeed;
    const side = hit.localPoint.x < 0 ? -1 : 1;
    const lose = (key: string, threshold: number) => {
      if (speed >= threshold && !this.lostParts.has(key)) this.lostParts.set(key, { speed, side, time: this.time });
    };
    if (panel === 'roof') return;
    const end = hit.localPoint.z < 0 ? 'front' : 'rear';
    if (panel === 'left' || panel === 'right') {
      lose(panel + ' sill', 7);
      if (Math.abs(hit.localPoint.z) < 1.4) return;
    }
    lose(end + ' lamp ' + side, 6);
    lose(end + ' lamp ' + -side, Math.abs(hit.localPoint.x) < 0.32 ? 9 : 16);
    lose(end + ' bumper', 9);
    lose(end === 'front' ? 'grille' : 'plate', 11);
    if (end === 'front') lose('hood', 14);
  }

  readonly panels = Object.fromEntries(DAMAGE_PANELS.map(panel => [panel, { dent: 0, scratch: 0 }])) as Record<DamagePanel, PanelDamage>;
  // Preserve separate impact sites without changing the handling or event model.
  readonly strikes: { panel: DamagePanel; point: DamageVector; depth: number }[] = [];
  readonly scrapes = new Map<DamagePanel, DamageVector>();
  readonly suspension = [0, 0, 0, 0];
  revision = 0;
  handlingEnabled = true;
  private time = 0;
  private contacts = new Map<number, ContactHistory>();
  private events: DamageEvent[] = [];

  update(samples: readonly DamageContact[], dt: number, onImpact?: (event: DamageEvent) => void): void {
    this.time += dt;
    const seen = new Set<number>();
    for (const sample of samples) {
      seen.add(sample.obstacle);
      const history = this.contacts.get(sample.obstacle) ?? { armed: true, lastImpact: -Infinity, lastScrape: -Infinity };
      this.contacts.set(sample.obstacle, history);
      const panel = damagePanelAt(sample.localPoint, sample.localNormal);
      const damage = this.panels[panel];
      const event = (kind: DamageEvent['kind'], severity: number): DamageEvent => ({
        obstacle: sample.obstacle, kind, time: this.time, panel, severity, point: { ...sample.point }, normal: { ...sample.normal }, material: sample.material,
      });
      // Require both inward motion and a solver impulse. Support/resting forces alone cannot damage paint.
      if (history.armed && sample.closingSpeed >= DAMAGE.minimumImpactSpeed && sample.impulse > CAR.mass * 0.15 && this.time - history.lastImpact >= DAMAGE.impactCooldown) {
        const severity = clamp((sample.closingSpeed - DAMAGE.minimumImpactSpeed) / (DAMAGE.fullSeveritySpeed - DAMAGE.minimumImpactSpeed));
        this.breakParts(panel, sample);
        const depth = 0.04 + severity * 0.7;
        const nearby = this.strikes.find(s => s.panel === panel &&
          Math.hypot(s.point.x - sample.localPoint.x, s.point.z - sample.localPoint.z) < 0.32);
        if (nearby) nearby.depth = clamp(nearby.depth + depth);
        else {
          this.strikes.push({ panel, point: { ...sample.localPoint }, depth });
          if (this.strikes.length > 16) {
            this.strikes.sort((a, b) => b.depth - a.depth);
            this.strikes.pop();
          }
        }
        this.scrapes.set(panel, { ...sample.localPoint });
        damage.dent = clamp(damage.dent + depth);
        damage.scratch = clamp(damage.scratch + 0.03 + severity * 0.18);
        if (sample.closingSpeed >= DAMAGE.heavyImpactSpeed) {
          const wheel = (sample.localPoint.z < 0 ? 0 : 2) + (sample.localPoint.x < 0 ? 0 : 1);
          this.suspension[wheel] = clamp(this.suspension[wheel]! + severity * 0.65);
        }
        history.armed = false;
        history.lastImpact = this.time;
        const impact = event('impact', severity);
        this.emit(impact);
        onImpact?.(impact);
        this.revision++;
      }
      if (sample.closingSpeed < 0.3) history.armed = true;
      if (sample.tangentSpeed >= DAMAGE.minimumScrapeSpeed && sample.impulse > 0) {
        if (!history.scrape || !this.scrapes.has(panel)) this.scrapes.set(panel, { ...sample.localPoint });
        damage.scratch = clamp(damage.scratch + sample.tangentSpeed * dt * DAMAGE.scratchPerMetre);
        const scrape = event(history.scrape ? 'scrape' : 'scrape-start', clamp(sample.tangentSpeed / 18));
        if (!history.scrape || this.time - history.lastScrape >= DAMAGE.scrapeEventInterval) {
          this.emit(scrape);
          history.lastScrape = this.time;
        }
        history.scrape = scrape;
        this.revision++;
      } else this.endScrape(history);
    }
    for (const [obstacle, history] of this.contacts) {
      if (!seen.has(obstacle)) { this.endScrape(history); this.contacts.delete(obstacle); }
    }
  }

  private emit(event: DamageEvent): void {
    this.events.push(event);
    if (this.events.length > 128) this.events.shift();
  }
  private endScrape(history: ContactHistory): void {
    if (history.scrape) this.emit({ ...history.scrape, kind: 'scrape-end', time: this.time, severity: 0 });
    history.scrape = undefined;
  }
  /** Consume once per simulation tick; share the result with notices and audio. */
  drainEvents(): DamageEvent[] { const events = this.events; this.events = []; return events; }
  pause(): void { for (const history of this.contacts.values()) this.endScrape(history); }
  repair(): void {
    // Discard pending impacts, but stop any scrape a consumer has already started playing.
    this.events = this.events.filter(event => event.kind === 'scrape-end');
    for (const history of this.contacts.values()) this.endScrape(history);
    for (const panel of DAMAGE_PANELS) Object.assign(this.panels[panel], { dent: 0, scratch: 0 });
    this.lostParts.clear();
    this.strikes.length = 0;
    this.scrapes.clear();
    this.suspension.fill(0);
    this.contacts.clear();
    this.revision++;
  }
  get effects() {
    const heavy = (panel: DamagePanel) => clamp((this.panels[panel].dent - 0.2) / 0.8);
    const enabled = this.handlingEnabled;
    const left = this.suspension[0]! + this.suspension[2]!, right = this.suspension[1]! + this.suspension[3]!;
    return {
      power: enabled ? 1 - heavy('front') * DAMAGE.maximumPowerLoss : 1,
      steeringBias: enabled ? (left - right) / 2 * DAMAGE.maximumSteeringBias : 0,
      suspension: this.suspension.map(value => enabled ? 1 - value * DAMAGE.maximumSuspensionLoss : 1),
    };
  }
  get condition(): 'undamaged' | 'cosmetic' | 'heavy' {
    if (DAMAGE_PANELS.some(panel => this.panels[panel].dent > 0.2)) return 'heavy';
    return DAMAGE_PANELS.some(panel => this.panels[panel].dent > 0 || this.panels[panel].scratch > 0) ? 'cosmetic' : 'undamaged';
  }
}

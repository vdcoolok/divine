// The selection pill's motion: travel spring, held lift, acceleration squash
// and glass-to-flat hand-off. Pure math ported from BitChord's GlassPillMotion
// (itself from liquid_glass_easy's LiquidGlassAnimatedNavBar/LensMotion).

export interface PillSize {
  width: number;
  height: number;
}

export interface PillSnapshot {
  position: number;
  liftX: number;
  liftY: number;
  material: number;
  deviation: number;
  glassPresence: number;
  isFlat: boolean;
  bubbleActive: boolean;
}

const TRAVEL_STIFFNESS = 280.0;
const TRAVEL_DAMPING = 31.4;

const LIFT_STIFFNESS = 250.0;
const LIFT_DAMPING_X = 19.0;
const LIFT_DAMPING_Y = 22.1;

const MATERIAL_STIFFNESS = 1000.0;
const MATERIAL_DAMPING = 63.3;

const HANDOVER_START = 0.92;
const HANDOVER_TAU = 0.09;
const GLASS_RETURN_TAU = 0.05;
const FOLLOW_TAU = 0.05;
const SIGN_TAU = 0.25;

const MAX_SUBSTEP = 1 / 240;
const MAX_FRAME_DT = 1 / 30;

function springStep(
  x: number,
  vel: number,
  target: number,
  dt: number,
  stiffness: number,
  damping: number,
): [number, number] {
  let t = Math.max(0, dt);
  let px = x;
  let pv = vel;
  while (t > 0) {
    const step = t > MAX_SUBSTEP ? MAX_SUBSTEP : t;
    const accel = -stiffness * (px - target) - damping * pv;
    pv += accel * step;
    px += pv * step;
    t -= step;
  }
  return [px, pv];
}

function stepLift(
  x: number,
  vel: number,
  target: number,
  dt: number,
  stiffness: number,
  damping: number,
): [number, number] {
  const [nx, nv] = springStep(x, vel, target, dt, stiffness, damping);
  return Math.abs(nx - target) < 0.0008 && Math.abs(nv) < 0.01 ? [target, 0] : [nx, nv];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

class PillSquashModel {
  private history: Array<[number, number]> = [];
  private value = 0;
  public isTracking = false;

  start() {
    this.history = [];
    this.value = 0;
    this.isTracking = true;
  }

  stop() {
    this.isTracking = false;
    this.history = [];
    this.value = 0;
  }

  track(x: number, now: number, dt: number): number {
    if (!this.isTracking) return this.value;
    this.history.push([x, now]);
    const cutoff = now - SAMPLE_WINDOW;
    while (this.history.length && this.history[0][1] < cutoff) this.history.shift();
    const raw = clamp(this.averageAcceleration() * SENSITIVITY, -MAX_DEFORMATION, MAX_DEFORMATION);
    const ease = clamp(dt / RESPONSE_TIME, 0, 1);
    this.value += (raw - this.value) * ease;
    return this.value;
  }

  private averageAcceleration(): number {
    if (this.history.length < 3) return 0;
    const velocities: Array<[number, number]> = [];
    for (let i = 1; i < this.history.length; i++) {
      const dt = this.history[i][1] - this.history[i - 1][1];
      if (dt <= 0) continue;
      velocities.push([
        (this.history[i][0] - this.history[i - 1][0]) / dt,
        (this.history[i][1] + this.history[i - 1][1]) / 2,
      ]);
    }
    if (velocities.length < 2) return 0;
    let total = 0;
    let count = 0;
    for (let i = 1; i < velocities.length; i++) {
      const dt = velocities[i][1] - velocities[i - 1][1];
      if (dt <= 0) continue;
      total += (velocities[i][0] - velocities[i - 1][0]) / dt;
      count++;
    }
    return count === 0 ? 0 : total / count;
  }
}

const SAMPLE_WINDOW = 0.3;
const SENSITIVITY = 0.00007;
const MAX_DEFORMATION = 0.12;
const RESPONSE_TIME = 0.18;

export class GlassPillMotion {
  public position = 0;
  public liftX = 0;
  public liftY = 0;
  public material = 0;
  public deviation = 0;
  public glassPresence = 0;
  public isFlat = true;
  public bubbleActive = false;
  public index: number;
  public stepDp = 0;
  public reduceMotion = false;

  private travelPos: number;
  private travelVel = 0;
  private travelTarget: number;
  private travelFrom: number;
  private travelActive = false;

  private lifted = false;
  private liftXPos = 0;
  private liftXVel = 0;
  private liftYPos = 0;
  private liftYVel = 0;
  private liftPos = 0;
  private liftVel = 0;

  private dragging = false;
  private dragTarget = 0;
  private dragFollow = 0;

  private travelSign = 0;
  private travelSignEased = 0;
  private handover = 1;
  private squash = 0;
  private readonly squashModel = new PillSquashModel();

  private running = false;
  private readonly onChange?: (snapshot: PillSnapshot) => void;

  constructor(initialIndex: number, onChange?: (snapshot: PillSnapshot) => void) {
    this.index = initialIndex;
    this.position = initialIndex;
    this.travelPos = initialIndex;
    this.travelTarget = initialIndex;
    this.travelFrom = initialIndex;
    this.onChange = onChange;
  }

  snapshot(): PillSnapshot {
    return {
      position: this.position,
      liftX: this.liftX,
      liftY: this.liftY,
      material: this.material,
      deviation: this.deviation,
      glassPresence: this.glassPresence,
      isFlat: this.isFlat,
      bubbleActive: this.bubbleActive,
    };
  }

  animateTo(next: number) {
    if (next === this.index) return;
    if (this.reduceMotion) {
      this.snapTo(next);
      return;
    }
    this.index = next;
    this.travelActive = true;
    this.lifted = true;
    this.travelFrom = this.travelPos;
    this.travelTarget = next;
    this.travelSign = this.signOfTravel(this.travelTarget - this.travelFrom);
    this.isFlat = false;
    this.bubbleActive = true;
    this.emit();
    this.start();
  }

  snapTo(target: number) {
    this.index = target;
    this.travelPos = target;
    this.travelTarget = target;
    this.travelFrom = target;
    this.travelVel = 0;
    this.travelActive = false;
    this.dragging = false;
    this.lifted = false;
    this.liftXPos = 0;
    this.liftXVel = 0;
    this.liftYPos = 0;
    this.liftYVel = 0;
    this.liftPos = 0;
    this.liftVel = 0;
    this.handover = 1;
    this.squash = 0;
    this.squashModel.stop();
    this.travelSign = 0;
    this.travelSignEased = 0;
    this.bubbleActive = false;
    this.publish();
    this.isFlat = true;
    this.emit();
  }

  startDrag() {
    this.dragging = true;
    this.travelActive = false;
    this.lifted = !this.reduceMotion;
    this.travelSign = 0;
    this.dragFollow = this.travelPos;
    this.dragTarget = this.travelPos;
    this.travelVel = 0;
    this.isFlat = false;
    this.bubbleActive = true;
    this.emit();
    this.start();
  }

  dragTo(position: number) {
    if (this.dragging) this.dragTarget = position;
  }

  release(next: number) {
    if (!this.dragging) return;
    const from = this.dragFollow;
    this.dragging = false;
    this.index = next;
    if (this.reduceMotion) {
      this.snapTo(next);
      return;
    }
    this.travelActive = true;
    this.travelPos = from;
    this.travelVel = 0;
    this.travelFrom = from;
    this.travelTarget = next;
    this.travelSign = this.signOfTravel(this.travelTarget - this.travelFrom);
    this.emit();
    this.start();
  }

  private emit() {
    this.onChange?.(this.snapshot());
  }

  private start() {
    if (this.running || typeof requestAnimationFrame === "undefined") return;
    this.running = true;
    let last = -1;
    let elapsed = 0;
    const loop = (nowMs: number) => {
      if (!this.running) return;
      const dt = last < 0 ? 0 : Math.min(MAX_FRAME_DT, (nowMs - last) / 1000);
      last = nowMs;
      elapsed += dt;
      const keepGoing = this.tick(dt, elapsed);
      if (!keepGoing) {
        this.running = false;
        return;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  tick(dt: number, now: number): boolean {
    // 1) Travel.
    let travelSettled = true;
    if (this.travelActive) {
      const [p, v] = springStep(
        this.travelPos,
        this.travelVel,
        this.travelTarget,
        dt,
        TRAVEL_STIFFNESS,
        TRAVEL_DAMPING,
      );
      this.travelPos = p;
      this.travelVel = v;
      travelSettled = Math.abs(this.travelPos - this.travelTarget) < 0.003 && Math.abs(this.travelVel) < 0.05;
      if (travelSettled) {
        this.travelPos = this.travelTarget;
        this.travelVel = 0;
      }
    }

    // 2) Under a finger, chase it smoothly.
    if (this.dragging) {
      this.dragFollow += this.reduceMotion
        ? this.dragTarget - this.dragFollow
        : (this.dragTarget - this.dragFollow) * (1 - Math.exp(-dt / FOLLOW_TAU));
    }

    // 3) The lift, held for the journey and released on landing.
    if (!this.dragging && (travelSettled || this.travelProgress() >= HANDOVER_START)) {
      this.lifted = false;
    }
    // The bubble backdrop (page + dock foreground) covers the lifted
    // journey; once the pill starts landing under the tab icon, hand back
    // to the rest backdrop so the icon renders crisply on top.
    if (!this.dragging && !this.lifted) this.bubbleActive = false;
    const liftTarget = this.lifted ? 1 : 0;
    [this.liftXPos, this.liftXVel] = stepLift(
      this.liftXPos,
      this.liftXVel,
      liftTarget,
      dt,
      LIFT_STIFFNESS,
      LIFT_DAMPING_X,
    );
    [this.liftYPos, this.liftYVel] = stepLift(
      this.liftYPos,
      this.liftYVel,
      liftTarget,
      dt,
      LIFT_STIFFNESS,
      LIFT_DAMPING_Y,
    );
    [this.liftPos, this.liftVel] = stepLift(
      this.liftPos,
      this.liftVel,
      liftTarget,
      dt,
      MATERIAL_STIFFNESS,
      MATERIAL_DAMPING,
    );
    const liftSettled = !this.lifted && this.liftXPos === 0 && this.liftYPos === 0 && this.liftPos === 0;

    // 4) The deflation outlives the spring that carried the pill there.
    if (this.travelActive && travelSettled && liftSettled && !this.dragging) {
      this.travelActive = false;
    }

    // 5) Sample the pill where it is drawn this frame.
    const frac = this.dragging ? this.dragFollow : this.travelPos;
    if (this.stepDp > 0) {
      if (!this.squashModel.isTracking) this.squashModel.start();
      this.squash = this.squashModel.track(frac * this.stepDp, now, dt);
      if (this.travelSignEased === 0) {
        this.travelSignEased = this.travelSign;
      } else if (this.travelSignEased !== this.travelSign) {
        this.travelSignEased += (this.travelSign - this.travelSignEased) * (1 - Math.exp(-dt / SIGN_TAU));
        if (Math.abs(this.travelSign - this.travelSignEased) < 0.01) this.travelSignEased = this.travelSign;
      }
      const key = this.travelSignEased;
      if (key !== 0) {
        this.squash = this.squash * (1 - Math.abs(key)) - key * Math.abs(this.squash);
      }
    }

    // 6) The hand-off rides the same landing as the deflation.
    const handoverTarget = this.lifted ? 0 : 1;
    const tau = handoverTarget > this.handover ? HANDOVER_TAU : GLASS_RETURN_TAU;
    this.handover += (handoverTarget - this.handover) * (1 - Math.exp(-dt / tau));
    if (Math.abs(handoverTarget - this.handover) < 0.002) this.handover = handoverTarget;

    const settled =
      !this.travelActive &&
      !this.dragging &&
      liftSettled &&
      Math.abs(this.squash) < 0.0005 &&
      this.handover >= 1;
    if (settled) {
      this.squashModel.stop();
      this.squash = 0;
      this.travelSign = 0;
      this.travelSignEased = 0;
    }
    this.publish();
    this.isFlat = settled;
    this.emit();
    return !settled;
  }

  private publish() {
    this.position = this.dragging ? this.dragFollow : this.travelPos;
    this.liftX = this.liftXPos;
    this.liftY = this.liftYPos;
    this.material = clamp(this.liftPos, 0, 1);
    this.deviation = this.squash;
    this.glassPresence = clamp(1 - this.handover, 0, 1);
  }

  private travelProgress(): number {
    const span = Math.abs(this.travelTarget - this.travelFrom);
    if (span < 1e-6) return 1;
    return clamp(1 - Math.abs(this.travelTarget - this.travelPos) / span, 0, 1);
  }

  private signOfTravel(span: number): number {
    return Math.abs(span) < 1e-6 ? 0 : Math.sign(span);
  }

  liveSize(rest: PillSize, lifted: PillSize): PillSize {
    const w = rest.width + (lifted.width - rest.width) * this.liftX;
    const h = rest.height + (lifted.height - rest.height) * this.liftY;
    return { width: w * (1 + this.deviation), height: h * (1 - this.deviation) };
  }
}

export function rimOf(presence: number): number {
  return clamp((presence - 0.45) / 0.55, 0, 1);
}

export function pullLiftValue(pulled: number, ease: number): number {
  if (pulled <= 0 || ease <= 0) return 0;
  return 0.5 * 2 * ease * (Math.sqrt(1 + pulled / ease) - 1);
}

import * as THREE from 'three';

/** Spherical camera pose: the eye sits `dist` from `target` at `yaw`/`pitch`. */
export interface CameraPose {
  target: THREE.Vector3;
  /** Radians about +Y. yaw 0 puts the eye on the +Z side of the target. */
  yaw: number;
  /** Radians. Positive lifts the eye above the target. */
  pitch: number;
  dist: number;
  /** Vertical field of view, degrees. */
  fov: number;
}

export function poseFromEye(eye: THREE.Vector3, target: THREE.Vector3, fov: number): CameraPose {
  const d = eye.clone().sub(target);
  const dist = d.length();
  return {
    target: target.clone(),
    yaw: Math.atan2(d.x, d.z),
    pitch: Math.asin(THREE.MathUtils.clamp(d.y / dist, -1, 1)),
    dist,
    fov,
  };
}

const MIN_PITCH = -1.25;
const MAX_PITCH = 1.4;
const MIN_DIST = 0.35;
const MAX_DIST = 70;
const MIN_EYE_Y = 0.16;
/** How stiffly the parallax weight follows its switch, 1/s (a critically damped spring: it starts and stops at rest). */
const PARALLAX_RATE = 5.5;
/** The parallax around a choreographed shot: let go of, and given back, too slowly to read as a move. */
const PARALLAX_RATE_DRIVEN = 1.1;

const clonePose = (p: CameraPose): CameraPose => ({ ...p, target: p.target.clone() });

/**
 * Smooth orbit camera: drag to orbit, right-drag / shift-drag / two fingers to pan,
 * wheel or pinch to zoom, eased preset moves, and a gentle pointer parallax that is
 * only alive while a preset asks for it and the user has not taken the camera.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Called the moment the user takes manual control (drag, zoom, pan). */
  onUserMove: (() => void) | null = null;

  private readonly dom: HTMLElement;
  private cur: CameraPose;
  private goal: CameraPose;
  private rate = 3;
  private parallaxOn = false;
  private parallaxW = 0;
  private parallaxV = 0;
  private parallaxRate = PARALLAX_RATE;
  private readonly pointerGoal = new THREE.Vector2();
  private readonly pointer = new THREE.Vector2();
  private readonly pointers = new Map<number, { x: number; y: number; pan: boolean }>();
  private pinchDist = 0;

  private readonly eye = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(dom: HTMLElement, initial: CameraPose) {
    this.dom = dom;
    this.cur = clonePose(initial);
    this.goal = clonePose(initial);
    this.camera = new THREE.PerspectiveCamera(initial.fov, 1, 0.08, 320);
    this.bind();
    this.update(0, 0);
  }

  /** `gentle`: the pointer parallax comes back over a few seconds (for the hand-off at the end of a driven shot). */
  goTo(pose: CameraPose, opts: { parallax?: boolean; immediate?: boolean; gentle?: boolean } = {}): void {
    this.goal = clonePose(pose);
    this.parallaxRate = opts.gentle ? PARALLAX_RATE_DRIVEN : PARALLAX_RATE;
    // take the short way round
    const turns = Math.round((this.cur.yaw - this.goal.yaw) / (Math.PI * 2));
    this.goal.yaw += turns * Math.PI * 2;
    this.parallaxOn = opts.parallax ?? false;
    this.rate = 3.1;
    if (opts.immediate) {
      this.cur = clonePose(this.goal);
      this.parallaxW = this.parallaxOn ? 1 : 0;
      this.parallaxV = 0;
    }
  }

  /** Where the camera is right now (a copy). */
  get pose(): CameraPose {
    return clonePose(this.cur);
  }

  /**
   * Drive the camera directly from a choreographed curve (zero lag; hands off cleanly on user drag).
   * The pointer parallax is let go of over the next few seconds, not dropped: the first driven
   * frame is the frame the viewer was already looking at.
   */
  setDrivenPose(pose: CameraPose): void {
    this.cur = clonePose(pose);
    this.goal = clonePose(pose);
    this.parallaxOn = false;
    this.parallaxRate = PARALLAX_RATE_DRIVEN;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, time: number): void {
    const a = 1 - Math.exp(-dt * this.rate);
    const c = this.cur;
    const g = this.goal;
    c.yaw += (g.yaw - c.yaw) * a;
    c.pitch += (g.pitch - c.pitch) * a;
    c.dist += (g.dist - c.dist) * a;
    c.fov += (g.fov - c.fov) * a;
    c.target.lerp(g.target, a);

    const k = this.parallaxRate;
    this.parallaxV += (k * k * ((this.parallaxOn ? 1 : 0) - this.parallaxW) - 2 * k * this.parallaxV) * dt;
    this.parallaxW = THREE.MathUtils.clamp(this.parallaxW + this.parallaxV * dt, 0, 1);
    this.pointer.lerp(this.pointerGoal, 1 - Math.exp(-dt * 3.2));
    const w = this.parallaxW;

    const yaw = c.yaw - this.pointer.x * 0.03 * w;
    const pitch = THREE.MathUtils.clamp(c.pitch + this.pointer.y * 0.012 * w, MIN_PITCH, MAX_PITCH);
    const cp = Math.cos(pitch);
    this.eye.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp).multiplyScalar(c.dist).add(c.target);

    // Parallax slides the head sideways a little, and a slow breath keeps the frame alive.
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const breath = Math.min(0.045, c.dist * 0.004);
    this.eye.addScaledVector(this.right, this.pointer.x * 0.16 * w + Math.sin(time * 0.35) * breath);
    this.eye.y += -this.pointer.y * 0.05 * w + Math.cos(time * 0.28) * breath * 0.6;
    if (this.eye.y < MIN_EYE_Y) this.eye.y = MIN_EYE_Y;

    this.camera.position.copy(this.eye);
    this.camera.lookAt(c.target);
    if (Math.abs(this.camera.fov - c.fov) > 1e-3) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  private userMoved(): void {
    this.rate = 13;
    this.parallaxRate = PARALLAX_RATE;
    if (this.parallaxOn) this.parallaxOn = false;
    this.onUserMove?.();
  }

  private pan(dx: number, dy: number): void {
    const c = this.cur;
    const perPx = (2 * c.dist * Math.tan(THREE.MathUtils.degToRad(c.fov) / 2)) / Math.max(1, this.dom.clientHeight);
    this.camera.getWorldDirection(this.look);
    this.right.crossVectors(this.look, this.camera.up).normalize();
    this.up.crossVectors(this.right, this.look).normalize();
    this.goal.target.addScaledVector(this.right, -dx * perPx).addScaledVector(this.up, dy * perPx);
    this.goal.target.y = Math.max(0.05, this.goal.target.y);
  }

  private zoom(factor: number): void {
    this.goal.dist = THREE.MathUtils.clamp(this.goal.dist * factor, MIN_DIST, MAX_DIST);
  }

  private bind(): void {
    const dom = this.dom;

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      this.pointerGoal.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    });

    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('pointerdown', (e) => {
      dom.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey });
      if (this.pointers.size === 2) this.pinchDist = this.pinchSpan();
      dom.classList.add('is-dragging');
    });

    dom.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (dx === 0 && dy === 0) return;
      this.userMoved();

      if (this.pointers.size >= 2) {
        const span = this.pinchSpan();
        if (this.pinchDist > 0 && span > 0) this.zoom(this.pinchDist / span);
        this.pinchDist = span;
        this.pan(dx * 0.5, dy * 0.5);
        return;
      }
      if (p.pan) {
        this.pan(dx, dy);
        return;
      }
      this.goal.yaw -= dx * 0.0052;
      this.goal.pitch = THREE.MathUtils.clamp(this.goal.pitch + dy * 0.0042, MIN_PITCH, MAX_PITCH);
    });

    const release = (e: PointerEvent): void => {
      this.pointers.delete(e.pointerId);
      this.pinchDist = 0;
      if (this.pointers.size === 0) dom.classList.remove('is-dragging');
    };
    dom.addEventListener('pointerup', release);
    dom.addEventListener('pointercancel', release);

    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.userMoved();
        const unit = e.deltaMode === 1 ? 32 : 1;
        this.zoom(Math.exp(e.deltaY * unit * (e.ctrlKey ? 0.008 : 0.0011)));
      },
      { passive: false },
    );
  }

  private pinchSpan(): number {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
}

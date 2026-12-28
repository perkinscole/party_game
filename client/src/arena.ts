import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Button, PlayerInfo } from '../../shared/protocol.ts';
import { COOLDOWN_MS } from '../../shared/tuning.ts';
import { Character } from './character.ts';

const STEP = 1 / 60;
const RADIUS = 11;
const WATER_Y = -9;
const RUN_SPEED = 7;
const GRIP = 45; // How hard feet can change speed, in units per second squared.
const FART_KICK = 13;
const FART_SECONDS = 0.28;
const JUMP_SPEED = 10.5;
const PUNCH_REACH = 2.1;
const PUNCH_SPEED = 10;
const PUFFS = 300;
const GAS = new THREE.Color('#a6e84f');
const BLOOD = new THREE.Color('#d3122f');
const TOOTH = new THREE.Color('#fffbe8');

interface Actor {
  info: PlayerInfo;
  body: RAPIER.RigidBody;
  look: Character;
  stick: { x: number; y: number };
  facing: number;
  slideUntil: number;
  gasUntil: number;
  readyAt: Record<Button, number>;
  airborne: boolean;
}

interface Puff { life: number; size: number; color: THREE.Color; heavy: boolean; velocity: THREE.Vector3; position: THREE.Vector3 }

export interface ArenaEvents {
  fell(id: number): void;
  farted(): void;
  swung(): void;
  punched(): void;
  jumped(): void;
  landed(): void;
}

export class Arena {
  static async create(canvas: HTMLCanvasElement, events: ArenaEvents): Promise<Arena> {
    await RAPIER.init();
    return new Arena(canvas, events);
  }

  private world = new RAPIER.World({ x: 0, y: -25, z: 0 });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  private renderer: THREE.WebGLRenderer;
  private actors = new Map<number, Actor>();
  private puffs: Puff[] = [];
  private puffMesh: THREE.InstancedMesh;
  private water!: THREE.Mesh;
  private time = 0;
  private events: ArenaEvents;

  private constructor(canvas: HTMLCanvasElement, events: ArenaEvents) {
    this.events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.scene.background = new THREE.Color('#6d2f6f');

    this.puffMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshToonMaterial({ transparent: true, opacity: 0.75, depthWrite: false }),
      PUFFS,
    );
    this.puffMesh.frustumCulled = false;
    this.puffMesh.count = 0;
    this.scene.add(this.puffMesh);

    this.buildSet();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  /** Adds a player, or updates one after a rejoin. */
  set(info: PlayerInfo): void {
    let actor = this.actors.get(info.id);
    if (!actor) {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().lockRotations().setCcdEnabled(true),
      );
      this.world.createCollider(
        RAPIER.ColliderDesc.capsule(0.35, 0.62).setRestitution(0.7).setFriction(0).setDensity(1), body,
      );
      const look = new Character(info);
      this.scene.add(look.root);
      actor = {
        info, body, look, stick: { x: 0, y: 0 }, facing: 0, slideUntil: 0, gasUntil: 0,
        readyAt: { fart: 0, punch: 0, jump: 0 }, airborne: true,
      };
      this.actors.set(info.id, actor);
      this.drop(actor);
    } else {
      actor.info = info;
      actor.look.update(info);
    }
    if (!info.connected) actor.stick = { x: 0, y: 0 };
  }

  remove(id: number): void {
    const actor = this.actors.get(id);
    if (!actor) return;
    this.world.removeRigidBody(actor.body);
    this.scene.remove(actor.look.root);
    actor.look.dispose();
    this.actors.delete(id);
  }

  move(id: number, x: number, y: number): void {
    const actor = this.actors.get(id);
    if (actor) actor.stick = { x, y };
  }

  press(id: number, button: Button): void {
    const actor = this.actors.get(id);
    if (!actor || this.time < actor.readyAt[button]) return;
    // A little short of the phone's own rest, so network jitter never eats a press.
    actor.readyAt[button] = this.time + COOLDOWN_MS[button] / 1000 - 0.1;
    if (button === 'fart') this.fart(actor);
    else if (button === 'punch') this.punch(actor);
    else this.jump(actor);
  }

  private fart(actor: Actor): void {
    actor.slideUntil = this.time + FART_SECONDS;
    actor.gasUntil = this.time + FART_SECONDS;
    const velocity = actor.body.linvel();
    actor.body.setLinvel({
      x: Math.sin(actor.facing) * FART_KICK, y: velocity.y + 2.5, z: Math.cos(actor.facing) * FART_KICK,
    }, true);
    for (let i = 0; i < 4; i++) this.gas(actor);
    this.events.farted();
  }

  private punch(actor: Actor): void {
    actor.look.punch();
    this.events.swung();
    const at = actor.body.translation();
    for (const other of this.actors.values()) {
      if (other === actor) continue;
      const to = other.body.translation();
      const distance = Math.hypot(to.x - at.x, to.z - at.z) || 0.01;
      const x = (to.x - at.x) / distance;
      const z = (to.z - at.z) / distance;
      if (distance > PUNCH_REACH || Math.abs(to.y - at.y) > 1.5) continue;
      if (x * Math.sin(actor.facing) + z * Math.cos(actor.facing) < 0.45) continue;
      other.body.setLinvel({ x: x * PUNCH_SPEED, y: 4, z: z * PUNCH_SPEED }, true);
      other.slideUntil = this.time + 0.35;
      for (let i = 0; i < 8; i++) this.gore(to, BLOOD, x, z);
      for (let i = 0; i < 2; i++) this.gore(to, TOOTH, x, z);
      this.events.punched();
    }
  }

  private jump(actor: Actor): void {
    if (!this.grounded(actor)) return;
    const velocity = actor.body.linvel();
    actor.body.setLinvel({ x: velocity.x, y: JUMP_SPEED, z: velocity.z }, true);
    actor.airborne = true;
    this.events.jumped();
  }

  private grounded(actor: Actor): boolean {
    const at = actor.body.translation();
    return at.y > 0.5 && at.y < 1.4 && Math.hypot(at.x, at.z) < RADIUS + 0.3;
  }

  run(): void {
    let last = performance.now();
    let owed = 0;
    this.renderer.setAnimationLoop((now) => {
      const passed = Math.min((now - last) / 1000, 0.1);
      last = now;
      owed += passed;
      while (owed >= STEP) {
        this.step();
        owed -= STEP;
      }
      this.draw(passed);
    });
  }

  private step(): void {
    this.time += STEP;
    for (const actor of this.actors.values()) {
      const { body, stick } = actor;
      const at = body.translation();
      const velocity = body.linvel();
      if (at.y < WATER_Y) {
        this.events.fell(actor.info.id);
        this.drop(actor);
        continue;
      }
      if (Math.hypot(stick.x, stick.y) > 0) actor.facing = Math.atan2(stick.x, stick.y);
      if (this.time < actor.gasUntil) this.gas(actor);
      const grounded = this.grounded(actor);
      if (!grounded) actor.airborne = true;
      else if (actor.airborne && velocity.y <= 0.1) {
        actor.airborne = false;
        this.events.landed();
      }
      if (this.time < actor.slideUntil) continue;
      const dx = stick.x * RUN_SPEED - velocity.x;
      const dz = stick.y * RUN_SPEED - velocity.z;
      const change = Math.hypot(dx, dz);
      if (change < 0.001) continue;
      const share = Math.min(1, ((grounded ? GRIP : GRIP / 5) * STEP) / change);
      body.setLinvel({ x: velocity.x + dx * share, y: velocity.y, z: velocity.z + dz * share }, true);
    }
    this.world.timestep = STEP;
    this.world.step();
  }

  private draw(passed: number): void {
    for (const actor of this.actors.values()) {
      const at = actor.body.translation();
      const velocity = actor.body.linvel();
      actor.look.root.position.set(at.x, at.y, at.z);
      actor.look.animate(passed, actor.facing, Math.hypot(velocity.x, velocity.z));
    }
    this.drawPuffs(passed);
    this.water.rotation.z += passed * 1.5;
    this.renderer.render(this.scene, this.camera);
  }

  private drop(actor: Actor): void {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * RADIUS * 0.6;
    actor.slideUntil = 0;
    actor.body.setTranslation({
      x: Math.cos(angle) * distance, y: 9 + Math.random() * 3, z: Math.sin(angle) * distance,
    }, true);
    actor.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** One puff of gas, right where it leaves the body. */
  private gas(actor: Actor): void {
    const at = actor.body.translation();
    const x = -Math.sin(actor.facing);
    const z = -Math.cos(actor.facing);
    const spread = () => (Math.random() - 0.5) * 1.6;
    this.puff({
      life: 1, size: 0.22 + Math.random() * 0.2, color: GAS, heavy: false,
      position: new THREE.Vector3(at.x + x * 0.45, at.y - 0.4, at.z + z * 0.45),
      velocity: new THREE.Vector3(x * 1.5 + spread(), 0.5 + Math.random(), z * 1.5 + spread()),
    });
  }

  private gore(at: { x: number; y: number; z: number }, color: THREE.Color, x: number, z: number): void {
    const spread = () => (Math.random() - 0.5) * 5;
    this.puff({
      life: 1, size: 0.1 + Math.random() * 0.13, color, heavy: true,
      position: new THREE.Vector3(at.x, at.y + 0.5, at.z),
      velocity: new THREE.Vector3(x * 3 + spread(), 4 + Math.random() * 4, z * 3 + spread()),
    });
  }

  private puff(puff: Puff): void {
    if (this.puffs.length >= PUFFS) this.puffs.shift();
    this.puffs.push(puff);
  }

  private drawPuffs(passed: number): void {
    const matrix = new THREE.Matrix4();
    this.puffs = this.puffs.filter((p) => (p.life -= passed * 1.1) > 0);
    this.puffs.forEach((p, i) => {
      if (p.heavy) p.velocity.y -= 22 * passed;
      else p.velocity.multiplyScalar(1 - passed * 2);
      p.position.addScaledVector(p.velocity, passed);
      // Gas is visible from the first frame, swells, then fades to nothing.
      const swell = p.heavy ? 1 : Math.min(1, p.life * 2.5) * (2.1 - p.life);
      const size = p.size * swell;
      this.puffMesh.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(p.position));
      this.puffMesh.setColorAt(i, p.color);
    });
    this.puffMesh.count = this.puffs.length;
    this.puffMesh.instanceMatrix.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  /** A plate floating over a giant toilet. */
  private buildSet(): void {
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#8a5a9a', 1.15));
    const sun = new THREE.DirectionalLight('#fff3d6', 1.9);
    sun.position.set(8, 22, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, far: 50 });
    this.scene.add(sun);

    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(RADIUS, RADIUS - 0.6, 1, 64),
      [
        new THREE.MeshToonMaterial({ color: '#e8577a' }),
        new THREE.MeshToonMaterial({ map: tiles() }),
        new THREE.MeshToonMaterial({ color: '#a33355' }),
      ],
    );
    plate.position.y = -0.5;
    plate.receiveShadow = true;
    this.scene.add(plate);
    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.5, RADIUS).setTranslation(0, -0.5, 0).setFriction(0),
    );

    const profile = [[5, -12], [7, -10], [11, -7], [15, -4], [17, -2], [19.5, -1.6], [20, -2.6], [18.5, -4], [13, -12]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const bowl = new THREE.Mesh(
      new THREE.LatheGeometry(profile, 64),
      new THREE.MeshToonMaterial({ color: '#d9dcea', side: THREE.DoubleSide }),
    );
    this.scene.add(bowl);

    this.water = new THREE.Mesh(
      new THREE.CircleGeometry(8.7, 48), new THREE.MeshBasicMaterial({ map: swirl() }),
    );
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = WATER_Y + 0.4;
    this.scene.add(this.water);
  }

  private resize(): void {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    // Pull back on narrow windows so the whole plate stays in view.
    const back = Math.max(1, 1.6 / this.camera.aspect);
    this.camera.position.set(0, 21 * back, 22 * back);
    this.camera.lookAt(0, -0.5, 0.5);
    this.camera.updateProjectionMatrix();
  }
}

function paint(size: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function tiles(): THREE.CanvasTexture {
  return paint(1024, (ctx) => {
    const n = 12;
    const size = 1024 / n;
    for (let x = 0; x < n; x++) {
      for (let y = 0; y < n; y++) {
        ctx.fillStyle = (x + y) % 2 ? '#ffe9c9' : '#f7c7a3';
        ctx.fillRect(x * size, y * size, size, size);
      }
    }
    ctx.strokeStyle = '#e8577a';
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.arc(512, 512, 495, 0, Math.PI * 2);
    ctx.stroke();
  });
}

function swirl(): THREE.CanvasTexture {
  return paint(512, (ctx) => {
    ctx.fillStyle = '#4fb7c9';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#a8ecf0';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 4; arm++) {
      ctx.beginPath();
      for (let t = 0; t <= 1; t += 0.02) {
        const angle = arm * (Math.PI / 2) + t * 4;
        ctx.lineTo(256 + Math.cos(angle) * t * 250, 256 + Math.sin(angle) * t * 250);
      }
      ctx.stroke();
    }
  });
}

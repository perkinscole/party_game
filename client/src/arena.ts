import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { BoardState, Button, Duel, PlayerInfo } from '../../shared/protocol.ts';
import { COOLDOWN_MS, FULL_CHARGE_MS, SOIL_MS } from '../../shared/tuning.ts';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BoardView, SIZE } from './board.ts';
import type { BoardEvents, MoveScene } from './board.ts';
import { Character } from './character.ts';
import { buildSets, RADIUS, seat } from './sets.ts';
import type { Set3D, Setting } from './sets.ts';

const STEP = 1 / 60;
const RUN_SPEED = 7;
const GRIP = 45; // How hard feet can change speed, in units per second squared.
const JUMP_SPEED = 10.5;
const PUNCH_REACH = 2.1;
const PUNCH_SPEED = 10;
const PUFFS = 320;
const GOO = { gas: '#a6e84f', soil: '#7a4a1e', blood: '#d3122f', tooth: '#fffbe8' };

// A brawl's plate holds its size, shrinks to a dinner plate, then vanishes.
const HOLD_S = 6;
const SHRUNK_S = 50;
const GONE_S = 62;
const SMALL_RADIUS = 2.4;
const COUNTDOWN_S = 3;
const DUNK_CREDIT_S = 4; // How long after a hit a fall still counts for the hitter.

interface Actor {
  info: PlayerInfo;
  body: RAPIER.RigidBody;
  look: Character;
  stick: { x: number; y: number };
  facing: number;
  /** Until then the player flies and cannot steer. */
  slideUntil: number;
  /** Flying under their own gas, so they knock over whoever they touch. */
  ramming: boolean;
  gasUntil: number;
  readyAt: { punch: number; jump: number };
  airborne: boolean;
  chargeFrom: number | null;
  soiledUntil: number;
  hitBy: { id: number; at: number } | null;
  alive: boolean;
  brain: { nextThought: number; letGoAt: number };
}

interface Brawl {
  round: number;
  startAt: number;
  startRadius: number;
  /** First to die comes first. */
  dead: number[];
  dunks: Map<number, number>;
  count: number;
  /** When to report the result, once it is decided. */
  overAt: number;
}

interface Puff {
  life: number; size: number; color: THREE.Color; heavy: boolean;
  velocity: THREE.Vector3; position: THREE.Vector3;
}

/** Busy guests stare at their phones, and happy ones hop. */
export type Mood = 'busy' | 'idle' | 'happy';

export interface ArenaEvents extends BoardEvents {
  fell(id: number): void;
  farted(power: number): void;
  hit(): void;
  swung(): void;
  jumped(): void;
  landed(): void;
  banner(text: string, ms?: number): void;
  over(order: number[], dunks: [number, number][]): void;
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
  private composer: EffectComposer;
  private bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.45, 1);
  /** Neon glow. Turn it off if the computer struggles. */
  glow = true;
  private actors = new Map<number, Actor>();
  private puffs: Puff[] = [];
  private puffMesh: THREE.InstancedMesh;
  private sets = buildSets();
  private view: BoardView;
  private setting: Setting = 'island';
  private skyLight = new THREE.HemisphereLight();
  private sunLight = new THREE.DirectionalLight();
  /** How each dinner guest behaves. */
  private moods = new Map<number, Mood>();
  private floor!: RAPIER.Collider;
  private radius = RADIUS;
  /** True while a card covers the arena, so bots do not fight behind it. */
  quiet = false;
  private current: Brawl | null = null;
  private lastCount = 0;
  private time = 0;
  /** From 0 for the whole board to 1 for the slapping ring. */
  private zoom = 0;
  private events: ArenaEvents;

  private constructor(canvas: HTMLCanvasElement, events: ArenaEvents) {
    this.events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.composer = new EffectComposer(
      this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }),
    );
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.puffMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshPhongMaterial({ transparent: true, opacity: 0.85, depthWrite: false, shininess: 90 }),
      PUFFS,
    );
    this.puffMesh.frustumCulled = false;
    this.puffMesh.count = 0;
    this.scene.add(this.puffMesh);

    this.view = new BoardView(this.sets.board, this.scene, events);
    this.buildStage();
    this.go('island');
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
        info, body, look, stick: { x: 0, y: 0 }, facing: 0, slideUntil: 0, ramming: false,
        gasUntil: 0, readyAt: { punch: 0, jump: 0 }, airborne: true,
        chargeFrom: null, soiledUntil: 0, hitBy: null, alive: true, brain: { nextThought: 0, letGoAt: 0 },
      };
      this.actors.set(info.id, actor);
      // Someone who joins during a brawl waits for the next round.
      if (this.current || this.setting === 'dinner' || this.setting === 'board') this.bench(actor);
      else this.drop(actor);
    } else {
      actor.info = info;
      actor.look.update(info);
    }
    if (!info.connected) {
      actor.stick = { x: 0, y: 0 };
      actor.chargeFrom = null;
    }
  }

  remove(id: number): void {
    const actor = this.actors.get(id);
    if (!actor) return;
    this.world.removeRigidBody(actor.body);
    this.scene.remove(actor.look.root);
    actor.look.dispose();
    this.actors.delete(id);
    this.view.remove(id);
    if (this.current && actor.alive) this.current.dead.push(id);
  }

  move(id: number, x: number, y: number): void {
    const actor = this.actors.get(id);
    if (actor) actor.stick = { x, y };
  }

  button(id: number, button: Button, down: boolean): void {
    const actor = this.actors.get(id);
    if (!actor) return;
    if (this.setting === 'board') {
      if (down && button === 'punch') this.slap(actor);
      return;
    }
    if (!actor.alive) {
      if (down) this.events.farted(Math.random() * 0.5); // The dead may heckle.
      return;
    }
    if (button !== 'fart') {
      if (!down || this.frozen() || this.time < actor.soiledUntil || this.time < actor.readyAt[button]) return;
      // A little short of the phone's own rest, so network jitter never eats a press.
      actor.readyAt[button] = this.time + COOLDOWN_MS[button] / 1000 - 0.1;
      if (button === 'punch') this.punch(actor);
      else this.jump(actor);
      return;
    }
    if (down) {
      if (this.time >= actor.soiledUntil) actor.chargeFrom ??= this.time;
    } else if (actor.chargeFrom !== null) {
      const power = Math.min(1, (this.time - actor.chargeFrom) / (FULL_CHARGE_MS / 1000));
      actor.chargeFrom = null;
      if (!this.frozen()) this.launch(actor, power);
    }
  }

  /** One slap in a duel on the board. */
  private slap(actor: Actor): void {
    actor.look.punch();
    this.events.hit();
    const pose = this.view.pose(actor.info.id);
    if (!pose) return;
    const x = Math.sin(pose.facing);
    const z = Math.cos(pose.facing);
    const at = { x: pose.x + x * 1.1, y: pose.y, z: pose.z + z * 1.1 };
    for (let i = 0; i < 3; i++) this.puff(at, i ? GOO.blood : GOO.tooth, x, z, 0.22, true);
  }

  private punch(actor: Actor): void {
    actor.look.punch();
    this.events.swung();
    const at = actor.body.translation();
    for (const other of this.actors.values()) {
      if (other === actor || !other.alive) continue;
      const to = other.body.translation();
      const distance = Math.hypot(to.x - at.x, to.z - at.z) || 0.01;
      const x = (to.x - at.x) / distance;
      const z = (to.z - at.z) / distance;
      if (distance > PUNCH_REACH || Math.abs(to.y - at.y) > 1.5) continue;
      if (x * Math.sin(actor.facing) + z * Math.cos(actor.facing) < 0.45) continue;
      this.knock(other, actor, x, z, PUNCH_SPEED);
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
    return at.y > 0.5 && at.y < 1.4 && Math.hypot(at.x, at.z) < this.radius + 0.3;
  }

  private get set3d(): Set3D {
    return this.sets[this.setting];
  }

  /** Moves everyone to another place. */
  private go(setting: Setting): void {
    this.setting = setting;
    if (setting !== 'board') this.view.leave();
    for (const [name, set] of Object.entries(this.sets)) set.group.visible = name === setting;
    const { background, sky, sun } = this.set3d;
    this.scene.background = new THREE.Color(background);
    this.skyLight.color.set(sky[0]);
    this.skyLight.groundColor.set(sky[1]);
    this.skyLight.intensity = sky[2];
    this.sunLight.color.set(sun[0]);
    this.sunLight.intensity = sun[1];
    this.puffs = [];
    this.resize();
  }

  /** A small picture of an empty place, for the main menu. */
  snapshot(setting: Setting): string {
    const before = this.setting;
    this.go(setting);
    for (const actor of this.actors.values()) actor.look.root.visible = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(480, 270, false);
    this.camera.clearViewOffset();
    this.camera.aspect = 480 / 270;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    const picture = this.renderer.domElement.toDataURL('image/jpeg', 0.85);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    for (const actor of this.actors.values()) actor.look.root.visible = actor.alive;
    this.go(before);
    return picture;
  }

  /** Everyone runs free and respawns forever on a full plate. */
  roam(setting: 'island' | 'bathroom'): void {
    const moved = this.setting !== setting;
    if (moved) this.go(setting);
    this.current = null;
    this.setRadius(RADIUS);
    this.set3d.setBlood(0);
    for (const actor of this.actors.values()) {
      if (moved || !actor.alive) this.drop(actor);
    }
  }

  /** Everyone sits down at the long table. */
  dinner(moods: Map<number, Mood>): void {
    this.moods = moods;
    if (this.setting === 'dinner') return;
    this.current = null;
    this.go('dinner');
    for (const actor of this.actors.values()) this.bench(actor);
  }

  /** Everyone stands, hops or slaps on the board. */
  board(state: BoardState, move: MoveScene | null, duels: Duel[]): void {
    if (this.setting !== 'board') {
      this.current = null;
      this.go('board');
      for (const actor of this.actors.values()) this.bench(actor);
    }
    this.view.update(state, move, duels);
  }

  brawl(ids: number[], round: number, rounds: number): void {
    if (this.setting !== 'bathroom') this.go('bathroom');
    const startRadius = Math.min(RADIUS, 6 + ids.length * 0.34);
    this.current = {
      round, startAt: this.time + COUNTDOWN_S, startRadius, dead: [], dunks: new Map(), count: 0, overAt: 0,
    };
    this.lastCount = 0;
    this.setRadius(startRadius);
    this.set3d.setBlood(0);
    for (const actor of this.actors.values()) {
      const place = ids.indexOf(actor.info.id);
      if (place < 0) {
        this.bench(actor);
        continue;
      }
      this.current.count++;
      const angle = (place / ids.length) * Math.PI * 2;
      this.reset(actor);
      actor.facing = angle + Math.PI;
      actor.body.setTranslation({
        x: Math.sin(angle) * startRadius * 0.7, y: 1.1, z: Math.cos(angle) * startRadius * 0.7,
      }, true);
    }
    if (rounds > 1) this.events.banner(`Round ${round} of ${rounds}`, 1000);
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

  private frozen(): boolean {
    return this.current !== null && this.time < this.current.startAt;
  }

  private step(): void {
    this.time += STEP;
    if (this.current) this.runBrawl(this.current);
    const frozen = this.frozen();
    for (const actor of this.actors.values()) {
      if (!actor.alive) continue;
      const { body } = actor;
      const at = body.translation();
      if (at.y < this.set3d.waterY) {
        this.flush(actor);
        continue;
      }
      if (frozen) continue;
      if (actor.info.bot) this.think(actor, at);
      const { stick } = actor;
      if (actor.chargeFrom !== null && this.time - actor.chargeFrom > SOIL_MS / 1000) this.soil(actor);
      if (Math.hypot(stick.x, stick.y) > 0) actor.facing = Math.atan2(stick.x, stick.y);
      const velocity = body.linvel();
      const grounded = this.grounded(actor);
      if (!grounded) actor.airborne = true;
      else if (actor.airborne && velocity.y <= 0.1) {
        actor.airborne = false;
        if (!this.quiet) this.events.landed();
      }
      if (this.time < actor.gasUntil) this.gas(actor, 1);
      if (this.time < actor.slideUntil) {
        if (actor.ramming) this.ram(actor);
        continue;
      }
      actor.ramming = false;

      const speed = this.time < actor.soiledUntil ? 0
        : actor.chargeFrom !== null ? RUN_SPEED * 0.5 : RUN_SPEED;
      const dx = stick.x * speed - velocity.x;
      const dz = stick.y * speed - velocity.z;
      const change = Math.hypot(dx, dz);
      if (change < 0.001) continue;
      const share = Math.min(1, ((grounded ? GRIP : GRIP / 5) * STEP) / change);
      body.setLinvel({ x: velocity.x + dx * share, y: velocity.y, z: velocity.z + dz * share }, true);
    }
    this.world.timestep = STEP;
    this.world.step();
  }

  private launch(actor: Actor, power: number): void {
    const x = Math.sin(actor.facing);
    const z = Math.cos(actor.facing);
    const speed = 7 + power * 10;
    actor.body.setLinvel({ x: x * speed, y: 1.5 + power * 2, z: z * speed }, true);
    actor.slideUntil = this.time + 0.18 + power * 0.17;
    actor.ramming = true;
    const at = actor.body.translation();
    actor.gasUntil = actor.slideUntil;
    this.gas(actor, 3 + Math.round(power * 6));
    this.events.farted(power);

    // The blast shoves whoever stands behind.
    const reach = 2.2 + power * 1.8;
    for (const other of this.actors.values()) {
      if (other === actor || !other.alive) continue;
      const to = other.body.translation();
      const dx = to.x - at.x;
      const dz = to.z - at.z;
      const distance = Math.hypot(dx, dz) || 0.01;
      if (distance > reach || Math.abs(to.y - at.y) > 2) continue;
      if ((dx * -x + dz * -z) / distance < 0.35) continue;
      this.knock(other, actor, dx / distance, dz / distance, (4 + power * 9) * (1 - distance / (reach * 1.6)));
    }
  }

  /** Whoever a flying player touches takes most of their speed. */
  private ram(actor: Actor): void {
    const at = actor.body.translation();
    const velocity = actor.body.linvel();
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed < 4) return;
    for (const other of this.actors.values()) {
      if (other === actor || !other.alive) continue;
      const to = other.body.translation();
      const dx = to.x - at.x;
      const dz = to.z - at.z;
      const distance = Math.hypot(dx, dz) || 0.01;
      if (distance > 1.42 || Math.abs(to.y - at.y) > 1.6) continue;
      if (dx * velocity.x + dz * velocity.z <= 0) continue;
      actor.ramming = false;
      actor.body.setLinvel({ x: velocity.x * 0.3, y: velocity.y, z: velocity.z * 0.3 }, true);
      this.knock(other, actor, dx / distance, dz / distance, speed * 0.95);
      return;
    }
  }

  private knock(actor: Actor, by: Actor, x: number, z: number, speed: number): void {
    actor.body.setLinvel({ x: x * speed, y: 2, z: z * speed }, true);
    actor.slideUntil = this.time + 0.32;
    actor.ramming = false;
    actor.hitBy = { id: by.info.id, at: this.time };
    const at = actor.body.translation();
    for (let i = 0; i < speed * 0.7; i++) this.puff(at, GOO.blood, x, z, 0.3, true);
    for (let i = 0; i < speed / 5; i++) this.puff(at, GOO.tooth, x, z, 0.28, true);
    this.events.hit();
  }

  private soil(actor: Actor): void {
    actor.chargeFrom = null;
    actor.soiledUntil = this.time + 1.5;
    const at = actor.body.translation();
    for (let i = 0; i < 12; i++) this.puff(at, GOO.soil, 0, 0, 0.7);
    this.events.farted(1);
    this.events.banner(`${actor.info.name} soiled themselves`);
  }

  /** Someone hit the water. */
  private flush(actor: Actor): void {
    const { id, name } = actor.info;
    const at = actor.body.translation();
    for (let i = 0; i < 16; i++) this.puff({ ...at, y: this.set3d.waterY + 1 }, this.set3d.splash, 0, 0, 0.7, true);
    this.events.fell(id);
    const brawl = this.current;
    if (!brawl) {
      this.drop(actor);
      return;
    }
    this.bench(actor);
    brawl.dead.push(id);
    this.set3d.setBlood(brawl.dead.length / brawl.count);
    const hit = actor.hitBy;
    const killer = hit && this.time - hit.at < DUNK_CREDIT_S && hit.id !== id ? this.actors.get(hit.id) : undefined;
    if (killer) {
      brawl.dunks.set(killer.info.id, (brawl.dunks.get(killer.info.id) ?? 0) + 1);
      this.events.banner(`${killer.info.name} flushed ${name}`);
    } else {
      this.events.banner(`${name} went down the toilet`);
    }
  }

  private runBrawl(brawl: Brawl): void {
    const elapsed = this.time - brawl.startAt;
    if (elapsed < 0) {
      const count = Math.ceil(-elapsed);
      if (count !== this.lastCount && -elapsed < 2) this.events.banner(String(count), 900);
      this.lastCount = count;
      return;
    }
    if (this.lastCount) {
      this.lastCount = 0;
      this.events.banner('GO!', 700);
    }

    const { startRadius } = brawl;
    if (elapsed > SHRUNK_S) {
      this.setRadius(Math.max(0.05, SMALL_RADIUS * (1 - (elapsed - SHRUNK_S) / (GONE_S - SHRUNK_S))));
    } else if (elapsed > HOLD_S) {
      this.setRadius(startRadius - (startRadius - SMALL_RADIUS) * ((elapsed - HOLD_S) / (SHRUNK_S - HOLD_S)));
    }

    const alive = [...this.actors.values()].filter((a) => a.alive);
    if (!brawl.overAt && alive.length <= 1) {
      brawl.overAt = this.time + 2.5;
      const winner = alive[0]?.info ?? this.actors.get(brawl.dead.at(-1)!)?.info;
      // Let the last flush be read before the winner is named.
      setTimeout(() => {
        if (this.current === brawl && winner) this.events.banner(`${winner.name} wins the round!`, 2000);
      }, 700);
    } else if (brawl.overAt && this.time > brawl.overAt) {
      brawl.overAt = Infinity;
      const order = [...alive.map((a) => a.info.id), ...brawl.dead.toReversed()];
      this.events.over([...new Set(order)], [...brawl.dunks]);
    }
  }

  /** Bots chase the nearest player, keep off the edge and fart at people. */
  private think(actor: Actor, at: { x: number; z: number }): void {
    const { brain } = actor;
    if (!this.quiet && actor.chargeFrom !== null && this.time >= brain.letGoAt) this.button(actor.info.id, 'fart', false);
    if (this.quiet) {
      actor.stick = { x: 0, y: 0 };
      actor.chargeFrom = null;
      return;
    }
    if (this.time < brain.nextThought) return;
    brain.nextThought = this.time + 0.18 + Math.random() * 0.25;

    let target = { x: 0, z: 0 };
    let near = Infinity;
    if (Math.hypot(at.x, at.z) < this.radius * 0.68) {
      for (const other of this.actors.values()) {
        if (other === actor || !other.alive) continue;
        const to = other.body.translation();
        const distance = Math.hypot(to.x - at.x, to.z - at.z);
        if (distance < near) {
          near = distance;
          target = to;
        }
      }
    }
    const angle = Math.atan2(target.x - at.x, target.z - at.z) + (Math.random() - 0.5) * 0.7;
    actor.stick = { x: Math.sin(angle) * 0.75, y: Math.cos(angle) * 0.75 };
    if (near < PUNCH_REACH && Math.random() < 0.3) {
      actor.facing = angle;
      this.button(actor.info.id, 'punch', true);
    }
    if (near < 4.5 && actor.chargeFrom === null && Math.random() < 0.35) {
      this.button(actor.info.id, 'fart', true);
      // Now and then a bot holds on too long.
      brain.letGoAt = this.time + (Math.random() < 0.05 ? 9 : 0.2 + Math.random() * 0.9);
    }
  }

  private setRadius(radius: number): void {
    this.radius = radius;
    this.floor.setRadius(radius);
    this.set3d.plate?.scale.set(radius / RADIUS, 1, radius / RADIUS);
  }

  private draw(passed: number): void {
    if (this.setting === 'dinner') this.drawGuests(passed);
    if (this.setting === 'board') this.drawBoard(passed);
    for (const actor of this.actors.values()) {
      if (!actor.alive) continue;
      const at = actor.body.translation();
      const velocity = actor.body.linvel();
      const swell = actor.chargeFrom === null ? 0
        : Math.min(1.5, (this.time - actor.chargeFrom) / (FULL_CHARGE_MS / 1000));
      actor.look.root.position.set(at.x, at.y, at.z);
      actor.look.animate(passed, actor.facing, Math.hypot(velocity.x, velocity.z), swell);
    }
    this.drawPuffs(passed);
    this.set3d.tick(passed, this.time);
    if (this.glow) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  private drawBoard(passed: number): void {
    this.view.tick(passed, performance.now());
    for (const actor of this.actors.values()) {
      const pose = this.view.pose(actor.info.id);
      actor.look.root.visible = Boolean(pose);
      if (!pose) continue;
      actor.look.root.position.set(pose.x, pose.y, pose.z);
      actor.look.root.scale.setScalar(SIZE);
      actor.look.animate(passed, pose.facing, pose.speed, 0);
      actor.look.liftName(pose.lift);
    }
    // Lean in for a slapping.
    this.zoom += ((this.view.dueling ? 1 : 0) - this.zoom) * Math.min(1, passed * 3);
    this.aim();
  }

  private drawGuests(passed: number): void {
    const guests = [...this.actors.values()];
    guests.forEach((actor, i) => {
      const mood = this.moods.get(actor.info.id) ?? 'idle';
      const [x, y, z] = seat(i, guests.length);
      const hop = mood === 'happy' ? Math.abs(Math.sin(this.time * 7 + i)) * 0.7 : 0;
      actor.look.root.visible = true;
      actor.look.root.position.set(x, y + hop, z);
      actor.look.root.scale.setScalar(1);
      actor.look.animate(passed, 0, 0, 0);
      actor.look.nod(mood === 'busy' ? 0.42 + Math.sin(this.time * 5 + i * 2) * 0.05 : 0);
      // Neighbors' names take turns being high and low, so they do not overlap.
      actor.look.liftName(guests.length > 8 && i % 2 ? 0.6 : 0);
    });
  }

  private reset(actor: Actor): void {
    actor.alive = true;
    actor.slideUntil = 0;
    actor.ramming = false;
    actor.gasUntil = 0;
    actor.airborne = true;
    actor.chargeFrom = null;
    actor.soiledUntil = 0;
    actor.hitBy = null;
    actor.look.root.visible = true;
    actor.look.root.scale.setScalar(1);
    actor.look.liftName(0);
    actor.body.setEnabled(true);
    actor.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Drops a player from the sky onto the plate. */
  private drop(actor: Actor): void {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * this.radius * 0.6;
    this.reset(actor);
    actor.body.setTranslation({
      x: Math.cos(angle) * distance, y: 9 + Math.random() * 3, z: Math.sin(angle) * distance,
    }, true);
  }

  /** Takes a player off the plate until the next round. */
  private bench(actor: Actor): void {
    actor.alive = false;
    actor.chargeFrom = null;
    actor.look.root.visible = false;
    actor.body.setEnabled(false);
  }

  /** Gas leaves from right behind the player, wherever they are by now. */
  private gas(actor: Actor, count: number): void {
    const at = actor.body.translation();
    for (let i = 0; i < count; i++) this.puff(at, GOO.gas, -Math.sin(actor.facing), -Math.cos(actor.facing), 0.5);
  }

  private puff(
    at: { x: number; y: number; z: number }, color: string, x: number, z: number, size: number, heavy = false,
  ): void {
    if (this.puffs.length >= PUFFS) this.puffs.shift();
    const spread = () => (Math.random() - 0.5) * (heavy ? 5 : 1.6);
    const push = heavy ? 3 : 1.5;
    this.puffs.push({
      life: 1,
      size: size * (0.4 + Math.random() * 0.5),
      color: new THREE.Color(color),
      heavy,
      position: new THREE.Vector3(at.x + x * 0.45, at.y + (heavy ? 0.5 : -0.4), at.z + z * 0.45),
      velocity: new THREE.Vector3(
        x * push + spread(), (heavy ? 4 : 0.5) + Math.random() * (heavy ? 4 : 1), z * push + spread(),
      ),
    });
  }

  private drawPuffs(passed: number): void {
    const matrix = new THREE.Matrix4();
    this.puffs = this.puffs.filter((p) => (p.life -= passed * 1.1) > 0);
    this.puffs.forEach((p, i) => {
      if (p.heavy) p.velocity.y -= 22 * passed;
      else p.velocity.multiplyScalar(1 - passed * 2);
      p.position.addScaledVector(p.velocity, passed);
      // Gas is visible from the first frame, swells, then fades to nothing.
      const size = p.heavy ? p.size : p.size * Math.min(1, p.life * 2.5) * (2.1 - p.life);
      this.puffMesh.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(p.position));
      this.puffMesh.setColorAt(i, p.color);
    });
    this.puffMesh.count = this.puffs.length;
    this.puffMesh.instanceMatrix.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  private buildStage(): void {
    for (const set of Object.values(this.sets)) this.scene.add(set.group);
    const { sunLight } = this;
    sunLight.position.set(8, 22, 10);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    Object.assign(sunLight.shadow.camera, { left: -20, right: 20, top: 15, bottom: -15, far: 60 });
    this.scene.add(this.skyLight, sunLight);
    this.floor = this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.5, RADIUS).setTranslation(0, -0.5, 0).setFriction(0),
    );
  }

  private resize(): void {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(innerWidth, innerHeight);
    // The glow is blurry anyway, so half the size looks the same and costs a quarter.
    this.bloom.setSize(innerWidth / 2, innerHeight / 2);
    this.camera.aspect = innerWidth / innerHeight;
    this.aim();
    this.camera.updateProjectionMatrix();
  }

  private aim(): void {
    // Pull back on narrow windows so the whole plate stays in view.
    const back = Math.max(1, 1.6 / this.camera.aspect);
    const { at, look } = this.set3d.camera;
    const near = this.setting === 'board' ? 1 - this.zoom * 0.42 : 1;
    this.camera.position.set(at[0], at[1] * back * near, at[2] * back * near);
    this.camera.lookAt(...look);
    // The list of players covers the right side of the board, so slide the board out from under it.
    if (this.setting === 'board') this.camera.setViewOffset(innerWidth, innerHeight, innerWidth * 0.095, 0, innerWidth, innerHeight);
    else this.camera.clearViewOffset();
  }
}

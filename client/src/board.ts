// The board: a loop of spaces inside a giant body, and the people hopping along it.
import * as THREE from 'three';
import { HIT_MS, ITEM_MS, SPACES, STEP_MS, walkFrom } from '../../shared/board.ts';
import type { Space } from '../../shared/board.ts';
import type { BoardMove, BoardState, Duel, ItemUse } from '../../shared/protocol.ts';
import { dollars } from '../../shared/money.ts';
import { add, chrome, gloss, matte, neon, paint, repeat } from './look.ts';
import type { Set3D } from './sets.ts';

export const SIZE = 0.95; // Everyone is a little smaller here, so that 15 fit.
const FEET = 0.8 * SIZE; // How far a character's middle is above its soles.
const TOP = 0.3; // The top of the spaces.
const STAGE_Y = 0.55;

export const SPACE_COLORS: Record<Space, string> = {
  start: '#ffffff', cash: '#3dff6e', loss: '#ff3344', slap: '#ff9a1f', gut: '#c04dff', shop: '#27d3ff',
};
const SPACE_SIGNS: Record<Space, string> = {
  start: 'GO', cash: '+$', loss: '−$', slap: 'SLAP', gut: '?', shop: 'SHOP',
};

/** The middle of every space, the same distance apart. The start is at the back, by the mouth. */
const POINTS: THREE.Vector3[] = (() => {
  const loop: THREE.Vector3[] = [];
  for (let i = 0; i < 200; i++) {
    const angle = (i / 200) * Math.PI * 2 - Math.PI / 2;
    const r = 1 + 0.1 * Math.cos(angle * 6 + 0.4);
    loop.push(new THREE.Vector3(Math.cos(angle) * 15 * r, 0, Math.sin(angle) * 8.6 * r));
  }
  return new THREE.CatmullRomCurve3(loop, true).getSpacedPoints(SPACES.length).slice(0, SPACES.length);
})();

export interface BoardSet extends Set3D {
  /** Puts the kidneys for sale on these spaces. */
  setKidneys(spaces: number[]): void;
}

export function boardSet(): BoardSet {
  const group = new THREE.Group();

  const flesh = repeat(paint(512, 512, (ctx) => {
    ctx.fillStyle = '#5a1230';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = i % 2 ? 'rgb(150 34 74 / .35)' : 'rgb(40 6 26 / .35)';
      ctx.beginPath();
      ctx.arc((i * 197) % 512, (i * 331) % 512, 20 + (i * 13) % 40, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#8a1f63';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      for (let x = 0; x <= 512; x += 16) ctx.lineTo(x, i * 86 + 40 + Math.sin((x / 512) * Math.PI * 4 + i) * 24);
      ctx.stroke();
    }
  }), 5, 4);
  const floor = add(group, new THREE.PlaneGeometry(130, 90), gloss('#ffffff', { map: flesh, reflectivity: 0.05 }), 0, -1.1, 0);
  floor.rotation.x = -Math.PI / 2;

  // The gut that the spaces ride on.
  const gut = new THREE.CatmullRomCurve3(POINTS.map((p) => new THREE.Vector3(p.x, -0.75, p.z)), true);
  add(group, new THREE.TubeGeometry(gut, 280, 0.8, 12, true), gloss('#e0587f', { reflectivity: 0.12 }));
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.82, 0.09, 8, 20), matte('#a12c55'), 112);
  const ringAt = new THREE.Object3D();
  for (let i = 0; i < rings.count; i++) {
    ringAt.position.copy(gut.getPointAt(i / rings.count));
    ringAt.lookAt(ringAt.position.clone().add(gut.getTangentAt(i / rings.count)));
    ringAt.updateMatrix();
    rings.setMatrixAt(i, ringAt.matrix);
  }
  group.add(rings);

  const discShape = new THREE.CylinderGeometry(1.12, 1.25, 0.42, 36);
  const ringShape = new THREE.TorusGeometry(1.13, 0.075, 8, 40);
  const side = chrome('#8c97ad');
  const tops = {} as Record<Space, THREE.Material>;
  const glows = {} as Record<Space, THREE.Material>;
  for (const [kind, sign] of Object.entries(SPACE_SIGNS) as [Space, string][]) {
    const color = SPACE_COLORS[kind];
    glows[kind] = neon(color, kind === 'start' ? 1.15 : 1.7);
    tops[kind] = gloss('#ffffff', {
      reflectivity: 0.05,
      map: paint(256, 256, (ctx) => {
        ctx.fillStyle = '#151a2b';
        ctx.fillRect(0, 0, 256, 256);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(128, 128, 100, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${sign.length > 2 ? 66 : 124}px "Russo One", sans-serif`;
        ctx.fillText(sign, 128, 136);
      }),
    });
  }
  SPACES.forEach((kind, i) => {
    const { x, z } = POINTS[i];
    const disc = add(group, discShape, [side, tops[kind], side], x, TOP - 0.21, z);
    disc.rotation.y = Math.PI / 2; // Turns the sign to face the camera.
    const ring = add(group, ringShape, glows[kind], x, TOP, z);
    ring.rotation.x = Math.PI / 2;
    if (kind === 'start') { disc.scale.set(1.5, 1, 1.5); ring.scale.set(1.5, 1.5, 1); }
  });

  // The stomach, with a slapping ring in the middle of the acid.
  const acidTop = repeat(paint(512, 512, (ctx) => {
          ctx.fillStyle = '#3f8a12';
      ctx.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 46; i++) {
        ctx.fillStyle = i % 3 ? '#62b81f' : '#a9f03c';
        ctx.beginPath();
        ctx.arc((i * 173) % 512, (i * 271) % 512, 5 + (i * 7) % 20, 0, Math.PI * 2);
        ctx.fill();
      }
  }), 1, 1);
  const acid = add(group, new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ map: acidTop }), 0, -0.95, 0);
  acid.rotation.x = -Math.PI / 2;
  acid.scale.set(10.4, 5.4, 1);
  const shore = add(group, new THREE.TorusGeometry(1, 0.035, 8, 64), gloss('#c43e6b'), 0, -0.95, 0);
  shore.rotation.x = Math.PI / 2;
  shore.scale.set(10.5, 5.5, 14);
  const ring = add(group, new THREE.CylinderGeometry(1, 1.06, 1, 64), [
    chrome('#7f8ba3'), gloss('#ffffff', {
      reflectivity: 0.08,
      map: paint(1024, 1024, (ctx) => {
        ctx.fillStyle = '#1b2136';
        ctx.fillRect(0, 0, 1024, 1024);
        ctx.strokeStyle = '#2f3a5c';
        ctx.lineWidth = 6;
        for (let i = 0; i < 1024; i += 64) {
          ctx.strokeRect(i, -10, 64, 1044);
          ctx.strokeRect(-10, i, 1044, 64);
        }
        ctx.strokeStyle = '#ff7a1a';
        ctx.lineWidth = 30;
        ctx.beginPath();
        ctx.arc(512, 512, 470, 0, Math.PI * 2);
        ctx.stroke();
      }),
    }), chrome('#7f8ba3'),
  ], 0, STAGE_Y - 0.5, 0);
  ring.scale.set(7.6, 1, 3.5);
  const ringGlow = add(group, new THREE.TorusGeometry(1, 0.012, 8, 80), neon('#ff7a1a', 2), 0, STAGE_Y, 0);
  ringGlow.rotation.x = Math.PI / 2;
  ringGlow.scale.set(7.6, 3.5, 8);

  // The mouth, where everyone comes in.
  const mouth = new THREE.Group();
  mouth.position.set(0, 4.6, -16.5);
  mouth.rotation.x = -0.35;
  group.add(mouth);
  const throat = add(mouth, new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: '#14020c' }), 0, 0, -0.4);
  throat.scale.set(8.4, 4.6, 1);
  const lips = add(mouth, new THREE.TorusGeometry(1, 0.15, 16, 64), gloss('#d11f4f', { reflectivity: 0.2 }));
  lips.scale.set(8.8, 5, 7);
  const enamel = gloss('#fff6df', { reflectivity: 0.15 });
  const gold = chrome('#ffb81f');
  for (const up of [1, -1]) {
    for (let i = 0; i < 8; i++) {
      const x = (i - 3.5) * 1.75;
      const tooth = add(mouth, new THREE.BoxGeometry(1.5, 2, 0.9), up > 0 && i === 2 ? gold : enamel,
        x, up * (4.05 * Math.sqrt(1 - (x / 8.6) ** 2) - 0.75), 0.25);
      tooth.rotation.z = -up * x * 0.03;
    }
  }
  const tongue = add(mouth, new THREE.SphereGeometry(1, 32, 16), gloss('#ff5f8f', { reflectivity: 0.15 }), 0, -3.6, 1.6);
  tongue.scale.set(3.4, 0.9, 4);

  // The exit, right beside it. Laps end here.
  const exit = new THREE.Group();
  exit.position.set(-15.5, 2.4, -14);
  exit.rotation.set(-0.3, 0.45, 0);
  group.add(exit);
  for (const x of [-2.5, 2.5]) {
    const cheek = add(exit, new THREE.SphereGeometry(3.3, 32, 24), gloss('#e8879f', { reflectivity: 0.12 }), x, 0, -1.8);
    cheek.scale.y = 1.1;
  }
  for (let i = 0; i < 12; i++) {
    const pucker = add(exit, new THREE.SphereGeometry(0.34, 12, 8), gloss('#a63a5c'),
      Math.cos((i / 12) * Math.PI * 2) * 0.95, Math.sin((i / 12) * Math.PI * 2) * 0.95, 1.05);
    pucker.scale.set(1, 1, 0.6);
  }
  add(exit, new THREE.CircleGeometry(0.85, 24), new THREE.MeshBasicMaterial({ color: '#14020c' }), 0, 0, 1.1);

  const heart = new THREE.Group();
  heart.position.set(16, 4.6, -13.5);
  group.add(heart);
  const muscle = gloss('#d4142f', { reflectivity: 0.2 });
  for (const x of [-1.15, 1.15]) add(heart, new THREE.SphereGeometry(1.75, 28, 20), muscle, x, 0.9, 0);
  const point = add(heart, new THREE.ConeGeometry(2.65, 3.9, 32), muscle, 0, -1.65, 0);
  point.rotation.x = Math.PI;
  for (const [x, lean, color] of [[-0.8, 0.3, '#39c6ff'], [0.7, -0.25, '#ff4d6d']] as const) {
    const pipe = add(heart, new THREE.CylinderGeometry(0.5, 0.5, 4, 16), gloss(color), x, 3.4, 0);
    pipe.rotation.z = lean;
  }

  const bone = matte('#d9cdb4');
  for (const [z, r] of [[-7, 21.5], [-13, 22.5], [-19, 23]]) {
    add(group, new THREE.TorusGeometry(r, 0.85, 12, 64, Math.PI), bone, 0, -1, z);
    // Someone has been fitting implants.
    add(group, new THREE.TorusGeometry(r - 0.9, 0.09, 8, 64, Math.PI), neon('#27d3ff', 1.8), 0, -1, z + 0.5);
  }

  const kidneys = Array.from({ length: 3 }, () => {
    const holder = new THREE.Group();
    const kidney = goldenKidney();
    holder.add(kidney);
    const beam = add(holder, new THREE.CylinderGeometry(0.95, 1.1, 3.4, 24, 1, true), new THREE.MeshBasicMaterial({
      color: '#ffc02e', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false,
    }), 0, 0.2, 0);
    beam.receiveShadow = false;
    holder.visible = false;
    group.add(holder);
    return { holder, kidney };
  });

  return {
    group, background: '#23041a', sky: ['#ffd3e6', '#6a2fc0', 1.55], sun: ['#fff0dc', 2.2],
    camera: { at: [0, 21.8, 24], look: [0, 0, 0.9] }, waterY: -100, splash: '#a9f03c',
    setBlood() {},
    setKidneys(spaces) {
      kidneys.forEach(({ holder }, i) => {
        holder.visible = i < spaces.length;
        if (holder.visible) holder.position.copy(POINTS[spaces[i]]).setY(TOP + 1.5);
      });
    },
    tick(passed, time) {
      acidTop.offset.x += passed * 0.012;
      const beat = Math.max(0, Math.sin(time * 7)) * Math.max(0, Math.sin(time * 3.5));
      heart.scale.setScalar(1 + beat * 0.12);
      kidneys.forEach(({ kidney }, i) => {
        kidney.rotation.y = time * 2 + i;
        kidney.position.y = 0.7 + Math.sin(time * 3 + i) * 0.2;
      });
    },
  };
}

function goldenKidney(): THREE.Group {
  const kidney = new THREE.Group();
  const gold = gloss('#ffae00', { reflectivity: 0.18, specular: '#8a7a50', emissive: '#5a3000' });
  add(kidney, new THREE.TorusGeometry(0.55, 0.46, 18, 28, Math.PI * 1.05), gold);
  for (const x of [-1, 1]) add(kidney, new THREE.SphereGeometry(0.46, 18, 14), gold, x * 0.55, 0, 0);
  kidney.rotation.z = Math.PI / 2;
  const upright = new THREE.Group();
  upright.add(kidney);
  return upright;
}

// ---- The people on it ----

export interface Pose { x: number; y: number; z: number; facing: number; speed: number; lift: number }

export interface BoardEvents {
  /** An item is used, before anyone moves. */
  used(use: ItemUse): void;
  hitBlock(): void;
  hopped(): void;
  /** The space gave or took this much. */
  paid(cash: number): void;
  bought(id: number): void;
}

interface Walker { pose: Pose; space: number; stepsDone: number; walking: boolean; hit: boolean; settled: boolean }

export interface MoveScene { uses: ItemUse[]; moves: BoardMove[]; startedAt: number }

/** Works out where everyone is at any moment. Times are in milliseconds, as from performance.now(). */
export class BoardView {
  private set: BoardSet;
  private events: BoardEvents;
  private scene: THREE.Scene;
  private walkers = new Map<number, Walker>();
  private kidneys: number[] = [];
  private move: MoveScene | null = null;
  private usesShown = 0;
  private duels: Duel[] = [];
  private blocks = new Map<number, THREE.Sprite>();
  private floats: { sprite: THREE.Sprite; from: number; y: number }[] = [];
  private signs = new Map<string, THREE.SpriteMaterial>();

  constructor(set: BoardSet, scene: THREE.Scene, events: BoardEvents) {
    this.set = set;
    this.scene = scene;
    this.events = events;
  }

  /** Shows a new state. Whoever is not where it says glides there. */
  update(board: BoardState, scene: MoveScene | null, duels: Duel[]): void {
    const same = scene && this.move && Math.abs(scene.startedAt - this.move.startedAt) < 300;
    if (same) return; // The same move is sent again when a phone comes back.
    this.move = scene;
    this.duels = duels;
    this.usesShown = 0;
    this.kidneys = [...board.kidneys];
    this.set.setKidneys(this.kidneys);
    const here = new Set(board.at.map(([id]) => id));
    for (const id of this.walkers.keys()) if (!here.has(id)) this.remove(id);
    for (const [id, space] of board.at) {
      const walker = this.walkers.get(id);
      if (walker) Object.assign(walker, { space, stepsDone: 0, walking: false, hit: false, settled: false });
      else {
        const { x, z } = POINTS[space];
        this.walkers.set(id, {
          pose: { x, y: TOP + FEET, z, facing: 0, speed: 0, lift: 0 }, space, stepsDone: 0, walking: false, hit: false, settled: false,
        });
      }
    }
    for (const sprite of this.blocks.values()) sprite.visible = false;
  }

  /** Hides everything that floats above people's heads. */
  leave(): void {
    this.move = null;
    for (const sprite of this.blocks.values()) sprite.visible = false;
    for (const { sprite } of this.floats) this.scene.remove(sprite);
    this.floats = [];
  }

  remove(id: number): void {
    this.walkers.delete(id);
    const block = this.blocks.get(id);
    if (block) this.scene.remove(block);
    this.blocks.delete(id);
  }

  get dueling(): boolean {
    return this.duels.length > 0;
  }

  pose(id: number): Pose | undefined {
    return this.walkers.get(id)?.pose;
  }

  tick(passed: number, now: number): void {
    const { move } = this;
    if (move) this.runMove(move, now);
    const places = this.places();
    for (const [id, walker] of this.walkers) {
      const place = places.get(id);
      if (!place) continue;
      const { pose } = walker;
      const dx = place.x - pose.x;
      const dz = place.z - pose.z;
      const ease = Math.min(1, passed * 7);
      pose.x += dx * ease;
      pose.z += dz * ease;
      pose.y += (place.y - pose.y) * ease;
      pose.lift += (place.lift - pose.lift) * ease;
      const far = Math.hypot(dx, dz);
      pose.speed = far > 0.3 ? Math.min(7, far * 4) : 0;
      pose.facing = far > 0.5 ? Math.atan2(dx, dz) : place.facing;
    }
    this.floats = this.floats.filter(({ sprite, from, y }) => {
      const age = (now - from) / 1600;
      if (age > 1) this.scene.remove(sprite);
      sprite.position.y = y + age * 1.6;
      return age <= 1;
    });
  }

  /** Where everyone who is not hopping along right now should stand. */
  private places(): Map<number, Pose> {
    const places = new Map<number, Pose>();
    const columns = Math.min(4, this.duels.length);
    const rows = Math.ceil(this.duels.length / 4);
    this.duels.forEach(({ by, on }, i) => {
      const x = ((i % 4) - (columns - 1) / 2) * 3.3;
      const z = rows > 1 ? (Math.floor(i / 4) / (rows - 1) - 0.5) * 3.6 : 0;
      for (const [id, side] of [[by, -1], [on, 1]]) {
        if (places.has(id)) continue; // Popular people slap several rivals from one spot.
        places.set(id, {
          x: x + side * 0.72, y: STAGE_Y + FEET, z, facing: (-side * Math.PI) / 2, speed: 0, lift: side > 0 ? 0.55 : 0,
        });
      }
    });
    const bySpace = new Map<number, number[]>();
    for (const [id, { space, walking }] of this.walkers) {
      if (places.has(id) || walking) continue;
      bySpace.set(space, [...bySpace.get(space) ?? [], id]);
    }
    for (const [space, ids] of bySpace) {
      const { x, z } = POINTS[space];
      const inner = Math.min(ids.length, 5);
      ids.forEach((id, i) => {
        const outside = i >= inner;
        const share = outside ? (i - inner) / (ids.length - inner) : i / inner;
        const r = ids.length === 1 ? 0 : ids.length > 8 ? (outside ? 2.7 : 1.2) : outside ? 1.75 : ids.length < 4 ? 0.62 : 0.85;
        const angle = share * Math.PI * 2 + (outside ? 0.3 : 0);
        places.set(id, {
          x: x + Math.sin(angle) * r, y: TOP + FEET, z: z + Math.cos(angle) * r, facing: 0, speed: 0,
          // Names in a crowd take turns being higher.
          lift: ids.length > 1 ? (i % (ids.length > 5 ? 4 : 3)) * 0.62 : 0,
        });
      });
    }
    return places;
  }

  private runMove({ uses, moves, startedAt }: MoveScene, now: number): void {
    const time = now - startedAt;
    if (this.usesShown < uses.length && time > this.usesShown * ITEM_MS) this.events.used(uses[this.usesShown++]);
    const blocksAt = uses.length * ITEM_MS;
    const walkAt = walkFrom(uses);
    for (const { id, rolls, path, bought, landed } of moves) {
      const walker = this.walkers.get(id);
      if (!walker) continue;
      const block = this.block(id);
      const total = path.length;
      if (time < blocksAt || !rolls.length) continue;
      if (time < walkAt) {
        const share = (time - blocksAt) / HIT_MS;
        const jump = Math.max(0, Math.sin(((share - 0.35) / 0.25) * Math.PI)) * (share > 0.35 && share < 0.6 ? 1 : 0);
        walker.pose.y = TOP + FEET + jump * 0.8;
        if (share > 0.47 && !walker.hit) {
          walker.hit = true;
          this.events.hitBlock();
        }
        this.showBlock(block, walker.pose, walker.hit ? String(total) : String(1 + Math.floor(now / 60 + id * 3) % 10), jump * 0.4);
        continue;
      }
      const at = Math.min(total, (time - walkAt) / STEP_MS);
      const done = Math.floor(at);
      while (walker.stepsDone < done) {
        const step = walker.stepsDone++;
        walker.space = path[step];
        this.events.hopped();
        const sale = bought.find((b) => b.step === step);
        if (sale) {
          this.kidneys = this.kidneys.map((k) => (k === sale.from ? sale.to : k));
          this.set.setKidneys(this.kidneys);
          this.events.bought(id);
          this.float('KIDNEY!', '#ffc72e', walker.pose, now);
        }
      }
      walker.walking = done < total;
      if (walker.walking) {
        const from = done === 0 ? walker.space : path[done - 1];
        const a = POINTS[from];
        const b = POINTS[path[done]];
        const part = at - done;
        // Lanes keep a crowd that sets off together from being one blob.
        const lane = ((id % 3) - 1) * 0.45;
        const { pose } = walker;
        pose.x = a.x + (b.x - a.x) * part + lane;
        pose.z = a.z + (b.z - a.z) * part + lane * 0.6;
        pose.y = TOP + FEET + Math.sin(part * Math.PI) * 0.9;
        pose.facing = Math.atan2(b.x - a.x, b.z - a.z);
        pose.speed = 6;
        this.showBlock(block, pose, String(total - done));
      } else {
        block.visible = false;
        if (!walker.settled) {
          walker.settled = true;
          if (landed) {
            this.float(`${landed > 0 ? '+' : ''}${dollars(landed)}`, landed > 0 ? '#5dff7a' : '#ff5462', walker.pose, now);
            this.events.paid(landed);
          }
        }
      }
    }
  }

  private block(id: number): THREE.Sprite {
    let sprite = this.blocks.get(id);
    if (!sprite) {
      sprite = new THREE.Sprite();
      sprite.scale.set(1.15, 1.15, 1);
      sprite.renderOrder = 2;
      this.blocks.set(id, sprite);
      this.scene.add(sprite);
    }
    return sprite;
  }

  private showBlock(sprite: THREE.Sprite, pose: Pose, text: string, bump = 0): void {
    sprite.visible = true;
    sprite.material = this.sign(`#${text}`, () => paint(128, 128, (ctx) => {
      const steel = ctx.createLinearGradient(0, 0, 0, 128);
      steel.addColorStop(0, '#ffd23f');
      steel.addColorStop(1, '#ff6a00');
      ctx.fillStyle = '#10131f';
      ctx.fillRect(4, 4, 120, 120);
      ctx.fillStyle = steel;
      ctx.fillRect(12, 12, 104, 104);
      ctx.fillStyle = '#10131f';
      ctx.font = '76px "Russo One", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 64, 70);
    }));
    sprite.position.set(pose.x, TOP + FEET + 2.35 + pose.lift + bump, pose.z);
  }

  private float(text: string, color: string, pose: Pose, now: number): void {
    const sprite = new THREE.Sprite(this.sign(color + text, () => paint(512, 128, (ctx) => {
      ctx.font = 'italic 84px "Russo One", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 20;
      ctx.strokeStyle = '#0a0d18';
      ctx.fillStyle = color;
      ctx.strokeText(text, 256, 68, 490);
      ctx.fillText(text, 256, 68, 490);
    })));
    sprite.scale.set(4.4, 1.1, 1);
    sprite.renderOrder = 3;
    const y = pose.y + 1.8;
    sprite.position.set(pose.x, y, pose.z);
    this.scene.add(sprite);
    this.floats.push({ sprite, from: now, y });
  }

  private sign(key: string, draw: () => THREE.Texture): THREE.SpriteMaterial {
    let material = this.signs.get(key);
    if (!material) {
      material = new THREE.SpriteMaterial({ map: draw(), depthTest: false });
      this.signs.set(key, material);
    }
    return material;
  }
}

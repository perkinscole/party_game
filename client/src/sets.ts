// The places where the games happen. Each one is its own small world with its own light.
import * as THREE from 'three';
import { boardSet } from './board.ts';
import type { BoardSet } from './board.ts';
import { add, chrome, gloss, matte, neon, paint, repeat } from './look.ts';

export type Setting = 'island' | 'board' | 'bathroom' | 'dinner';

/** The plates that people run around on are this wide before they shrink. */
export const RADIUS = 11;

export interface Set3D {
  group: THREE.Group;
  background: string;
  sky: [color: string, ground: string, strength: number];
  sun: [color: string, strength: number];
  camera: { at: [number, number, number]; look: [number, number, number] };
  /** The ground people stand on, if they walk around here. */
  plate?: THREE.Mesh;
  /** Falling below this is a splash. */
  waterY: number;
  splash: string;
  /** How bloody the water is, from 0 to 1. */
  setBlood(amount: number): void;
  tick(passed: number, time: number): void;
}

const ARENA_CAMERA: Set3D['camera'] = { at: [0, 21, 22], look: [0, -0.5, 0.5] };

export function buildSets(): Record<Setting, Set3D> & { board: BoardSet } {
  return { island: island(), board: boardSet(), bathroom: bathroom(), dinner: dinner() };
}

// ---- Helpers ----

/** The arena floor: a chrome-edged disc with a neon tube around the rim. */
function addPlate(group: THREE.Group, side: string, top: THREE.Texture, under: string, glow: string): THREE.Mesh {
  const plate = add(group, new THREE.CylinderGeometry(RADIUS, RADIUS - 0.6, 1, 64), [
    chrome(side), gloss('#ffffff', { map: top, reflectivity: 0.06 }), matte(under),
  ], 0, -0.5, 0);
  const tube = add(plate, new THREE.TorusGeometry(RADIUS + 0.02, 0.13, 10, 96), neon(glow), 0, 0.42, 0);
  tube.rotation.x = Math.PI / 2;
  return plate;
}

// ---- Lobby: a desert island turned into an illegal arena, with sharks ----

function island(): Set3D {
  const group = new THREE.Group();
  const waves = repeat(paint(256, 256, (ctx) => {
    ctx.fillStyle = '#0d2a5e';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#2f7fd0';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    for (const [x, y] of [[40, 50], [170, 90], [80, 170], [205, 215]]) {
      ctx.beginPath();
      ctx.arc(x - 16, y, 16, Math.PI * 1.15, Math.PI * 1.9);
      ctx.arc(x + 16, y, 16, Math.PI * 1.15, Math.PI * 1.9);
      ctx.stroke();
    }
  }), 14, 14);
  const sea = add(group, new THREE.PlaneGeometry(140, 140), new THREE.MeshBasicMaterial({ map: waves }), 0, -3.4, 0);
  sea.rotation.x = -Math.PI / 2;

  const foam = add(group, new THREE.RingGeometry(12.2, 13.4, 64), new THREE.MeshBasicMaterial({
    color: '#6fd6ff', transparent: true, opacity: 0.7,
  }), 0, -3.3, 0);
  foam.rotation.x = -Math.PI / 2;

  const ground = paint(1024, 1024, (ctx) => {
    ctx.fillStyle = '#c99a5c';
    ctx.fillRect(0, 0, 1024, 1024);
    // Steel plates bolted over the sand.
    for (let x = 0; x < 8; x++) {
      for (let y = 0; y < 8; y++) {
        ctx.fillStyle = (x + y) % 2 ? '#3a4560' : '#46526f';
        ctx.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
        ctx.fillStyle = '#8f9cb8';
        for (const [dx, dy] of [[14, 14], [114, 14], [14, 114], [114, 114]]) ctx.fillRect(x * 128 + dx - 3, y * 128 + dy - 3, 6, 6);
      }
    }
    ctx.lineWidth = 30;
    ctx.strokeStyle = '#ff8a1c';
    ctx.beginPath();
    ctx.arc(512, 512, 300, 0, Math.PI * 2);
    ctx.stroke();
    // A tribal star, because it is 2001.
    ctx.fillStyle = '#ff8a1c';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(512, 512);
      ctx.rotate((i * Math.PI) / 3);
      ctx.beginPath();
      ctx.moveTo(0, -40);
      ctx.quadraticCurveTo(90, -120, 20, -275);
      ctx.quadraticCurveTo(28, -150, -46, -90);
      ctx.fill();
      ctx.restore();
    }
    ctx.lineWidth = 26;
    ctx.strokeStyle = '#1a2033';
    ctx.beginPath();
    ctx.arc(512, 512, 495, 0, Math.PI * 2);
    ctx.stroke();
  });
  const plate = addPlate(group, '#8fa0c0', ground, '#6d4a2a', '#ff7a1a');
  add(group, new THREE.CylinderGeometry(10.4, 13, 3, 48), matte('#d9b465'), 0, -2.5, 0);

  for (const [x, z, size, lean] of [[-14.5, -7, 1.15, 0.15], [14, -9, 1, -0.2], [-17, 5, 0.85, 0.2], [17.5, 3, 0.95, -0.1]]) {
    add(group, new THREE.SphereGeometry(2.6, 24, 12), matte('#f6dd9a'), x, -4.2, z);
    group.add(palm(x, -2.2, z, size, lean));
  }

  for (const side of [-1, 1]) {
    add(group, new THREE.CylinderGeometry(0.22, 0.3, 8, 8), chrome(), side * 9.5, -2, -12.5);
    const lamp = add(group, new THREE.BoxGeometry(3.6, 1.8, 0.5), chrome('#5b6680'), side * 9.5, 2.4, -12.5);
    lamp.rotation.set(-0.25, -side * 0.45, 0);
    for (let i = 0; i < 6; i++) {
      add(lamp, new THREE.CircleGeometry(0.4, 20), neon('#cfe6ff', 1.6), -1.15 + (i % 3) * 1.15, i < 3 ? 0.42 : -0.42, 0.27);
    }
  }

  const sharks = [0, 1, 2].map((i) => {
    const fin = add(group, new THREE.ConeGeometry(0.75, 1.7, 3), chrome('#7f8ba0'), 0, -2.9, 0);
    fin.scale.z = 0.3;
    return { fin, offset: (i * Math.PI * 2) / 3, far: 15.2 + i * 0.7 };
  });

  return {
    group, plate, background: '#0d2a5e', sky: ['#a9c4ff', '#c0508a', 1.5], sun: ['#ffd9a8', 2.6],
    camera: ARENA_CAMERA, waterY: -4, splash: '#9fdcff',
    setBlood() {},
    tick(_passed, time) {
      waves.offset.set(Math.sin(time * 0.25) * 0.15, time * 0.02);
      foam.scale.setScalar(1 + Math.sin(time * 1.6) * 0.025);
      for (const { fin, offset, far } of sharks) {
        const angle = offset + time * 0.35;
        fin.position.set(Math.cos(angle) * far, -2.9 + Math.sin(time * 3 + offset) * 0.12, Math.sin(angle) * far);
        fin.rotation.y = -angle + Math.PI / 2;
      }
    },
  };
}

function palm(x: number, y: number, z: number, size: number, lean: number): THREE.Group {
  const tree = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    add(tree, new THREE.CylinderGeometry(0.34 - i * 0.02, 0.42 - i * 0.02, 1, 10), matte(i % 2 ? '#a9713c' : '#96602f'),
      lean * i * i * 0.18, i * 0.95, 0, true);
  }
  const top = lean * 25 * 0.18;
  for (let i = 0; i < 7; i++) {
    const pivot = new THREE.Group();
    pivot.position.set(top, 5.3, 0);
    pivot.rotation.y = (i / 7) * Math.PI * 2;
    const leaf = add(pivot, new THREE.SphereGeometry(1, 12, 8), matte(i % 2 ? '#3fa34d' : '#56bd55'), 0, 0.1, 1.6, true);
    leaf.scale.set(0.5, 0.12, 1.9);
    leaf.rotation.x = 0.42;
    tree.add(pivot);
  }
  for (const [cx, cz] of [[0.35, 0.3], [-0.3, 0.35], [0, -0.4]]) {
    add(tree, new THREE.SphereGeometry(0.3, 12, 10), matte('#5b3a1e'), top + cx, 4.9, cz);
  }
  tree.position.set(x, y, z);
  tree.scale.setScalar(size);
  return tree;
}

// ---- Gas Attack: a plate floating over a giant toilet ----

function bathroom(): Set3D {
  const group = new THREE.Group();
  const wallTiles = (a: string, b: string) => paint(128, 128, (ctx) => {
    ctx.fillStyle = b;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = a;
    ctx.fillRect(4, 4, 120, 120);
    ctx.fillStyle = 'rgb(255 255 255 / .12)';
    ctx.fillRect(4, 4, 120, 40);
  });
  const floor = add(group, new THREE.PlaneGeometry(120, 120),
    matte('#ffffff', { map: repeat(wallTiles('#1f4a4a', '#0d2526'), 20, 20) }), 0, -12, 0);
  floor.rotation.x = -Math.PI / 2;
  add(group, new THREE.PlaneGeometry(120, 60),
    matte('#ffffff', { map: repeat(wallTiles('#2b6460', '#123534'), 20, 10) }), 0, 18, -34);

  const plate = addPlate(group, '#9aa6bd', paint(1024, 1024, (ctx) => {
    const size = 1024 / 12;
    for (let x = 0; x < 12; x++) {
      for (let y = 0; y < 12; y++) {
        ctx.fillStyle = (x + y) % 2 ? '#e9edf5' : '#30384d';
        ctx.fillRect(x * size, y * size, size, size);
      }
    }
    ctx.lineWidth = 70;
    for (let i = 0; i < 48; i++) {
      ctx.strokeStyle = i % 2 ? '#14161f' : '#ffc61a';
      ctx.beginPath();
      ctx.arc(512, 512, 477, (i * Math.PI) / 24, ((i + 1) * Math.PI) / 24);
      ctx.stroke();
    }
  }), '#3a2140', '#ff2e63');

  const porcelain = gloss('#aeb8cc', { side: THREE.DoubleSide, reflectivity: 0.16, specular: '#3a3f4c' });
  const profile = [[5, -12], [7, -10], [11, -7], [15, -4], [17, -2], [19.5, -1.6], [20, -2.6], [18.5, -4], [13, -12]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  add(group, new THREE.LatheGeometry(profile, 64), porcelain);
  // The raised lid and the tank behind it.
  const lid = add(group, new THREE.CylinderGeometry(18.5, 18.5, 1, 64), gloss('#b9c2d4', { reflectivity: 0.16, specular: '#3a3f4c' }), 0, 15, -23);
  lid.rotation.x = Math.PI / 2 - 0.12;
  add(group, new THREE.BoxGeometry(30, 22, 6), porcelain, 0, 6, -28);

  const rim = add(group, new THREE.TorusGeometry(20, 0.22, 10, 96), neon('#6dff4a', 1.7), 0, -2.3, 0);
  rim.rotation.x = Math.PI / 2;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      add(group, new THREE.CylinderGeometry(0.8, 0.8, 60, 16), chrome('#a4b0c4'), side * (24 + i * 2.4), 10, -31);
    }
    add(group, new THREE.BoxGeometry(0.35, 26, 0.35), neon('#39d5ff', 1.8), side * 21.5, 12, -32);
  }

  const paper = new THREE.Group();
  const roll = add(paper, new THREE.CylinderGeometry(3.4, 3.4, 6, 32), matte('#ffffff'));
  roll.rotation.z = Math.PI / 2;
  const core = add(paper, new THREE.CylinderGeometry(1.2, 1.2, 6.1, 24), matte('#b88a5a'));
  core.rotation.z = Math.PI / 2;
  add(paper, new THREE.BoxGeometry(5.8, 7, 0.15), matte('#ffffff'), 0, -3.6, 3.35);
  paper.position.set(-25, 1, -14);
  paper.rotation.y = 0.5;
  group.add(paper);

  const water = add(group, new THREE.CircleGeometry(8.7, 48), new THREE.MeshBasicMaterial({
    map: paint(512, 512, (ctx) => {
      ctx.fillStyle = '#1f7a3a';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = '#a6ff6b';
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
    }),
  }), 0, -8.6, 0);
  water.rotation.x = -Math.PI / 2;
  const bloody = new THREE.MeshBasicMaterial({ color: '#c3122f', transparent: true, opacity: 0 });
  add(water, water.geometry, bloody, 0, 0, 0.05);

  return {
    group, plate, background: '#0d2526', sky: ['#c4e6ff', '#5aa04a', 1.5], sun: ['#fff3d6', 2.3],
    camera: ARENA_CAMERA, waterY: -9, splash: '#d3122f',
    setBlood(amount) { bloody.opacity = amount * 0.85; },
    tick(passed) { water.rotation.z += passed * 1.5; },
  };
}

// ---- Polite Company: a formal dinner where everyone sits on one side ----

/** Where guest i of n sits. */
export function seat(i: number, n: number): [number, number, number] {
  return [(i - (n - 1) / 2) * Math.min(2.4, 23.5 / n), 1.5, 0];
}

function dinner(): Set3D {
  const group = new THREE.Group();
  const paper = repeat(paint(128, 256, (ctx) => {
    ctx.fillStyle = '#3a0a1c';
    ctx.fillRect(0, 0, 128, 256);
    ctx.fillStyle = '#4a1026';
    ctx.fillRect(0, 0, 64, 256);
    ctx.fillStyle = '#a8793a';
    for (const [x, y] of [[32, 64], [96, 192]]) {
      ctx.beginPath();
      ctx.ellipse(x, y, 9, 22, 0, 0, Math.PI * 2);
      ctx.ellipse(x, y, 22, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }), 14, 4);
  add(group, new THREE.PlaneGeometry(70, 26), matte('#ffffff', { map: paper }), 0, 11, -5);
  add(group, new THREE.BoxGeometry(70, 5, 0.6), gloss('#2a1420'), 0, -0.5, -4.8);
  add(group, new THREE.BoxGeometry(70, 0.35, 0.9), chrome('#a8793a'), 0, 2.1, -4.7);
  const floor = add(group, new THREE.PlaneGeometry(70, 30), gloss('#1c0c14'), 0, -3, 8);
  floor.rotation.x = -Math.PI / 2;

  // Even the ancestors get neon.
  for (const x of [-15.8, -5.25, 5.25, 15.8]) add(group, new THREE.BoxGeometry(0.22, 7, 0.2), neon('#ff2e7e', 1.7), x, 7.4, -4.8);
  add(group, new THREE.BoxGeometry(70, 0.12, 0.2), neon('#ffb52e', 1.5), 0, 2.4, -4.3);
  for (const [x, skin, i] of [[-10.5, '#d9b08c', 0], [0, '#c98f7a', 1], [10.5, '#b7c4a1', 2]] as const) {
    add(group, new THREE.BoxGeometry(4.2, 5, 0.3), chrome('#e0a93a'), x, 7.4, -4.8);
    add(group, new THREE.PlaneGeometry(3.5, 4.3), matte('#ffffff', { map: portrait(skin, i) }), x, 7.4, -4.6);
  }

  // One long table, with the cloth hanging toward the camera.
  add(group, new THREE.BoxGeometry(28, 0.25, 3), gloss('#f4eee2'), 0, 0.9, 2.4);
  add(group, new THREE.BoxGeometry(28, 4, 0.12), matte('#efe6d2'), 0, -1.1, 3.9);
  for (let i = 0; i < 14; i++) {
    const swag = add(group, new THREE.TorusGeometry(1, 0.09, 6, 16, Math.PI), chrome('#e0a93a'), -13 + i * 2, 0.75, 4);
    swag.rotation.z = Math.PI;
    swag.scale.y = 0.5;
  }
  const flames: THREE.Mesh[] = [];
  for (const x of [-12, -6, 0, 6, 12]) {
    add(group, new THREE.CylinderGeometry(0.1, 0.35, 0.7, 12), chrome('#e0a93a'), x, 1.35, 3.1);
    add(group, new THREE.CylinderGeometry(0.09, 0.09, 0.8, 10), matte('#fffbe8'), x, 2, 3.1);
    const flame = add(group, new THREE.SphereGeometry(0.13, 10, 10), neon('#ffb52e', 2.4), x, 2.6, 3.1);
    flame.scale.y = 1.9;
    flames.push(flame);
  }
  for (const x of [-9, -3, 3, 9]) {
    add(group, new THREE.CylinderGeometry(0.85, 0.6, 0.12, 24), chrome(), x, 1.1, 2.9);
    const dome = add(group, new THREE.SphereGeometry(0.62, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), chrome(), x, 1.15, 2.9);
    add(dome, new THREE.SphereGeometry(0.13, 10, 10), chrome('#e0a93a'), 0, 0.68, 0);
  }

  return {
    group, background: '#1a060d', sky: ['#ffd9c4', '#7a3a6a', 1.7], sun: ['#ffe0b5', 2.1],
    camera: { at: [0, 5.2, 19], look: [0, 4.4, 0] }, waterY: -100, splash: '#ffffff',
    setBlood() {},
    tick(_passed, time) {
      flames.forEach((flame, i) => { flame.scale.y = 1.9 + Math.sin(time * 9 + i * 2) * 0.25; });
    },
  };
}

/** A disapproving ancestor. */
function portrait(skin: string, i: number): THREE.CanvasTexture {
  return paint(256, 314, (ctx) => {
    ctx.fillStyle = '#2f3d35';
    ctx.fillRect(0, 0, 256, 314);
    ctx.fillStyle = '#1d1326';
    ctx.beginPath();
    ctx.ellipse(128, 320, 110, 100, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#efe6d2';
    ctx.beginPath();
    ctx.ellipse(128, 226, 62, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(128, 140, 60, 76, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = '#1d1326';
    ctx.lineWidth = 6;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(128 + side * 24, 130, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(128 + side * 42, 104);
      ctx.lineTo(128 + side * 12, 114);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(128, 196, 18, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.fillStyle = '#d8d3c8';
    if (i === 0) {
      ctx.fillRect(70, 42, 116, 34);
      ctx.fillRect(92, 0, 72, 50);
    } else if (i === 1) {
      ctx.beginPath();
      ctx.ellipse(128, 62, 78, 44, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(88, 164, 36, 12);
      ctx.fillRect(132, 164, 36, 12);
    }
  });
}

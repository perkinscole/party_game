import * as THREE from 'three';
import { chrome, gloss, matte } from './look.ts';
import type { PlayerInfo } from '../../shared/protocol.ts';

const INK = '#1d1326';
const HEAD_Y = 0.42;
const HEAD_R = 0.68;
const NAME_Y = 2;
const PUNCH_SECONDS = 0.3;

const headShape = new THREE.SphereGeometry(HEAD_R, 32, 24);
const bodyShape = new THREE.SphereGeometry(0.46, 24, 16);
const footShape = new THREE.SphereGeometry(0.2, 16, 12);
const handShape = new THREE.SphereGeometry(0.17, 16, 12);
// The part of the head that the drawn face covers, centered on +z.
const faceShape = new THREE.SphereGeometry(
  HEAD_R + 0.012, 32, 32, Math.PI / 2 - 0.85, 1.7, Math.PI / 2 - 0.85, 1.7,
);
const spikeShape = new THREE.ConeGeometry(0.17, 0.5, 10);
const tipShape = new THREE.ConeGeometry(0.072, 0.21, 10);
const bandShape = new THREE.TorusGeometry(HEAD_R + 0.03, 0.055, 10, 40, Math.PI);
const cupShape = new THREE.CylinderGeometry(0.2, 0.2, 0.16, 20);
const capShape = new THREE.SphereGeometry(HEAD_R + 0.05, 28, 12, 0, Math.PI * 2, 0, 1.15);
const brimShape = new THREE.CylinderGeometry(0.42, 0.42, 0.06, 24);
const soleShape = new THREE.SphereGeometry(0.24, 16, 8);
const dark = gloss('#22222e');
const white = matte('#f2f4fa');
const metal = chrome();
const bleach = matte('#ffe58a');

/** A big-headed blob wearing the face its player drew. */
export class Character {
  readonly root = new THREE.Group();
  private figure = new THREE.Group();
  private skin: THREE.MeshPhongMaterial;
  private faceCanvas = document.createElement('canvas');
  private faceTexture: THREE.CanvasTexture;
  private faceMaterial: THREE.MeshBasicMaterial;
  private label = document.createElement('canvas');
  private labelTexture: THREE.CanvasTexture;
  private labelMaterial: THREE.SpriteMaterial;
  private sprite = new THREE.Sprite();
  private feet: THREE.Mesh[] = [];
  private hands: THREE.Mesh[] = [];
  private info: PlayerInfo;
  private stride = Math.random() * 6;
  private punchLeft = 0;
  private punchHand = 0;

  constructor(info: PlayerInfo) {
    this.info = info;
    this.skin = gloss(info.color, { reflectivity: 0.14 });

    const head = this.part(headShape, this.skin, 0, HEAD_Y, 0);
    this.part(bodyShape, this.skin, 0, -0.35, 0);
    for (const side of [-1, 1]) {
      const shoe = this.part(footShape, dark, side * 0.24, -0.8, 0.05);
      shoe.scale.set(1.15, 0.9, 1.45);
      const sole = new THREE.Mesh(soleShape, white);
      sole.position.y = -0.1;
      sole.scale.set(0.95, 0.42, 0.95);
      shoe.add(sole);
      this.feet.push(shoe);
      this.hands.push(this.part(handShape, dark, side * 0.58, -0.25, 0.1));
    }

    this.dress(head, info.id);

    this.faceCanvas.width = this.faceCanvas.height = 256;
    this.faceTexture = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTexture.colorSpace = THREE.SRGBColorSpace;
    this.faceMaterial = new THREE.MeshBasicMaterial({ map: this.faceTexture, transparent: true });
    head.add(new THREE.Mesh(faceShape, this.faceMaterial));

    this.label.width = 512;
    this.label.height = 96;
    this.labelTexture = new THREE.CanvasTexture(this.label);
    this.labelTexture.colorSpace = THREE.SRGBColorSpace;
    this.labelMaterial = new THREE.SpriteMaterial({ map: this.labelTexture, depthTest: false });
    const { sprite } = this;
    sprite.material = this.labelMaterial;
    sprite.scale.set(4, 0.75, 1);
    sprite.position.y = NAME_Y;
    sprite.renderOrder = 1;

    this.root.add(this.figure, sprite);
    this.update(info);
  }

  update(info: PlayerInfo): void {
    this.info = info;
    this.skin.color.set(info.color);
    this.drawLabel();
    this.drawDefaultFace();
    if (!info.face) return;
    const image = new Image();
    image.onload = () => {
      if (this.info !== info) return;
      const ctx = this.faceCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, 256, 256);
      ctx.drawImage(image, 0, 0, 256, 256);
      this.faceTexture.needsUpdate = true;
    };
    image.src = info.face;
  }

  /** Swell shows how much gas is held: 1 is a full charge, and more is trouble. */
  animate(passed: number, facing: number, speed: number, swell: number): void {
    const turn = Math.atan2(Math.sin(facing - this.figure.rotation.y), Math.cos(facing - this.figure.rotation.y));
    this.figure.rotation.y += turn * Math.min(1, passed * 14);
    const effort = Math.min(1, speed / 7);
    this.stride += passed * (3 + effort * 16);
    const swing = Math.sin(this.stride) * effort;
    this.feet.forEach((foot, i) => {
      const side = i ? 1 : -1;
      foot.position.z = 0.05 + swing * side * 0.35;
      foot.position.y = -0.8 + Math.max(0, Math.cos(this.stride) * side) * effort * 0.2;
    });
    this.punchLeft = Math.max(0, this.punchLeft - passed);
    const reach = Math.sin((this.punchLeft / PUNCH_SECONDS) * Math.PI);
    this.hands.forEach((hand, i) => {
      const side = i ? 1 : -1;
      const out = i === this.punchHand ? reach : 0;
      hand.position.set(side * (0.58 - out * 0.4), -0.25 + out * 0.2, 0.1 - swing * side * 0.35 + out * 1.3);
      hand.scale.setScalar(1 + out * 1.1);
    });
    this.figure.rotation.z = Math.sin(this.stride) * 0.12 * effort;
    this.figure.rotation.x = effort * 0.14;
    const breath = Math.sin(this.stride) * 0.02 * (1 - effort);
    const wide = 1 + swell * 0.28 + (swell > 1 ? Math.random() * 0.12 : 0);
    this.figure.scale.set(wide - breath, 1 + breath, wide - breath);
  }

  /** Tips the head forward. Call it after animate. */
  nod(angle: number): void {
    this.figure.rotation.x = angle;
  }

  liftName(height: number): void {
    this.sprite.position.y = NAME_Y + height;
  }

  /** Throws a fist, swapping hands each time. */
  punch(): void {
    this.punchLeft = PUNCH_SECONDS;
    this.punchHand = 1 - this.punchHand;
  }

  dispose(): void {
    for (const item of [this.skin, this.faceTexture, this.faceMaterial, this.labelTexture, this.labelMaterial]) {
      item.dispose();
    }
  }

  /** The four haircuts of 2001: frosted spikes, headphones, a backwards cap and a mohawk. */
  private dress(head: THREE.Mesh, id: number): void {
    const on = (shape: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(shape, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      head.add(mesh);
      return mesh;
    };
    const spike = (tiltX: number, tiltZ: number, long: number) => {
      const hair = on(spikeShape, dark, 0, 0, 0);
      const up = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(tiltX, 0, tiltZ));
      hair.position.copy(up).multiplyScalar(HEAD_R + 0.17 * long);
      hair.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      hair.scale.y = long;
      const tip = new THREE.Mesh(tipShape, bleach);
      tip.position.y = 0.148;
      hair.add(tip);
    };
    switch (id % 4) {
      case 0:
        for (const [x, z] of [[0.1, 0], [0.1, 0.5], [0.1, -0.5], [-0.4, 0.28], [-0.4, -0.28], [-0.75, 0], [-0.7, 0.6], [-0.7, -0.6]]) {
          spike(x, z, 1);
        }
        break;
      case 1:
        on(bandShape, metal, 0, 0, 0);
        for (const side of [-1, 1]) {
          const cup = on(cupShape, dark, side * (HEAD_R + 0.03), 0, 0);
          cup.rotation.z = Math.PI / 2;
          const plate = new THREE.Mesh(cupShape, metal);
          plate.scale.set(0.6, 1.15, 0.6);
          cup.add(plate);
        }
        break;
      case 2: {
        const cap = on(capShape, dark, 0, 0.02, 0);
        cap.rotation.x = -0.25;
        const brim = on(brimShape, white, 0, 0.18, -0.72);
        brim.rotation.x = -0.25;
        brim.scale.z = 0.8;
        break;
      }
      default:
        for (let i = 0; i < 6; i++) spike(0.35 - i * 0.32, 0, 1.35);
    }
  }

  private part(shape: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.figure.add(mesh);
    return mesh;
  }

  private drawLabel(): void {
    const ctx = this.label.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 96);
    ctx.font = 'italic 56px "Russo One", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 16;
    ctx.strokeStyle = INK;
    ctx.fillStyle = this.info.connected ? '#ffffff' : '#a89bb0';
    const text = this.info.connected ? this.info.name : `${this.info.name} zzz`;
    ctx.strokeText(text, 256, 48, 490);
    ctx.fillText(text, 256, 48, 490);
    this.labelTexture.needsUpdate = true;
  }

  private drawDefaultFace(): void {
    const ctx = this.faceCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);
    for (const x of [85, 171]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, 100, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(x + (this.info.id % 3) * 8 - 8, 106, 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.arc(128, 160, 34, 0.1, Math.PI - 0.1);
    ctx.stroke();
    this.faceTexture.needsUpdate = true;
  }
}

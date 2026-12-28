// The shared look: glossy plastic, chrome and neon, as on an early 2000s console.
import * as THREE from 'three';

/** A fake sky for things to reflect: the dark floor and bright horizon of old chrome lettering. */
const reflection = (() => {
  const texture = paint(512, 256, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 256);
    for (const [at, color] of [
      [0, '#dff3ff'], [0.3, '#5b8fd0'], [0.48, '#ffffff'], [0.51, '#1b1030'], [0.72, '#5a3a78'], [1, '#c9b3ff'],
    ] as const) sky.addColorStop(at, color);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = 'rgb(255 255 255 / .9)';
    for (const x of [70, 250, 400]) ctx.fillRect(x, 20, 46, 60);
  });
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
})();

/** Shiny plastic. */
export function gloss(color: string, options: THREE.MeshPhongMaterialParameters = {}): THREE.MeshPhongMaterial {
  return new THREE.MeshPhongMaterial({
    color, specular: '#8a8a99', shininess: 70, envMap: reflection, combine: THREE.MixOperation, reflectivity: 0.1, ...options,
  });
}

export function matte(color: string, options: THREE.MeshPhongMaterialParameters = {}): THREE.MeshPhongMaterial {
  return new THREE.MeshPhongMaterial({ color, specular: '#222230', shininess: 12, ...options });
}

export function chrome(color = '#c3cad8'): THREE.MeshPhongMaterial {
  return gloss(color, { specular: '#ffffff', shininess: 120, reflectivity: 0.62 });
}

/** Brighter than white, so that the glow picks it up. */
export function neon(color: string, strength = 2.2): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) });
}

export function add(
  parent: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material | THREE.Material[],
  x = 0, y = 0, z = 0, shadow = false,
): THREE.Mesh {
  const mesh = new THREE.Mesh(shape, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function repeat<T extends THREE.Texture>(texture: T, x: number, y: number): T {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(x, y);
  return texture;
}

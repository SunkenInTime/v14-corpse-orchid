import * as THREE from 'three';

export const FIGURE_HEIGHT = 1.85;
export const FIGURE_PART = { coat: 0, lining: 1, suit: 2, skin: 3, hair: 4, eyes: 5, glasses: 6, shirt: 7 } as const;
export const FIGURE_WIND_LOCAL: readonly [number, number, number] = [0.166, 0, 0.986];
export const FIGURE_HEAD_YAW = 0.52;

/** Metres, feet at origin, +Y up, chest facing +Z. See tools/figure/build.py. */
export async function loadFigureGeometry(): Promise<THREE.BufferGeometry> {
  const response = await fetch(`${import.meta.env.BASE_URL}figure/arima.bin`);
  if (!response.ok) throw new Error(`Figure asset returned HTTP ${response.status}`);
  const data = await response.arrayBuffer();
  const [magic, count, triangles] = new Uint32Array(data, 0, 3);
  if (magic !== 0x34474946 || data.byteLength !== 12 + 17 * count + 12 * triangles)
    throw new Error('Invalid figure mesh');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(new Int16Array(data, 12, count * 3), x => x / 16384), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Int16Array(data, 12 + 6 * count, count * 3), 3, true));
  const attributes = new THREE.InterleavedBuffer(new Uint8Array(data, 12 + 12 * count, count * 5), 5);
  ['aPart', 'aEdge', 'aWind', 'aAO', 'aIris'].forEach((name, i) =>
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(attributes, 1, i, i !== 0)));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(data.slice(12 + 17 * count)), 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

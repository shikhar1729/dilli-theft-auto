// Loads the models in landmark-registry.ts as the city streams in, and clears the
// generic buildings they replace. If a model fails to load, its generic block stays.
import * as THREE from 'three';
import type { MapData, TileData, WallIndex } from '../map';
import { terrainHeight } from '../terrain';
import { LandmarkDef, LANDMARKS } from './landmark-registry';

/** Ground a loaded landmark has taken over. */
export interface Cleared { x: number; z: number; r: number }

interface Entry extends Cleared { def: LandmarkDef; loading: Promise<Cleared | null> | null }

/** A slow model must not hold up the city around it. */
const TIMEOUT_MS = 10000;
const DEG = Math.PI / 180;
// Metres per degree: the same local projection as tools/build-map.mjs.
const M_PER_DEG_LAT = 110829, M_PER_DEG_LON = 97789;

export class CustomLandmarks {
  readonly group = new THREE.Group();
  private entries: Entry[];

  constructor(map: MapData, readonly walls: WallIndex, defs = LANDMARKS) {
    this.group.name = 'custom-landmarks';
    const { lat, lon } = map.origin;
    this.entries = defs.map((def) => ({
      def, r: def.clear, loading: null,
      x: (def.lon - lon) * M_PER_DEG_LON,
      z: -(def.lat - lat) * M_PER_DEG_LAT,
    }));
  }

  /** Loads every landmark touching the rectangle and resolves to the ground they cover. */
  async load(x0: number, z0: number, x1: number, z1: number): Promise<Cleared[]> {
    const near = this.entries.filter((e) => e.x + e.r > x0 && e.x - e.r < x1 && e.z + e.r > z0 && e.z - e.r < z1);
    const done = await Promise.all(near.map((e) => (e.loading ??= this.place(e))));
    return done.filter((c) => c !== null);
  }

  private async place(e: Entry): Promise<Cleared | null> {
    const { def } = e;
    let model: THREE.Object3D;
    try {
      model = typeof def.model === 'string' ? await loadModel(def.model) : def.model();
    } catch (err) {
      console.warn(`Landmark "${def.id}" could not be loaded; keeping the generic building.`, err);
      return null;
    }
    const scale = def.scale ?? 1, yaw = (def.yaw ?? 0) * DEG, y = terrainHeight(e.x, e.z);
    const size = new THREE.Box3().setFromObject(model);
    const solids = def.solids ?? [[(size.min.x + size.max.x) / 2, (size.min.z + size.max.z) / 2, size.max.x - size.min.x, size.max.z - size.min.z, size.max.y]];
    const root = new THREE.Group();
    root.name = def.id;
    root.add(model);
    root.position.set(e.x, y, e.z);
    root.rotation.y = yaw;
    root.scale.setScalar(scale);
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
    this.group.add(root);
    const c = Math.cos(yaw) * scale, s = Math.sin(yaw) * scale;
    for (const [sx, sz, w, d, h] of solids) {
      this.walls.addBox(e.x + sx * c + sz * s, e.z - sx * s + sz * c, w * scale, d * scale, yaw, y, y + h * scale);
    }
    return { x: e.x, z: e.z, r: e.r };
  }
}

async function loadModel(path: string): Promise<THREE.Object3D> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const timeout = new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS); });
  const gltf = await Promise.race([new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${path}`), timeout]);
  return gltf.scene;
}

/** Tile data without the generated buildings, domes and trees that landmarks replace. */
export function withoutCleared(data: TileData, cleared: Cleared[]): TileData {
  if (!cleared.length) return data;
  const inside = (x: number, z: number) => cleared.some((c) => Math.hypot(x - c.x, z - c.z) < c.r);
  const keep = (list: number[], stride: number) => {
    const out: number[] = [];
    for (let i = 0; i < list.length; i += stride) if (!inside(list[i] / 10, list[i + 1] / 10)) out.push(...list.slice(i, i + stride));
    return out;
  };
  const buildings = data.b.filter(({ p }) => {
    let x = 0, z = 0;
    for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
    return !inside((x * 2) / p.length, (z * 2) / p.length);
  });
  return { ...data, b: buildings, d: keep(data.d, 5), t: keep(data.t, 4) };
}

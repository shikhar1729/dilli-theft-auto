// Landmarks that replace the generic blocks generated from map data.
// To contribute one, add an entry here: see "Add a landmark" in the README.
import type * as THREE from 'three';
import { safdarjungTomb } from './models/safdarjung-tomb';

export interface LandmarkDef {
  id: string;
  name: string;
  /** Position of the model's origin. */
  lat: number; lon: number;
  /**
   * A .glb file under public/, or a function that builds the model from primitives.
   * Either way: metres, Y up, north is -Z, origin at ground level.
   */
  model: string | (() => THREE.Object3D);
  /** Generated buildings, domes and trees centred within this many metres are left out. */
  clear: number;
  /** Turn about the vertical axis in degrees, anticlockwise from above. */
  yaw?: number;
  scale?: number;
  /** Collision boxes in model space: centre x, z, then width, depth, height. Defaults to the bounding box. */
  solids?: [x: number, z: number, w: number, d: number, h: number][];
}

export const LANDMARKS: LandmarkDef[] = [
  { id: 'safdarjungTomb', name: 'Safdarjung’s Tomb', lat: 28.58924, lon: 77.2106, model: safdarjungTomb, clear: 12, solids: [[0, 0, 33.5, 33.5, 28]] },
];

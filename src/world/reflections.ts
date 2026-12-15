// Environment maps that reflective materials (car paint, chrome, glass) mirror.
// Only standard/physical materials read them, so the rest of the city is unaffected.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { hash01 } from '../geom';
import type { Sky } from './sky';

function prefilter(renderer: THREE.WebGLRenderer, scene: THREE.Scene, blur: number, far?: number) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, blur, 0.1, far).texture;
  pmrem.dispose();
  return texture;
}

/**
 * The game's own sky above a road-coloured ground, rendered once. A rough skyline
 * breaks up the horizon, so car flanks mirror a city rather than flat haze.
 */
export function applySkyReflections(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sky: Sky) {
  const env = new THREE.Scene();
  const dome = new THREE.Mesh(sky.dome.geometry, sky.dome.material);
  const groundGeo = new THREE.CircleGeometry(4000, 32);
  const groundMat = new THREE.MeshBasicMaterial({ color: 0x5f564a });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -40;
  env.add(dome, ground);
  const blockGeo = new THREE.BoxGeometry(1, 1, 1);
  const blockMat = new THREE.MeshBasicMaterial({ color: 0x4a443c });
  const BLOCKS = 28;
  for (let i = 0; i < BLOCKS; i++) {
    const a = (i / BLOCKS) * Math.PI * 2;
    const h = 90 + hash01(i) * 200;
    const block = new THREE.Mesh(blockGeo, blockMat);
    block.scale.set(60 + hash01(i + 50) * 70, h, 40);
    block.position.set(Math.sin(a) * 600, h / 2 - 40, Math.cos(a) * 600);
    block.rotation.y = a;
    env.add(block);
  }
  scene.environment = prefilter(renderer, env, 0, 10000);
  scene.environmentIntensity = 0.55;
  for (const g of [groundGeo, blockGeo]) g.dispose();
  for (const m of [groundMat, blockMat]) m.dispose();
}

/** Soft studio lighting for the car picker. */
export function applyStudioReflections(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const room = new RoomEnvironment();
  scene.environment = prefilter(renderer, room, 0.04);
  scene.environmentIntensity = 0.6;
  room.dispose();
}

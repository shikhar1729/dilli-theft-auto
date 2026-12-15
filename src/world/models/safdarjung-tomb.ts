// Safdarjung's Tomb (1754): a sandstone mausoleum with a marble dome and four corner
// towers, on a square arcaded terrace. Proportions are simplified for real time.
import * as THREE from 'three';
import { box, cyl, dome, lathe, mat } from '../landmarks';
import { mergeInPlace } from '../../geom';

export function safdarjungTomb(): THREE.Object3D {
  const g = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: 0xb4583f });
  const marble = new THREE.MeshLambertMaterial({ color: 0xf6f2ea });

  // One flat pointed-arch recess, facing +Z until turned.
  const arch = (w: number, h: number, m: THREE.Material) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h * 0.6);
    s.quadraticCurveTo(-w / 2, h * 0.85, 0, h);
    s.quadraticCurveTo(w / 2, h * 0.85, w / 2, h * 0.6);
    s.lineTo(w / 2, 0); s.closePath();
    return new THREE.Mesh(new THREE.ShapeGeometry(s), m);
  };

  // Terrace.
  const T = 33.5, TH = 4;
  g.add(box(T, TH, T, red), box(T + 0.5, 0.35, T + 0.5, mat.sandLight, 0, TH, 0));
  // Mausoleum: two storeys and a marble cornice.
  const y0 = TH + 0.35, W = 19, H = 12;
  g.add(box(W, H, W, red, 0, y0, 0), box(W + 0.7, 0.5, W + 0.7, marble, 0, y0 + H, 0));
  for (let side = 0; side < 4; side++) {
    const face = new THREE.Group();
    face.rotation.y = (side * Math.PI) / 2;
    for (let i = -4; i <= 4; i++) {
      const a = arch(2.2, 3, mat.dark);
      a.position.set(i * 3.4, 0.3, T / 2 + 0.04);
      face.add(a);
    }
    // Great central arch in a raised marble-edged frame, with stacked niches either side.
    face.add(box(8.6, H + 1.6, 0.8, marble, 0, y0, W / 2), box(7.9, H + 1.2, 0.9, red, 0, y0, W / 2));
    const great = arch(5.4, 10, mat.dark);
    great.position.set(0, y0, W / 2 + 0.5);
    face.add(great);
    for (const x of [-5.9, 5.9]) for (const y of [0.6, 6.4]) {
      const trim = arch(2.5, 4.5, marble), niche = arch(2, 4, mat.dark);
      trim.position.set(x, y0 + y, W / 2 + 0.04);
      niche.position.set(x, y0 + y, W / 2 + 0.08);
      face.add(trim, niche);
    }
    g.add(face);
  }
  // Corner towers, each topped by an open kiosk with a small dome.
  for (const x of [-W / 2, W / 2]) for (const z of [-W / 2, W / 2]) {
    g.add(cyl(1.7, 1.9, H + 1, red, x, y0, z, 8), cyl(2, 2, 0.35, marble, x, y0 + H + 1, z, 8));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.add(cyl(0.16, 0.16, 2.2, marble, x + Math.cos(a) * 1.4, y0 + H + 1.35, z + Math.sin(a) * 1.4, 6));
    }
    g.add(cyl(1.9, 1.9, 0.3, marble, x, y0 + H + 3.55, z, 8), dome(1.6, marble, x, y0 + H + 3.85, z, 1.1));
  }
  // Bulbous marble dome on a drum.
  const roof = y0 + H + 0.5;
  g.add(cyl(5.4, 5.6, 2.2, marble, 0, roof, 0, 28));
  const main = lathe([[5.4, 0], [6, 1.4], [6.1, 2.8], [5.6, 4.6], [4.3, 6.3], [2.4, 7.5], [0.8, 8.3], [0.01, 8.6]], marble);
  main.position.y = roof + 2.2;
  g.add(main, cyl(0.1, 0.25, 2, mat.gold, 0, roof + 10.6, 0, 8));

  mergeInPlace(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  return g;
}

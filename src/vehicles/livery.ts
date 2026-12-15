// The player's own decal image. It is scaled down and kept in this browser only.
import { toTexture } from '../textures';

const KEY = 'dilli-theft-auto-livery-v1';
const canvas = document.createElement('canvas');
canvas.width = 256; canvas.height = 128;
/** Shown on the car when the 'custom' decal is picked. */
export const liveryTexture = toTexture(canvas, false);

async function draw(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const g = canvas.getContext('2d')!;
  // Fit the whole image; whatever it does not cover stays transparent.
  const k = Math.min(canvas.width / img.width, canvas.height / img.height);
  const w = img.width * k, h = img.height * k;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  liveryTexture.needsUpdate = true;
}

/** Uses an image file as the livery. Rejects if the file is not a readable image. */
export async function setLivery(file: File) {
  const url = URL.createObjectURL(file);
  try { await draw(url); } finally { URL.revokeObjectURL(url); }
  try { localStorage.setItem(KEY, canvas.toDataURL('image/png')); } catch { /* private mode */ }
}

try {
  const saved = localStorage.getItem(KEY);
  if (saved) draw(saved).catch(() => {});
} catch { /* private mode */ }

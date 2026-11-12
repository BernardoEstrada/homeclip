import { ICON_MAX_PADDING, ICON_SIZE } from '@homeclip/shared';
import sharp from 'sharp';

/**
 * Maskable icon rendering, modelled on Progressier's maskable icon editor: a solid background fills
 * the whole square and the original is scaled to fit ("contain") inside a box inset by `padding`
 * (fraction of the size) on every side. The web preview (design-system MaskableIcon) uses the same
 * geometry, so what the admin sees is what the profile contains.
 */
export async function renderIcon(original: Buffer, background: string, padding: number, size = ICON_SIZE): Promise<Buffer> {
  const p = Math.min(Math.max(padding, 0), ICON_MAX_PADDING);
  const inner = Math.max(1, Math.round(size * (1 - 2 * p)));
  const offset = Math.round((size - inner) / 2);
  const logo = await sharp(original)
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: logo, left: offset, top: offset }])
    .flatten({ background })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

export interface IconAnalysis {
  width: number;
  height: number;
  /** Edges are (partly) transparent — a logo rather than a full-bleed icon. */
  transparent: boolean;
  /** Suggested background: the dominant edge colour of opaque images, white otherwise. */
  background: string;
  /** Suggested padding: 0 for full-bleed images, 10% for transparent logos (Progressier's default: logo inside the 80% safe zone). */
  padding: number;
}

/** Validates a PNG upload and suggests editor defaults by sampling its outer edge. */
export async function analyzeIcon(input: Buffer): Promise<IconAnalysis> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new Error('That file is not a readable image.');
  }
  if (meta.format !== 'png') throw new Error('Upload a PNG image.');
  if (!meta.width || !meta.height || meta.width < 48 || meta.height < 48) throw new Error('The image must be at least 48×48 pixels.');
  if (meta.width > 4096 || meta.height > 4096) throw new Error('The image must be at most 4096×4096 pixels.');

  const n = 64;
  const { data } = await sharp(input).resize(n, n, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const counts = new Map<string, number>();
  let transparentEdge = 0;
  let edge = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (x !== 0 && y !== 0 && x !== n - 1 && y !== n - 1) continue;
      const i = (y * n + x) * 4;
      edge++;
      if (data[i + 3]! < 250) {
        transparentEdge++;
        continue;
      }
      // Quantise a little so anti-aliasing noise doesn't split the vote.
      const key = [data[i]!, data[i + 1]!, data[i + 2]!].map((c) => Math.min(255, Math.round(c / 8) * 8)).join(',');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const transparent = transparentEdge / edge > 0.05;
  let background = '#ffffff';
  if (!transparent && counts.size) {
    const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    background = toHex(top![0].split(',').map(Number));
  }
  return { width: meta.width, height: meta.height, transparent, background, padding: transparent ? 0.1 : 0 };
}

function toHex(rgb: number[]): string {
  return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

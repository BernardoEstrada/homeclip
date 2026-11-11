import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { testPng } from '../test/helpers.js';
import { analyzeIcon, renderIcon } from './render.js';

async function pixel(buf: Buffer, x: number, y: number) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
}

describe('analyzeIcon', () => {
  it('opaque full-bleed images: sampled background, no padding', async () => {
    const a = await analyzeIcon(await testPng({ color: '#ff0000' }));
    expect(a).toMatchObject({ transparent: false, background: '#ff0000', padding: 0 });
  });

  it('transparent logos: white background and 12% padding', async () => {
    const a = await analyzeIcon(await testPng({ transparentMargin: 30 }));
    expect(a).toMatchObject({ transparent: true, background: '#ffffff', padding: 0.12 });
  });

  it('rejects non-PNG and tiny images', async () => {
    const jpg = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#000' } }).jpeg().toBuffer();
    await expect(analyzeIcon(jpg)).rejects.toThrow('PNG');
    await expect(analyzeIcon(await testPng({ size: 16 }))).rejects.toThrow('48');
    await expect(analyzeIcon(Buffer.from('nope'))).rejects.toThrow('readable');
  });
});

describe('renderIcon', () => {
  it('renders a 512 opaque PNG with the background in the padding and the logo in the centre', async () => {
    const out = await renderIcon(await testPng({ color: '#0000ff', transparentMargin: 50 }), '#00ff00', 0.2);
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([512, 512, 'png']);
    expect(await pixel(out, 5, 5)).toEqual([0, 255, 0, 255]);
    expect(await pixel(out, 256, 256)).toEqual([0, 0, 255, 255]);
  });

  it('keeps the aspect ratio of non-square images (contain)', async () => {
    const wide = await sharp({ create: { width: 400, height: 100, channels: 4, background: '#ff0000' } }).png().toBuffer();
    const out = await renderIcon(wide, '#ffffff', 0);
    expect(await pixel(out, 256, 10)).toEqual([255, 255, 255, 255]);
    expect(await pixel(out, 256, 256)).toEqual([255, 0, 0, 255]);
  });
});

import type { Frame } from '@metal-made/connections';

export async function toJpeg({ width, height, data }: Frame, quality: number): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());
}

export async function fromJpeg(jpeg: Uint8Array<ArrayBuffer>, takenAt: number): Promise<Frame> {
  const image = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
  const { width, height } = image;
  const context = new OffscreenCanvas(width, height).getContext('2d')!;
  context.drawImage(image, 0, 0);
  image.close();
  return { width, height, data: context.getImageData(0, 0, width, height).data, takenAt };
}

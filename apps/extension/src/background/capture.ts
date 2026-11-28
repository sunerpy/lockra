// The capture a scan sends Lockra: the browser's PNG of the tab as it is when it fits the app's
// limits (MAX_SCAN_BYTES decoded, MAX_SCAN_SIDE pixels on its longest side), else the picture drawn
// as a JPEG, at that side at most and smaller step by step until it fits. The steps are plain logic
// over a codec: the browser's own (createImageBitmap, OffscreenCanvas; a service worker in Chromium
// has both, as has Firefox's event page) or the tests'.
import { buffer, fromBase64, toBase64 } from "../noise/bytes";
import { MAX_SCAN_BYTES, MAX_SCAN_SIDE } from "../protocol/schemas";

/** The first JPEG's quality, and that of each smaller one after it. */
const FIRST_QUALITY = 0.92;
const NEXT_QUALITY = 0.85;
/** Each next JPEG's longest side, of the one before. */
const STEP = 0.8;
/** A JPEG still too large under this longest side is the last tried: a page's QR code smaller than
 *  that would be no use to read. */
const MIN_SIDE = 1280;

/** A decoded picture: its size, and what frees it. */
export interface Picture {
  width: number;
  height: number;
  close?(): void;
}

export interface Codec<P extends Picture = Picture> {
  /** The picture of an image's bytes (`type`: its MIME type). */
  decode(bytes: Uint8Array, type: string): Promise<P>;
  /** The picture drawn at `width` × `height`, as a JPEG of `quality`. */
  jpeg(picture: P, width: number, height: number, quality: number): Promise<Uint8Array>;
}

/** The image to send (base64), or why there is none. */
export type Fitted = { image: string } | { error: "too_large" | "capture_failed" };

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The header chunk's type, IHDR, which comes first. */
const IHDR = [0x49, 0x48, 0x44, 0x52];

/** A PNG's size, as its header says; null for anything else. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (!SIGNATURE.every((byte, index) => bytes[index] === byte)) return null;
  if (!IHDR.every((byte, index) => bytes[12 + index] === byte)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** The capture (`captureVisibleTab`'s data URL) as the app takes it. */
export async function fitCapture<P extends Picture>(
  dataUrl: string,
  codec: Codec<P>,
): Promise<Fitted> {
  const failed = { error: "capture_failed" } as const;
  const parsed = /^data:(image\/(?:png|jpeg));base64,(.*)$/s.exec(dataUrl);
  const type = parsed?.[1];
  const text = parsed?.[2] ?? "";
  const bytes = type ? fromBase64(text) : null;
  if (!type || !bytes || bytes.length === 0) return failed;
  const size = type === "image/png" ? pngSize(bytes) : null;
  if (
    size !== null &&
    bytes.length <= MAX_SCAN_BYTES &&
    Math.max(size.width, size.height) <= MAX_SCAN_SIDE
  )
    return { image: text };
  let picture: P;
  try {
    picture = await codec.decode(bytes, type);
  } catch {
    return failed;
  }
  try {
    const longest = Math.max(picture.width, picture.height);
    if (!(longest > 0)) return failed;
    let side = Math.min(longest, MAX_SCAN_SIDE);
    let quality = FIRST_QUALITY;
    for (;;) {
      const scale = side / longest;
      const width = Math.max(1, Math.round(picture.width * scale));
      const height = Math.max(1, Math.round(picture.height * scale));
      // One size after the other: each waits for the one before to be too large.
      // oxlint-disable-next-line no-await-in-loop
      const jpeg = await codec.jpeg(picture, width, height, quality);
      if (jpeg.length <= MAX_SCAN_BYTES) return { image: toBase64(jpeg) };
      if (side < MIN_SIDE) return { error: "too_large" };
      side = Math.floor(side * STEP);
      quality = NEXT_QUALITY;
    }
  } catch {
    return failed;
  } finally {
    picture.close?.();
  }
}

/** The browser's codec: an ImageBitmap of the bytes, drawn on an OffscreenCanvas. */
export const canvasCodec: Codec<ImageBitmap> = {
  decode: (bytes, type) => createImageBitmap(new Blob([buffer(bytes)], { type })),
  async jpeg(picture, width, height, quality) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2D context");
    context.drawImage(picture, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
    return new Uint8Array(await blob.arrayBuffer());
  },
};

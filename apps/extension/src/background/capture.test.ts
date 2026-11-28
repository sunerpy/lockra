// @vitest-environment node
// The capture a scan sends: the browser's PNG as it is when it fits the app's limits, else a JPEG
// drawn smaller step by step; and the real codec (createImageBitmap, OffscreenCanvas) on stubs.
import { fromBase64, toBase64 } from "../noise/bytes";
import { MAX_SCAN_BYTES, MAX_SCAN_SIDE } from "../protocol/schemas";
import { type Codec, type Picture, canvasCodec, fitCapture, pngSize } from "./capture";

/** A PNG's signature and header for `width` × `height`, then `extra` bytes of body. */
function png(width: number, height: number, extra = 0): Uint8Array {
  const bytes = new Uint8Array(33 + extra);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function dataUrl(bytes: Uint8Array, type = "image/png"): string {
  return `data:${type};base64,${toBase64(bytes)}`;
}

/** A codec whose JPEGs are `sizes(width)` bytes long, and what it was asked. */
function fakeCodec(width: number, height: number, sizes: (width: number) => number) {
  const calls: { width: number; height: number; quality: number }[] = [];
  const decoded: { bytes: number; type: string }[] = [];
  const picture: Picture & { closed: number } = {
    width,
    height,
    closed: 0,
    close() {
      this.closed += 1;
    },
  };
  const codec: Codec = {
    decode: async (bytes, type) => {
      decoded.push({ bytes: bytes.length, type });
      return picture;
    },
    jpeg: async (_picture, w, h, quality) => {
      calls.push({ width: w, height: h, quality });
      return new Uint8Array(sizes(w)).fill(7);
    },
  };
  return { codec, calls, decoded, picture };
}

describe("a PNG's size", () => {
  it("is read from its header", () => {
    expect(pngSize(png(1280, 900))).toEqual({ width: 1280, height: 900 });
    expect(pngSize(new Uint8Array(10))).toBeNull();
    const other = png(10, 10);
    other[1] = 0;
    expect(pngSize(other)).toBeNull();
    const chunk = png(10, 10);
    chunk[12] = 0x41;
    expect(pngSize(chunk)).toBeNull();
  });
});

describe("fitting a capture", () => {
  it("sends the browser's PNG as it is when it fits", async () => {
    const bytes = png(1280, 900, 1000);
    const { codec, calls, decoded } = fakeCodec(1280, 900, () => 0);
    expect(await fitCapture(dataUrl(bytes), codec)).toEqual({ image: toBase64(bytes) });
    expect(decoded).toEqual([]);
    expect(calls).toEqual([]);
    // As large as the app takes, no more.
    const largest = png(MAX_SCAN_SIDE, 10, MAX_SCAN_BYTES - 33);
    expect(await fitCapture(dataUrl(largest), codec)).toEqual({ image: toBase64(largest) });
  });

  it("draws one over the bytes as a JPEG of its size", async () => {
    const bytes = png(2560, 1600, MAX_SCAN_BYTES);
    const { codec, calls, decoded, picture } = fakeCodec(2560, 1600, () => 200_000);
    const fitted = await fitCapture(dataUrl(bytes), codec);
    expect(decoded).toEqual([{ bytes: bytes.length, type: "image/png" }]);
    expect(calls).toEqual([{ width: 2560, height: 1600, quality: 0.92 }]);
    expect(fitted).toEqual({ image: toBase64(new Uint8Array(200_000).fill(7)) });
    expect(fromBase64("image" in fitted ? fitted.image : "")?.length).toBe(200_000);
    expect(picture.closed).toBe(1);
  });

  it("draws one over the side at the longest side the app takes", async () => {
    const { codec, calls } = fakeCodec(8192, 2048, () => 1000);
    await fitCapture(dataUrl(png(8192, 2048, 100)), codec);
    expect(calls).toEqual([{ width: MAX_SCAN_SIDE, height: 1024, quality: 0.92 }]);
  });

  it("draws it smaller step by step, and gives up under 1280 pixels", async () => {
    const { codec, calls, picture } = fakeCodec(5000, 2500, () => MAX_SCAN_BYTES + 1);
    expect(await fitCapture(dataUrl(png(5000, 2500, MAX_SCAN_BYTES)), codec)).toEqual({
      error: "too_large",
    });
    expect(calls.map((c) => [c.width, c.quality])).toEqual([
      [4096, 0.92],
      [3276, 0.85],
      [2620, 0.85],
      [2096, 0.85],
      [1676, 0.85],
      [1340, 0.85],
      [1072, 0.85],
    ]);
    expect(calls.at(-1)?.height).toBe(536);
    expect(picture.closed).toBe(1);
    // The first that fits goes.
    const fits = fakeCodec(5000, 2500, (width) => (width <= 2096 ? 300_000 : MAX_SCAN_BYTES + 1));
    expect(await fitCapture(dataUrl(png(5000, 2500, MAX_SCAN_BYTES)), fits.codec)).toEqual({
      image: toBase64(new Uint8Array(300_000).fill(7)),
    });
    expect(fits.calls.map((c) => c.width)).toEqual([4096, 3276, 2620, 2096]);
  });

  it("decodes a capture whose header it cannot read, and draws a small one once", async () => {
    const jpeg = new Uint8Array(MAX_SCAN_BYTES + 10).fill(1);
    const { codec, calls, decoded } = fakeCodec(1000, 800, () => MAX_SCAN_BYTES + 1);
    expect(await fitCapture(dataUrl(jpeg, "image/jpeg"), codec)).toEqual({ error: "too_large" });
    expect(decoded).toEqual([{ bytes: jpeg.length, type: "image/jpeg" }]);
    expect(calls).toEqual([{ width: 1000, height: 800, quality: 0.92 }]);
  });

  it("fails on what is no capture, or one the codec cannot draw", async () => {
    const { codec } = fakeCodec(10, 10, () => 10);
    expect(await fitCapture("data:text/plain;base64,aGk=", codec)).toEqual({
      error: "capture_failed",
    });
    expect(await fitCapture("data:image/png;base64,not base64", codec)).toEqual({
      error: "capture_failed",
    });
    expect(await fitCapture("data:image/png;base64,", codec)).toEqual({ error: "capture_failed" });
    const broken: Codec = {
      decode: async () => {
        throw new Error("not an image");
      },
      jpeg: async () => new Uint8Array(),
    };
    expect(await fitCapture(dataUrl(png(9000, 10, 10)), broken)).toEqual({
      error: "capture_failed",
    });
    const picture = { width: 9000, height: 10, close: vi.fn() };
    const failing: Codec = {
      decode: async () => picture,
      jpeg: async () => {
        throw new Error("no canvas");
      },
    };
    expect(await fitCapture(dataUrl(png(9000, 10, 10)), failing)).toEqual({
      error: "capture_failed",
    });
    expect(picture.close).toHaveBeenCalledTimes(1);
    const empty: Codec = {
      decode: async () => ({ width: 0, height: 0 }),
      jpeg: async () => new Uint8Array(),
    };
    expect(await fitCapture(dataUrl(png(9000, 10, 10)), empty)).toEqual({
      error: "capture_failed",
    });
  });
});

describe("the browser's codec", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("decodes with createImageBitmap and draws a JPEG on an OffscreenCanvas", async () => {
    const bitmap = { width: 400, height: 300, close: vi.fn() };
    const createImageBitmap = vi.fn(async (_blob: Blob) => bitmap);
    const drawImage = vi.fn();
    const made: { width: number; height: number; options?: unknown }[] = [];
    class FakeCanvas {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {
        made.push({ width, height });
      }
      getContext(kind: string) {
        return kind === "2d" ? { drawImage } : null;
      }
      async convertToBlob(options: unknown) {
        const last = made.at(-1);
        if (last) last.options = options;
        return new Blob([new Uint8Array([1, 2, 3])]);
      }
    }
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    vi.stubGlobal("OffscreenCanvas", FakeCanvas);
    const picture = await canvasCodec.decode(new Uint8Array([9, 9, 9, 9]), "image/png");
    expect(picture).toBe(bitmap);
    const blob = createImageBitmap.mock.calls[0]?.[0];
    expect(blob?.type).toBe("image/png");
    expect(blob?.size).toBe(4);
    const jpeg = await canvasCodec.jpeg(picture, 200, 150, 0.85);
    expect(jpeg).toEqual(new Uint8Array([1, 2, 3]));
    expect(made).toEqual([
      { width: 200, height: 150, options: { type: "image/jpeg", quality: 0.85 } },
    ]);
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 200, 150);
  });

  it("fails where the canvas has no 2D context", async () => {
    class NoContext {
      getContext() {
        return null;
      }
    }
    vi.stubGlobal("OffscreenCanvas", NoContext);
    await expect(
      canvasCodec.jpeg({ width: 1, height: 1, close: () => undefined }, 1, 1, 0.9),
    ).rejects.toThrow("2D");
  });
});

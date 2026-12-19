// The photo helpers: fitWithin is pure, downscalePhoto runs on canvas and
// needs the jsdom gaps (createImageBitmap, canvas, object URLs) stubbed.

import {
  downscalePhoto,
  fileProblem,
  fitWithin,
  JPEG_QUALITY,
  MAX_BYTES,
  MAX_SIDE,
} from "./image";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("fitWithin scales a landscape photo down to the longer side", () => {
  expect(fitWithin(2000, 1000, MAX_SIDE)).toEqual({ width: 1600, height: 800 });
});

test("fitWithin scales a portrait photo down to the longer side", () => {
  expect(fitWithin(900, 3000, MAX_SIDE)).toEqual({ width: 480, height: 1600 });
});

test("fitWithin leaves a photo that already fits unchanged", () => {
  expect(fitWithin(800, 600, MAX_SIDE)).toEqual({ width: 800, height: 600 });
});

function fileOf(size: number, type: string, name = "foto.jpg"): File {
  return new File([new Uint8Array(size)], name, { type });
}

test("fileProblem lets a JPEG under the limit through", () => {
  expect(fileProblem(fileOf(500_000, "image/jpeg"))).toBeNull();
});

test("fileProblem lets the iPhone's HEIC through (it becomes JPEG here)", () => {
  expect(fileProblem(fileOf(500_000, "image/heic", "kuchen.heic"))).toBeNull();
});

test("fileProblem refuses a file over the upload limit", () => {
  expect(fileProblem(fileOf(MAX_BYTES + 1, "image/jpeg"))).toBe(
    "Das Foto ist zu gross (höchstens 10 MB).",
  );
});

test("fileProblem refuses a format the server would not keep", () => {
  expect(fileProblem(fileOf(10, "image/gif", "tanz.gif"))).toBe(
    "Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.",
  );
  expect(fileProblem(fileOf(10, "text/plain", "rezept.txt"))).toBe(
    "Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.",
  );
});

function stubCanvas(): {
  drawImage: ReturnType<typeof vi.fn>;
  toBlob: ReturnType<typeof vi.fn>;
} {
  const drawImage = vi.fn();
  const toBlob = vi.fn((callback: BlobCallback) =>
    callback(new Blob(["jpeg"], { type: "image/jpeg" })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(toBlob);
  return { drawImage, toBlob };
}

function stubObjectURLs(): void {
  Object.assign(URL, {
    createObjectURL: () => "blob:vorschau",
    revokeObjectURL: () => undefined,
  });
}

test("downscalePhoto draws the bitmap at the fitted size and exports JPEG", async () => {
  const { drawImage, toBlob } = stubCanvas();
  const bitmap = { width: 2000, height: 1000, close: vi.fn() };
  const createImageBitmap = vi.fn(() => Promise.resolve(bitmap));
  vi.stubGlobal("createImageBitmap", createImageBitmap);

  const blob = await downscalePhoto(new File(["x"], "kuchen.heic"));

  expect(createImageBitmap).toHaveBeenCalled();
  expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1600, 800);
  expect(bitmap.close).toHaveBeenCalled();
  expect(toBlob).toHaveBeenCalledWith(
    expect.any(Function),
    "image/jpeg",
    JPEG_QUALITY,
  );
  expect(blob.type).toBe("image/jpeg");
});

test("downscalePhoto falls back to an image element without createImageBitmap", async () => {
  stubCanvas();
  stubObjectURLs();
  vi.stubGlobal("createImageBitmap", undefined);
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 1200;
    naturalHeight = 600;
    set src(_url: string) {
      this.onload?.();
    }
  }
  vi.stubGlobal("Image", FakeImage);

  const blob = await downscalePhoto(new File(["x"], "kuchen.jpg"));

  expect(blob.type).toBe("image/jpeg");
});

test("downscalePhoto rejects when the image element cannot read the file", async () => {
  stubCanvas();
  stubObjectURLs();
  vi.stubGlobal("createImageBitmap", undefined);
  class BrokenImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_url: string) {
      this.onerror?.();
    }
  }
  vi.stubGlobal("Image", BrokenImage);

  await expect(downscalePhoto(new File(["x"], "kuchen.jpg"))).rejects.toThrow(
    "Dieses Bild konnte nicht gelesen werden.",
  );
});

test("downscalePhoto rejects when the canvas has no context", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => null,
  );
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => Promise.resolve({ width: 10, height: 10, close: vi.fn() })),
  );

  await expect(downscalePhoto(new File(["x"], "a.jpg"))).rejects.toThrow(
    "Dieses Bild konnte nicht verarbeitet werden.",
  );
});

test("downscalePhoto rejects when toBlob returns nothing", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback: BlobCallback) => callback(null),
  );
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => Promise.resolve({ width: 10, height: 10, close: vi.fn() })),
  );

  await expect(downscalePhoto(new File(["x"], "a.jpg"))).rejects.toThrow(
    "Dieses Bild konnte nicht verarbeitet werden.",
  );
});

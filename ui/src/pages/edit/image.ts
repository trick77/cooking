// Photo handling for the form: fitWithin (pure) computes the target size and
// downscalePhoto draws the file on a canvas and exports it as JPEG, so the
// server never sees huge files and never sees HEIC.

export const MAX_SIDE = 1600;
export const JPEG_QUALITY = 0.85;

export interface Size {
  width: number;
  height: number;
}

// fitWithin scales a photo size so the longer side is at most `max` px. A
// photo that already fits is returned unchanged.
export function fitWithin(width: number, height: number, max: number): Size {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

function loadViaImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Dieses Bild konnte nicht gelesen werden."));
    };
    image.src = url;
  });
}

// decode reads the pixel size from the file: createImageBitmap where the
// browser has it, an <img> plus object URL as the fallback.
async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => bitmap.close(),
    };
  }
  const image = await loadViaImageElement(file);
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    release: () => undefined,
  };
}

// downscalePhoto resizes a chosen file to at most 1600 px on the longer side
// and re-encodes it as JPEG (quality 0.85).
export async function downscalePhoto(file: File): Promise<Blob> {
  const decoded = await decode(file);
  const size = fitWithin(decoded.width, decoded.height, MAX_SIDE);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (context === null) {
    decoded.release();
    throw new Error("Dieses Bild konnte nicht verarbeitet werden.");
  }
  context.drawImage(decoded.source, 0, 0, size.width, size.height);
  decoded.release();
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Dieses Bild konnte nicht verarbeitet werden."));
      },
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
}

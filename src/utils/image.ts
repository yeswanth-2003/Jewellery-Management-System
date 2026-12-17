export const MAX_REFERENCE_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB raw input cap before compression
export const MAX_REFERENCE_IMAGE_DIMENSION = 1024;
export const MAX_DIRECT_IMAGE_BYTES = 350 * 1024; // Keep already-compact raster photos without lossy re-encode

const SAFE_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function shouldSkipRecompression(
  fileSizeBytes: number,
  width: number,
  height: number,
  maxDimension: number = MAX_REFERENCE_IMAGE_DIMENSION,
  maxDirectBytes: number = MAX_DIRECT_IMAGE_BYTES
): boolean {
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > maxDirectBytes) {
    return false;
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return false;
  }
  return width <= maxDimension && height <= maxDimension;
}

export function validateReferenceImageFile(file: { type: string; size: number }): string | null {
  const mime = (file.type || '').toLowerCase();
  if (!mime.startsWith('image/') || mime === 'image/svg+xml') {
    return 'Please choose a photo (JPG, PNG, or WebP image).';
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return 'Selected image file is empty.';
  }
  if (file.size > MAX_REFERENCE_IMAGE_BYTES) {
    return 'Image is too large. Please choose a photo under 15 MB.';
  }
  return null;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number = MAX_REFERENCE_IMAGE_DIMENSION
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: maxDimension, height: maxDimension };
  }
  if (width <= maxDimension && height <= maxDimension) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  if (width >= height) {
    const scale = maxDimension / width;
    return { width: maxDimension, height: Math.max(1, Math.round(height * scale)) };
  }
  const scale = maxDimension / height;
  return { width: Math.max(1, Math.round(width * scale)), height: maxDimension };
}

export function isSafeImageDataUrl(url: string | undefined | null): url is string {
  if (typeof url !== 'string' || url.length < 32) return false;
  return SAFE_DATA_URL_REGEX.test(url);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read selected image.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      reject(new Error('Image decoding timed out.'));
    }, 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('Could not decode selected image.'));
    };
    img.src = src;
  });
}

/**
 * Validates and compresses an uploaded order reference image to a lightweight data URL
 * (max 1024px on longest side) so it stays fast in IndexedDB and light during MongoDB sync.
 */
export async function compressImageFileToDataUrl(
  file: File,
  maxDimension: number = MAX_REFERENCE_IMAGE_DIMENSION,
  quality: number = 0.8
): Promise<string> {
  const err = validateReferenceImageFile(file);
  if (err) throw new Error(err);

  const rawDataUrl = await readFileAsDataUrl(file);

  try {
    const img = await loadImageElement(rawDataUrl);
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;

    // Fast path: keep compact safe raster photos directly without slow GPU canvas readback or re-encode bloat
    if (isSafeImageDataUrl(rawDataUrl) && shouldSkipRecompression(file.size, naturalW, naturalH, maxDimension)) {
      return rawDataUrl;
    }

    const { width, height } = computeScaledDimensions(naturalW, naturalH, maxDimension);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      if (isSafeImageDataUrl(rawDataUrl)) return rawDataUrl;
      throw new Error('Could not process selected image.');
    }

    // Fill warm white backdrop so transparent PNGs compress cleanly to JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const compressed = canvas.toDataURL('image/jpeg', quality);
    if (isSafeImageDataUrl(compressed)) {
      return compressed;
    }
  } catch {
    // Fallback to raw data URL if browser cannot canvas-decode (e.g. headless quirks)
  }

  if (isSafeImageDataUrl(rawDataUrl)) {
    return rawDataUrl;
  }
  throw new Error('Unsupported image format. Please choose a JPG, PNG, or WebP photo.');
}

// Client-side WebP compressor to stay well inside Supabase Free 1 GB total storage cap
// Supports attachments up to 50 MB (5x larger than Discord Free's 10 MB!).

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export interface CompressTarget {
  maxWidth: number;
  maxHeight: number;
  quality: number;
}

export const COMPRESS_TARGETS = {
  attachment: { maxWidth: 1920, maxHeight: 1920, quality: 0.82 },
  avatar: { maxWidth: 512, maxHeight: 512, quality: 0.88 },
  banner: { maxWidth: 1000, maxHeight: 400, quality: 0.86 }, // 5:2 aspect
  emoji: { maxWidth: 64, maxHeight: 64, quality: 0.88 },
  sticker: { maxWidth: 160, maxHeight: 160, quality: 0.85 },
} as const;

export interface PreparedUpload {
  blob: Blob;
  fileName: string;
  mimeType: string;
  originalBytes: number;
  finalBytes: number;
  width?: number;
  height?: number;
  wasCompressed: boolean;
}

export async function prepareFileForUpload(
  file: File,
  target: CompressTarget = COMPRESS_TARGETS.attachment,
  keepOriginal = false,
): Promise<PreparedUpload> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`File exceeds 50 MB limit (${(file.size / 1024 / 1024).toFixed(1)} MB).`);
  }

  const inferredMime =
    file.type && file.type !== 'application/octet-stream'
      ? file.type
      : /\.png$/i.test(file.name)
        ? 'image/png'
        : /\.webp$/i.test(file.name)
          ? 'image/webp'
          : /\.jpe?g$/i.test(file.name)
            ? 'image/jpeg'
            : /\.gif$/i.test(file.name)
              ? 'image/gif'
              : file.type;

  const isCompressibleImage =
    !keepOriginal &&
    /^image\/(jpeg|jpg|png|webp|bmp)$/i.test(inferredMime) &&
    file.size > 30 * 1024;

  if (!isCompressibleImage) {
    return {
      blob: file,
      fileName: file.name,
      mimeType: inferredMime === 'image/jpg' ? 'image/jpeg' : inferredMime || 'application/octet-stream',
      originalBytes: file.size,
      finalBytes: file.size,
      wasCompressed: false,
    };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, target.maxWidth / bitmap.width, target.maxHeight / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      throw new Error('Canvas unavailable');
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', target.quality),
    );

    if (!webpBlob || webpBlob.size >= file.size) {
      return {
        blob: file,
        fileName: file.name,
        mimeType: file.type,
        originalBytes: file.size,
        finalBytes: file.size,
        width,
        height,
        wasCompressed: false,
      };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '');
    return {
      blob: webpBlob,
      fileName: `${baseName}.webp`,
      mimeType: 'image/webp',
      originalBytes: file.size,
      finalBytes: webpBlob.size,
      width,
      height,
      wasCompressed: true,
    };
  } catch {
    return {
      blob: file,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      originalBytes: file.size,
      finalBytes: file.size,
      wasCompressed: false,
    };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

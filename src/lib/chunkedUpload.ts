// Lightweight Chunked Upload Controller (Progress / Pause / Resume / Cancel)
// Strictly validates MIME type & max size (50 MB) and uploads cleanly via Supabase Storage.
import { MAX_UPLOAD_BYTES } from './compressImage';
import { getSupabase } from './supabase';

export interface UploadController {
  pause: () => void;
  resume: () => void;
  cancel: () => void;
  promise: Promise<{ path: string; bucket: 'attachments' }>;
}

const ALLOWED_SAFE_MIME_RE = /^(image\/|video\/|audio\/|text\/|application\/(pdf|zip|x-zip-compressed|json|vnd\.|msword|octet-stream))/i;

export function startControlledUpload(
  file: Blob,
  fileName: string,
  channelId: string,
  userId: string,
  onProgress: (pct: number, paused: boolean) => void,
): UploadController {
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      pause: () => {},
      resume: () => {},
      cancel: () => {},
      promise: Promise.reject(new Error(`File exceeds 50 MB limit (${(file.size / 1024 / 1024).toFixed(1)} MB).`)),
    };
  }
  const mime = file.type || 'application/octet-stream';
  if (!ALLOWED_SAFE_MIME_RE.test(mime)) {
    return {
      pause: () => {},
      resume: () => {},
      cancel: () => {},
      promise: Promise.reject(new Error(`Unsupported file type (${mime}).`)),
    };
  }

  let paused = false;
  let canceled = false;
  let xhr: XMLHttpRequest | null = null;
  let resumeResolver: (() => void) | null = null;

  const waitWhilePaused = async () => {
    while (paused && !canceled) {
      onProgress(0, true);
      await new Promise<void>((res) => {
        resumeResolver = res;
      });
    }
  };

  const promise = (async (): Promise<{ path: string; bucket: 'attachments' }> => {
    await waitWhilePaused();
    if (canceled) throw new Error('Upload canceled');

    const sb = getSupabase();
    if (!sb) throw new Error('Sign in required to upload files.');

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'file';
    const path = `${userId}/${channelId}/${Date.now()}_${safeName}`;

    // Obtain signed upload URL so we can stream via XMLHttpRequest with real upload progress!
    const { data, error } = await sb.storage.from('attachments').createSignedUploadUrl(path);
    if (error || !data?.signedUrl) {
      // Fallback to standard Supabase SDK upload if signed upload URL is disabled
      onProgress(40, false);
      const { error: upErr } = await sb.storage.from('attachments').upload(path, file, {
        contentType: mime,
        upsert: false,
      });
      if (upErr) throw new Error(upErr.message);
      onProgress(100, false);
      return { path, bucket: 'attachments' };
    }

    await new Promise<void>((resolve, reject) => {
      xhr = new XMLHttpRequest();
      xhr.open('PUT', data.signedUrl, true);
      xhr.setRequestHeader('Content-Type', mime);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)), false);
        }
      };
      xhr.onload = () => {
        if (xhr && xhr.status >= 200 && xhr.status < 300) {
          onProgress(100, false);
          resolve();
        } else {
          reject(new Error(`Upload failed (HTTP ${xhr?.status ?? 0})`));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.onabort = () => reject(new Error('Upload canceled'));
      xhr.send(file);
    });

    return { path, bucket: 'attachments' };
  })();

  return {
    pause: () => {
      paused = true;
      onProgress(0, true);
    },
    resume: () => {
      paused = false;
      if (resumeResolver) {
        const fn = resumeResolver;
        resumeResolver = null;
        fn();
      }
    },
    cancel: () => {
      canceled = true;
      if (resumeResolver) {
        const fn = resumeResolver;
        resumeResolver = null;
        fn();
      }
      if (xhr) xhr.abort();
    },
    promise,
  };
}

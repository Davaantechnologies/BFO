/**
 * Image storage helper — Cloudinary (free tier) with an automatic local
 * fallback.
 *
 * When CLOUDINARY_CLOUD_NAME + CLOUDINARY_UPLOAD_PRESET are configured,
 * data-URL images are pushed to Cloudinary and only the secure CDN URL is
 * persisted. Without env config the data URL is stored as-is (current local
 * behaviour), so development keeps working with zero setup.
 */

const CLOUD = process.env.CLOUDINARY_CLOUD_NAME;
const PRESET = process.env.CLOUDINARY_UPLOAD_PRESET;

export const cloudinaryEnabled = Boolean(CLOUD && PRESET);

/** Upload one data-URL image; returns the URL to persist. */
export async function uploadImage(dataUrl: string): Promise<string> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl; // already a URL
  if (!cloudinaryEnabled) return dataUrl; // local fallback: store inline

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ file: dataUrl, upload_preset: PRESET }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Image upload failed (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }
  const json = (await res.json()) as { secure_url?: string };
  if (!json.secure_url) throw new ImageUploadError('Image upload failed: no URL returned');
  return json.secure_url;
}

class ImageUploadError extends Error {}

/**
 * Recursively replace every data-URL image inside a config object/array with
 * its Cloudinary URL (used for receipt/banner configs). Returns a new object;
 * input is not mutated.
 */
export async function uploadDataUrls<T>(value: T): Promise<T> {
  if (!cloudinaryEnabled) return value;
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) {
      try {
        return (await uploadImage(value)) as unknown as T;
      } catch {
        return value; // keep local copy if the network upload fails
      }
    }
    return value;
  }
  if (Array.isArray(value)) {
    return (await Promise.all(value.map((v) => uploadDataUrls(v)))) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = await uploadDataUrls(v);
    }
    return out as T;
  }
  return value;
}

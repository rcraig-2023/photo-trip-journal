export type PhotoMeta = {
  capturedAt: string | null;
  lat: number | null;
  lng: number | null;
};

export type Optimized = {
  blob: Blob;
  mime: string;
  ext: string;
  width: number;
  height: number;
  hash: string;
  meta: PhotoMeta;
};

const MAX_DIM = 2000;

/**
 * Finds the TIFF header offset inside a JPEG APP1 segment OR inside an
 * iPhone HEIC/HEIF container (`Exif\0\0MM\0*` or `Exif\0\0II*\0`).
 */
export function findExifTiffOffset(view: DataView): number {
  const len = view.byteLength;
  if (len < 16) return -1;

  // Fast path 1: Standard JPEG APP1 Exif segment
  if (view.getUint16(0) === 0xffd8) {
    let offset = 2;
    while (offset + 4 < len) {
      if (view.getUint8(offset) !== 0xff) break;
      const marker = view.getUint8(offset + 1);
      const size = view.getUint16(offset + 2);
      if (marker === 0xe1 && offset + 10 < len && view.getUint32(offset + 4) === 0x45786966) {
        return offset + 10;
      }
      if (size < 2) break;
      offset += 2 + size;
    }
  }

  // Fast path 2: Scan for embedded `Exif\0\0` immediately followed by TIFF magic (`MM\0*` or `II*\0`)
  // Works for iPhone HEIC/HEIF, WebP, and non-standard JPEGs.
  for (let i = 0; i + 10 <= len; i++) {
    if (
      view.getUint8(i) === 0x45 && // 'E'
      view.getUint8(i + 1) === 0x78 && // 'x'
      view.getUint8(i + 2) === 0x69 && // 'i'
      view.getUint8(i + 3) === 0x66 && // 'f'
      view.getUint8(i + 4) === 0x00 &&
      view.getUint8(i + 5) === 0x00
    ) {
      const b0 = view.getUint8(i + 6);
      const b1 = view.getUint8(i + 7);
      const b2 = view.getUint8(i + 8);
      const b3 = view.getUint8(i + 9);
      const isMM = b0 === 0x4d && b1 === 0x4d && b2 === 0x00 && b3 === 0x2a;
      const isII = b0 === 0x49 && b1 === 0x49 && b2 === 0x2a && b3 === 0x00;
      if (isMM || isII) {
        return i + 6;
      }
    }
  }

  return -1;
}

/** Pure buffer EXIF parser supporting both JPEG and iPhone HEIC/HEIF files. */
export function parseExifFromBuffer(buffer: ArrayBuffer): PhotoMeta {
  const empty: PhotoMeta = { capturedAt: null, lat: null, lng: null };
  try {
    const head = new DataView(buffer);
    const tiff = findExifTiffOffset(head);
    if (tiff < 0 || tiff + 8 > head.byteLength) return empty;

    const little = head.getUint16(tiff) === 0x4949;
    const u16 = (p: number) => head.getUint16(p, little);
    const u32 = (p: number) => head.getUint32(p, little);

    let capturedOriginal: string | null = null;
    let capturedFallback: string | null = null;
    let lat: number | null = null;
    let lng: number | null = null;
    let latRef: string | null = null;
    let lngRef: string | null = null;

    const rational = (p: number) => {
      if (p + 8 > head.byteLength) return NaN;
      const den = u32(p + 4);
      return den ? u32(p) / den : 0;
    };
    const dms = (p: number) => {
      const deg = rational(p);
      const min = rational(p + 8);
      const sec = rational(p + 16);
      if (Number.isNaN(deg) || Number.isNaN(min) || Number.isNaN(sec)) return null;
      return deg + min / 60 + sec / 3600;
    };
    const ascii = (p: number, len: number) => {
      let s = "";
      const limit = Math.min(len, head.byteLength - p);
      for (let i = 0; i < limit; i++) {
        const ch = head.getUint8(p + i);
        if (ch === 0) break;
        s += String.fromCharCode(ch);
      }
      return s;
    };

    const visited = new Set<number>();
    const walk = (dir: number, gps: boolean) => {
      if (dir < 0 || dir + 2 > head.byteLength || visited.has(dir)) return;
      visited.add(dir);
      const count = u16(dir);
      for (let i = 0; i < count; i++) {
        const e = dir + 2 + i * 12;
        if (e + 12 > head.byteLength) return;
        const tag = u16(e);
        const type = u16(e + 2);
        const cnt = u32(e + 4);
        const typeSize = type === 5 || type === 10 ? 8 : type === 4 || type === 9 ? 4 : type === 3 ? 2 : 1;
        const byteLen = cnt * typeSize;
        const valOff = byteLen > 4 ? tiff + u32(e + 8) : e + 8;
        if (valOff < 0 || valOff >= head.byteLength) continue;

        if (!gps && (tag === 0x9003 || tag === 0x9004 || tag === 0x0132) && cnt >= 19) {
          const s = ascii(valOff, cnt);
          const m = s.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
          if (m) {
            const iso = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`).toISOString();
            if (tag === 0x9003) capturedOriginal = iso;
            else if (!capturedFallback) capturedFallback = iso;
          }
        }
        if (!gps && tag === 0x8769) walk(tiff + u32(e + 8), false);
        if (!gps && tag === 0x8825) walk(tiff + u32(e + 8), true);
        if (gps && tag === 0x0001) latRef = ascii(valOff, Math.max(cnt, 2)).trim().toUpperCase();
        if (gps && tag === 0x0002) lat = dms(valOff);
        if (gps && tag === 0x0003) lngRef = ascii(valOff, Math.max(cnt, 2)).trim().toUpperCase();
        if (gps && tag === 0x0004) lng = dms(valOff);
      }
    };

    walk(tiff + u32(tiff + 4), false);

    // Apply hemisphere sign AFTER all GPS tags have been read (0x0001/0x0003 precede 0x0002/0x0004!)
    if (lat !== null && latRef === "S") lat = -Math.abs(lat);
    if (lng !== null && lngRef === "W") lng = -Math.abs(lng);

    return {
      capturedAt: capturedOriginal ?? capturedFallback,
      lat: lat !== null && Number.isFinite(lat) ? lat : null,
      lng: lng !== null && Number.isFinite(lng) ? lng : null,
    };
  } catch {
    return empty;
  }
}

/** Read capture time + GPS from a JPEG or iPhone HEIC/HEIF file's EXIF block. */
export async function readExif(file: File): Promise<PhotoMeta> {
  const empty: PhotoMeta = { capturedAt: null, lat: null, lng: null };
  try {
    // First 512 KB covers almost all JPEGs and standard iPhone HEIC files
    const firstChunk = await file.slice(0, 512 * 1024).arrayBuffer();
    const firstMeta = parseExifFromBuffer(firstChunk);
    if (firstMeta.capturedAt || firstMeta.lat !== null) {
      return firstMeta;
    }

    // Some HEIC files store metadata near the end of the file; scan tail if needed
    if (file.size > 512 * 1024 && file.size <= 25 * 1024 * 1024) {
      const tailStart = Math.max(0, file.size - 512 * 1024);
      const tailChunk = await file.slice(tailStart).arrayBuffer();
      return parseExifFromBuffer(tailChunk);
    }
    return empty;
  } catch {
    return empty;
  }
}

async function sha256(blob: Blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/** iPhone photos often arrive as HEIC/HEIF, which most browsers cannot decode. */
export function isHeic(file: File) {
  const mime = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return (
    mime === "image/heic" ||
    mime === "image/heif" ||
    mime === "image/heic-sequence" ||
    mime === "image/heif-sequence" ||
    /\.hei[cf]$/.test(name)
  );
}

/** Upload the file untouched when the browser can't decode it (e.g. HEIC). */
async function rawPhoto(file: File, meta?: PhotoMeta): Promise<Optimized> {
  const ext = (file.name.split(".").pop() || "heic").toLowerCase();
  const resolved = meta ?? (await readExif(file));
  return {
    blob: file,
    mime: file.type || "image/heic",
    ext,
    width: 0,
    height: 0,
    hash: await sha256(file),
    meta: {
      capturedAt: resolved.capturedAt ?? new Date(file.lastModified || Date.now()).toISOString(),
      lat: resolved.lat,
      lng: resolved.lng,
    },
  };
}

/**
 * Downscale to <= 2000px, re-encode as WebP (JPEG fallback) and fingerprint.
 * Re-drawing through a canvas also drops EXIF and other metadata, so we read
 * what we need from the original first. HEIC/HEIF files are converted client-side
 * to JPEG before downscaling so they don't consume raw storage.
 */
export async function optimizePhoto(file: File): Promise<Optimized> {
  const meta = await readExif(file);
  let sourceBlob: Blob = file;

  if (isHeic(file)) {
    try {
      const { heicTo } = await import("heic-to");
      sourceBlob = await heicTo({ blob: file, type: "image/jpeg", quality: 0.85 });
    } catch {
      try {
        const { default: heic2any } = await import("heic2any");
        const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.85 });
        const first = Array.isArray(converted) ? converted[0] : converted;
        if (first) sourceBlob = first;
      } catch {
        return rawPhoto(file, meta);
      }
    }
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(sourceBlob);
  } catch {
    // Browser can't decode this format — keep the original bytes.
    return rawPhoto(file, meta);
  }

  const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close?.();
    return rawPhoto(file, meta);
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  let mime = "image/webp";
  let blob = await encode(canvas, mime, 0.82);
  if (!blob || blob.type !== "image/webp") {
    mime = "image/jpeg";
    blob = await encode(canvas, mime, 0.82);
  }
  if (!blob) return rawPhoto(file, meta);

  return {
    blob,
    mime,
    ext: mime === "image/webp" ? "webp" : "jpg",
    width,
    height,
    hash: await sha256(blob),
    meta: {
      capturedAt: meta.capturedAt ?? new Date(file.lastModified || Date.now()).toISOString(),
      lat: meta.lat,
      lng: meta.lng,
    },
  };
}

export function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.readAsDataURL(blob);
  });
}

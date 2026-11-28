// Phone-as-light-meter: reads exposure data from a photo's EXIF and turns it
// into the scene brightness (EV at ISO 100). Pure, no DOM. Works for JPEG and
// HEIC (both carry an "Exif\0\0" + TIFF block). The photo never leaves the device.

const TAGS = {
  make: 0x010f,
  model: 0x0110,
  exifPointer: 0x8769,
  exposureTime: 0x829a,
  fNumber: 0x829d,
  iso: 0x8827,
  isoSpeed: 0x8833,
  shutterSpeedValue: 0x9201,
  apertureValue: 0x9202,
  brightnessValue: 0x9203,
  exposureBias: 0x9204,
  lensModel: 0xa434,
  dateTimeOriginal: 0x9003,
  offsetTimeOriginal: 0x9011,
};

function findTiff(bytes) {
  // "Exif\0\0" followed by a TIFF header ("II*\0" or "MM\0*").
  for (let i = 0; i < bytes.length - 10; i++) {
    if (bytes[i] === 0x45 && bytes[i + 1] === 0x78 && bytes[i + 2] === 0x69 && bytes[i + 3] === 0x66 && bytes[i + 4] === 0 && bytes[i + 5] === 0) {
      const t = i + 6;
      const ii = bytes[t] === 0x49 && bytes[t + 1] === 0x49 && bytes[t + 2] === 0x2a && bytes[t + 3] === 0;
      const mm = bytes[t] === 0x4d && bytes[t + 1] === 0x4d && bytes[t + 2] === 0 && bytes[t + 3] === 0x2a;
      if (ii || mm) return { start: t, little: ii };
    }
  }
  return null;
}

function readIFD(view, tiff, offset, little) {
  const out = {};
  const base = tiff;
  if (base + offset + 2 > view.byteLength) return out;
  const count = view.getUint16(base + offset, little);
  for (let n = 0; n < count; n++) {
    const e = base + offset + 2 + n * 12;
    if (e + 12 > view.byteLength) break;
    const tag = view.getUint16(e, little);
    const type = view.getUint16(e + 2, little);
    const num = view.getUint32(e + 4, little);
    const sizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
    const size = (sizes[type] || 1) * num;
    const valueOffset = size <= 4 ? e + 8 : base + view.getUint32(e + 8, little);
    if (valueOffset + size > view.byteLength) continue;
    let value;
    switch (type) {
      case 2: {
        let s = '';
        for (let k = 0; k < num; k++) {
          const c = view.getUint8(valueOffset + k);
          if (!c) break;
          s += String.fromCharCode(c);
        }
        value = s.trim();
        break;
      }
      case 3: value = view.getUint16(valueOffset, little); break;
      case 4: value = view.getUint32(valueOffset, little); break;
      case 9: value = view.getInt32(valueOffset, little); break;
      case 5: {
        const d = view.getUint32(valueOffset + 4, little);
        value = d ? view.getUint32(valueOffset, little) / d : null;
        break;
      }
      case 10: {
        const d = view.getInt32(valueOffset + 4, little);
        value = d ? view.getInt32(valueOffset, little) / d : null;
        break;
      }
      default: value = null;
    }
    out[tag] = value;
  }
  return out;
}

export function parseExposureExif(buffer) {
  const bytes = new Uint8Array(buffer);
  const found = findTiff(bytes);
  if (!found) return null;
  const view = new DataView(buffer);
  const { start, little } = found;
  const ifd0Offset = view.getUint32(start + 4, little);
  const ifd0 = readIFD(view, start, ifd0Offset, little);
  const exif = ifd0[TAGS.exifPointer] ? readIFD(view, start, ifd0[TAGS.exifPointer], little) : {};
  const pick = (tag) => exif[tag] ?? ifd0[tag] ?? null;

  let exposureTime = pick(TAGS.exposureTime);
  let fNumber = pick(TAGS.fNumber);
  const tv = pick(TAGS.shutterSpeedValue);
  const av = pick(TAGS.apertureValue);
  if (!(exposureTime > 0) && Number.isFinite(tv)) exposureTime = 2 ** -tv;
  if (!(fNumber > 0) && Number.isFinite(av)) fNumber = Math.sqrt(2) ** av;
  return {
    exposureTime: exposureTime > 0 ? exposureTime : null,
    fNumber: fNumber > 0 ? fNumber : null,
    iso: pick(TAGS.iso) || pick(TAGS.isoSpeed) || null,
    exposureBias: pick(TAGS.exposureBias) ?? 0,
    brightness: pick(TAGS.brightnessValue),
    make: ifd0[TAGS.make] || '',
    model: ifd0[TAGS.model] || '',
    lens: exif[TAGS.lensModel] || '',
    takenAt: exifDate(exif[TAGS.dateTimeOriginal], exif[TAGS.offsetTimeOriginal]),
  };
}

// "2026:11:28 14:32:05" (+ optional "+03:00") → ISO string, or null.
export function exifDate(value, offset) {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(value || ''));
  if (!m) return null;
  const [, y, mo, d, h, mi, se] = m.map(Number);
  if (/^[+-]\d{2}:\d{2}$/.test(String(offset || ''))) {
    const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${offset}`);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  const local = new Date(y, mo - 1, d, h, mi, se);
  return Number.isFinite(local.getTime()) ? local.toISOString() : null;
}

// EXIF sits at the start of a JPEG/HEIC; read just the head of big photos
// (phones can run out of memory on a 5 MB+ buffer), the whole file only if needed.
export async function readExposureFromFile(file, headBytes = 512 * 1024) {
  const head = await file.slice(0, headBytes).arrayBuffer();
  const meta = parseExposureExif(head);
  if ((meta && (meta.exposureTime || Number.isFinite(meta.brightness))) || file.size <= headBytes) return meta;
  return parseExposureExif(await file.arrayBuffer());
}

// Scene brightness as EV at ISO 100. The phone exposed for what it metered,
// so the photo's own settings describe the light:
//   EV100 = log2(N² / t) − log2(ISO / 100) + exposure bias
// Falls back to the APEX brightness value (EV100 = Bv + 5).
export function sceneEV100(meta) {
  if (!meta) return null;
  const { exposureTime: t, fNumber: N, iso, exposureBias = 0, brightness } = meta;
  if (t > 0 && N > 0 && iso > 0) {
    return Math.log2((N * N) / t) - Math.log2(iso / 100) + (Number(exposureBias) || 0);
  }
  if (Number.isFinite(brightness)) return brightness + 5;
  return null;
}

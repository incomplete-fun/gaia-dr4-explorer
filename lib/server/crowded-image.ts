import { crc32, deflateSync } from "node:zlib";
import { isValidSourceId } from "../ids";
import type { ImagePreview, ImageStar } from "../crowded-images";

type Reader = ReadableStreamDefaultReader<Uint8Array>;

/** Consume a FITS record or pixel row without buffering the full detector frame. */
function bytesFrom(reader: Reader) {
  let chunk = Buffer.alloc(0) as Buffer;
  return async (size: number) => {
    const out = Buffer.allocUnsafe(size);
    for (let at = 0; at < size;) {
      if (!chunk.length) {
        const { value, done } = await reader.read();
        if (done) throw new Error("Incomplete Gaia FITS file.");
        chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      }
      const n = Math.min(size - at, chunk.length);
      chunk.copy(out, at, 0, n);
      chunk = chunk.subarray(n);
      at += n;
    }
    return out;
  };
}
type Read = ReturnType<typeof bytesFrom>;
async function header(read: Read) {
  const fields: Record<string, string> = {};
  for (let block = 0; block < 32; block++) {
    const data = (await read(2880)).toString("ascii");
    for (let i = 0; i < data.length; i += 80) {
      const key = data.slice(i, i + 8).trim();
      if (key === "END") return fields;
      if (data[i + 8] === "=") fields[key] = data.slice(i + 10, i + 80).split("/")[0].trim().replace(/^'|'$/g, "").trim();
    }
  }
  throw new Error("Unexpected FITS header length.");
}
function positive(raw: string, max: number) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0 || n > max) throw new Error("Unsupported Gaia image dimensions.");
  return n;
}

function pngChunk(name: string, payload: Buffer) {
  const tag = Buffer.from(name);
  const chunk = Buffer.alloc(payload.length + 12);
  chunk.writeUInt32BE(payload.length);
  tag.copy(chunk, 4);
  payload.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(payload, crc32(tag)), payload.length + 8);
  return chunk;
}

function grayscale(sums: Float64Array, counts: Uint16Array, width: number, height: number) {
  const values: number[] = [];
  const stride = Math.max(1, Math.floor(sums.length / 32000));
  for (let i = 0; i < sums.length; i++) {
    if (!counts[i]) continue;
    sums[i] /= counts[i];
    if (i % stride === 0) values.push(sums[i]);
  }
  values.sort((a,b) => a-b);
  const lo = values[Math.floor(values.length * 0.02)] ?? 0;
  const hi = values[Math.floor(values.length * 0.995)] ?? lo;
  const scale = 10 / (hi > lo ? hi - lo : 1);
  const pixels = Buffer.alloc(height * (width + 1)); // PNG filter 0 before each row
  for (let y = 0; y < height; y++) {
    // FITS pixel y increases upwards. The first PNG row is the top of the image.
    const start = (height - y - 1) * (width + 1) + 1;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (counts[i]) pixels[start + x] = Math.round(255 * Math.min(1, Math.asinh(Math.max(0, sums[i] - lo) * scale) / Math.asinh(10)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(pixels)), pngChunk("IEND", Buffer.alloc(0))]).toString("base64");
}

async function readStars(read: Read, h: Record<string,string>, fake: boolean) {
  if (h.XTENSION !== "BINTABLE") throw new Error("Missing FITS reference-star table.");
  if (fake || Number(h.NAXIS2) === 0) return [];
  const n = positive(h.NAXIS2, 100000), rowSize = positive(h.NAXIS1, 1024);
  let offset = 0;
  const cols: Record<string, { offset: number; type: string }> = {};
  for (let i = 1; i <= Number(h.TFIELDS); i++) {
    const form = /^(\d*)([KDJEBIA])$/.exec(h["TFORM" + i]);
    if (!form) throw new Error("Unsupported FITS reference-star column.");
    cols[h["TTYPE" + i].toLowerCase()] = { offset, type: form[2] };
    offset += ({ K:8, D:8, J:4, E:4, B:1, I:2, A:1 }[form[2]] ?? 0) * Number(form[1] || 1);
  }
  if (offset !== rowSize || cols.source_id?.type !== "K" || ["x","y","ra","dec"].some(k => cols[k]?.type !== "D"))
    throw new Error("Unsupported FITS reference-star layout.");
  const stars: ImageStar[] = [];
  for (let i = 0; i < n; i++) {
    const row = await read(rowSize);
    const id = row.readBigInt64BE(cols.source_id.offset).toString();
    const val = (k: string) => row.readDoubleBE(cols[k].offset);
    const x = val("x"), y = val("y"), ra = val("ra"), dec = val("dec");
    if (isValidSourceId(id) && [x,y,ra,dec].every(Number.isFinite)) stars.push({ id, x, y, ra, dec });
  }
  return stars;
}

export async function previewFits(stream: ReadableStream<Uint8Array>, id: string, region: string): Promise<ImagePreview> {
  const reader = stream.getReader(), read = bytesFrom(reader);
  try {
    const h = await header(read);
    if (h.SIMPLE !== "T" || h.BITPIX !== "-32" || h.NAXIS !== "2" || h.ID !== id || h.OBJECT !== region)
      throw new Error("Unexpected Gaia FITS image or observation ID.");
    const width = positive(h.NAXIS1, 32768), height = positive(h.NAXIS2, 1024);
    const stepX = Math.ceil(width / 3200), stepY = Math.ceil(height / 500);
    const nx = Math.ceil(width / stepX), ny = Math.ceil(height / stepY);
    const sums = new Float64Array(nx * ny), counts = new Uint16Array(nx * ny);
    for (let y = 0; y < height; y++) {
      const row = await read(width * 4);
      const start = Math.floor(y / stepY) * nx;
      for (let x = 0; x < width; x++) {
        const value = row.readFloatBE(x * 4);
        if (!Number.isFinite(value)) continue;
        const i = start + Math.floor(x / stepX);
        sums[i] += value;
        counts[i]++;
      }
    }
    await read((2880 - width * height * 4 % 2880) % 2880);
    const fakePoints = /^(t|true)$/i.test(h.FAKEPTS);
    const stars = await readStars(read, await header(read), fakePoints);
    return { width, height, stepX, stepY, png: grayscale(sums, counts, nx, ny),
      date: [h["DATE-OBS"], h["TIME-OBS"]].filter(Boolean).join(" "), fakePoints, stars };
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

// Photographs carry the recipe of the dish they show, in a text chunk of the PNG file. Dropping one
// back on the page grows the dish again.

const KEY = 'polyculture';
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export async function stamp(blob, text) {
  const png = new Uint8Array(await blob.arrayBuffer());
  // The chunk holds Latin-1, so anything beyond ASCII goes in as a JSON escape.
  const plain = `tEXt${KEY}\0${text.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}`;
  const chunk = new Uint8Array(plain.length + 8), view = new DataView(chunk.buffer);
  for (let i = 0; i < plain.length; i++) chunk[i + 4] = plain.charCodeAt(i);
  view.setUint32(0, plain.length - 4);
  view.setUint32(plain.length + 4, crc(chunk.subarray(4, plain.length + 4)));
  const after = 33; // the signature and the header chunk
  return new Blob([png.subarray(0, after), chunk, png.subarray(after)], { type: 'image/png' });
}

// The recipe in a file, or null.
export async function readStamp(file) {
  if (!file || file.size > 64e6) return null;
  const bytes = new Uint8Array(await file.arrayBuffer()), view = new DataView(bytes.buffer);
  if (bytes.length < 45 || view.getUint32(0) !== 0x89504e47) return null;
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = view.getUint32(at), kind = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (kind === 'IDAT' || at + 12 + size > bytes.length) return null;
    if (kind === 'tEXt') {
      const body = new TextDecoder('latin1').decode(bytes.subarray(at + 8, at + 8 + size));
      if (body.startsWith(`${KEY}\0`)) return body.slice(KEY.length + 1);
    }
    at += size + 12;
  }
  return null;
}

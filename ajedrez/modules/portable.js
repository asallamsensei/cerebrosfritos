export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const v of bytes) c = (c >>> 8) ^ table[(v ^ c) & 255];
  return (c ^ 0xffffffff) >>> 0;
}
function header(bytes, fields) {
  const out = new Uint8Array(bytes),
    view = new DataView(out.buffer);
  for (const [pos, wide, val] of fields) {
    if (wide === 4) view.setUint32(pos, val, true);
    else view.setUint16(pos, val, true);
  }
  return out;
}
export function zip(files) {
  const chunks = [],
    directory = [];
  let offset = 0,
    centralSize = 0;
  for (const [path, bytes] of files) {
    const name = new TextEncoder().encode(path);
    const crc = crc32(bytes);
    const common = [
      [4, 2, 20],
      [6, 2, 2048],
      [12, 2, 33],
      [14, 4, crc],
      [18, 4, bytes.length],
      [22, 4, bytes.length],
      [26, 2, name.length],
    ];
    const local = header(30, [[0, 4, 0x04034b50], ...common]);
    chunks.push(local, name, bytes);
    const central = header(46, [
      [0, 4, 0x02014b50],
      [4, 2, 20],
      ...common.map(([a, b, c]) => [a + 2, b, c]),
      [42, 4, offset],
    ]);
    directory.push(central, name);
    offset += local.length + name.length + bytes.length;
    centralSize += central.length + name.length;
  }
  const end = header(22, [
    [0, 4, 0x06054b50],
    [8, 2, files.length],
    [10, 2, files.length],
    [12, 4, centralSize],
    [16, 4, offset],
  ]);
  return new Blob([...chunks, ...directory, end], { type: "application/zip" });
}
export async function downloadEdition() {
  const root = new URL("../", import.meta.url);
  const resp = await fetch(new URL("offline-files.json", root));
  if (!resp.ok) throw Error();
  const manifest = await resp.json();
  const paths = [
    ...new Set([...manifest.files, "offline-files.json", "sw.js"]),
  ];
  const files = await Promise.all(
    paths.map(async (p) => {
      const r = await fetch(new URL(p, root));
      if (!r.ok) throw Error(p);
      return ["ajedrez/" + p, new Uint8Array(await r.arrayBuffer())];
    }),
  );
  saveBlob(zip(files), "Casilla_Ajedrez_1.1.zip");
}

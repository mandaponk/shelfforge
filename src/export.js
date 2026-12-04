import { zipSync, strToU8 } from 'fflate';

// Manifold-Mesh -> Dreiecksliste (Float32Array, 9 Werte je Dreieck), optional transformiert
export function triangles(manifold, orient = (v) => v) {
  const m = manifold.getMesh();
  const P = m.vertProperties, N = m.numProp, T = m.triVerts;
  const out = new Float32Array(T.length * 3);
  for (let i = 0; i < T.length; i++) {
    const k = T[i] * N;
    const v = orient([P[k], P[k + 1], P[k + 2]]);
    out[i * 3] = v[0]; out[i * 3 + 1] = v[1]; out[i * 3 + 2] = v[2];
  }
  // auf das Druckbett legen und zentrieren
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < out.length; i += 3) for (let a = 0; a < 3; a++) {
    if (out[i + a] < min[a]) min[a] = out[i + a];
    if (out[i + a] > max[a]) max[a] = out[i + a];
  }
  const off = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]];
  for (let i = 0; i < out.length; i += 3) for (let a = 0; a < 3; a++) out[i + a] += off[a];
  return { tris: out, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

export function toSTL(tris, name = 'shelfforge') {
  const n = tris.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const head = strToU8(`ShelfForge ${name}`.slice(0, 79));
  new Uint8Array(buf, 0, 80).set(head);
  dv.setUint32(80, n, true);
  let o = 84;
  for (let i = 0; i < n; i++) {
    const b = i * 9;
    const ax = tris[b + 3] - tris[b], ay = tris[b + 4] - tris[b + 1], az = tris[b + 5] - tris[b + 2];
    const bx = tris[b + 6] - tris[b], by = tris[b + 7] - tris[b + 1], bz = tris[b + 8] - tris[b + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
    o += 12;
    for (let k = 0; k < 9; k++) { dv.setFloat32(o, tris[b + k], true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

export function makeZip(files) {
  return zipSync(files, { level: 6 });
}

export function download(data, filename, type = 'application/octet-stream') {
  const blob = new Blob([data], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

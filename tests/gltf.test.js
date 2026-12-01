import { describe, expect, it } from 'vitest';
import { parseGlb, readAccessor, readScene } from '../src/race/gltf.js';

function glb(json, bin) {
  const pad = (bytes, fill) => {
    const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(fill);
    out.set(bytes);
    return out;
  };
  const text = pad(new TextEncoder().encode(JSON.stringify(json)), 0x20),
    data = pad(new Uint8Array(bin), 0),
    out = new Uint8Array(12 + 8 + text.length + 8 + data.length),
    view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, text.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20);
  view.setUint32(20 + text.length, data.length, true);
  view.setUint32(24 + text.length, 0x004e4942, true);
  out.set(data, 28 + text.length);
  return out.buffer;
}

describe('glb reader', () => {
  it('rejects files that are not GLB', () => {
    expect(() => parseGlb(new ArrayBuffer(16))).toThrow('Not a GLB');
  });

  it('reads packed and interleaved accessors', () => {
    // Two VEC2 floats interleaved with a padding float: stride 12 bytes.
    const floats = new Float32Array([1, 2, 99, 3, 4, 99]);
    const shorts = new Uint16Array([7, 8, 9, 0]);
    const bin = new Uint8Array(floats.byteLength + shorts.byteLength);
    bin.set(new Uint8Array(floats.buffer), 0);
    bin.set(new Uint8Array(shorts.buffer), floats.byteLength);
    const file = glb(
      {
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: floats.byteLength, byteStride: 12 },
          { buffer: 0, byteOffset: floats.byteLength, byteLength: 6 },
        ],
        accessors: [
          { bufferView: 0, componentType: 5126, count: 2, type: 'VEC2' },
          { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
        ],
      },
      bin,
    );
    const parsed = parseGlb(file);
    expect([...readAccessor(parsed, 0)]).toEqual([1, 2, 3, 4]);
    expect([...readAccessor(parsed, 1)]).toEqual([7, 8, 9]);
  });

  it('reads a static scene of parts, anchors and normalised shine', () => {
    // One triangle: positions, normals, a vertex colour per corner (ushort normalised), indices.
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      colors = new Uint16Array([65535, 0, 0, 65535, 0, 0, 0, 0, 32768, 0, 0, 65535]),
      indices = new Uint16Array([0, 1, 2, 0]);
    const chunks = [positions, normals, colors, indices].map((a) => new Uint8Array(a.buffer));
    const bin = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let offset = 0;
    const views = chunks.map((c) => {
      bin.set(c, offset);
      const view = { buffer: 0, byteOffset: offset, byteLength: c.length };
      offset += c.length;
      return view;
    });
    const parsed = readScene(
      glb(
        {
          bufferViews: views,
          accessors: [
            { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
            { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
            { bufferView: 2, componentType: 5123, normalized: true, count: 3, type: 'VEC4' },
            { bufferView: 3, componentType: 5123, count: 3, type: 'SCALAR' },
          ],
          meshes: [
            { primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3 }] },
          ],
          nodes: [
            { name: 'frame', mesh: 0 },
            { name: 'pulley_L', translation: [-0.5, 2.3, 0.1] },
          ],
        },
        bin,
      ),
    );
    expect(parsed.nodes.map((n) => [n.name, n.mesh])).toEqual([
      ['frame', 0],
      ['pulley_L', null],
    ]);
    expect(parsed.nodes[1].translation).toEqual([-0.5, 2.3, 0.1]);
    expect([...parsed.meshes[0].shine].map((v) => Math.round(v * 100) / 100)).toEqual([1, 0, 0.5]);
    expect(parsed.meshes[0].indices).toBeInstanceOf(Uint16Array);
  });
});

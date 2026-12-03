import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HAIR_STYLES } from './look.js';

// GLB 의 JSON 덩어리만 읽는다(webp 텍스처가 있어 three 로더는 노드에서 못 읽는다).
function readGlbJson(path) {
  const buf = readFileSync(new URL(path, import.meta.url));
  expect(buf.toString('utf8', 0, 4)).toBe('glTF');
  const len = buf.readUInt32LE(12);
  expect(buf.toString('utf8', 16, 20)).toBe('JSON');
  return JSON.parse(buf.toString('utf8', 20, 20 + len));
}

const json = readGlbJson('../../../public/models/hair.glb');
const nodeOf = (style) => json.nodes.find((n) => n.name === `Hair_${style}`);

describe('hair.glb', () => {
  it('머리 모양마다 Hair_<style> 노드가 하나씩 있다', () => {
    for (const style of HAIR_STYLES) expect(nodeOf(style), style).toBeTruthy();
  });

  it('노드는 메시 하나, 메시는 재질 하나(드로우콜 하나)이고 뼈에 묶이지 않는다', () => {
    for (const style of HAIR_STYLES) {
      const node = nodeOf(style);
      expect(node.skin, style).toBeUndefined();
      const mesh = json.meshes[node.mesh];
      expect(mesh.primitives.length, style).toBe(1);
      expect(mesh.primitives[0].material, style).toBeTypeOf('number');
    }
  });

  it('위치, 법선, 첫 UV 와 색인이 있고 삼각형이 예산 안이다', () => {
    for (const style of HAIR_STYLES) {
      const prim = json.meshes[nodeOf(style).mesh].primitives[0];
      for (const k of ['POSITION', 'NORMAL', 'TEXCOORD_0'])
        expect(prim.attributes[k], `${style} ${k}`).toBeTypeOf('number');
      const tris = json.accessors[prim.indices].count / 3;
      expect(tris, style).toBeGreaterThan(50);
      expect(tris, style).toBeLessThanOrEqual(12000);
    }
  });

  it('재질은 머리 텍스처 하나를 쓴다', () => {
    const names = json.materials.map((m) => m.name).sort();
    expect(names).toEqual(['Hair1', 'Hair2']);
    for (const m of json.materials) expect(m.pbrMetallicRoughness.baseColorTexture).toBeTruthy();
  });
});

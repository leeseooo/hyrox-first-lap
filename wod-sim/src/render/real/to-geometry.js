// MeshData -> three BufferGeometry (position, normal, uv, color(4), aBid)
export function toGeometry(THREE, m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 4));
  g.setAttribute('aBid', new THREE.Float32BufferAttribute(m.bid, 1));
  g.setIndex(
    m.count > 65535
      ? new THREE.Uint32BufferAttribute(m.idx, 1)
      : new THREE.Uint16BufferAttribute(m.idx, 1),
  );
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

// Asset loading for the three.js renderer: GLTFLoader with a CSP-safe image decode, the station
// props (named parts plus anchors) and the skinned arms. See docs/art-bible.md section 6.
import { BufferAttribute, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const PROP_FILES = [
  'skierg',
  'sled',
  'rower',
  'kettlebell',
  'sandbag',
  'wallball',
  'target',
];

// GLTFLoader reads embedded images through blob: URLs, which the production CSP (img-src 'self'
// data:, connect-src 'self') refuses. createImageBitmap takes the bytes directly instead.
function bytesToBitmap(parser) {
  parser.loadImageSource = async (sourceIndex) => {
    const def = parser.json.images[sourceIndex];
    if (def.bufferView === undefined) throw new Error('GLB images must be embedded');
    const bytes = await parser.getDependency('bufferView', def.bufferView),
      bitmap = await createImageBitmap(new Blob([bytes], { type: def.mimeType }));
    const texture = new Texture(bitmap);
    texture.needsUpdate = true;
    return texture;
  };
  return { name: 'BYTES_TO_BITMAP' };
}

export function createLoader() {
  const loader = new GLTFLoader();
  loader.register(bytesToBitmap);
  return loader;
}

// GLTFLoader strips dots from node names (handle.cord becomes handlecord) and keeps the original
// in userData.name, so the anchor and part names of the contract come from there.
export const nodeName = (node) => node.userData?.name ?? node.name;

// Vertex colour channel 0 carries the shine baked by scripts/build-props.py (0 matte .. 1 polished).
// It is not a tint, so it moves to its own attribute and the colour attribute goes away.
function shineOf(geometry) {
  const color = geometry.getAttribute('color'),
    shine = new Float32Array(geometry.getAttribute('position').count);
  if (color) for (let i = 0; i < shine.length; i++) shine[i] = color.getX(i);
  geometry.deleteAttribute('color');
  geometry.setAttribute('shine', new BufferAttribute(shine, 1));
}

// A prop as { parts: Map(name -> geometry), anchors: Map(name -> [x, y, z]), map }. Node
// transforms are baked into the geometry, so each part is placed with one matrix (see pose.js).
export function readProp(gltf) {
  const parts = new Map(),
    anchors = new Map();
  let map = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (node === gltf.scene) return;
    const name = nodeName(node);
    if (!node.isMesh) {
      const e = node.matrixWorld.elements;
      anchors.set(name, [e[12], e[13], e[14]]);
      return;
    }
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    shineOf(geometry);
    parts.set(name, geometry);
    map ??= node.material.map;
  });
  return { parts, anchors, map };
}

// Everything the renderer draws from GLB files, loaded once.
export class Assets {
  constructor() {
    this.loader = createLoader();
    this.props = new Map();
    this.arms = new Map();
    this.people = new Map();
  }
  // Resolves once every prop has settled; a failed file leaves its prop out instead of throwing.
  async loadProps(base = '/models/props/') {
    await Promise.all(
      PROP_FILES.map(async (name) => {
        try {
          this.props.set(name, readProp(await this.loader.loadAsync(`${base}${name}.glb`)));
        } catch (error) {
          console.error(`prop ${name} failed to load`, error);
        }
      }),
    );
  }
  ready(name) {
    return this.props.has(name);
  }
  part(name, part) {
    return this.props.get(name)?.parts.get(part) || null;
  }
  // An anchor (empty node) of a prop in the prop's own coordinates, or null.
  anchor(name, node) {
    return this.props.get(name)?.anchors.get(node) || null;
  }
  // The skinned arms of one sex: the gltf, resolved lazily so only the chosen sex downloads.
  loadArms(sex, base = '/models/') {
    if (!this.arms.has(sex)) {
      this.arms.set(
        sex,
        this.loader.loadAsync(`${base}arms-${sex}.glb`).catch((error) => {
          console.error(`arms ${sex} failed to load`, error);
          return null;
        }),
      );
    }
    return this.arms.get(sex);
  }
  // The athlete body of one sex (fine and far meshes on one skeleton) or the crowd figures
  // ('crowd'): resolved lazily, null when the file fails so drawn people stand in.
  loadPeople(name, base = '/models/people/') {
    if (!this.people.has(name)) {
      const file = name === 'crowd' ? 'crowd' : `body-${name}`;
      this.people.set(
        name,
        this.loader.loadAsync(`${base}${file}.glb`).catch((error) => {
          console.error(`people ${name} failed to load`, error);
          return null;
        }),
      );
    }
    return this.people.get(name);
  }
}

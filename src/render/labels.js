// Text on equipment and signs as canvas textures on small planes (replaces the v1 stroke font).
import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';

const PLANE = new PlaneGeometry(1, 1);
const ROW = 64;
// Advance per character in units of the label height, as in the v1 stroke font.
const ADVANCE = 0.76;

function paint(slot, text, color, background) {
  const width = Math.max(ROW, Math.ceil(text.length * ADVANCE * ROW) + 8);
  slot.canvas.width = width;
  slot.canvas.height = ROW;
  const g = slot.canvas.getContext('2d');
  g.clearRect(0, 0, width, ROW);
  if (background) {
    g.fillStyle = background;
    g.fillRect(0, 0, width, ROW);
  }
  g.fillStyle = color;
  g.font = `800 ${Math.round(ROW * 0.82)}px Arial, Helvetica, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, width / 2, ROW * 0.54);
  slot.texture?.dispose();
  slot.texture = new CanvasTexture(slot.canvas);
  slot.texture.colorSpace = SRGBColorSpace;
  slot.texture.anisotropy = 4;
  slot.mesh.material.map = slot.texture;
  slot.mesh.material.needsUpdate = true;
  slot.width = width / ROW;
}

// Labels are keyed by slot: the same slot keeps its mesh and only repaints when the text changes.
export class Labels {
  constructor(scene) {
    this.group = new Group();
    scene.add(this.group);
    this.slots = new Map();
  }
  // Label of `height` metres whose baseline sits at `at`, centred on x, facing +z like v1.
  show(key, text, at, height, color = '#ffffff', background = null) {
    let slot = this.slots.get(key);
    if (!slot) {
      const mesh = new Mesh(
        PLANE,
        new MeshBasicMaterial({ transparent: !background, toneMapped: false, depthWrite: false }),
      );
      this.group.add(mesh);
      slot = { mesh, canvas: document.createElement('canvas'), text: null, color: null };
      this.slots.set(key, slot);
    }
    if (slot.text !== text || slot.color !== color) {
      paint(slot, text, color, background);
      slot.text = text;
      slot.color = color;
    }
    const { mesh } = slot;
    mesh.visible = true;
    slot.used = true;
    mesh.scale.set(slot.width * height, height, 1);
    mesh.position.set(at[0], at[1] + height / 2, at[2]);
    return mesh;
  }
  begin() {
    for (const slot of this.slots.values()) slot.used = false;
  }
  end() {
    for (const slot of this.slots.values()) if (!slot.used) slot.mesh.visible = false;
  }
}

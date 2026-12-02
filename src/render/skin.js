// The material the people and arms share. The baked atlas holds the skin as skin_medium; the model
// carries COLOR_0 = (skin mask, roughness, 0), and the shader tints the masked part towards the
// chosen skin tone, so one texture serves every tone. Outfit parts keep their baked colour.
import { Color, MeshStandardMaterial } from 'three';
import library from '../../art/materials/materials.json';

export const SKIN_TONES = {
  light: '#e2b093',
  medium: library.materials.skin_medium.color,
  tan: '#a56f4c',
  deep: '#744b34',
  dark: '#4d3123',
};

const BASE = new Color(library.materials.skin_medium.color);
const tints = new Map();

// The colour factor that turns the baked skin_medium into a tone (linear space, per channel).
export function tintFor(tone = 'medium') {
  if (!tints.has(tone)) {
    const c = new Color(SKIN_TONES[tone] || SKIN_TONES.medium);
    tints.set(tone, new Color(c.r / BASE.r, c.g / BASE.g, c.b / BASE.b));
  }
  return tints.get(tone);
}

export function skinMaterial({ map = null, normalMap = null, metalness = 0 } = {}) {
  const tint = { value: tintFor('medium').clone() },
    material = new MeshStandardMaterial({
      map,
      normalMap,
      metalness,
      roughness: 1,
      vertexColors: true,
    });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSkinTint = tint;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uSkinTint;\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        'diffuseColor.rgb *= mix(vec3(1.0), uSkinTint, clamp(vColor.r, 0.0, 1.0));',
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vColor.g, 0.05, 1.0);',
      );
  };
  material.customProgramCacheKey = () => 'people-skin';
  material.setTone = (name) => tint.value.copy(tintFor(name));
  return material;
}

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

// The material of the far body and the crowd: no texture, the colour is in the vertex colour (rgb)
// and its alpha says what it is (1 skin, 0.5 shirt, 0 anything else). Skin takes the chosen tone.
// With instanced = true each instance also carries aShirt and aSkin (vec3 attributes on the
// geometry): the shirt part takes aShirt and the skin part is multiplied by aSkin.
export function flatMaterial({ instanced = false } = {}) {
  const tint = { value: tintFor('medium').clone() },
    shirt = { value: new Color('#494c51') },
    shirtOn = { value: 0 },
    material = new MeshStandardMaterial({ metalness: 0, roughness: 0.8, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSkinTint = tint;
    shader.uniforms.uShirt = shirt;
    shader.uniforms.uShirtOn = shirtOn;
    const varyings = instanced ? 'varying vec3 vShirt;\nvarying vec3 vSkin;\n' : '';
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${instanced ? 'attribute vec3 aShirt;\nattribute vec3 aSkin;\n' : ''}${varyings}`,
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>\n${instanced ? 'vShirt = aShirt;\nvSkin = aSkin;' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform vec3 uSkinTint;\nuniform vec3 uShirt;\nuniform float uShirtOn;\n${varyings}void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        instanced
          ? `float isSkin = step(0.75, vColor.a);
float isShirt = step(0.25, vColor.a) * (1.0 - isSkin);
vec3 painted = mix(vColor.rgb, vShirt, isShirt) * mix(vec3(1.0), vSkin, isSkin);
diffuseColor.rgb *= painted;`
          : `float grey = dot(vColor.rgb, vec3(0.333));
float isShirt = max(step(0.25, vColor.a) * (1.0 - step(0.75, vColor.a)), (1.0 - step(0.25, vColor.a)) * step(0.05, grey) * (1.0 - step(0.11, grey))) * uShirtOn;
vec3 base = mix(vColor.rgb, uShirt * clamp(grey / 0.073, 0.6, 1.3), isShirt);
diffuseColor.rgb *= base * mix(vec3(1.0), uSkinTint, step(0.75, vColor.a));`,
      );
  };
  material.customProgramCacheKey = () => (instanced ? 'people-flat-instanced' : 'people-flat');
  material.setTone = (name) => tint.value.copy(tintFor(name));
  // A shirt colour (hex), or null for the baked one. Only the non-instanced material uses it.
  material.setShirt = (hex) => {
    shirtOn.value = hex ? 1 : 0;
    if (hex) shirt.value.set(hex);
  };
  return material;
}

export function skinMaterial({ map = null, normalMap = null, metalness = 0 } = {}) {
  const tint = { value: tintFor('medium').clone() },
    shirt = { value: new Color('#494c51') },
    shirtOn = { value: 0 },
    material = new MeshStandardMaterial({
      map,
      normalMap,
      metalness,
      roughness: 1,
      vertexColors: true,
    });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSkinTint = tint;
    shader.uniforms.uShirt = shirt;
    shader.uniforms.uShirtOn = shirtOn;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        'uniform vec3 uSkinTint;\nuniform vec3 uShirt;\nuniform float uShirtOn;\nvoid main() {',
      )
      // The shirt is the one flat grey of the atlas (not skin, not the black kit, not the hair).
      .replace(
        '#include <color_fragment>',
        `diffuseColor.rgb *= mix(vec3(1.0), uSkinTint, clamp(vColor.r, 0.0, 1.0));
float shade = dot(diffuseColor.rgb, vec3(0.333));
float spread = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
float isShirt = smoothstep(0.03, 0.045, shade) * (1.0 - smoothstep(0.1, 0.14, shade)) * (1.0 - smoothstep(0.02, 0.04, spread)) * (1.0 - clamp(vColor.r, 0.0, 1.0)) * uShirtOn;
diffuseColor.rgb = mix(diffuseColor.rgb, uShirt * clamp(shade / 0.073, 0.6, 1.3), isShirt);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vColor.g, 0.05, 1.0);',
      );
  };
  material.customProgramCacheKey = () => 'people-skin';
  material.setTone = (name) => tint.value.copy(tintFor(name));
  // A shirt colour (hex), or null for the baked one.
  material.setShirt = (hex) => {
    shirtOn.value = hex ? 1 : 0;
    if (hex) shirt.value.set(hex);
  };
  return material;
}

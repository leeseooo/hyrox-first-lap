// Gets freshly built objects ready off the critical frame (P5, step 3). A lazy file (roxzone,
// crowd, boards) used to be added to the scene and drawn at once, so its first frame carried the
// shader link (a blocking wait on the GPU process), the texture uploads and the canvas painting.
// Measured on the dev server: one frame of 33 to 183 ms. Here the shaders compile in parallel
// without blocking (compileAsync) and the textures upload one per frame; only then the caller adds
// the objects to the scene. The first frame of the whole scene gets the same treatment (warmScene).
import { Group } from 'three';

// Milliseconds of texture upload one frame may carry before the rest waits for the next frame.
const UPLOAD_BUDGET = 6;

// Resolves on the next animation frame, or after `fallback` ms when the tab is hidden and frames
// do not come, so a background tab never leaves a lazy file stuck.
export function nextFrame(fallback = 120) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(finish);
    setTimeout(finish, fallback);
  });
}

// Every texture a list of objects will sample.
export function texturesOf(objects) {
  const found = new Set();
  for (const object of objects)
    object.traverse((node) => {
      for (const material of [node.material].flat()) {
        if (!material) continue;
        for (const value of Object.values(material)) if (value?.isTexture) found.add(value);
        for (const uniform of Object.values(material.uniforms ?? {}))
          if (uniform?.value?.isTexture) found.add(uniform.value);
      }
    });
  return [...found];
}

// Uploads textures to the GPU, as many as fit in the frame budget, then continues next frame.
export async function uploadTextures(renderer, textures, budget = UPLOAD_BUDGET) {
  let began = performance.now();
  for (const texture of textures) {
    renderer.initTexture(texture);
    if (performance.now() - began > budget) {
      await nextFrame();
      began = performance.now();
    }
  }
}

// `objects` are built but not in the scene yet. They are parked in a throwaway group while the
// shaders compile, which is why the caller adds them to the scene afterwards.
export async function prepareObjects(renderer, camera, scene, objects) {
  if (!objects.length) return;
  const holder = new Group();
  holder.add(...objects);
  try {
    await renderer.compileAsync(holder, camera, scene);
  } catch (error) {
    console.warn('shader precompile failed', error);
  }
  await uploadTextures(renderer, texturesOf(objects));
}

// The scene as it stands (hidden objects included): shaders link in parallel, then the textures
// upload, so the first drawn frame has nothing left to build.
export async function warmScene(renderer, camera, scene) {
  try {
    await renderer.compileAsync(scene, camera, scene);
  } catch (error) {
    console.warn('shader precompile failed', error);
  }
  await uploadTextures(renderer, texturesOf([scene]));
}

// What the lazy parts use when nobody gave them a renderer (tests, tools).
export const noPrepare = async () => {};

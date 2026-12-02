// Textured station props (SkiErg, rower, sled, kettlebell, sandbag, wall ball, target) baked by
// scripts/build-props.py. Each prop is a few named parts drawn with their own model matrix, and
// anchors (pulleys, rope ends, grips) the arena reads instead of hard-coding positions.
import { readScene } from './gltf.js';
import { compose, multiply, vec } from './rig.js';

export const PROP_NAMES = [
  'skierg',
  'sled',
  'rower',
  'kettlebell',
  'sandbag',
  'wallball',
  'target',
];

const vertex = `attribute vec3 position;attribute vec3 normal;attribute vec2 uv;attribute float shine;uniform mat4 matrix;uniform mat4 model;varying vec3 world;varying vec3 surface;varying vec2 texel;varying float gloss;void main(){vec4 w=model*vec4(position,1.);world=w.xyz;surface=(model*vec4(normal,0.)).xyz;texel=uv;gloss=shine;gl_Position=matrix*w;}`;
// Like the arms: soft light, a highlight that follows the material's shine and a faint warm rim.
const fragment = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D albedo;uniform vec3 light;uniform vec3 eye;uniform vec3 fogColor;uniform vec2 fog;varying vec3 world;varying vec3 surface;varying vec2 texel;varying float gloss;void main(){vec3 n=normalize(surface),v=normalize(eye-world);if(dot(n,v)<0.)n=-n;vec3 base=texture2D(albedo,texel).rgb;float diffuse=max(dot(n,light),0.)*.75+.32;float spec=pow(max(dot(n,normalize(light+v)),0.),mix(10.,70.,gloss))*gloss*.7;float rim=pow(1.-max(dot(n,v),0.),3.)*.22;vec3 c=base*diffuse+spec+rim*vec3(1.,.93,.45);c=mix(c,fogColor,smoothstep(fog.x,fog.y,distance(world,eye)));gl_FragColor=vec4(c,1.);}`;

const ATTRIBUTES = ['position', 'normal', 'uv', 'shine'];

// Column-major model matrices for placing parts.
export const place = {
  // At point p, turned by yaw like ArenaRenderer.worldPoint, uniformly scaled.
  at(p, yaw = 0, scale = 1) {
    const c = Math.cos(yaw) * scale,
      s = Math.sin(yaw) * scale;
    return new Float32Array([c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, p[0], p[1], p[2], 1]);
  },
  // Local x along `across`, local y along `up` (made perpendicular), origin at p.
  frame(p, across, up, scale = 1) {
    const y = vec.normalize(up),
      x = vec.normalize(vec.sub(across, vec.scale(y, vec.dot(across, y)))),
      z = vec.cross(x, y);
    return new Float32Array([
      ...vec.scale(x, scale),
      0,
      ...vec.scale(y, scale),
      0,
      ...vec.scale(z, scale),
      0,
      ...p,
      1,
    ]);
  },
  // A unit-length part along +y stretched from a to b (cords, chains, ropes).
  between(a, b) {
    const d = vec.sub(b, a),
      y = vec.normalize(d),
      helper = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0],
      x = vec.normalize(vec.cross(helper, y)),
      z = vec.cross(x, y);
    return new Float32Array([...x, 0, ...d, 0, ...z, 0, ...a, 1]);
  },
};

export class Props {
  constructor(gl, { fogColor, fog, light }) {
    this.gl = gl;
    this.look = { fogColor, fog, light };
    this.sets = new Map();
    this.program = null;
  }
  // Fetches every prop; onReady runs once they have all settled (some may have failed).
  load(names = PROP_NAMES, onReady = () => {}) {
    const jobs = names.map((name) =>
      fetch(`/models/props/${name}.glb`)
        .then((r) => {
          if (!r.ok) throw new Error(`${name} ${r.status}`);
          return r.arrayBuffer();
        })
        .then((buffer) => this.build(name, readScene(buffer)))
        .catch(() => null),
    );
    return Promise.all(jobs).then(() => onReady());
  }
  ready(name) {
    return this.sets.has(name);
  }
  // An anchor (empty node) of a prop in its own coordinates, or null.
  anchor(name, node) {
    return this.sets.get(name)?.anchors.get(node) || null;
  }
  compile() {
    const gl = this.gl,
      shader = (type, source) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      },
      program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
    ATTRIBUTES.forEach((name, i) => gl.bindAttribLocation(program, i, name));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error('Prop shader link failed');
    this.uniforms = {};
    for (const name of ['matrix', 'model', 'albedo', 'light', 'eye', 'fogColor', 'fog'])
      this.uniforms[name] = gl.getUniformLocation(program, name);
    this.program = program;
  }
  async build(name, scene) {
    const gl = this.gl;
    if (!this.program) this.compile();
    const upload = (target, data) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(target, buffer);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return buffer;
    };
    // Node transforms are baked into the vertices; parts are then placed with one matrix each.
    const globals = [];
    const globalOf = (i) => {
      if (globals[i]) return globals[i];
      const n = scene.nodes[i],
        local = compose(n.translation, n.rotation, n.scale);
      globals[i] = n.parent < 0 ? local : multiply(globalOf(n.parent), local);
      return globals[i];
    };
    const parts = new Map(),
      anchors = new Map();
    scene.nodes.forEach((node, i) => {
      const m = globalOf(i);
      if (node.mesh === null) {
        anchors.set(node.name, [m[12], m[13], m[14]]);
        return;
      }
      const mesh = scene.meshes[node.mesh],
        positions = new Float32Array(mesh.positions.length),
        normals = new Float32Array(mesh.normals.length);
      for (let v = 0; v < positions.length; v += 3) {
        const [x, y, z] = mesh.positions.subarray(v, v + 3),
          [a, b, c] = mesh.normals.subarray(v, v + 3);
        for (let r = 0; r < 3; r++) {
          positions[v + r] = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
          normals[v + r] = m[r] * a + m[4 + r] * b + m[8 + r] * c;
        }
      }
      parts.set(node.name, {
        buffers: [
          [upload(gl.ARRAY_BUFFER, positions), 3],
          [upload(gl.ARRAY_BUFFER, normals), 3],
          [upload(gl.ARRAY_BUFFER, mesh.uvs || new Float32Array((positions.length / 3) * 2)), 2],
          [upload(gl.ARRAY_BUFFER, mesh.shine), 1],
        ],
        indices: upload(gl.ELEMENT_ARRAY_BUFFER, mesh.indices),
        count: mesh.indices.length,
        type: mesh.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      });
    });
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([40, 40, 40, 255]),
    );
    if (scene.image) {
      // createImageBitmap reads the bytes directly, so no blob: URL has to pass the CSP.
      const bitmap = await createImageBitmap(
        new Blob([scene.image.bytes], { type: scene.image.mimeType }),
      );
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      bitmap.close?.();
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.sets.set(name, { parts, anchors, texture });
  }
  // Draws a list of [prop, part, model matrix]; returns false when nothing could be drawn.
  draw(viewProjection, eye, items) {
    const gl = this.gl,
      u = this.uniforms;
    if (!this.program || !items.length) return false;
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(u.matrix, false, viewProjection);
    gl.uniform3fv(u.light, this.look.light);
    gl.uniform3fv(u.eye, eye);
    gl.uniform3fv(u.fogColor, this.look.fogColor);
    gl.uniform2f(u.fog, this.look.fog.near, this.look.fog.far);
    gl.uniform1i(u.albedo, 0);
    gl.activeTexture(gl.TEXTURE0);
    for (let i = 1; i < ATTRIBUTES.length; i++) gl.enableVertexAttribArray(i);
    gl.enableVertexAttribArray(0);
    for (const [name, partName, model] of items) {
      const set = this.sets.get(name),
        part = set?.parts.get(partName);
      if (!part) continue;
      gl.bindTexture(gl.TEXTURE_2D, set.texture);
      gl.uniformMatrix4fv(u.model, false, model);
      part.buffers.forEach(([buffer, size], i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0);
      });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.indices);
      gl.drawElements(gl.TRIANGLES, part.count, part.type, 0);
    }
    // Leave only attribute 0 on: the arena program owns every other slot.
    for (let i = 1; i < ATTRIBUTES.length; i++) gl.disableVertexAttribArray(i);
    return true;
  }
}

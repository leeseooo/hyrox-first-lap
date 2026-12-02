// The yellow route ribbon on the floor and the finish confetti.
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
} from 'three';

const ROUTE_WIDTH = 0.1;
const ROUTE_HEIGHT = 0.044;
const CONFETTI = 16;

// One flat triangle strip along the sampled route, a single draw call for the whole path.
export class RouteRibbon {
  constructor(scene, color) {
    this.material = new MeshBasicMaterial({ color, side: DoubleSide, toneMapped: false });
    this.mesh = new Mesh(new BufferGeometry(), this.material);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.route = null;
    scene.add(this.mesh);
  }
  // route.samples is a list of [x, z] floor points.
  set(route) {
    if (this.route === route) return;
    this.route = route;
    this.mesh.geometry.dispose();
    const geometry = new BufferGeometry();
    const points = route?.samples || [];
    if (points.length < 2) {
      this.mesh.geometry = geometry;
      return;
    }
    const positions = new Float32Array(points.length * 6),
      index = [];
    points.forEach((p, k) => {
      const a = points[Math.max(0, k - 1)],
        b = points[Math.min(points.length - 1, k + 1)];
      let dx = b[0] - a[0],
        dz = b[1] - a[1];
      const length = Math.hypot(dx, dz) || 1;
      dx /= length;
      dz /= length;
      // The side normal on the floor is (-dz, dx).
      const nx = -dz * ROUTE_WIDTH,
        nz = dx * ROUTE_WIDTH;
      positions.set(
        [p[0] - nx, ROUTE_HEIGHT, p[1] - nz, p[0] + nx, ROUTE_HEIGHT, p[1] + nz],
        k * 6,
      );
      if (k) index.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2 - 1, k * 2 + 1, k * 2);
    });
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setIndex(index);
    this.mesh.geometry = geometry;
  }
  show(visible) {
    this.mesh.visible = visible && this.mesh.geometry.index !== null;
  }
}

// Sixteen flakes falling over the finish while the player celebrates, all one instanced mesh.
export class Confetti {
  constructor(scene, color) {
    this.mesh = new InstancedMesh(
      new BoxGeometry(0.045, 0.08, 0.022),
      new MeshBasicMaterial({ color, toneMapped: false }),
      CONFETTI,
    );
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.dummy = new Object3D();
    scene.add(this.mesh);
  }
  update(t, visible) {
    this.mesh.visible = visible;
    if (!visible) return;
    const d = this.dummy;
    for (let j = 0; j < CONFETTI; j++) {
      const q = j * 1.71;
      d.position.set(
        40 + Math.sin(q) * 2.8,
        3.3 - ((t * 0.7 + j * 0.27) % 2.4),
        -26 + Math.cos(q) * 1.1,
      );
      d.rotation.set(0, q + t * 0.7, 0);
      d.updateMatrix();
      this.mesh.setMatrixAt(j, d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

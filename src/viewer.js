import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export class Viewer {
  constructor(el) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 20000);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x0b0f14, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(600, -900, 1200);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x5ad8ff, 0.6);
    rim.position.set(-800, 600, 400);
    this.scene.add(rim);
    const under = new THREE.DirectionalLight(0xffffff, 0.5);
    under.position.set(200, -300, -900);
    this.scene.add(under);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.accent = new THREE.Color('#C6FF3D');
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    const loop = () => { this.controls.update(); this.renderer.render(this.scene, this.camera); requestAnimationFrame(loop); };
    loop();
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  clear() {
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      c.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    }
  }

  static geometry(manifold) {
    const m = manifold.getMesh();
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(m.numVert * 3);
    for (let i = 0; i < m.numVert; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = m.vertProperties[i * m.numProp + a];
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(m.triVerts, 1));
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    g.dispose();
    return flat;
  }

  addPart(geom, { color = '#2a3a4c', edge = '#4a5d72', opacity = 1, pos = [0, 0, 0] } = {}) {
    const mat = new THREE.MeshStandardMaterial({
      color, metalness: 0.1, roughness: 0.65, side: THREE.DoubleSide, transparent: opacity < 1, opacity,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geom, mat);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom, 28), new THREE.LineBasicMaterial({ color: edge, transparent: true, opacity: 0.9 }));
    const g = new THREE.Group();
    g.add(mesh, edges);
    g.position.set(...pos);
    this.group.add(g);
    return g;
  }

  addCell(b, t, h) {
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(b, t, h));
    const line = new THREE.LineSegments(geo, new THREE.LineDashedMaterial({ color: '#5a6c80', dashSize: 8, gapSize: 6 }));
    line.computeLineDistances();
    line.position.set(0, t / 2, h / 2);
    this.group.add(line);
    // heller Boden mit 42er-Raster, reicht auch vor das Fach (unter die ausgezogene Schublade),
    // damit man durch offene Rasterböden hindurchsieht
    this.addGround(b * 1.6, t * 2.2, 0, t * 0.1, -0.4);
  }

  addGround(w, d, cx, cy, z, step = 42) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: '#2b3a4c' }));
    floor.position.set(cx, cy, z);
    this.group.add(floor);
    const pts = [];
    for (let x = -Math.floor(w / 2 / step) * step; x <= w / 2; x += step) pts.push(cx + x, cy - d / 2, z + 0.1, cx + x, cy + d / 2, z + 0.1);
    for (let y = -Math.floor(d / 2 / step) * step; y <= d / 2; y += step) pts.push(cx - w / 2, cy + y, z + 0.1, cx + w / 2, cy + y, z + 0.1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#4d6580' })));
  }

  addBed(x, y) {
    const grid = new THREE.GridHelper(Math.max(x, y), Math.round(Math.max(x, y) / 10), '#5a7390', '#3a4d63');
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.3;
    this.group.add(grid);
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(x, y), new THREE.MeshBasicMaterial({ color: '#2b3a4c' }));
    bed.position.z = -0.5;
    this.group.add(bed);
    const r = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(x, y)), new THREE.LineBasicMaterial({ color: '#C6FF3D' }));
    r.position.z = -0.2;
    this.group.add(r);
  }

  frame(center, size, dir = [0.9, -1.6, 1.0]) {
    const d = new THREE.Vector3(...dir).normalize();
    const dist = size / (2 * Math.tan((this.camera.fov * Math.PI) / 360)) * 1.15;
    this.controls.target.set(...center);
    this.camera.position.set(center[0] + d.x * dist, center[1] + d.y * dist, center[2] + d.z * dist);
    this.camera.near = dist / 100; this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
  }
}

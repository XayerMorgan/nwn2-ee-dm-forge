/**
 * NWN2 EE DM Forge — Live 3D Creature & NPC Previewer (Three.js + Real NWN2 .mdb/.dds)
 */

import * as THREE from "./vendor/three.module.js";

class ForgeCreature3D {
  constructor(canvasEl, statusEl) {
    this.canvas = canvasEl;
    this.statusEl = statusEl;
    this.yaw = 0.45;
    this.pitch = 0.14;
    this.distance = 2.6;
    this.dragging = false;
    this.autoRotate = true;
    this.lastX = 0;
    this.lastY = 0;
    this.loadToken = 0;
    this.textureLoader = new THREE.TextureLoader();
    this.init();
  }

  init() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x100d16);

    const w = this.canvas.clientWidth || 420;
    const h = this.canvas.clientHeight || 300;
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.05, 80);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.add(new THREE.AmbientLight(0xd9ccb8, 0.9));
    const key = new THREE.DirectionalLight(0xffe5bd, 1.65);
    key.position.set(2.5, 4.0, 3.0);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x88a8e8, 0.95);
    rim.position.set(-2.5, 2.5, -2.5);
    this.scene.add(rim);

    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.bindPointer();
    this.updateCamera();
    this.animate();

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.canvas.parentElement || this.canvas);
  }

  resize() {
    if (!this.renderer || !this.camera) return;
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : 420;
    const h = parent ? parent.clientHeight : 300;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  bindPointer() {
    this.canvas.addEventListener("pointerdown", (e) => {
      this.dragging = true;
      this.autoRotate = false;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.yaw += dx * 0.012;
      this.pitch = Math.max(-1.0, Math.min(1.1, this.pitch + dy * 0.009));
      this.updateCamera();
    });
    const end = () => { this.dragging = false; };
    this.canvas.addEventListener("pointerup", end);
    this.canvas.addEventListener("pointercancel", end);
    this.canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.distance = Math.max(0.6, Math.min(18.0, this.distance + e.deltaY * 0.002));
      this.updateCamera();
    }, { passive: false });
  }

  updateCamera() {
    const cx = Math.sin(this.yaw) * Math.cos(this.pitch) * this.distance;
    const cy = Math.sin(this.pitch) * this.distance;
    const cz = Math.cos(this.yaw) * Math.cos(this.pitch) * this.distance;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(0, 0, 0);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    if (this.autoRotate && !this.dragging) {
      this.yaw += 0.006;
      this.updateCamera();
    }
    this.renderer.render(this.scene, this.camera);
  }

  clear() {
    while (this.group.children.length > 0) {
      const ch = this.group.children[0];
      this.group.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) {
        if (ch.material.map) ch.material.map.dispose();
        ch.material.dispose();
      }
    }
  }

  async loadCreature(c) {
    if (!c) return;
    const myToken = ++this.loadToken;
    this.statusEl.textContent = "Loading NWN2 EE 3D creature .mdb...";

    const qs = new URLSearchParams({
      appearance: String(c.appearance ?? 6),
      race: String(c.race ?? 6),
      subrace: String(c.subrace ?? 17),
      gender: String(c.gender ?? 0),
      head: String(c.head ?? 1),
      hair: String(c.hair ?? 1),
    });

    try {
      const res = await fetch(`/api/3d/creature?${qs.toString()}`);
      const data = await res.json();
      if (myToken !== this.loadToken) return;

      this.clear();
      if (!data.available || !data.meshes || !data.meshes.length) {
        this.statusEl.textContent = `No standalone 3D .mdb found for Appearance ID ${c.appearance} (renders in-game via NWN2 appearance.2da).`;
        return;
      }

      const box = new THREE.Box3();
      for (const m of data.meshes) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(m.positions, 3));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute(m.normals, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(m.uvs, 2));
        geo.setIndex(m.indices);
        geo.computeBoundingBox();
        if (geo.boundingBox) box.union(geo.boundingBox);

        const matOpts = {
          roughness: 0.65,
          metalness: 0.14,
          side: m.part === "hair" ? THREE.DoubleSide : THREE.FrontSide,
        };
        if (m.diffuse) {
          const tqs = new URLSearchParams({ diff: m.diffuse, tint: "" });
          const tex = this.textureLoader.load(`/api/3d/texture?${tqs.toString()}`);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          matOpts.map = tex;
        } else {
          matOpts.color = 0x8f7e6a;
        }
        this.group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial(matOpts)));
      }

      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      for (const ch of this.group.children) {
        ch.position.sub(center);
      }
      const maxDim = Math.max(size.x, size.y, size.z, 0.6);
      this.distance = maxDim * 2.05;
      this.updateCamera();
      this.statusEl.textContent = `3D Live: ${(data.loadedFiles || []).join(" + ")}`;
    } catch (err) {
      if (myToken !== this.loadToken) return;
      this.statusEl.textContent = `3D Creature error: ${err.message}`;
    }
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("creature3dCanvas");
  const statusEl = document.getElementById("creature3dStatus");
  if (!canvas) return;
  window.DMForgeCreature3D = new ForgeCreature3D(canvas, statusEl);
});

/**
 * NWN2 EE DM Forge — Live 3D Weapon & Shield Previewer (Three.js + Real NWN2 .mdb/.dds)
 */

import * as THREE from "./vendor/three.module.js";

class ForgeItem3D {
  constructor(canvasEl, statusEl) {
    this.canvas = canvasEl;
    this.statusEl = statusEl;
    this.yaw = 0.6;
    this.pitch = 0.2;
    this.distance = 1.65;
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
    const h = this.canvas.clientHeight || 320;
    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.02, 50);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.add(new THREE.AmbientLight(0xddd2c2, 0.9));
    const key = new THREE.DirectionalLight(0xffe6bd, 1.7);
    key.position.set(2.0, 2.5, 2.2);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x7ca7e8, 1.0);
    rim.position.set(-2.2, 1.4, -2.0);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0xc98245, 0.55);
    fill.position.set(0.0, -1.6, 1.8);
    this.scene.add(fill);

    this.itemGroup = new THREE.Group();
    this.scene.add(this.itemGroup);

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
    const h = parent ? parent.clientHeight : 320;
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
      this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + dy * 0.01));
      this.updateCamera();
    });
    const end = () => { this.dragging = false; };
    this.canvas.addEventListener("pointerup", end);
    this.canvas.addEventListener("pointercancel", end);
    this.canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.distance = Math.max(0.45, Math.min(4.5, this.distance + e.deltaY * 0.0014));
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
      this.yaw += 0.008;
      this.updateCamera();
    }
    this.renderer.render(this.scene, this.camera);
  }

  clearItem() {
    while (this.itemGroup.children.length > 0) {
      const ch = this.itemGroup.children[0];
      this.itemGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) {
        if (ch.material.map) ch.material.map.dispose();
        ch.material.dispose();
      }
    }
  }

  async loadItem({ itemClass, modelType, p1, p2, p3, tints }) {
    const myToken = ++this.loadToken;
    if (!itemClass) {
      this.clearItem();
      this.statusEl.textContent = "Icon-only item (rings, amulets, armor) — preview shown on tooltip card below.";
      return { available: false, availA: [], availB: [], availC: [] };
    }

    this.statusEl.textContent = "Loading NWN2 EE 3D .mdb weapon/shield...";
    const qs = new URLSearchParams({
      itemClass,
      modelType: String(modelType ?? 2),
      p1: String(p1 ?? 1),
      p2: String(p2 ?? 1),
      p3: String(p3 ?? 1),
    });

    try {
      const res = await fetch(`/api/3d/item?${qs.toString()}`);
      const data = await res.json();
      if (myToken !== this.loadToken) return data;

      this.clearItem();
      if (!data.available || !data.meshes || !data.meshes.length) {
        this.statusEl.textContent = "No 3D .mdb mesh found for this item class.";
        return data;
      }

      const box = new THREE.Box3();
      const t1 = tints?.["1"] || "#d4af37";
      const t2 = tints?.["2"] || "#8b9bb4";
      const t3 = tints?.["3"] || "#4a2e1b";

      for (const m of data.meshes) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(m.positions, 3));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute(m.normals, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(m.uvs, 2));
        geo.setIndex(m.indices);
        geo.computeBoundingBox();
        if (geo.boundingBox) box.union(geo.boundingBox);

        const matOpts = { roughness: 0.42, metalness: 0.55 };
        if (m.diffuse) {
          const tqs = new URLSearchParams({ diff: m.diffuse, tint: m.tint || "", t1, t2, t3 });
          const tex = this.textureLoader.load(`/api/3d/texture?${tqs.toString()}`);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          matOpts.map = tex;
        } else {
          matOpts.color = 0xc5a87a;
        }

        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(matOpts));
        this.itemGroup.add(mesh);
      }

      // Center & auto-fit camera cleanly to the weapon/shield bounding box
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      for (const ch of this.itemGroup.children) {
        ch.position.sub(center);
      }
      const maxDim = Math.max(size.x, size.y, size.z, 0.35);
      this.distance = maxDim * 2.15;
      this.updateCamera();

      if (!this.itemGroup.children.length) {
        this.statusEl.textContent = "3D mesh unavailable for this base item — Forged Item Card active";
        return data;
      }
      this.statusEl.textContent = `3D Live: ${(data.loadedFiles || []).join(" + ")}`;
      return data;
    } catch (err) {
      if (myToken !== this.loadToken) return null;
      this.statusEl.textContent = `3D Item error: ${err.message}`;
      return null;
    }
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("item3dCanvas");
  const statusEl = document.getElementById("item3dStatus");
  if (!canvas) return;
  window.DMForgeItem3D = new ForgeItem3D(canvas, statusEl);
});

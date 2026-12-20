/**
 * NWN2 EE DM Forge — Live 3D Character Previewer (Three.js + Real NWN2 .mdb/.dds)
 *
 * Renders the character's actual in-game NWN2 EE Head, Eyes, Facial Hair, Hair,
 * and Torso meshes with live 3-channel RGB tinting, drag-to-orbit rotation,
 * scroll-to-zoom, and Bust / Full framing toggle.
 */

import * as THREE from "./vendor/three.module.js";

class Forge3DPreview {
  constructor(canvasEl, statusEl) {
    this.canvas = canvasEl;
    this.statusEl = statusEl;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.heroGroup = null;
    this.yaw = 0.25;
    this.pitch = 0.08;
    this.distance = 0.72;
    this.targetY = 1.80;
    this.mode = "bust"; // "bust" or "full"
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.autoRotate = false;
    this.textureLoader = new THREE.TextureLoader();
    this.lastKey = "";
    this.loadToken = 0;
    this.layerVisibility = { head: true, eye: true, hair: true, fhair: true, body: true };
    this.init();
  }

  init() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x110e17);

    const w = this.canvas.clientWidth || 420;
    const h = this.canvas.clientHeight || 360;
    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.15, 25);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Warm fantasy studio lighting (key + cool rim + subtle fill)
    const amb = new THREE.AmbientLight(0xd8ccb8, 0.85);
    this.scene.add(amb);

    const key = new THREE.DirectionalLight(0xffe6c2, 1.55);
    key.position.set(1.6, 2.8, 2.4);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x7ca2d6, 0.9);
    rim.position.set(-2.0, 2.2, -1.8);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0xc98a4a, 0.45);
    fill.position.set(0.0, 0.6, 2.0);
    this.scene.add(fill);

    this.heroGroup = new THREE.Group();
    this.scene.add(this.heroGroup);

    // Subtle obsidian pedestal disc
    const pedGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.05, 32);
    const pedMat = new THREE.MeshStandardMaterial({ color: 0x1e1929, metalness: 0.35, roughness: 0.6 });
    const ped = new THREE.Mesh(pedGeo, pedMat);
    ped.position.y = 0.45;
    this.scene.add(ped);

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
    const h = parent ? parent.clientHeight : 360;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  bindPointer() {
    this.canvas.addEventListener("pointerdown", (e) => {
      this.dragging = true;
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
      this.yaw += dx * 0.01;
      this.pitch = Math.max(-0.7, Math.min(0.8, this.pitch + dy * 0.008));
      this.updateCamera();
    });
    const endDrag = () => { this.dragging = false; };
    this.canvas.addEventListener("pointerup", endDrag);
    this.canvas.addEventListener("pointercancel", endDrag);
    this.canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.distance = Math.max(0.38, Math.min(3.2, this.distance + e.deltaY * 0.0012));
      this.updateCamera();
    }, { passive: false });
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === "full") {
      this.distance = 2.1;
      this.targetY = 1.25;
      this.pitch = 0.06;
    } else {
      this.distance = 0.72;
      this.targetY = 1.80;
      this.pitch = 0.08;
    }
    this.updateCamera();
  }

  resetView() {
    this.yaw = 0.25;
    this.setMode(this.mode);
  }

  updateCamera() {
    const cx = Math.sin(this.yaw) * Math.cos(this.pitch) * this.distance;
    const cy = this.targetY + Math.sin(this.pitch) * this.distance;
    const cz = Math.cos(this.yaw) * Math.cos(this.pitch) * this.distance;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(0, this.targetY, 0);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    if (this.autoRotate && !this.dragging) {
      this.yaw += 0.006;
      this.updateCamera();
    }
    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  clearHero() {
    while (this.heroGroup.children.length > 0) {
      const child = this.heroGroup.children[0];
      this.heroGroup.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (child.material.map) child.material.map.dispose();
        child.material.dispose();
      }
    }
  }

  async loadCharacter(charObj) {
    if (!charObj) return;
    const a = charObj.appearance || {};
    const t = charObj.tints || { head: {}, hair: {} };
    const key = JSON.stringify({
      r: charObj.race,
      sr: charObj.subrace,
      ap: a.type,
      g: charObj.gender,
      h: a.head,
      hr: a.hair,
      fh: a.fhair,
      th: t.head,
      thr: t.hair,
      sc: a.modelScale,
    });
    if (key === this.lastKey) return;
    this.lastKey = key;

    const myToken = ++this.loadToken;
    this.statusEl.textContent = "Loading NWN2 EE 3D .mdb meshes...";

    const qs = new URLSearchParams({
      race: String(charObj.race ?? 6),
      subrace: String(charObj.subrace ?? 17),
      appearance: String(a.type ?? 6),
      gender: String(charObj.gender ?? 0),
      head: String(a.head ?? 1),
      hair: String(a.hair ?? 1),
      fhair: String(a.fhair ?? 0),
      body: "1",
    });

    try {
      const res = await fetch(`/api/3d/model?${qs.toString()}`);
      const data = await res.json();
      if (myToken !== this.loadToken) return;

      if (!data.available || !data.meshes || !data.meshes.length) {
        this.clearHero();
        this.statusEl.textContent = data.error || "No 3D .mdb mesh found for this appearance.";
        return;
      }

      this.clearHero();

      let headMinY = 999, headMaxY = -999;

      for (const m of data.meshes) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(m.positions, 3));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute(m.normals, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(m.uvs, 2));
        geo.setIndex(m.indices);

        if (m.part === "head" || m.part === "hair") {
          geo.computeBoundingBox();
          if (geo.boundingBox) {
            headMinY = Math.min(headMinY, geo.boundingBox.min.y);
            headMaxY = Math.max(headMaxY, geo.boundingBox.max.y);
          }
        }

        // Build tinted texture URL
        let t1 = "", t2 = "", t3 = "";
        if (m.part === "head" || m.part === "eye") {
          t1 = t.head?.["1"] || "";
          t2 = t.head?.["2"] || "";
          t3 = t.head?.["3"] || "";
        } else if (m.part === "hair" || m.part === "fhair") {
          t1 = t.hair?.["1"] || "";
          t2 = t.hair?.["2"] || "";
          t3 = t.hair?.["3"] || "";
        }

        const isHairLayer = m.part === "hair" || m.part === "fhair";
        const matOpts = {
          roughness: m.part === "eye" ? 0.25 : 0.72,
          metalness: m.part === "body" ? 0.12 : 0.04,
          side: isHairLayer ? THREE.DoubleSide : THREE.FrontSide,
        };

        // Prevent coplanar head-vs-hair/beard/eye z-fighting on NWN2 .mdb meshes
        if (m.part === "head") {
          matOpts.polygonOffset = true;
          matOpts.polygonOffsetFactor = 1;
          matOpts.polygonOffsetUnits = 1;
        } else if (isHairLayer) {
          matOpts.polygonOffset = true;
          matOpts.polygonOffsetFactor = -1.5;
          matOpts.polygonOffsetUnits = -2;
        }

        if (m.diffuse) {
          const tqs = new URLSearchParams({ diff: m.diffuse, tint: m.tint || "", t1, t2, t3 });
          const tex = this.textureLoader.load(`/api/3d/texture?${tqs.toString()}`);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          matOpts.map = tex;
          if (isHairLayer) {
            matOpts.alphaTest = 0.45;
          }
        } else {
          matOpts.color = 0x8f7e6a;
        }

        const mat = new THREE.MeshStandardMaterial(matOpts);
        const mesh = new THREE.Mesh(geo, mat);
        const orderMap = { body: 0, head: 1, eye: 2, hair: 3, fhair: 4 };
        mesh.renderOrder = orderMap[m.part] ?? 1;
        mesh.userData.part = m.part;
        mesh.visible = this.layerVisibility[m.part] !== false;
        this.heroGroup.add(mesh);
      }

      // Auto-frame camera onto head center (works for Dwarf, Halfling, Gnome, Human, Elf!)
      if (headMinY < 900 && headMaxY > -900) {
        const headCenter = (headMinY + headMaxY) * 0.5;
        this.targetY = this.mode === "bust" ? headCenter : headCenter * 0.68;
        this.updateCamera();
      }

      this.statusEl.textContent = `3D Live: ${(data.loadedFiles || []).join(" + ")}`;
    } catch (err) {
      if (myToken !== this.loadToken) return;
      this.statusEl.textContent = `3D Preview error: ${err.message}`;
    }
  }

  setLayerVisible(layer, visible) {
    const isVis = Boolean(visible);
    if (layer === "head") {
      this.layerVisibility.head = isVis;
      this.layerVisibility.eye = isVis;
    } else {
      this.layerVisibility[layer] = isVis;
    }
    if (this.heroGroup) {
      for (const child of this.heroGroup.children) {
        const p = child.userData?.part;
        if (p === layer || (layer === "head" && p === "eye")) {
          child.visible = isVis;
        }
      }
    }
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("preview3dCanvas");
  const statusEl = document.getElementById("preview3dStatus");
  if (!canvas) return;
  const preview = new Forge3DPreview(canvas, statusEl);
  window.DMForge3D = preview;

  document.getElementById("btn3dBust")?.addEventListener("click", () => {
    preview.setMode("bust");
    document.getElementById("btn3dBust").classList.add("active");
    document.getElementById("btn3dFull").classList.remove("active");
  });
  document.getElementById("btn3dFull")?.addEventListener("click", () => {
    preview.setMode("full");
    document.getElementById("btn3dFull").classList.add("active");
    document.getElementById("btn3dBust").classList.remove("active");
  });
  document.getElementById("btn3dSpin")?.addEventListener("click", (e) => {
    preview.autoRotate = !preview.autoRotate;
    e.currentTarget.classList.toggle("active", preview.autoRotate);
  });
  document.getElementById("btn3dReset")?.addEventListener("click", () => preview.resetView());
  document.querySelectorAll("[data-3d-layer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const layer = btn.getAttribute("data-3d-layer");
      const next = btn.getAttribute("aria-pressed") !== "true";
      btn.setAttribute("aria-pressed", String(next));
      btn.classList.toggle("active", next);
      preview.setLayerVisible(layer, next);
    });
  });
});

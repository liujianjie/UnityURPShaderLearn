(function () {
  "use strict";

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
  const clamp01 = (v) => clamp(v, 0, 1);
  const f3 = (v) => Number(v).toFixed(3);
  const f2 = (v) => Number(v).toFixed(2);
  const f1 = (v) => Number(v).toFixed(1);
  const $ = (id) => document.getElementById(id);

  // ==================== SHARED 3D VALLEY G-BUFFER ====================
  const gbufCache = new Map();

  function terrainH(x, z) {
    const valley = 0.7 + 0.14 * x * x;
    const ridge = 3.6 * Math.exp(-Math.pow((z - 22) / 5.5, 2)) * (0.65 + 0.35 * Math.sin(x * 0.45 + 0.6));
    const bump = 0.55 * Math.sin(x * 0.55) * Math.cos(z * 0.35) + 0.25 * Math.cos(x * 1.1 - z * 0.6);
    const midHill = 2.1 * Math.exp(-Math.pow((z - 12) / 3.8, 2)) * Math.exp(-Math.pow((x + 4.2) / 3.2, 2));
    return Math.max(0.2, valley + ridge + bump + midHill);
  }

  function intersectBox(roX, roY, roZ, rdX, rdY, rdZ, minX, minY, minZ, maxX, maxY, maxZ) {
    const invX = rdX !== 0 ? 1 / rdX : 1e9;
    const invY = rdY !== 0 ? 1 / rdY : 1e9;
    const invZ = rdZ !== 0 ? 1 / rdZ : 1e9;
    let t1 = (minX - roX) * invX, t2 = (maxX - roX) * invX;
    let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
    let nx = t1 < t2 ? -1 : 1, ny = 0, nz = 0;
    t1 = (minY - roY) * invY; t2 = (maxY - roY) * invY;
    const tymin = Math.min(t1, t2), tymax = Math.max(t1, t2);
    if (tymin > tmin) { tmin = tymin; nx = 0; ny = t1 < t2 ? -1 : 1; nz = 0; }
    tmax = Math.min(tmax, tymax);
    t1 = (minZ - roZ) * invZ; t2 = (maxZ - roZ) * invZ;
    const tzmin = Math.min(t1, t2), tzmax = Math.max(t1, t2);
    if (tzmin > tmin) { tmin = tzmin; nx = 0; ny = 0; nz = t1 < t2 ? -1 : 1; }
    tmax = Math.min(tmax, tzmax);
    return tmax >= Math.max(tmin, 0.1) ? { t: tmin, nx, ny, nz } : null;
  }

  function getGBuffer(W, H, pitchDeg, camY = 5.0, fovDeg = 60) {
    const key = `${W}x${H}_${pitchDeg}_${camY}_${fovDeg}`;
    if (gbufCache.has(key)) return gbufCache.get(key);

    const n = W * H;
    const rArr = new Uint8Array(n);
    const gArr = new Uint8Array(n);
    const bArr = new Uint8Array(n);
    const wyArr = new Float32Array(n);
    const linZArr = new Float32Array(n);
    const rdYArr = new Float32Array(n);
    const skyArr = new Uint8Array(n);

    const pitch = pitchDeg * Math.PI / 180;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fovTan = Math.tan(fovDeg * 0.5 * Math.PI / 180);
    const aspect = W / H;
    const lx = -0.55, ly = 0.72, lz = -0.42;

    for (let py = 0; py < H; py++) {
      const v = 1 - (py + 0.5) / H;
      const sy = (v * 2 - 1) * fovTan;
      for (let px = 0; px < W; px++) {
        const u = (px + 0.5) / W;
        const sx = (u * 2 - 1) * fovTan * aspect;
        const lyR = sy * cp + sp;
        const lzR = -sy * sp + cp;
        const invLen = 1 / Math.hypot(sx, lyR, lzR);
        const rdX = sx * invLen, rdY = lyR * invLen, rdZ = lzR * invLen;

        let hitT = 40, r = 0, g = 0, b = 0, isSky = 1;
        let wy = camY + 30 * rdY;

        const tNear = intersectBox(0, camY, 0, rdX, rdY, rdZ, 1.3, 0, 7.6, 2.7, 7.2, 9.0);
        const tFar = intersectBox(0, camY, 0, rdX, rdY, rdZ, -2.5, 0, 14.8, -0.9, 8.6, 16.4);
        let boxHit = null, boxTone = 0;
        if (tNear && tNear.t < hitT) { hitT = tNear.t; boxHit = tNear; boxTone = 1; }
        if (tFar && tFar.t < hitT) { hitT = tFar.t; boxHit = tFar; boxTone = 2; }

        let prevT = 0.8, prevDiff = camY - terrainH(0, 0), terrHit = false;
        for (let i = 1; i <= 36; i++) {
          const t = 0.8 + (i / 36) * (i / 36) * 32;
          if (t >= hitT) break;
          const diff = (camY + rdY * t) - terrainH(rdX * t, rdZ * t);
          if (diff <= 0) {
            hitT = prevT + (prevDiff / (prevDiff - diff + 1e-6)) * (t - prevT);
            terrHit = true;
            break;
          }
          prevT = t; prevDiff = diff;
        }

        if (terrHit) {
          isSky = 0;
          const wx = rdX * hitT, wz = rdZ * hitT;
          wy = camY + rdY * hitT;
          const eps = 0.25;
          const hx = terrainH(wx + eps, wz) - terrainH(wx - eps, wz);
          const hz = terrainH(wx, wz + eps) - terrainH(wx, wz - eps);
          const nl = 1 / Math.hypot(-hx, 2 * eps, -hz);
          const ndl = Math.max(0.2, (-hx * lx + 2 * eps * ly - hz * lz) * nl);
          const grass = clamp01((3.8 - wy) / 2.2);
          r = (88 * (1 - grass) + 52 * grass) * ndl + 18;
          g = (96 * (1 - grass) + 112 * grass) * ndl + 22;
          b = (110 * (1 - grass) + 74 * grass) * ndl + 28;
        } else if (boxHit) {
          isSky = 0;
          wy = camY + rdY * hitT;
          const ndl = Math.max(0.28, boxHit.nx * lx + boxHit.ny * ly + boxHit.nz * lz);
          const stripe = (Math.floor(wy * 1.4) % 2 === 0) ? 1.0 : 0.86;
          const base = boxTone === 1 ? [214, 152, 92] : [188, 114, 96];
          r = base[0] * ndl * stripe;
          g = base[1] * ndl * stripe;
          b = base[2] * ndl * stripe;
        } else {
          const tSky = clamp01(rdY * 1.9 + 0.22);
          r = 104 * (1 - tSky) + 28 * tSky;
          g = 148 * (1 - tSky) + 58 * tSky;
          b = 198 * (1 - tSky) + 112 * tSky;
        }

        const i = py * W + px;
        rArr[i] = clamp(r, 0, 255);
        gArr[i] = clamp(g, 0, 255);
        bArr[i] = clamp(b, 0, 255);
        wyArr[i] = wy;
        linZArr[i] = hitT * invLen;
        rdYArr[i] = rdY;
        skyArr[i] = isSky;
      }
    }

    const gb = { W, H, camY, rArr, gArr, bArr, wyArr, linZArr, rdYArr, skyArr, fovTan, cp, sp };
    if (gbufCache.size > 36) gbufCache.clear();
    gbufCache.set(key, gb);
    return gb;
  }

  function shadeFog(gb, opts) {
    const { mode = "height", fogStart = 1.0, fogEnd = 5.0, dens = 1.0, fogRGB = [200, 220, 240] } = opts;
    const { W, H, camY, rArr, gArr, bArr, wyArr, linZArr, rdYArr, skyArr, fovTan, cp, sp } = gb;
    const span = Math.max(fogEnd - fogStart, 1e-5);
    const [fogR, fogG, fogB] = fogRGB;
    const outColor = new Uint8ClampedArray(W * H * 4);
    const outMask = opts.needMask ? new Uint8ClampedArray(W * H * 4) : null;
    const outBase = opts.needBase ? new Uint8ClampedArray(W * H * 4) : null;

    for (let py = 0; py < H; py++) {
      const v = 1 - (py + 0.5) / H;
      for (let px = 0; px < W; px++) {
        const u = (px + 0.5) / W;
        const i = py * W + px;
        const r = rArr[i], g = gArr[i], b = bArr[i];
        const isSky = skyArr[i] === 1;
        const wy = wyArr[i];
        const linZ = linZArr[i];

        let f = 0;
        if (mode === "height") {
          f = isSky ? 0 : clamp01(((fogEnd - wy) / span) * dens);
        } else if (mode === "screenY") {
          const cut = (fogEnd - 0.5) / 8.0;
          f = clamp01(((cut - v) / Math.max(cut, 0.08)) * dens);
        } else if (mode === "noScaleAll") {
          const aspect = W / H;
          const scaleCorner = Math.hypot(aspect * fovTan, fovTan, 1);
          const wrongY = camY + (wy - camY) / scaleCorner;
          f = isSky ? 0 : clamp01(((fogEnd - wrongY) / span) * dens);
        } else if (mode === "unitPixel" || mode === "noScale") {
          const wrongY = camY + linZ * rdYArr[i];
          f = isSky ? 0 : clamp01(((fogEnd - wrongY) / span) * dens);
        } else if (mode === "noClamp") {
          f = isSky ? 0 : ((fogEnd - wy) / span) * dens;
        } else if (mode === "noSkySkip") {
          f = isSky ? 1 : clamp01(((fogEnd - wy) / span) * dens);
        } else if (mode === "badUV") {
          // Simulates sampling depth & reconstructing at input.texcoord = viewportUV * 0.8 (shifted bottom-left)
          const su = clamp(Math.floor(u * 0.8 * W), 0, W - 1);
          const sv = clamp(Math.floor((1 - v * 0.8) * H), 0, H - 1);
          const si = sv * W + su;
          f = skyArr[si] === 1 ? 0 : clamp01(((fogEnd - wyArr[si]) / span) * dens);
        } else if (mode === "bugL89") {
          const blY = -fovTan, brY = -fovTan, tlY = fovTan, trY = 0;
          const interpY = (1 - u) * (1 - v) * blY + u * (1 - v) * brY + u * v * trY + (1 - u) * v * tlY;
          const interpZ = 1 - u * v;
          const rayYWorld = interpY * cp + interpZ * sp;
          const wrongY = camY + linZ * rayYWorld;
          f = isSky ? 0 : clamp01(((fogEnd - wrongY) / span) * dens);
        } else if (mode === "dist") {
          const dStart = 4.0, dEnd = 8.0 + fogEnd * 3.0;
          f = isSky ? clamp01(0.9 * dens) : clamp01(((linZ - dStart) / Math.max(dEnd - dStart, 1)) * dens);
        }

        const p4 = i * 4;
        if (outBase) { outBase[p4] = r; outBase[p4 + 1] = g; outBase[p4 + 2] = b; outBase[p4 + 3] = 255; }
        if (outMask) {
          const mv = Math.round(clamp01(f) * 255);
          outMask[p4] = mv; outMask[p4 + 1] = mv; outMask[p4 + 2] = mv; outMask[p4 + 3] = 255;
        }
        outColor[p4] = clamp(r + (fogR - r) * f, 0, 255);
        outColor[p4 + 1] = clamp(g + (fogG - g) * f, 0, 255);
        outColor[p4 + 2] = clamp(b + (fogB - b) * f, 0, 255);
        outColor[p4 + 3] = 255;
      }
    }
    return { outColor, outMask, outBase };
  }

  function putBuf(canvas, data) {
    canvas.getContext("2d").putImageData(new ImageData(data, canvas.width, canvas.height), 0, 0);
  }

  function setActive(btns, activeBtn) {
    btns.forEach((b) => b.classList.toggle("is-active", b === activeBtn));
  }

  // ==================== QUIZZES ====================
  document.querySelectorAll(".quiz").forEach((qz) => {
    const ans = qz.dataset.ans;
    const fb = qz.querySelector(".quiz-fb");
    const btns = Array.from(qz.querySelectorAll("button[data-opt]"));
    btns.forEach((btn) => {
      btn.addEventListener("click", () => {
        setActive(btns, btn);
        const ok = btn.dataset.opt === ans;
        fb.textContent = ok ? fb.dataset.ok : fb.dataset.bad;
        fb.className = "quiz-fb show " + (ok ? "ok" : "bad");
      });
    });
  });

  // ==================== LAB 1: TRIPTYCH ====================
  let l1Mode = "height", l1Pitch = 0;
  function renderLab1() {
    const gb = getGBuffer(260, 168, l1Pitch, 5.0, 60);
    const res = shadeFog(gb, { mode: l1Mode, fogStart: 1, fogEnd: 5, dens: 1, needBase: true, needMask: true });
    putBuf($("l1_cBase"), res.outBase);
    putBuf($("l1_cMask"), res.outMask);
    putBuf($("l1_cOut"), res.outColor);
    $("l1_pitchOut").textContent = (l1Pitch > 0 ? "+" : "") + l1Pitch + "°";
  }
  $("l1_real").addEventListener("click", () => { l1Mode = "height"; setActive([$("l1_real"), $("l1_screen")], $("l1_real")); renderLab1(); });
  $("l1_screen").addEventListener("click", () => { l1Mode = "screenY"; setActive([$("l1_real"), $("l1_screen")], $("l1_screen")); renderLab1(); });
  $("l1_pitch").addEventListener("input", (e) => { l1Pitch = Number(e.target.value); renderLab1(); });

  // ==================== LAB 2: 7-CELL SLICE ====================
  let l2Clamp = true;
  function renderLab2() {
    const rows = [6, 5, 4, 3, 2, 1, 0];
    const src = [200, 120, 80], fog = [200, 220, 240];
    const list = $("l2_list");
    list.innerHTML = "";
    rows.forEach((y) => {
      const raw = (5 - y) / 4;
      const used = l2Clamp ? clamp01(raw) : raw;
      const r = Math.round(clamp(src[0] + (fog[0] - src[0]) * used, 0, 255));
      const g = Math.round(clamp(src[1] + (fog[1] - src[1]) * used, 0, 255));
      const b = Math.round(clamp(src[2] + (fog[2] - src[2]) * used, 0, 255));
      let note = "";
      if (raw < 0) note = l2Clamp ? "高于雾顶，已压回 0%" : "负数倒扣，发暗偏色！";
      else if (raw > 1) note = l2Clamp ? "低于雾底，已压回 100%" : "超过 100%，过曝失真！";
      else if (raw === 0) note = "刚好雾顶（全清）";
      else if (raw === 1) note = "刚好雾底（纯雾）";
      else note = `混合 ${Math.round(raw * 100)}% 雾色`;

      const row = document.createElement("div");
      row.className = "slice-row";
      row.innerHTML = `
        <strong class="mono">海拔 ${y} m</strong>
        <span class="mono">(5 − ${y}) ÷ 4 = ${Math.round(raw * 100)}%</span>
        <strong class="mono" style="color:${!l2Clamp && (raw < 0 || raw > 1) ? "var(--danger-hi)" : "var(--ink)"}">${Math.round(used * 100)}%</strong>
        <span class="slice-swatch" style="background:rgb(${r},${g},${b})"></span>
        <span class="slice-note">${note}</span>
      `;
      list.appendChild(row);
    });
  }
  $("l2_on").addEventListener("click", () => { l2Clamp = true; setActive([$("l2_on"), $("l2_off")], $("l2_on")); renderLab2(); });
  $("l2_off").addEventListener("click", () => { l2Clamp = false; setActive([$("l2_on"), $("l2_off")], $("l2_off")); renderLab2(); });

  // ==================== LAB 3a & 3b ====================
  function renderLab3a() {
    const fs = Number($("l3a_start").value);
    const fe = Number($("l3a_end").value);
    const dens = Number($("l3a_dens").value);
    $("l3a_startOut").textContent = f1(fs) + " m";
    $("l3a_endOut").textContent = f1(fe) + " m";
    $("l3a_densOut").textContent = f2(dens);
    const gb = getGBuffer(380, 220, 0, 5.0, 60);
    putBuf($("l3a_c"), shadeFog(gb, { mode: "height", fogStart: fs, fogEnd: fe, dens }).outColor);
  }
  ["l3a_start", "l3a_end", "l3a_dens"].forEach((id) => $(id).addEventListener("input", renderLab3a));

  let l3bMode = "height";
  function renderLab3b() {
    const gb = getGBuffer(420, 220, 0, 5.0, 60);
    putBuf($("l3b_c"), shadeFog(gb, { mode: l3bMode, fogStart: 1, fogEnd: 5, dens: 1 }).outColor);
    $("l3b_cap").textContent = l3bMode === "height"
      ? "高度雾：两座塔的塔尖都高出雾顶，无论远近塔尖都清晰。"
      : "距离雾：近塔整座清晰，远塔与远山整体变白。";
  }
  $("l3b_h").addEventListener("click", () => { l3bMode = "height"; setActive([$("l3b_h"), $("l3b_d")], $("l3b_h")); renderLab3b(); });
  $("l3b_d").addEventListener("click", () => { l3bMode = "dist"; setActive([$("l3b_h"), $("l3b_d")], $("l3b_d")); renderLab3b(); });

  // ==================== LAB 4 (3D THREE.JS FRUSTUM STAGE + PER-STEP DIAGRAMS) & STEP 12 ====================
  const L4_STEP_ORDER = ["all", "s6", "s7a", "s7b", "s8", "s9", "s10"];
  const L4_STATE = {
    step: "all",
    view: "iso",
    mode: "normal", // "normal" | "noScaleAll" | "unitPixel"
    u: 0.25,
    v: 0.25
  };

  // Three.js scene state for Lab 4
  let l4Three = null;

  function to3D(ux, uy, uz) {
    const THREE = window.ShadowLabThree.THREE;
    return new THREE.Vector3(ux, uy, -uz);
  }

  function make3DArrow(THREE, from, to, color, radius = 0.045, headLen = 0.28, headRad = 0.12, opacity = 1) {
    const grp = new THREE.Group();
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 1e-4) return grp;
    const shaftLen = Math.max(len - headLen, 0.01);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, shaftLen, 10), mat);
    shaft.position.y = shaftLen * 0.5;
    const head = new THREE.Mesh(new THREE.ConeGeometry(headRad, Math.min(headLen, len), 12), mat);
    head.position.y = shaftLen + Math.min(headLen, len) * 0.5;
    grp.add(shaft, head);
    grp.position.copy(from);
    grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return grp;
  }

  function make3DLine(THREE, pts, color, dashed = false, opacity = 1) {
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = dashed
      ? new THREE.LineDashedMaterial({ color, dashSize: 0.18, gapSize: 0.11, transparent: opacity < 1, opacity })
      : new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
    const line = new THREE.Line(geo, mat);
    if (dashed) line.computeLineDistances();
    return line;
  }

  function make3DRectPlane(THREE, zUnity, halfW, halfH, camY, color, fillOp, edgeOp) {
    const grp = new THREE.Group();
    const tl = to3D(-halfW, camY + halfH, zUnity);
    const tr = to3D(halfW, camY + halfH, zUnity);
    const br = to3D(halfW, camY - halfH, zUnity);
    const bl = to3D(-halfW, camY - halfH, zUnity);
    if (fillOp > 0) {
      const geo = new THREE.PlaneGeometry(halfW * 2, halfH * 2);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: fillOp, side: THREE.DoubleSide, depthWrite: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(to3D(0, camY, zUnity));
      grp.add(mesh);
    }
    grp.add(make3DLine(THREE, [tl, tr, br, bl, tl], color, false, edgeOp));
    return grp;
  }

  function make3DTriMesh(THREE, a, b, c, color, opacity) {
    const geo = new THREE.BufferGeometry().setFromPoints([a, b, c]);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
    return new THREE.Mesh(geo, mat);
  }

  function make3DSphere(THREE, pos, r, color) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 14), new THREE.MeshBasicMaterial({ color }));
    mesh.position.copy(pos);
    return mesh;
  }

  function setLab4CameraView(viewKey) {
    if (!l4Three) return;
    L4_STATE.view = viewKey;
    const cam = l4Three.camera;
    const ctrl = l4Three.controls;
    const target = to3D(-1.0, 3.8, 1.8);
    if (viewKey === "iso") {
      // Wide-angle 3D perspective: +Z runs cleanly left-to-right AND bottomLeft ray W-C is ~50° broadside (zero foreshortening)
      cam.up.set(0, 1, 0);
      cam.position.set(10.8, 8.2, -5.4);
      ctrl.target.copy(target);
    } else if (viewKey === "back") {
      cam.up.set(0, 1, 0);
      cam.position.set(0.0, 5.0, 8.4);
      ctrl.target.copy(to3D(0, 4.8, 2.0));
    } else if (viewKey === "side") {
      cam.up.set(0, 1, 0);
      cam.position.set(13.2, 4.4, -1.8);
      ctrl.target.copy(to3D(0, 4.4, 1.8));
    } else if (viewKey === "top") {
      cam.up.set(0, 0, -1);
      cam.position.set(0.0, 17.5, -1.8);
      ctrl.target.copy(to3D(0, 4.8, 1.8));
    }
    ctrl.update();
    const vBtns = Array.from(document.querySelectorAll("#l4_viewBtns button"));
    vBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.l4view === viewKey));
    projectLab4Labels();
  }

  function projectLab4Labels() {
    if (!l4Three) return;
    const { camera, renderer, labels } = l4Three;
    const layer = $("l4_threeLabels");
    if (!layer) return;
    const w = renderer.domElement.clientWidth || 800;
    const h = renderer.domElement.clientHeight || 430;
    const placed = [];
    let html = "";
    labels.forEach((lb) => {
      const p = lb.pos.clone().project(camera);
      if (p.z > 1 || p.z < -1) return;
      let sx = (p.x * 0.5 + 0.5) * w + (lb.ox || 0);
      let sy = (-p.y * 0.5 + 0.5) * h + (lb.oy || 0);
      sx = clamp(sx, 54, w - 54);
      sy = clamp(sy, 42, h - 18);
      for (let k = 0; k < placed.length; k++) {
        const q = placed[k];
        if (Math.abs(sx - q.x) < 92 && Math.abs(sy - q.y) < 22) {
          sy = sy < q.y ? q.y - 23 : q.y + 23;
          sy = clamp(sy, 42, h - 18);
        }
      }
      placed.push({ x: sx, y: sy });
      html += `<div class="l3d-tag ${lb.cls || ""}" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px;">${lb.text}</div>`;
    });
    layer.innerHTML = html;
  }

  function initLab4Three() {
    const canvas = $("l4_three");
    if (!canvas || !window.ShadowLabThree) return;
    const { THREE, OrbitControls } = window.ShadowLabThree;
    try {
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x0d121c, 1);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, 2, 0.1, 100);
      const controls = new OrbitControls(camera, canvas);
      controls.enableDamping = false;
      controls.minDistance = 3.5;
      controls.maxDistance = 28;

      const root = new THREE.Group();
      scene.add(root);

      const resize = () => {
        const parent = canvas.parentElement;
        const w = Math.max(parent ? parent.clientWidth : 800, 300);
        const h = Math.max(parent ? parent.clientHeight : 430, 260);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
        projectLab4Labels();
      };

      l4Three = { THREE, renderer, scene, camera, controls, root, labels: [], resize };
      controls.addEventListener("change", () => {
        renderer.render(scene, camera);
        projectLab4Labels();
      });
      window.addEventListener("resize", resize);
      setLab4CameraView("iso");
      resize();
    } catch (e) {
      l4Three = null;
    }
  }

  function clearThreeGroup(grp) {
    while (grp.children.length > 0) {
      const ch = grp.children[0];
      grp.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) {
        if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
        else ch.material.dispose();
      }
      if (ch.children && ch.children.length) clearThreeGroup(ch);
    }
  }

  function updateLab4Three(p) {
    if (!l4Three) return;
    const { THREE, root, renderer, scene, camera } = l4Three;
    clearThreeGroup(root);
    const labels = [];

    const { near, tanV, aspect, camY, linD, hh, hw, scale, mode, step, blRay, blUnit, wPos, wBad } = p;
    const C = to3D(0, camY, 0);
    const M = to3D(0, camY, near);
    const M1 = to3D(0, camY, 1);
    const T = to3D(0, camY + hh, near);
    const R = to3D(hw, camY, near);
    const TL = to3D(-hw, camY + hh, near);
    const TR = to3D(hw, camY + hh, near);
    const BL = to3D(-hw, camY - hh, near);
    const BR = to3D(hw, camY - hh, near);

    const TL1 = to3D(-tanV * aspect, camY + tanV, 1);
    const TR1 = to3D(tanV * aspect, camY + tanV, 1);
    const BL1 = to3D(-tanV * aspect, camY - tanV, 1);
    const BR1 = to3D(tanV * aspect, camY - tanV, 1);

    // 1. World floor grid at y = 0 & visible 1~5 m fog band reference volume
    const grid = new THREE.GridHelper(14, 14, 0x334155, 0x1e293b);
    grid.position.copy(to3D(0, 0, 2.2));
    root.add(grid);
    // Vertical reference pillar from ground y=0 to camera C(0,5,0)
    root.add(make3DLine(THREE, [to3D(0, 0, 0), C], 0x475569, true, 0.8));
    // Visible translucent 1~5 m fog band box + bottom/top boundary frames
    const showFogBand = step === "s10" || step === "all";
    const fogBoxGeo = new THREE.BoxGeometry(10.6, 4.0, 4.6);
    const fogBoxMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: showFogBand ? 0.08 : 0.03, side: THREE.DoubleSide, depthWrite: false });
    const fogBox = new THREE.Mesh(fogBoxGeo, fogBoxMat);
    fogBox.position.copy(to3D(-0.6, 3.0, 2.1));
    root.add(fogBox);
    const fogEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(fogBoxGeo),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: showFogBand ? 0.34 : 0.14 })
    );
    fogEdges.position.copy(fogBox.position);
    root.add(fogEdges);
    if (showFogBand) {
      labels.push({ pos: to3D(-5.9, 1.1, 4.1), text: "雾带 y=1.000~5.000 m", cls: "is-cyan", ox: 12, oy: 8 });
    }

    // 2. Camera rig & local orientation axes (+X amber, +Y green, +Z cyan)
    const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.56), new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
    camBox.position.copy(to3D(0, camY, -0.28));
    root.add(camBox);
    root.add(make3DSphere(THREE, C, 0.11, 0xf8fafc));
    root.add(make3DArrow(THREE, C, to3D(1.45, camY, 0), 0xf59e0b, 0.035, 0.22, 0.09, 0.95));
    root.add(make3DArrow(THREE, C, to3D(0, camY + 1.45, 0), 0x34d399, 0.035, 0.22, 0.09, 0.95));
    root.add(make3DArrow(THREE, C, to3D(0, camY, 1.45), 0x38bdf8, 0.035, 0.22, 0.09, 0.95));

    labels.push({ pos: C, text: "C (0, 5, 0)", ox: -44, oy: -18 });
    labels.push({ pos: to3D(1.65, camY, 0), text: "+X 右", cls: "is-amber", ox: -22, oy: 14 });
    labels.push({ pos: to3D(0, camY + 1.65, 0), text: "+Y 上", cls: "is-ok", oy: -12 });
    labels.push({ pos: to3D(0, camY, 1.65), text: "+Z 前", cls: "is-cyan", ox: 20, oy: -14 });

    // 3. Base frustum wireframe (subtle)
    const maxZ = Math.max(near, linD, 1.2);
    const fCorners = [
      to3D(-tanV * aspect * maxZ, camY + tanV * maxZ, maxZ),
      to3D(tanV * aspect * maxZ, camY + tanV * maxZ, maxZ),
      to3D(-tanV * aspect * maxZ, camY - tanV * maxZ, maxZ),
      to3D(tanV * aspect * maxZ, camY - tanV * maxZ, maxZ)
    ];
    fCorners.forEach((fc) => root.add(make3DLine(THREE, [C, fc], 0x475569, true, 0.45)));

    // 4. Three planes: z=1, z=near, z=linD
    const showZ1 = step === "all" || step === "s8" || step === "s9" || step === "s10";
    const showNear = step !== "s10" || true;
    const showWall = step === "all" || step === "s10";

    if (showZ1) {
      root.add(make3DRectPlane(THREE, 1, tanV * aspect, tanV, camY, 0xf59e0b, step === "s9" ? 0.14 : 0.07, step === "s9" || step === "s8" ? 1.0 : 0.65));
      labels.push({ pos: to3D(-tanV * aspect * 0.35, camY + tanV, 1), text: "z=1.000 基准面", cls: "is-amber", ox: 46, oy: -18 });
    }
    if (showNear) {
      const hiNear = step === "s6" || step === "s7a" || step === "s7b" || step === "s8";
      root.add(make3DRectPlane(THREE, near, hw, hh, camY, 0x93c5fd, hiNear ? 0.15 : 0.06, hiNear ? 1.0 : 0.55));
      labels.push({ pos: to3D(hw, camY - hh, near), text: `z=${f3(near)} 近平面`, cls: "is-accent", ox: 12, oy: 18 });
    }
    if (showWall) {
      root.add(make3DRectPlane(THREE, linD, tanV * aspect * linD, tanV * linD, camY, 0x38bdf8, step === "s10" ? 0.11 : 0.05, step === "s10" ? 0.95 : 0.55));
      labels.push({ pos: to3D(-tanV * aspect * linD, camY + tanV * linD * 0.85, linD), text: `z=${f3(linD)} 目标墙`, cls: "is-cyan", ox: 26, oy: -12 });
    }

    // 5. Step-specific 3D geometry highlights
    if (step === "s6") {
      root.add(make3DTriMesh(THREE, C, M, T, 0x34d399, 0.28));
      root.add(make3DArrow(THREE, C, M, 0x38bdf8, 0.055, 0.28, 0.12));
      root.add(make3DArrow(THREE, M, T, 0x34d399, 0.055, 0.28, 0.12));
      root.add(make3DLine(THREE, [C, T], 0xf59e0b, false, 1));
      // Right-angle box at M
      const sq = Math.min(0.32, near * 0.2, hh * 0.2);
      root.add(make3DLine(THREE, [to3D(0, camY, near - sq), to3D(0, camY + sq, near - sq), to3D(0, camY + sq, near)], 0xf8fafc, false, 0.95));
      root.add(make3DSphere(THREE, M, 0.09, 0x38bdf8));
      root.add(make3DSphere(THREE, T, 0.09, 0x34d399));
      labels.push({ pos: M, text: `M (0,5,${f1(near)})`, cls: "is-cyan", oy: 18 });
      labels.push({ pos: T, text: `T 顶中 (halfH=${f3(hh)})`, cls: "is-ok", oy: -16 });
    }

    if (step === "s7a") {
      root.add(make3DArrow(THREE, C, M, 0x38bdf8, 0.055, 0.28, 0.12));
      root.add(make3DArrow(THREE, M, T, 0x34d399, 0.055, 0.28, 0.12));
      root.add(make3DArrow(THREE, M, R, 0xf59e0b, 0.055, 0.28, 0.12));
      root.add(make3DSphere(THREE, M, 0.09, 0xf8fafc));
      labels.push({ pos: M, text: `M (0,5,${f1(near)})`, cls: "is-cyan", oy: 18 });
      labels.push({ pos: T, text: `toTop (0,${f3(hh)},0)`, cls: "is-ok", oy: -16 });
      labels.push({ pos: R, text: `toRight (${f3(hw)},0,0)`, cls: "is-amber", ox: 36 });
    }

    if (step === "s7b") {
      // 3-segment walk C -> M -> T -> TL
      root.add(make3DArrow(THREE, C, M, 0x38bdf8, 0.04, 0.24, 0.1, 0.85));
      root.add(make3DArrow(THREE, M, T, 0x34d399, 0.04, 0.24, 0.1, 0.85));
      root.add(make3DArrow(THREE, T, TL, 0xf59e0b, 0.04, 0.24, 0.1, 0.85));
      // All 4 corner rays from C
      root.add(make3DArrow(THREE, C, TL, 0x60a5fa, 0.06, 0.3, 0.13));
      root.add(make3DArrow(THREE, C, TR, 0x60a5fa, 0.038, 0.24, 0.1, 0.72));
      root.add(make3DArrow(THREE, C, BL, 0x60a5fa, 0.038, 0.24, 0.1, 0.72));
      root.add(make3DArrow(THREE, C, BR, 0x60a5fa, 0.038, 0.24, 0.1, 0.72));
      [TL, TR, BL, BR].forEach((pt) => root.add(make3DSphere(THREE, pt, 0.1, 0x60a5fa)));
      labels.push({ pos: TL, text: `TL (${f1(-hw)},+${f1(hh)},${f1(near)})`, cls: "is-accent", ox: -22, oy: -14 });
      labels.push({ pos: TR, text: `TR (+${f1(hw)},+${f1(hh)},${f1(near)})`, cls: "is-accent", ox: 22, oy: -14 });
      labels.push({ pos: BL, text: `BL (${f1(-hw)},${f1(-hh)},${f1(near)})`, cls: "is-accent", ox: -22, oy: 14 });
      labels.push({ pos: BR, text: `BR (+${f1(hw)},${f1(-hh)},${f1(near)})`, cls: "is-accent", ox: 22, oy: 14 });
    }

    if (step === "s8") {
      // Diagonal right-triangle C-M-TL and C-M1-TL1
      root.add(make3DTriMesh(THREE, C, M, TL, 0x60a5fa, 0.16));
      root.add(make3DTriMesh(THREE, C, M1, TL1, 0xf59e0b, 0.28));
      root.add(make3DLine(THREE, [C, M, TL, C], 0x93c5fd, false, 0.95));
      root.add(make3DArrow(THREE, C, TL1, 0xf59e0b, 0.055, 0.28, 0.12));
      root.add(make3DLine(THREE, [M1, TL1], 0xf59e0b, false, 1));
      root.add(make3DSphere(THREE, M1, 0.08, 0xf59e0b));
      root.add(make3DSphere(THREE, TL1, 0.09, 0xf59e0b));
      root.add(make3DSphere(THREE, TL, 0.09, 0x93c5fd));
      labels.push({ pos: M1, text: "M₁ (z=1)", cls: "is-amber", oy: 18 });
      labels.push({ pos: TL1, text: `P₁ (scale=${f3(scale)})`, cls: "is-amber", ox: -24, oy: -14 });
      labels.push({ pos: TL, text: `TL (|TL|=${f3(p.cLen)})`, cls: "is-accent", ox: -20, oy: -14 });
    }

    if (step === "s9" || step === "all") {
      if (mode === "normal") {
        // 4 calibrated corner rays to z=1
        [TL1, TR1, BL1, BR1].forEach((pt, idx) => {
          root.add(make3DArrow(THREE, C, pt, 0xf59e0b, idx === 0 && step === "s9" ? 0.06 : 0.042, 0.25, 0.11));
          root.add(make3DSphere(THREE, pt, 0.085, 0xf59e0b));
        });
        if (step === "s9") {
          // Overlay cyan unit vector on topLeft
          const tlUnit = to3D(-hw / p.cLen, camY + hh / p.cLen, near / p.cLen);
          root.add(make3DArrow(THREE, C, tlUnit, 0x38bdf8, 0.065, 0.22, 0.1));
          labels.push({ pos: tlUnit, text: "Normalize() 长=1.000", cls: "is-cyan", ox: -24, oy: 18 });
          labels.push({ pos: TL1, text: `*=scale 落 z=1 (${f1(-tanV * aspect)},+${f1(tanV)},1)`, cls: "is-amber", ox: -16, oy: -18 });
        }
        // Highlight live interpolatedRay for user-chosen screen pixel P(u, v) on z=1 plane!
        const ir = p.interpRay;
        const P1 = to3D(ir[0], camY + ir[1], 1.0);
        root.add(make3DArrow(THREE, C, P1, 0x34d399, 0.055, 0.26, 0.115));
        root.add(make3DSphere(THREE, P1, 0.11, 0x34d399));
        // Subtle dashed helper lines from 4 corners on z=1 to P1
        [BL1, BR1, TR1, TL1].forEach((cPt) => root.add(make3DLine(THREE, [cPt, P1], 0x34d399, true, 0.35)));
        labels.push({
          pos: P1,
          text: `interpolatedRay (${f2(ir[0])},${f2(ir[1])},1.00)`,
          cls: "is-ok",
          ox: step === "all" ? -24 : 20,
          oy: step === "all" ? 26 : -14
        });
      } else if (mode === "noScaleAll") {
        // 4 corners shrunk uniformly onto flat z = 1/scale plane!
        const zFlat = 1 / scale;
        const hwFlat = tanV * aspect * zFlat;
        const hhFlat = tanV * zFlat;
        root.add(make3DRectPlane(THREE, zFlat, hwFlat, hhFlat, camY, 0xc084fc, 0.22, 1.0));
        [
          to3D(-hwFlat, camY + hhFlat, zFlat),
          to3D(hwFlat, camY + hhFlat, zFlat),
          to3D(-hwFlat, camY - hhFlat, zFlat),
          to3D(hwFlat, camY - hhFlat, zFlat)
        ].forEach((pt) => {
          root.add(make3DArrow(THREE, C, pt, 0xc084fc, 0.05, 0.22, 0.1));
          root.add(make3DSphere(THREE, pt, 0.08, 0xc084fc));
        });
        labels.push({ pos: to3D(-hwFlat, camY + hhFlat, zFlat), text: `反例 A：4 角共面 z=${f3(zFlat)}`, cls: "is-err", ox: -16, oy: -16 });
      } else if (mode === "unitPixel") {
        // Radius-1 unit sphere cap centered at C + sample unit vectors stopping on sphere!
        const sphGeo = new THREE.SphereGeometry(1.0, 20, 14, 0, Math.PI * 2, 0, Math.PI);
        const sphMat = new THREE.MeshBasicMaterial({ color: 0xf87171, wireframe: true, transparent: true, opacity: 0.28 });
        const sph = new THREE.Mesh(sphGeo, sphMat);
        sph.position.copy(C);
        root.add(sph);
        const samples = [
          [-tanV * aspect, tanV, 1], [0, tanV, 1], [tanV * aspect, tanV, 1],
          [-tanV * aspect, 0, 1], [0, 0, 1], [tanV * aspect, 0, 1],
          [-tanV * aspect, -tanV, 1], [0, -tanV, 1], [tanV * aspect, -tanV, 1]
        ];
        samples.forEach(([sx, sy, sz]) => {
          const l = Math.hypot(sx, sy, sz);
          const tip = to3D(sx / l, camY + sy / l, sz / l);
          root.add(make3DArrow(THREE, C, tip, 0xf87171, 0.032, 0.16, 0.075, 0.88));
          root.add(make3DSphere(THREE, tip, 0.06, 0xf87171));
        });
        labels.push({ pos: to3D(0, camY + 1.0, 0.5), text: "反例 B：半径 1 m 单位球面（边缘缩水更狠）", cls: "is-err", oy: -16 });
      }
    }

    if (step === "s10" || step === "all") {
      // Show reference geometry for counter-examples in s10 too
      if (step === "s10" && mode === "noScaleAll") {
        const zFlat = 1 / scale;
        root.add(make3DRectPlane(THREE, zFlat, tanV * aspect * zFlat, tanV * zFlat, camY, 0xc084fc, 0.2, 0.95));
      } else if (step === "s10" && mode === "unitPixel") {
        const sph = new THREE.Mesh(
          new THREE.SphereGeometry(1.0, 18, 12),
          new THREE.MeshBasicMaterial({ color: 0xf87171, wireframe: true, transparent: true, opacity: 0.24 })
        );
        sph.position.copy(C);
        root.add(sph);
      }
      // Stepping arrows along bottomLeft
      const useRay = mode === "normal" ? blRay : blUnit;
      const stepCol = mode === "normal" ? 0xf59e0b : 0xf87171;
      const whole = Math.floor(linD);
      const frac = linD - whole;
      for (let k = 0; k < whole; k++) {
        const p0 = to3D(k * useRay[0], camY + k * useRay[1], k * useRay[2]);
        const p1 = to3D((k + 1) * useRay[0], camY + (k + 1) * useRay[1], (k + 1) * useRay[2]);
        root.add(make3DArrow(THREE, p0, p1, stepCol, 0.055, 0.28, 0.125));
      }
      if (frac > 0.02) {
        const p0 = to3D(whole * useRay[0], camY + whole * useRay[1], whole * useRay[2]);
        const p1 = to3D(linD * useRay[0], camY + linD * useRay[1], linD * useRay[2]);
        root.add(make3DArrow(THREE, p0, p1, stepCol, 0.055, 0.24, 0.11));
      }
      const W3 = to3D(wPos[0], wPos[1], wPos[2]);
      root.add(make3DSphere(THREE, W3, 0.17, 0x34d399));
      if (mode === "normal") {
        labels.push({ pos: W3, text: `W (${f3(wPos[0])}, ${f3(wPos[1])}, ${f3(wPos[2])})`, cls: "is-ok", ox: 18, oy: 24 });
      } else {
        const Wb3 = to3D(wBad[0], wBad[1], wBad[2]);
        root.add(make3DSphere(THREE, Wb3, 0.15, 0xf87171));
        root.add(make3DLine(THREE, [Wb3, W3], 0x34d399, true, 0.75));
        labels.push({ pos: Wb3, text: `W_bad (y=${f3(wBad[1])}, z=${f3(wBad[2])})`, cls: "is-err", ox: -14, oy: -22 });
        labels.push({ pos: W3, text: `真实 W (y=${f3(wPos[1])}, z=${f3(wPos[2])})`, cls: "is-ok", ox: 18, oy: 24 });
      }
    }

    l4Three.labels = labels;
    renderer.render(scene, camera);
    projectLab4Labels();
  }

  function setLab4Step(stepKey, scrollToStage = false) {
    L4_STATE.step = stepKey;
    document.querySelectorAll("#l4_stepBtns button").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.l4step === stepKey);
    });
    document.querySelectorAll("#lab4 .deriv-item").forEach((el) => {
      el.classList.toggle("is-focused", el.id === "card_" + stepKey);
    });
    // Pick clearest 3D viewpoint for each step automatically
    const preferredView = { all: "iso", s6: "side", s7a: "iso", s7b: "iso", s8: "iso", s9: "iso", s10: "iso" }[stepKey] || "iso";
    if (l4Three) setLab4CameraView(preferredView);
    renderLab4();
    if (scrollToStage) {
      const el = $("lab4");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function setLab4Mode(modeKey) {
    L4_STATE.mode = modeKey;
    document.querySelectorAll("#l4_modeBtns button").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.l4mode === modeKey);
    });
    document.querySelectorAll("[data-l4mode-mirror]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.l4modeMirror === modeKey);
    });
    renderLab4();
  }

  function renderLab4() {
    const near = clamp(Number($("in_near").value) || 2, 0.3, 3.5);
    const fov = clamp(Number($("in_fov").value) || 90, 30, 120);
    const linD = clamp(Number($("l4_d").value) || 3, 0.5, 4.0);
    const mode = L4_STATE.mode;
    const step = L4_STATE.step;
    const aspect = 1.5;
    const camY = 5.0;

    $("pb_near").textContent = f3(near);
    $("pb_fov").textContent = Math.round(fov);
    $("pb_d").textContent = f3(linD);
    $("l4_dOut").textContent = f3(linD) + " m";

    const halfFov = fov * 0.5;
    const halfRad = halfFov * Math.PI / 180;
    const tanV = Math.tan(halfRad);
    const hh = near * tanV;
    const hw = hh * aspect;

    // 3D topLeft & bottomLeft exact values (matches FogWithDepthTexture.cs L69-L85!)
    const cLen = Math.hypot(hw, hh, near);
    const scale = cLen / near;
    const tlUnit = [-hw / cLen, hh / cLen, near / cLen];
    const tlRay = [-hw / near, hh / near, 1.0];
    const blUnit = [-hw / cLen, -hh / cLen, near / cLen];
    const blRay = [-hw / near, -hh / near, 1.0];

    const wPos = [linD * blRay[0], camY + linD * blRay[1], linD * blRay[2]];
    const wBad = [linD * blUnit[0], camY + linD * blUnit[1], linD * blUnit[2]];
    const activeW = mode === "normal" ? wPos : wBad;

    // Interpolated ray for interactive pixel P(u, v) on z=1 plane
    const u = L4_STATE.u, v = L4_STATE.v;
    const a0 = (1 - u) * (1 - v); // BL
    const a1 = u * (1 - v);       // BR
    const a2 = u * v;             // TR
    const a3 = (1 - u) * v;       // TL
    const rx = (2 * u - 1) * tanV * aspect;
    const ry = (2 * v - 1) * tanV;
    const interpRay = [rx, ry, 1.0];

    // Ribbon & HUD
    const ribbons = {
      all: `总览（3D 右斜前视角）：3 张竖直平面错开（z=1.000 琥珀基准面 · z=${f3(near)} 近平面 · z=${f3(linD)} 目标墙），左下角射线连走 ${f3(linD)} 步直戳 W。`,
      s6: `聚焦第 6 步（右侧剖面）：绿色直角三角形 C-M-T 中，邻边 near=${f3(near)}、对边 halfHeight=${f3(hh)} m。`,
      s7a: `聚焦第 7a 步（3D 右斜前视角，可点「从相机后看」对照下方斜后方图）：青色 forward×near、绿色 toTop、琥珀色 toRight 三根垂直位移箭头。`,
      s7b: `聚焦第 7b 步（3D 右斜前视角，可点「从相机后看」对照左右方位）：按 C→M→T→TL 折线拼出 topLeft，并对称展开全部 4 条近平面角向量。`,
      s8: `聚焦第 8 步（斜切直角三角形）：C-M₁-P₁（底=1.000, 斜边=scale=${f3(scale)}）与 C-M-TL（底=${f3(near)}, 斜边=${f3(cLen)}）相似。`,
      s9: mode === "normal"
        ? `聚焦第 9 步：先 Normalize() 剪成青色 1 m 短箭，再 *= scale 拉长到琥珀色 z=1 基准面！`
        : (mode === "noScaleAll"
          ? `聚焦第 9 步（反例 A）：4 角全删 *= scale，4 个角整齐退回紫色平面 z=${f3(1 / scale)}！`
          : `聚焦第 9 步（反例 B）：逐像素 normalize 把每条射线压在半径 1 m 红色单位球面上！`),
      s10: mode === "normal"
        ? `聚焦第 10 步：沿左下角校准射线首尾相接走 ${f1(linD)} 步，精准命中目标墙绿点 W (${f3(wPos[0])}, ${f3(wPos[1])}, ${f3(wPos[2])})。`
        : `聚焦第 10 步（${mode === "noScaleAll" ? "反例 A" : "反例 B"}）：步进箭头变红缩水，悬空停在 z=${f3(wBad[2])}（差 ${f3(linD - wBad[2])} m），海拔虚高为 ${f3(wBad[1])} m！`
    };
    $("l4_ribbonTxt").textContent = ribbons[step] || ribbons.all;
    $("l4_hudVals").textContent = `near=${f3(near)} · fov=${Math.round(fov)}° · scale=${f3(scale)} · W.y=${f3(activeW[1])} m`;

    // ---------- STEP 6 SVG & READOUT ----------
    $("out_s6").textContent = `fov/2 = ${f1(halfFov)}° (${f3(halfRad)} 弧度) → tan = ${f3(tanV)} → halfHeight = ${f3(near)} × ${f3(tanV)} = ${f3(hh)} m`;
    const s6W = clamp(near * 135, 95, 360);
    const s6H = clamp(hh * 26, 24, 58);
    $("svg_s6").innerHTML = `
      <rect x="12" y="10" width="248" height="22" rx="4" fill="var(--canvas)" stroke="var(--line-strong)"/>
      <text x="20" y="25" fill="var(--cyan)" font-size="11" font-family="var(--mono)" font-weight="600">视角：右侧剖面 · → +Z 前 · ↑ +Y 上</text>
      <polygon points="86,104 ${86 + s6W},104 ${86 + s6W},${104 - s6H}" fill="var(--ok-soft)" stroke="var(--ok)" stroke-width="2"/>
      <polygon points="86,104 ${86 + s6W},104 ${86 + s6W},${104 + s6H}" fill="none" stroke="var(--muted)" stroke-dasharray="4 3"/>
      <rect x="${86 + s6W - 11}" y="${104 - 11}" width="11" height="11" fill="none" stroke="var(--ink)"/>
      <circle cx="86" cy="104" r="4.5" fill="var(--ink)"/>
      <text x="76" y="108" text-anchor="end" fill="var(--ink)" font-size="12" font-weight="700">C (相机)</text>
      <circle cx="${86 + s6W}" cy="104" r="4" fill="var(--cyan)"/>
      <text x="${86 + s6W + 10}" y="108" fill="var(--cyan)" font-size="12" font-weight="700">M 近平面中心 (90°)</text>
      <circle cx="${86 + s6W}" cy="${104 - s6H}" r="4" fill="var(--ok)"/>
      <text x="${86 + s6W + 10}" y="${104 - s6H + 4}" fill="var(--ok)" font-size="12" font-weight="700">T 顶边正中点</text>
      <text x="150" y="${104 - Math.min(s6H * 0.22, 11)}" fill="var(--amber)" font-size="11.5" font-weight="700">fov/2 = ${f1(halfFov)}°</text>
      <text x="${86 + s6W / 2}" y="122" text-anchor="middle" fill="var(--cyan)" font-size="12" font-family="var(--mono)">邻边 near = ${f3(near)} m</text>
      <text x="${86 + s6W + 10}" y="${104 - s6H / 2 + 4}" fill="var(--ok)" font-size="12" font-family="var(--mono)">对边 halfHeight = ${f3(hh)} m</text>
      <text x="86" y="172" fill="var(--muted)" font-size="11">下方虚线为对称下半视野（上下总张角 fov = ${Math.round(fov)}°；沿 forward 中轴劈成两半才出现直角 M）</text>
    `;

    // ---------- STEP 7a SVG & READOUT ----------
    $("out_s7a").innerHTML =
      `forward×near = (0, 0, ${f3(near)})（M 世界坐标 = (0, 5.000, ${f3(near)})）<br/>` +
      `toTop = up × ${f3(hh)} = (0, ${f3(hh)}, 0) · 半宽 = ${f3(hh)} × 1.5 = ${f3(hw)} m → <strong>toRight = (${f3(hw)}, 0, 0)</strong>`;
    // Clean 3D oblique projection for Step 7a
    const p7a = (ux, uy, uz) => [170 + uz * 92 + ux * 28, 138 - uy * 26 + ux * 13 - uz * 10];
    const c7 = p7a(0, 0, 0), m7 = p7a(0, 0, near), t7 = p7a(0, hh, near), r7 = p7a(hw, 0, near);
    const tl7 = p7a(-hw, hh, near), tr7 = p7a(hw, hh, near), br7 = p7a(hw, -hh, near), bl7 = p7a(-hw, -hh, near);
    const clamp7 = (pt) => [clamp(pt[0], 70, 650), clamp(pt[1], 36, 204)];
    const [c7x, c7y] = clamp7(c7), [m7x, m7y] = clamp7(m7), [t7x, t7y] = clamp7(t7), [r7x, r7y] = clamp7(r7);
    const rectPts = [tl7, tr7, br7, bl7].map(clamp7).map((q) => q.join(",")).join(" ");
    $("svg_s7a").innerHTML = `
      <defs>
        <marker id="mC7" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--cyan)"/></marker>
        <marker id="mG7" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--ok)"/></marker>
        <marker id="mA7" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--amber)"/></marker>
      </defs>
      <rect x="12" y="10" width="286" height="22" rx="4" fill="var(--canvas)" stroke="var(--line-strong)"/>
      <text x="20" y="25" fill="var(--cyan)" font-size="11" font-family="var(--mono)" font-weight="600">视角：3D 斜后方 · +X 右 / +Y 上 / +Z 前</text>
      <!-- Mini 3D compass bottom-left -->
      <line x1="48" y1="184" x2="86" y2="178" stroke="var(--cyan)" stroke-width="2" marker-end="url(#mC7)"/><text x="89" y="182" fill="var(--cyan)" font-size="10">+Z 前</text>
      <line x1="48" y1="184" x2="48" y2="148" stroke="var(--ok)" stroke-width="2" marker-end="url(#mG7)"/><text x="36" y="143" fill="var(--ok)" font-size="10">+Y 上</text>
      <line x1="48" y1="184" x2="72" y2="198" stroke="var(--amber)" stroke-width="2" marker-end="url(#mA7)"/><text x="76" y="204" fill="var(--amber)" font-size="10">+X 右</text>
      <!-- Near plane -->
      <polygon points="${rectPts}" fill="var(--accent-soft)" stroke="var(--accent-hi)" stroke-width="1.6"/>
      <!-- 3 orthogonal vectors -->
      <line x1="${c7x}" y1="${c7y}" x2="${m7x}" y2="${m7y}" stroke="var(--cyan)" stroke-width="2.6" marker-end="url(#mC7)"/>
      <line x1="${m7x}" y1="${m7y}" x2="${t7x}" y2="${t7y}" stroke="var(--ok)" stroke-width="2.6" marker-end="url(#mG7)"/>
      <line x1="${m7x}" y1="${m7y}" x2="${r7x}" y2="${r7y}" stroke="var(--amber)" stroke-width="2.6" marker-end="url(#mA7)"/>
      <circle cx="${c7x}" cy="${c7y}" r="4.5" fill="var(--ink)"/><text x="${c7x - 36}" y="${c7y + 4}" fill="var(--ink)" font-size="12" font-weight="700">C</text>
      <circle cx="${m7x}" cy="${m7y}" r="4" fill="var(--cyan)"/><text x="${m7x - 16}" y="${m7y + 18}" fill="var(--cyan)" font-size="11.5" font-weight="700">M</text>
      <text x="${(c7x + m7x) / 2}" y="${(c7y + m7y) / 2 + 18}" text-anchor="middle" fill="var(--cyan)" font-size="11.5" font-family="var(--mono)">forward×near = (0,0,${f3(near)})</text>
      <text x="${t7x + 10}" y="${t7y + 4}" fill="var(--ok)" font-size="11.5" font-family="var(--mono)" font-weight="700">T · toTop = (0,${f3(hh)},0)</text>
      <text x="${Math.min(r7x + 10, 505)}" y="${r7y + 6}" fill="var(--amber)" font-size="11.5" font-family="var(--mono)" font-weight="700">toRight = (${f3(hw)},0,0)</text>
    `;

    // ---------- STEP 7b DUAL-VIEW SVG & READOUT ----------
    $("out_s7b").innerHTML =
      `topLeft (TL) = (0,0,${f3(near)}) + (0,${f3(hh)},0) − (${f3(hw)},0,0) = <strong>(${f3(-hw)}, +${f3(hh)}, ${f3(near)})</strong><br/>` +
      `<span style="white-space:nowrap">topRight (TR) = (+${f3(hw)}, +${f3(hh)}, ${f3(near)})</span> · ` +
      `<span style="white-space:nowrap">bottomLeft (BL) = (${f3(-hw)}, ${f3(-hh)}, ${f3(near)})</span> · ` +
      `<span style="white-space:nowrap">bottomRight (BR) = (+${f3(hw)}, ${f3(-hh)}, ${f3(near)})</span>`;
    $("svg_s7b").innerHTML = `
      <defs>
        <marker id="mB7b" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--accent-hi)"/></marker>
        <marker id="mA7b" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--amber)"/></marker>
      </defs>
      <!-- Left half: 3D oblique walk C -> M -> T -> TL -->
      <rect x="10" y="10" width="234" height="22" rx="4" fill="var(--canvas)" stroke="var(--line-strong)"/>
      <text x="18" y="25" fill="var(--cyan)" font-size="10.5" font-family="var(--mono)" font-weight="600">左：3D 斜后方 · 折线拼出 topLeft</text>
      <polygon points="212,56 350,86 350,192 212,162" fill="var(--accent-soft)" stroke="var(--accent-hi)" stroke-width="1.6"/>
      <!-- 4 corner rays from C(56, 134) -->
      <line x1="56" y1="134" x2="350" y2="86" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="3 3"/>
      <line x1="56" y1="134" x2="212" y2="162" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="3 3"/>
      <line x1="56" y1="134" x2="350" y2="192" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="3 3"/>
      <!-- 3-step treasure walk: C -> M(281,124) -> T(281,71) -> TL(212,56) -->
      <line x1="56" y1="134" x2="281" y2="124" stroke="var(--cyan)" stroke-width="2" stroke-dasharray="5 3"/>
      <line x1="281" y1="124" x2="281" y2="71" stroke="var(--ok)" stroke-width="2" stroke-dasharray="5 3"/>
      <line x1="281" y1="71" x2="215" y2="57" stroke="var(--amber)" stroke-width="2" stroke-dasharray="5 3" marker-end="url(#mA7b)"/>
      <!-- Resultant topLeft arrow -->
      <line x1="56" y1="134" x2="209" y2="58" stroke="var(--accent-hi)" stroke-width="2.8" marker-end="url(#mB7b)"/>
      <circle cx="56" cy="134" r="4.5" fill="var(--ink)"/><text x="38" y="138" fill="var(--ink)" font-size="11.5" font-weight="700">C</text>
      <circle cx="281" cy="124" r="3.5" fill="var(--cyan)"/><text x="288" y="128" fill="var(--cyan)" font-size="10.5" font-weight="700">M</text>
      <circle cx="281" cy="71" r="4" fill="var(--ok)"/><text x="288" y="67" fill="var(--ok)" font-size="10.5" font-weight="700">T (顶中)</text>
      <circle cx="212" cy="56" r="4.5" fill="var(--accent-hi)"/><text x="130" y="50" fill="var(--accent-hi)" font-size="11" font-weight="700">TL (topLeft)</text>
      <text x="72" y="82" fill="var(--accent-hi)" font-size="10.5" font-family="var(--mono)" font-weight="700">topLeft</text>
      <text x="228" y="48" fill="var(--amber)" font-size="10">-toRight</text>
      <text x="287" y="102" fill="var(--ok)" font-size="10">+toTop</text>
      <text x="92" y="123" fill="var(--cyan)" font-size="10">+forward×near</text>
      <text x="354" y="90" fill="var(--muted)" font-size="10">TR</text>
      <text x="192" y="176" fill="var(--muted)" font-size="10">BL</text>
      <text x="354" y="198" fill="var(--muted)" font-size="10">BR</text>

      <!-- Divider -->
      <line x1="382" y1="12" x2="382" y2="224" stroke="var(--line)" stroke-dasharray="4 4"/>

      <!-- Right half: Camera-back orthographic screen view (generous vertical padding above/below rectangle) -->
      <rect x="396" y="10" width="328" height="22" rx="4" fill="var(--canvas)" stroke="var(--line-strong)"/>
      <text x="404" y="25" fill="var(--ok)" font-size="10.5" font-family="var(--mono)" font-weight="600">右：从相机正后方看屏幕 · →+X ↑+Y ⊗+Z朝里</text>
      <rect x="466" y="84" width="208" height="94" fill="var(--accent-soft)" stroke="var(--accent-hi)" stroke-width="1.8"/>
      <circle cx="570" cy="131" r="4" fill="var(--cyan)"/><text x="578" y="135" fill="var(--cyan)" font-size="10" font-family="var(--mono)">M (0,0,${f3(near)})</text>
      <circle cx="466" cy="84" r="4.5" fill="var(--accent-hi)"/>
      <text x="396" y="51" fill="var(--accent-hi)" font-size="10.2" font-family="var(--mono)" font-weight="700">TL (+toTop −toRight)</text>
      <text x="396" y="65" fill="var(--ink)" font-size="9.6" font-family="var(--mono)">(${f3(-hw)},+${f3(hh)},${f3(near)})</text>
      <circle cx="674" cy="84" r="4.5" fill="var(--amber)"/>
      <text x="600" y="51" fill="var(--amber)" font-size="10.2" font-family="var(--mono)" font-weight="700">TR (+toTop +toRight)</text>
      <text x="600" y="65" fill="var(--ink)" font-size="9.6" font-family="var(--mono)">(+${f3(hw)},+${f3(hh)},${f3(near)})</text>
      <circle cx="466" cy="178" r="4.5" fill="var(--ok)"/>
      <text x="396" y="200" fill="var(--ok)" font-size="10.2" font-family="var(--mono)" font-weight="700">BL (−toTop −toRight)</text>
      <text x="396" y="214" fill="var(--ink)" font-size="9.6" font-family="var(--mono)">(${f3(-hw)},${f3(-hh)},${f3(near)})</text>
      <circle cx="674" cy="178" r="4.5" fill="var(--ink)"/>
      <text x="600" y="200" fill="var(--ink)" font-size="10.2" font-family="var(--mono)" font-weight="700">BR (−toTop +toRight)</text>
      <text x="600" y="214" fill="var(--ink)" font-size="9.6" font-family="var(--mono)">(+${f3(hw)},${f3(-hh)},${f3(near)})</text>
    `;

    // ---------- STEP 8 SVG & READOUT (handles both near >= 1 and near < 1!) ----------
    const exactSq = (Math.abs(near - 2) < 0.01 && Math.abs(fov - 90) < 0.1) ? "（精确值 √17 ≈ 4.123 → scale = √17 ÷ 2 ≈ 2.062）" : "";
    $("out_s8").textContent = `|topLeft| = √((${f3(-hw)})² + ${f3(hh)}² + ${f3(near)}²) = ${f3(cLen)} m → scale = ${f3(cLen)} ÷ ${f3(near)} = ${f3(scale)} ${exactSq}`;
    const maxZ8 = Math.max(near, 1.0) * 1.15;
    const xOfZ8 = (z) => 78 + (z / maxZ8) * 430;
    const diagUnit = Math.hypot(tanV * aspect, tanV);
    const yScale8 = 112 / Math.max(diagUnit * maxZ8, 1.2);
    const x1_8 = xOfZ8(1.0), y1_8 = 154 - diagUnit * 1.0 * yScale8;
    const xN_8 = xOfZ8(near), yN_8 = 154 - diagUnit * near * yScale8;
    const nearSmaller = near < 0.99;
    $("svg_s8").innerHTML = `
      <rect x="12" y="10" width="388" height="22" rx="4" fill="var(--canvas)" stroke="var(--line-strong)"/>
      <text x="20" y="25" fill="var(--cyan)" font-size="11" font-family="var(--mono)" font-weight="600">视角：从 3D 视锥抽出的斜切平面 C-M-TL（${nearSmaller ? "near < 1，两三角形互换大小" : "相似直角三角形"}）</text>
      <!-- Outer & inner triangles -->
      <polygon points="78,154 ${xN_8},154 ${xN_8},${yN_8}" fill="var(--accent-soft)" stroke="var(--accent-hi)" stroke-width="1.8" stroke-dasharray="5 3"/>
      <polygon points="78,154 ${x1_8},154 ${x1_8},${y1_8}" fill="var(--warn-soft)" stroke="var(--amber)" stroke-width="2.2"/>
      <!-- Right angle squares at M1 and M -->
      <rect x="${x1_8 - 9}" y="145" width="9" height="9" fill="none" stroke="var(--amber)"/>
      <rect x="${xN_8 - 9}" y="145" width="9" height="9" fill="none" stroke="var(--accent-hi)"/>
      <circle cx="78" cy="154" r="4.5" fill="var(--ink)"/><text x="56" y="158" fill="var(--ink)" font-size="12" font-weight="700">C</text>
      <circle cx="${x1_8}" cy="154" r="3.5" fill="var(--amber)"/><text x="${x1_8 - 16}" y="172" fill="var(--amber)" font-size="11" font-family="var(--mono)">M₁ (z=1.000)</text>
      <circle cx="${xN_8}" cy="154" r="3.5" fill="var(--accent-hi)"/><text x="${xN_8 - 22}" y="187" fill="var(--accent-hi)" font-size="11" font-family="var(--mono)">M (near=${f3(near)})</text>
      <circle cx="${x1_8}" cy="${y1_8}" r="4.5" fill="var(--amber)"/><text x="${x1_8 + 8}" y="${y1_8 + 4}" fill="var(--amber)" font-size="11.5" font-family="var(--mono)" font-weight="700">P₁ · 斜边 scale = ${f3(scale)}</text>
      <circle cx="${xN_8}" cy="${yN_8}" r="4.5" fill="var(--accent-hi)"/><text x="${Math.min(xN_8 + 8, 530)}" y="${Math.max(yN_8 + 4, 46)}" fill="var(--accent-hi)" font-size="11.5" font-family="var(--mono)" font-weight="700">TL · |topLeft| = ${f3(cLen)}</text>
    `;

    // ---------- STEP 9 SVG & READOUT ----------
    const o9 = $("out_s9");
    if (mode === "normal") {
      o9.className = "live-readout";
      const roundProd = f3(Number(f3(tlUnit[0])) * Number(f3(scale)));
      const tailNote = roundProd !== f3(tlRay[0]) ? `（三位舍入数 ${f3(tlUnit[0])}×${f3(scale)} = ${roundProd}，仅差 0.001 尾差）` : "";
      o9.innerHTML =
        `第 1 刀 topLeft.Normalize() = (${f3(tlUnit[0])}, +${f3(tlUnit[1])}, ${f3(tlUnit[2])})（长度 1.000 m，前向 z = ${f3(tlUnit[2])} &lt; 1）<br/>` +
        `第 2 刀 *= scale (${f3(scale)}) → 精确值 <strong>(${f3(tlRay[0])}, +${f3(tlRay[1])}, 1.000)</strong>${tailNote}<br/>` +
        `4 角汇总：TL (${f3(tlRay[0])},+${f3(tlRay[1])},1) · TR (+${f3(-tlRay[0])},+${f3(tlRay[1])},1) · BL (${f3(blRay[0])},${f3(blRay[1])},1) · BR (+${f3(-blRay[0])},${f3(blRay[1])},1)`;
    } else if (mode === "noScaleAll") {
      o9.className = "live-readout is-warn";
      o9.innerHTML =
        `反例 A（C# 4 角全删 *= scale）：4 条角射线全部停在 Normalize() 长度 1.000 m，例如 TL = (${f3(tlUnit[0])}, +${f3(tlUnit[1])}, ${f3(tlUnit[2])})！<br/>` +
        `4 个角的前向 z 全等于 ${f3(tlUnit[2])}（共面于平面 z = ${f3(tlUnit[2])}），经光栅化插值后全屏每个像素都统一缩水 ${f3(scale)} 倍！`;
    } else {
      o9.className = "live-readout is-warn";
      o9.innerHTML =
        `反例 B（每像素各自用 normalize(ray)）：所有像素射线各自停在半径 1.000 m 单位球面上！<br/>` +
        `正中像素 z = 1.000（无误差）、底边正中 z = ${f3(1 / Math.hypot(tanV, 1))}、四角 z = ${f3(tlUnit[2])}——越靠边缘缩水越严重！`;
    }
    const maxZ9 = Math.max(near, 1.05) * 1.18;
    const x9 = (z) => 84 + (z / maxZ9) * 520;
    const zUnit9 = tlUnit[2];
    const xU9 = x9(zUnit9), x1_9 = x9(1.0), xN_9 = x9(near);
    const arcR9 = x9(1.0) - 84;
    $("svg_s9").innerHTML = `
      <defs>
        <marker id="mC9" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--cyan)"/></marker>
        <marker id="mA9" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--amber)"/></marker>
        <marker id="mR9" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--danger-hi)"/></marker>
      </defs>
      <rect x="12" y="10" width="380" height="22" rx="4" fill="var(--canvas)" stroke="var(--line-strong)"/>
      <text x="20" y="25" fill="var(--cyan)" font-size="11" font-family="var(--mono)" font-weight="600">视角：沿 topLeft 同一条射线看 3 阶段变化（横轴为前向 z）</text>
      <!-- Vertical reference lines z=0, z=1, z=near -->
      <line x1="84" y1="44" x2="84" y2="196" stroke="var(--line-strong)"/>
      <text x="72" y="208" fill="var(--muted)" font-size="10.5" font-family="var(--mono)">z=0 (C)</text>
      <line x1="${x1_9}" y1="44" x2="${x1_9}" y2="196" stroke="var(--amber)" stroke-width="1.6" stroke-dasharray="4 3"/>
      <text x="${x1_9 - 26}" y="208" fill="var(--amber)" font-size="10.5" font-family="var(--mono)" font-weight="700">z=1 基准面</text>
      <line x1="${xN_9}" y1="44" x2="${xN_9}" y2="196" stroke="var(--accent-hi)" stroke-width="1.4" stroke-dasharray="3 3"/>
      <text x="${xN_9 - 28}" y="54" fill="var(--accent-hi)" font-size="10.5" font-family="var(--mono)">z=${f1(near)} 近平面</text>
      ${mode === "unitPixel" ? `<path d="M ${84 + Math.min(arcR9, 260)},176 A ${Math.min(arcR9, 260)},${Math.min(arcR9, 260)} 0 0,0 ${xU9},68" fill="none" stroke="var(--danger-hi)" stroke-width="1.4" stroke-dasharray="4 3"/>` : ""}

      <!-- Track 1: Original topLeft -->
      <line x1="84" y1="74" x2="${xN_9}" y2="74" stroke="var(--muted)" stroke-width="2.4" stroke-dasharray="6 4"/>
      <circle cx="${xN_9}" cy="74" r="4" fill="var(--muted)"/>
      <text x="92" y="67" fill="var(--muted)" font-size="11" font-family="var(--mono)">① 原 topLeft：长 ${f3(cLen)} m（到 z=${f1(near)}）</text>

      <!-- Track 2: After Normalize() -->
      <line x1="84" y1="118" x2="${xU9}" y2="118" stroke="var(--cyan)" stroke-width="3" marker-end="url(#mC9)"/>
      <circle cx="${xU9}" cy="118" r="4" fill="var(--cyan)"/>
      <text x="${xU9 + 10}" y="122" fill="var(--cyan)" font-size="11" font-family="var(--mono)">② Normalize()：剪成 1.000 m（仅到 z=${f3(zUnit9)}）</text>

      <!-- Track 3: After *= scale (or counter-example) -->
      ${mode === "normal"
        ? `<line x1="84" y1="164" x2="${x1_9 - 4}" y2="164" stroke="var(--amber)" stroke-width="3.4" marker-end="url(#mA9)"/>
           <circle cx="${x1_9}" cy="164" r="4.5" fill="var(--amber)"/>
           <text x="${x1_9 + 10}" y="168" fill="var(--amber)" font-size="11.5" font-family="var(--mono)" font-weight="700">③ *= scale (${f3(scale)})：精准顶在 z=1.000！</text>`
        : `<line x1="84" y1="164" x2="${xU9 - 4}" y2="164" stroke="var(--danger-hi)" stroke-width="3.2" stroke-dasharray="5 3" marker-end="url(#mR9)"/>
           <circle cx="${xU9}" cy="164" r="4.5" fill="var(--danger-hi)"/>
           <text x="${xU9 + 10}" y="168" fill="var(--danger-hi)" font-size="11.5" font-family="var(--mono)" font-weight="700">${mode === "noScaleAll" ? `反例 A：未拉伸！4 角齐停在平面 z=${f3(zUnit9)}` : `反例 B：各像素停在半径 1 m 单位球面！`}</text>`}
    `;

    // ---------- STEP 10 SVGs (svg_s10a & svg_s10b) & READOUT ----------
    const fogPct = (yVal) => Math.round(clamp01((5 - yVal) / 4) * 100);
    const o10 = $("out_s10");
    if (mode === "normal") {
      o10.className = "live-readout";
      const s1 = [blRay[0], camY + blRay[1], 1.0];
      const s2 = [2 * blRay[0], camY + 2 * blRay[1], 2.0];
      const midSteps = linD >= 2.95
        ? `第 1 步 (z=1) → (${f3(s1[0])}, ${f3(s1[1])}, 1.000) · 第 2 步 (z=2) → (${f3(s2[0])}, ${f3(s2[1])}, 2.000)<br/>`
        : "";
      o10.innerHTML =
        `${midSteps}终点验算（沿左下角 BL = (${f3(blRay[0])}, ${f3(blRay[1])}, 1.000)）：` +
        `W = (0, 5, 0) + ${f3(linD)} × (${f3(blRay[0])}, ${f3(blRay[1])}, 1.000) = <strong>(${f3(wPos[0])}, ${f3(wPos[1])}, ${f3(wPos[2])})</strong><br/>` +
        `精准命中 z = ${f3(linD)} m 墙，海拔 W.y = ${f3(wPos[1])} m（按雾底 1 m / 雾顶 5 m 约 ${fogPct(wPos[1])}% 雾浓）`;
    } else {
      o10.className = "live-readout is-warn";
      const rndX = Number(f3(linD * Number(f3(blUnit[0]))));
      const diffX = Math.abs(rndX - Number(f3(wBad[0])));
      const tailNote10 = diffX >= 0.0005 ? `（三位舍入乘积 ${f3(rndX)}，差 ${f3(diffX)} 尾差）` : "";
      o10.innerHTML =
        `${mode === "noScaleAll" ? "反例 A（4 角全删 *= scale）" : "反例 B（逐像素 normalize）"}：沿左下角走 ${f3(linD)} 步按精确值仅到达 <strong>W_bad = (${f3(wBad[0])}, ${f3(wBad[1])}, ${f3(wBad[2])})</strong>${tailNote10}<br/>` +
        `悬空在 z = ${f3(linD)} 墙前（差 ${f3(linD - wBad[2])} m），海拔从真实 ${f3(wPos[1])} m 虚高到 ${f3(wBad[1])} m（雾浓降为约 ${fogPct(wBad[1])}%）！`;
    }

    // svg_s10a: Head-to-tail stepping diagram along bottomLeft
    const maxZ10 = Math.max(4.2, linD + 0.5);
    const sx10 = (z) => 48 + (z / maxZ10) * 338;
    const sy10 = (y) => 48 + ((5.5 - y) / 6.2) * 154;
    let stepArrowsHtml = "";
    const whole10 = Math.floor(linD), frac10 = linD - whole10;
    for (let k = 0; k < whole10; k++) {
      const xA = sx10(k), yA = sy10(camY + k * blRay[1]);
      const xB = sx10(k + 1), yB = sy10(camY + (k + 1) * blRay[1]);
      stepArrowsHtml += `<line x1="${xA}" y1="${yA}" x2="${xB - 4}" y2="${yB - 1}" stroke="var(--amber)" stroke-width="2.6" marker-end="url(#mA10)"/>`;
      stepArrowsHtml += `<circle cx="${xB}" cy="${yB}" r="3" fill="var(--bg)" stroke="var(--amber)" stroke-width="1.8"/>`;
      stepArrowsHtml += `<text x="${(xA + xB) / 2 + 6}" y="${(yA + yB) / 2 - 7}" fill="var(--amber)" font-size="9.5" font-family="var(--mono)">第${k + 1}步</text>`;
    }
    if (frac10 > 0.02) {
      stepArrowsHtml += `<line x1="${sx10(whole10)}" y1="${sy10(camY + whole10 * blRay[1])}" x2="${sx10(linD) - 3}" y2="${sy10(wPos[1])}" stroke="var(--amber)" stroke-width="2.6" marker-end="url(#mA10)"/>`;
    }
    const badOverlay10 = mode !== "normal"
      ? `<line x1="${sx10(0)}" y1="${sy10(camY)}" x2="${sx10(wBad[2])}" y2="${sy10(wBad[1])}" stroke="var(--danger-hi)" stroke-width="2.8" stroke-dasharray="5 3" marker-end="url(#mR10)"/>
         <circle cx="${sx10(wBad[2])}" cy="${sy10(wBad[1])}" r="4.5" fill="var(--danger-hi)"/>
         <text x="${clamp(sx10(wBad[2]) + 8, 90, 265)}" y="${sy10(wBad[1]) - 8}" fill="var(--danger-hi)" font-size="10" font-family="var(--mono)" font-weight="700">W_bad(z=${f3(wBad[2])},y=${f3(wBad[1])})</text>`
      : "";
    $("svg_s10a").innerHTML = `
      <defs>
        <marker id="mA10" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--amber)"/></marker>
        <marker id="mR10" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="var(--danger-hi)"/></marker>
      </defs>
      <rect x="10" y="8" width="298" height="20" rx="4" fill="var(--canvas)" stroke="var(--line-strong)"/>
      <text x="16" y="22" fill="var(--cyan)" font-size="10" font-family="var(--mono)" font-weight="600">左图：沿 bottomLeft 连走 ${f3(linD)} 步（→+Z ↑+Y）</text>
      <!-- Fog band y=1..5 -->
      <rect x="48" y="${sy10(5)}" width="338" height="${sy10(1) - sy10(5)}" fill="rgba(59,130,246,0.09)"/>
      <text x="332" y="${sy10(1) - 5}" fill="var(--muted)" font-size="9.5">雾带 1~5m</text>
      <!-- Planes z=1, z=near, z=linD -->
      <line x1="${sx10(1)}" y1="38" x2="${sx10(1)}" y2="210" stroke="var(--amber)" stroke-dasharray="3 3"/>
      <text x="${sx10(1) - 10}" y="224" fill="var(--amber)" font-size="10" font-family="var(--mono)">z=1</text>
      <line x1="${sx10(near)}" y1="38" x2="${sx10(near)}" y2="210" stroke="var(--muted)" stroke-dasharray="2 3"/>
      <text x="${sx10(near) - 18}" y="224" fill="var(--muted)" font-size="10" font-family="var(--mono)">z=${f3(near)}</text>
      <line x1="${sx10(linD)}" y1="38" x2="${sx10(linD)}" y2="210" stroke="var(--cyan)" stroke-width="1.8"/>
      <text x="${sx10(linD) - 18}" y="224" fill="var(--cyan)" font-size="10" font-family="var(--mono)" font-weight="700">z=${f3(linD)}墙</text>
      ${stepArrowsHtml}
      ${badOverlay10}
      <circle cx="${sx10(0)}" cy="${sy10(camY)}" r="4" fill="var(--ink)"/><text x="10" y="${sy10(camY) + 4}" fill="var(--ink)" font-size="10.5" font-weight="700">C(0,5)</text>
      <circle cx="${sx10(linD)}" cy="${clamp(sy10(wPos[1]), 44, 204)}" r="4.5" fill="var(--ok)"/>
      <text x="${sx10(linD) - 10}" y="${clamp(sy10(wPos[1]) + 18, 56, 206)}" text-anchor="end" fill="var(--ok)" font-size="10.2" font-family="var(--mono)" font-weight="700">W (y=${f3(wPos[1])}, z=${f3(wPos[2])})</text>
    `;

    // svg_s10b: Screen-space flat-ground contour comparison (Normal vs Mode A vs Mode B bowl — zero line-through-text)
    $("svg_s10b").innerHTML = `
      <rect x="10" y="8" width="320" height="20" rx="4" fill="var(--canvas)" stroke="var(--line-strong)"/>
      <text x="16" y="22" fill="var(--ok)" font-size="10" font-family="var(--mono)" font-weight="600">右图：相机正后方看平坦谷底 y=2.000m 等雾浓线</text>
      <!-- Screen frame -->
      <rect x="28" y="36" width="374" height="188" fill="var(--canvas)" stroke="var(--line-strong)" stroke-width="1.4"/>
      <line x1="28" y1="62" x2="402" y2="62" stroke="var(--line)" stroke-dasharray="4 3"/>
      <text x="352" y="56" fill="var(--muted)" font-size="9.5">地平线</text>
      <!-- Mode A uniform raised straight line -->
      <line x1="34" y1="90" x2="396" y2="90" stroke="#c084fc" stroke-width="${mode === "noScaleAll" ? 3 : 1.5}" stroke-dasharray="6 4" opacity="${mode === "noScaleAll" ? 1 : 0.72}"/>
      <text x="38" y="82" fill="#c084fc" font-size="9.8" font-family="var(--mono)">反例A：整条均匀变薄仍水平 y=3.545 (36%)</text>
      <!-- Mode B upward bowl curve (53% iso-fog contour) -->
      <path d="M 42,126 Q 215,194 388,126" fill="none" stroke="var(--danger-hi)" stroke-width="${mode === "unitPixel" ? 3.2 : 1.6}" opacity="${mode === "unitPixel" ? 1 : 0.72}"/>
      <!-- Upper-left 53% point with clean leader line ABOVE the arc -->
      <circle cx="116" cy="147" r="3.8" fill="var(--amber)"/>
      <line x1="116" y1="143" x2="132" y2="118" stroke="var(--amber)" stroke-width="1.2" stroke-dasharray="2 2"/>
      <text x="136" y="116" fill="var(--amber)" font-size="9.6" font-family="var(--mono)">(-0.8,-0.6,1) 同为 53% → 向上弯成碗</text>
      <!-- Bottom-center 53% point -->
      <circle cx="215" cy="160" r="3.8" fill="var(--danger-hi)"/>
      <text x="215" y="177" text-anchor="middle" fill="var(--danger-hi)" font-size="9.6" font-family="var(--mono)">底中 y=2.879 (53%)</text>
      <!-- Bottom-right corner 36% point explicitly anchored to corner dot -->
      <circle cx="386" cy="182" r="3.8" fill="var(--danger-hi)"/>
      <text x="378" y="185" text-anchor="end" fill="var(--danger-hi)" font-size="9.5" font-family="var(--mono)">底角 y=3.545 (36%)</text>
      <!-- Normal straight fog line -->
      <line x1="34" y1="198" x2="396" y2="198" stroke="var(--ok)" stroke-width="${mode === "normal" ? 3 : 1.6}" opacity="${mode === "normal" ? 1 : 0.65}"/>
      <text x="215" y="216" text-anchor="middle" fill="var(--ok)" font-size="9.8" font-family="var(--mono)">正常：笔直水平 y=2.000 (75%)</text>
    `;

    // ---------- Dual 3D Valley Preview (wider & truthful to Normal / Mode A / Mode B) ----------
    const fs = Number($("in_fs").value) || 1;
    const fe = Number($("in_fe").value) || 5;
    const gb = getGBuffer(380, 210, -10, 5.0, fov);
    putBuf($("l4_3dOk"), shadeFog(gb, { mode: "height", fogStart: fs, fogEnd: fe, dens: 1 }).outColor);
    const fogMode3d = mode === "normal" ? "height" : (mode === "noScaleAll" ? "noScaleAll" : "unitPixel");
    putBuf($("l4_3dCur"), shadeFog(gb, { mode: fogMode3d, fogStart: fs, fogEnd: fe, dens: 1 }).outColor);
    const capMap = {
      normal: "当前：正常开启 <code>*= scale</code>（与左图一致）",
      noScaleAll: "当前：<span class='v-err'>反例 A（C# 4 角全删 *= scale）→ 整片雾均匀变薄抬高，仍保持水平</span>",
      unitPixel: "当前：<span class='v-err'>反例 B（逐像素 normalize）→ 越靠屏幕边缘越薄，雾面两侧上翘成碗！</span>"
    };
    $("l4_3dCurCap").innerHTML = capMap[mode];

    // Update Three.js 3D Stage
    updateLab4Three({ near, tanV, aspect, camY, linD, hh, hw, cLen, scale, mode, step, blRay, blUnit, wPos, wBad, interpRay });

    renderInterpCanvas({ tanV, aspect, u, v, a0, a1, a2, a3, interpRay });

    renderStep12(activeW[1]);
  }

  function renderInterpCanvas({ tanV, aspect, u, v, a0, a1, a2, a3, interpRay }) {
    const cv = $("l4_interpCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    const W = cv.width, H = cv.height;
    ctx.fillStyle = css("--canvas");
    ctx.fillRect(0, 0, W, H);

    const padX = 86, padY = 54;
    const rw = W - padX * 2, rh = H - padY * 2;
    const xL = padX, xR = padX + rw, yT = padY, yB = padY + rh;
    const px = xL + u * rw;
    const py = yB - v * rh;

    // Screen z=1 rect fill + grid
    ctx.fillStyle = "rgba(59, 130, 246, 0.08)";
    ctx.fillRect(xL, yT, rw, rh);
    ctx.strokeStyle = css("--line");
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(xL + (rw * i) / 4, yT); ctx.lineTo(xL + (rw * i) / 4, yB); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(xL, yT + (rh * i) / 4); ctx.lineTo(xR, yT + (rh * i) / 4); ctx.stroke();
    }
    ctx.strokeStyle = css("--amber");
    ctx.lineWidth = 2;
    ctx.strokeRect(xL, yT, rw, rh);

    // 4 weighted corner connectors to P(u, v)
    const corners = [
      { x: xL, y: yB, w: a0, tag: "BL", wt: "a0", tx: xL - 8, ty: yB + 16, align: "right" },
      { x: xR, y: yB, w: a1, tag: "BR", wt: "a1", tx: xR + 8, ty: yB + 16, align: "left" },
      { x: xR, y: yT, w: a2, tag: "TR", wt: "a2", tx: xR + 8, ty: yT - 10, align: "left" },
      { x: xL, y: yT, w: a3, tag: "TL", wt: "a3", tx: xL - 8, ty: yT - 10, align: "right" }
    ];
    corners.forEach((c) => {
      ctx.save();
      ctx.strokeStyle = css("--ok");
      ctx.globalAlpha = 0.2 + c.w * 0.8;
      ctx.lineWidth = 1 + c.w * 4.5;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = css("--amber");
      ctx.beginPath(); ctx.arc(c.x, c.y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.font = "11px " + css("--mono");
      ctx.textAlign = c.align;
      ctx.fillStyle = css("--ink");
      ctx.fillText(`${c.tag}`, c.tx, c.ty);
      ctx.fillStyle = css("--amber");
      ctx.fillText(`${c.wt}=${f3(c.w)}`, c.tx, c.ty + (c.ty < H / 2 ? 14 : 14));
    });

    // Draggable pixel P(u, v)
    ctx.strokeStyle = css("--ok");
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, py, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = css("--ok");
    ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();

    ctx.textAlign = "center";
    ctx.font = "bold 11.5px " + css("--mono");
    ctx.fillStyle = css("--ok");
    const lblY = py < yT + 26 ? py + 22 : py - 15;
    ctx.fillText(`P(u=${f2(u)}, v=${f2(v)})`, clamp(px, xL + 58, xR - 58), lblY);

    // Axis orientation badge top-left
    ctx.textAlign = "left";
    ctx.font = "11px " + css("--mono");
    ctx.fillStyle = css("--cyan");
    ctx.fillText("z=1.000 基准面（拖动绿点 P） · →+X ↑+Y", 12, 20);

    const xMax = tanV * aspect, yMax = tanV;
    const out = $("out_interp");
    if (out) {
      out.innerHTML =
        `<strong>当前像素位置</strong>：u = ${f2(u)}（左右），v = ${f2(v)}（上下）<br/>` +
        `<strong>4 角权重</strong>：a0(BL)=${f3(a0)} · a1(BR)=${f3(a1)} · a2(TR)=${f3(a2)} · a3(TL)=${f3(a3)}<br/>` +
        `<strong>权重之和</strong>：${f3(a0)} + ${f3(a1)} + ${f3(a2)} + ${f3(a3)} = <strong>1.000</strong><br/>` +
        `<strong>混合结果 interpolatedRay</strong> = a0·BL + a1·BR + a2·TR + a3·TL<br/>` +
        `= <strong>(${f3(interpRay[0])}, ${f3(interpRay[1])}, 1.000)</strong><br/>` +
        `<span style="color:var(--muted); font-size:11.8px;">其中 4 角范围为 x ∈ [−${f3(xMax)}, +${f3(xMax)}]，y ∈ [−${f3(yMax)}, +${f3(yMax)}]，z 恒为 1.000</span>`;
    }
  }

  function renderStep12(wy) {
    const fs = Number($("in_fs").value);
    const fe = Number($("in_fe").value);
    const fd = clamp(Number($("in_fd").value) || 0, 0, 3);
    const span = Math.max(fe - fs, 1e-5);
    const raw = ((fe - wy) / span) * fd;
    const ff = clamp01(raw);
    $("out_s12").textContent = `span = max(${f1(fe)}−${f1(fs)}, 1e-5) = ${span < 0.001 ? "0.00001" : f3(span)} m；fogFactor = saturate(((${f1(fe)}−${f3(wy)}) ÷ ${span < 0.001 ? "1e-5" : f3(span)}) × ${f1(fd)}) = ${f3(ff)} (${Math.round(ff * 100)}%)`;

    const src = [200, 120, 80], fog = [200, 220, 240];
    const r = Math.round(src[0] + (fog[0] - src[0]) * ff);
    const g = Math.round(src[1] + (fog[1] - src[1]) * ff);
    const b = Math.round(src[2] + (fog[2] - src[2]) * ff);
    $("out_s12rgb").innerHTML =
      `R = 200 + (200 − 200) × ${f2(ff)} = ${r}<br/>` +
      `G = 120 + (220 − 120) × ${f2(ff)} = ${g}<br/>` +
      `B = 80 + (240 − 80) × ${f2(ff)} = ${b}`;
    $("out_s12sw").innerHTML =
      `<span class="sw-chip"><span class="sw-dot" style="background:rgb(200,120,80)"></span>原色 (200,120,80)</span>` +
      `<span class="sw-chip"><span class="sw-dot" style="background:rgb(200,220,240)"></span>雾色 (200,220,240)</span>` +
      `<span class="sw-chip"><span class="sw-dot" style="background:rgb(${r},${g},${b})"></span>输出 (${r},${g},${b})</span>`;

    // Vertical ruler SVG
    const tPos = clamp((fe - wy) / Math.max(fe - fs, 0.2), -0.2, 1.2);
    const yDot = 24 + tPos * 92;
    $("svg_s12").innerHTML = `
      <defs><linearGradient id="fg12" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--surface-2)"/><stop offset="100%" stop-color="var(--accent-hi)"/></linearGradient></defs>
      <rect x="44" y="24" width="24" height="92" rx="4" fill="url(#fg12)" stroke="var(--line-strong)"/>
      <line x1="36" y1="24" x2="80" y2="24" stroke="var(--ink)"/><text x="88" y="28" fill="var(--ink)" font-size="11">雾顶 ${f1(fe)} m → 0.00</text>
      <line x1="36" y1="116" x2="80" y2="116" stroke="var(--ink)"/><text x="88" y="120" fill="var(--ink)" font-size="11">雾底 ${f1(fs)} m → 1.00</text>
      <circle cx="56" cy="${clamp(yDot, 10, 130)}" r="5" fill="var(--ok)" stroke="var(--bg)" stroke-width="1.5"/>
      <text x="88" y="${clamp(yDot + 4, 44, 104)}" fill="var(--ok)" font-size="11.5" font-weight="700">← W.y = ${f3(wy)} m (${f2(ff)})</text>
    `;
  }

  ["in_near", "in_fov", "l4_d", "in_fs", "in_fe", "in_fd"].forEach((id) => $(id).addEventListener("input", renderLab4));
  document.querySelectorAll("#l4_stepBtns button").forEach((b) => b.addEventListener("click", () => setLab4Step(b.dataset.l4step, false)));
  document.querySelectorAll("[data-focus3d]").forEach((b) => b.addEventListener("click", () => setLab4Step(b.dataset.focus3d, true)));
  document.querySelectorAll("#l4_viewBtns button").forEach((b) => b.addEventListener("click", () => setLab4CameraView(b.dataset.l4view)));
  document.querySelectorAll("#l4_modeBtns button").forEach((b) => b.addEventListener("click", () => setLab4Mode(b.dataset.l4mode)));
  document.querySelectorAll("[data-l4mode-mirror]").forEach((b) => b.addEventListener("click", () => setLab4Mode(b.dataset.l4modeMirror)));
  $("l4_prevStep").addEventListener("click", () => {
    const idx = L4_STEP_ORDER.indexOf(L4_STATE.step);
    setLab4Step(L4_STEP_ORDER[(idx - 1 + L4_STEP_ORDER.length) % L4_STEP_ORDER.length], false);
  });
  $("l4_nextStep").addEventListener("click", () => {
    const idx = L4_STEP_ORDER.indexOf(L4_STATE.step);
    setLab4Step(L4_STEP_ORDER[(idx + 1) % L4_STEP_ORDER.length], false);
  });

  // Interactive 2D interpolatedRay canvas dragging & presets
  const interpCv = $("l4_interpCanvas");
  if (interpCv) {
    let dragging = false;
    const updateFromClient = (clientX, clientY) => {
      const rect = interpCv.getBoundingClientRect();
      const sx = ((clientX - rect.left) / rect.width) * interpCv.width;
      const sy = ((clientY - rect.top) / rect.height) * interpCv.height;
      const padX = 86, padY = 54;
      const rw = interpCv.width - padX * 2, rh = interpCv.height - padY * 2;
      L4_STATE.u = clamp01((sx - padX) / rw);
      L4_STATE.v = clamp01((padY + rh - sy) / rh);
      document.querySelectorAll("#l4_uvPresets button").forEach((b) => b.classList.remove("is-active"));
      renderLab4();
    };
    interpCv.addEventListener("pointerdown", (e) => { dragging = true; interpCv.setPointerCapture(e.pointerId); updateFromClient(e.clientX, e.clientY); });
    interpCv.addEventListener("pointermove", (e) => { if (dragging) updateFromClient(e.clientX, e.clientY); });
    interpCv.addEventListener("pointerup", () => { dragging = false; });
    interpCv.addEventListener("pointercancel", () => { dragging = false; });
  }
  document.querySelectorAll("#l4_uvPresets button").forEach((b) => {
    b.addEventListener("click", () => {
      const [pu, pv] = b.dataset.uv.split(",").map(Number);
      L4_STATE.u = pu;
      L4_STATE.v = pv;
      setActive(Array.from(document.querySelectorAll("#l4_uvPresets button")), b);
      renderLab4();
    });
  });
  const btnFocusInterp = $("btn_focusInterp3d");
  if (btnFocusInterp) {
    btnFocusInterp.addEventListener("click", () => setLab4Step("s9", true));
  }

  initLab4Three();

  // ==================== LAB 5: DISTANCE FOG CURVES ====================
  function renderLab5() {
    const k = Number($("l5_k").value);
    $("l5_kOut").textContent = f2(k);
    const c = $("l5_c"), ctx = c.getContext("2d");
    const cw = c.width, ch = c.height;
    ctx.fillStyle = css("--canvas");
    ctx.fillRect(0, 0, cw, ch);

    const padL = 48, padR = 24, padT = 20, padB = 34;
    const maxD = 35;
    const toX = (d) => padL + (d / maxD) * (cw - padL - padR);
    const toY = (f) => padT + (1 - f) * (ch - padT - padB);

    ctx.strokeStyle = css("--line");
    ctx.lineWidth = 1;
    for (let f = 0; f <= 1; f += 0.25) {
      ctx.beginPath(); ctx.moveTo(padL, toY(f)); ctx.lineTo(cw - padR, toY(f)); ctx.stroke();
      ctx.fillStyle = css("--muted"); ctx.font = "11px " + css("--mono");
      ctx.fillText(f2(f), 10, toY(f) + 4);
    }
    for (let d = 0; d <= maxD; d += 5) {
      ctx.fillStyle = css("--muted");
      ctx.fillText(d + "m", toX(d) - 8, ch - 12);
    }

    const curves = [
      { fn: (d) => clamp01((d - 4) / (26 - 4)), col: css("--cyan"), label: "Linear (4~26m)" },
      { fn: (d) => 1 - Math.exp(-k * d), col: css("--amber"), label: `Exp: 1 - e^(-${f2(k)}d)` },
      { fn: (d) => 1 - Math.exp(-(k * d) * (k * d)), col: css("--ok"), label: `Exp2: 1 - e^-(${f2(k)}d)²` }
    ];
    curves.forEach((cv, idx) => {
      ctx.strokeStyle = cv.col;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 140; i++) {
        const d = (i / 140) * maxD;
        const x = toX(d), y = toY(cv.fn(d));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = cv.col;
      ctx.fillRect(padL + 14, padT + 8 + idx * 18, 12, 3);
      ctx.fillText(cv.label, padL + 32, padT + 13 + idx * 18);
    });
  }
  $("l5_k").addEventListener("input", renderLab5);

  // ==================== LAB 6: URP 14 FRAG() ====================
  const fragLines = [
    { ln: 24, code: "half4 Frag(Varyings input) : SV_Target", val: () => "输出 → m_Temp 画布", desc: "片元入口；: SV_Target 告诉显卡把返回的 RGBA 颜色写进当前目标画布 m_Temp。" },
    { ln: 26, code: "    UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);", val: () => "单屏无额外动作", desc: "双目 VR 渲染时准备左右眼索引；普通单屏电脑上可直接跳过。" },
    { ln: 28, code: "    half4 finalColor = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord);", val: () => "80% 缩窗中心 texcoord = (0.4, 0.4)", desc: "用已乘 _BlitScaleBias.xy 的 input.texcoord 采原画 _BlitTexture，避免采到右侧/上侧留白区。" },
    { ln: 32, code: "    float2 viewportUV = input.positionCS.xy / _ScaledScreenParams.xy;", val: (s) => s.mode === "badUV" ? "坏掉：误用 input.texcoord = (0.4, 0.4)！" : "(500, 250) / (1000, 500) = (0.5, 0.5)", desc: "算出严格落在 [0, 1] 的整屏视口坐标，不受 _BlitScaleBias 缩放影响。" },
    { ln: 33, code: "    float rawDepth = SampleSceneDepth(viewportUV);", val: () => "读 _CameraDepthTexture.r（0~1）", desc: "按 URP 14 契约传入 [0, 1] 视口坐标，读出该像素压缩后的原始深度值。" },
    { ln: 36, code: "    #if UNITY_REVERSED_Z", val: () => "DX11 / Metal / Vulkan 走此分支", desc: "反转深度平台：近平面深度为 1，最远平面（天空）深度为 0。" },
    { ln: 37, code: "        if (rawDepth <= 1e-5) { return finalColor; }", val: (s) => s.mode === "noSkySkip" ? "坏掉：已删除，天空被糊死！" : "容差 0.00001；天空直接返回原画", desc: "天空盒没有几何体，深度接近 0；留出 1e-5 浮点容差并直接返回原画。DX11 NDC Z 本身就是 [0, 1]，无需重映射。" },
    { ln: 41, code: "    #else", val: () => "OpenGL 走此分支", desc: "常规深度平台：近平面为 0，最远平面为 1。" },
    { ln: 42, code: "        if (rawDepth >= 1.0 - 1e-5) { return finalColor; }", val: () => ">= 0.99999 直接返回原画", desc: "OpenGL 下跳过最远天空盒像素。" },
    { ln: 47, code: "        rawDepth = lerp(UNITY_NEAR_CLIP_VALUE, 1.0, rawDepth);", val: () => "lerp(-1.0, 1.0, rawDepth)", desc: "OpenGL 深度贴图存 [0, 1]，但 NDC Z 是 [-1, 1]，须重映射过去（0→-1，1→1）。" },
    { ln: 48, code: "    #endif", val: () => "平台分支结束", desc: "之后 rawDepth 已处于各平台对应的裁剪空间深度范围。" },
    { ln: 50, code: "    float3 worldPos = ComputeWorldSpacePosition(viewportUV, rawDepth, _Chapter13FogVPInverse);", val: (s) => `worldPos.y = ${f2(s.wy)} m`, desc: "把 [0, 1] 视口坐标（把 0.5, 0.5 当屏幕中心）+ 裁剪空间深度 + 逆矩阵倒带回 3D 世界坐标。" },
    { ln: 54, code: "    float span = max(_Chapter13FogEnd - _Chapter13FogStart, 1e-5);", val: (s) => `max(${f1(s.fe)} − (${f1(s.fs)}), 0.00001) = ${f2(s.span)}`, desc: "计算雾层总厚度，用 1e-5 防止除零与设反时方向倒置。" },
    { ln: 55, code: "    float fogFactor = saturate(((_Chapter13FogEnd - worldPos.y) / span) * _Chapter13FogDensity);", val: (s) => `raw = ${f2(s.raw)} → fogFactor = ${f2(s.ff)}`, desc: "算下沉比例、乘倍率并夹在 0~1；删掉 saturate 会导致塔尖发暗偏色、谷底过曝。" },
    { ln: 57, code: "    finalColor.rgb = lerp(finalColor.rgb, _Chapter13FogColor.rgb, fogFactor);", val: (s) => `输出 RGB ≈ (${s.outRGB.join(", ")})`, desc: "只混合 RGB 三通道（保留透明度 .a）。Scene_13_3 默认雾色 (0.698, 0.706, 0.694) 约合 (178, 180, 177)。" },
    { ln: 58, code: "    return finalColor;", val: () => "写回 m_Temp", desc: "随后 Feature L111 把 m_Temp 纯拷贝回 cameraColor 上屏。" }
  ];

  const l6 = { fs: -1.5, fe: 3.0, wy: 0.75, fogRGB: [178, 180, 177], mode: "height", selLn: 55 };

  function renderLab6() {
    const span = Math.max(l6.fe - l6.fs, 1e-5);
    const raw = (l6.fe - l6.wy) / span;
    const ff = l6.mode === "noClamp" ? raw : clamp01(raw);
    const src = [200, 120, 80];
    const outRGB = [0, 1, 2].map((i) => Math.round(clamp(src[i] + (l6.fogRGB[i] - src[i]) * ff, 0, 255)));
    const state = { ...l6, span, raw, ff, outRGB };

    $("l6_yOut").textContent = f2(l6.wy) + " m";

    const brokenLn = l6.mode === "badUV" ? 32 : (l6.mode === "noSkySkip" ? 37 : (l6.mode === "noClamp" ? 55 : -1));
    const cp = $("l6_code");
    cp.innerHTML = "";
    fragLines.forEach((item) => {
      const row = document.createElement("div");
      row.className = "code-row" + (item.ln === l6.selLn ? " is-sel" : "") + (item.ln === brokenLn ? " is-broken" : "");
      row.innerHTML = `<span class="code-ln">${item.ln}</span><span class="code-src">${item.code.replace(/</g, "&lt;")}</span>`;
      row.addEventListener("click", () => { l6.selLn = item.ln; renderLab6(); });
      cp.appendChild(row);
    });

    const sel = fragLines.find((x) => x.ln === l6.selLn) || fragLines[0];
    $("l6_exp").innerHTML = `<div class="ce-val">L${sel.ln} 当前值：${sel.val(state)}</div><div>${sel.desc}</div>`;

    // Render 3D scene (shift preview fog range visually into valley range when in Scene_13_3 negative preset so user sees clear fog line)
    const visFs = l6.fs < 0 ? 1.0 : l6.fs;
    const visFe = l6.fs < 0 ? 5.5 : l6.fe;
    const gb = getGBuffer(380, 236, 2, 5.0, 60);
    putBuf($("l6_c"), shadeFog(gb, { mode: l6.mode, fogStart: visFs, fogEnd: visFe, dens: 1.0, fogRGB: l6.fogRGB }).outColor);

    const caps = {
      height: "正常代码：天空保持清澈，塔底泡在雾里、塔尖锐利清晰。",
      badUV: "坏掉 L32：用 (0.4, 0.4) 替代 (0.5, 0.5) 采深度，两座塔的雾遮罩整体偏左下错位！",
      noSkySkip: "坏掉 L37：没有跳过最远天空盒，整片天空被直接糊成雾色！",
      noClamp: "坏掉 L55：删掉 saturate 后，高于雾顶的塔尖发暗偏色，谷底过曝！"
    };
    $("l6_cap").textContent = caps[l6.mode];

    $("l6_sw").innerHTML =
      `<span class="sw-chip"><span class="sw-dot" style="background:rgb(${src.join(",")})"></span>原色 (${src.join(",")})</span>` +
      `<span class="sw-chip"><span class="sw-dot" style="background:rgb(${l6.fogRGB.join(",")})"></span>雾色 (${l6.fogRGB.join(",")})</span>` +
      `<span class="sw-chip"><span class="sw-dot" style="background:rgb(${outRGB.join(",")})"></span>输出 (${outRGB.join(",")})</span>`;
  }

  $("l6_preScene").addEventListener("click", () => {
    l6.fs = -1.5; l6.fe = 3.0; l6.wy = 0.75; l6.fogRGB = [178, 180, 177];
    $("l6_y").value = 0.75;
    setActive([$("l6_preScene"), $("l6_preTeach")], $("l6_preScene"));
    renderLab6();
  });
  $("l6_preTeach").addEventListener("click", () => {
    l6.fs = 1.0; l6.fe = 5.0; l6.wy = 2.0; l6.fogRGB = [200, 220, 240];
    $("l6_y").value = 2.0;
    setActive([$("l6_preScene"), $("l6_preTeach")], $("l6_preTeach"));
    renderLab6();
  });
  const l6MBtns = [$("l6_mOk"), $("l6_mUv"), $("l6_mSky"), $("l6_mClamp")];
  const l6Modes = ["height", "badUV", "noSkySkip", "noClamp"];
  l6MBtns.forEach((btn, i) => btn.addEventListener("click", () => {
    l6.mode = l6Modes[i];
    if (l6.mode === "badUV") l6.selLn = 32;
    else if (l6.mode === "noSkySkip") l6.selLn = 37;
    else if (l6.mode === "noClamp") l6.selLn = 55;
    setActive(l6MBtns, btn);
    renderLab6();
  }));
  $("l6_y").addEventListener("input", (e) => { l6.wy = Number(e.target.value); renderLab6(); });

  // ==================== LAB 7: L89 BUG ====================
  let l7Bug = false;
  function renderLab7() {
    const gc = $("l7_grid"), ctx = gc.getContext("2d");
    const cw = gc.width, ch = gc.height;
    ctx.fillStyle = css("--canvas");
    ctx.fillRect(0, 0, cw, ch);

    const bl = [-1.5, -1], br = [1.5, -1], tl = [-1.5, 1];
    const tr = l7Bug ? [3.0, 0.0] : [1.5, 1.0];
    const toX = (x) => 40 + ((x + 1.8) / 5.2) * (cw - 70);
    const toY = (y) => ch - 30 - ((y + 1.3) / 2.6) * (ch - 56);
    const interp = (u, v) => [
      (1 - u) * (1 - v) * bl[0] + u * (1 - v) * br[0] + u * v * tr[0] + (1 - u) * v * tl[0],
      (1 - u) * (1 - v) * bl[1] + u * (1 - v) * br[1] + u * v * tr[1] + (1 - u) * v * tl[1]
    ];

    ctx.strokeStyle = l7Bug ? css("--danger-hi") : css("--accent-hi");
    ctx.lineWidth = 1.2;
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      ctx.beginPath();
      for (let j = 0; j <= 12; j++) {
        const [x, y] = interp(t, j / 12);
        if (j === 0) ctx.moveTo(toX(x), toY(y)); else ctx.lineTo(toX(x), toY(y));
      }
      ctx.stroke();
      ctx.beginPath();
      for (let j = 0; j <= 12; j++) {
        const [x, y] = interp(j / 12, t);
        if (j === 0) ctx.moveTo(toX(x), toY(y)); else ctx.lineTo(toX(x), toY(y));
      }
      ctx.stroke();
    }
    ctx.fillStyle = css("--ink"); ctx.font = "11px " + css("--mono");
    ctx.fillText("0:BL", toX(bl[0]) - 10, toY(bl[1]) + 14);
    ctx.fillText("1:BR", toX(br[0]) - 10, toY(br[1]) + 14);
    ctx.fillText("3:TL", toX(tl[0]) - 10, toY(tl[1]) - 6);
    ctx.fillStyle = l7Bug ? css("--danger-hi") : css("--ok");
    ctx.fillText(l7Bug ? "2:toRight (3,0,0)!" : "2:TR (1.5,1,1)", toX(tr[0]) - 46, toY(tr[1]) - 6);

    const gb = getGBuffer(320, 200, -8, 5.0, 65);
    putBuf($("l7_3d"), shadeFog(gb, { mode: l7Bug ? "bugL89" : "height", fogStart: 1, fogEnd: 5, dens: 1 }).outColor);
    $("l7_cap").textContent = l7Bug
      ? "当前代码：右上角塌陷最严重，畸变随权重 a2 向其余区域衰减波及！"
      : "修复后：4 条角射线构成对称矩形，左右山坡与两座塔雾线水平对齐。";
  }
  $("l7_fix").addEventListener("click", () => { l7Bug = false; setActive([$("l7_fix"), $("l7_bug")], $("l7_fix")); renderLab7(); });
  $("l7_bug").addEventListener("click", () => { l7Bug = true; setActive([$("l7_fix"), $("l7_bug")], $("l7_bug")); renderLab7(); });

  // ==================== ACTIVE NAV HIGHLIGHT ====================
  const navLinks = Array.from(document.querySelectorAll(".layer-nav a"));
  const sections = navLinks.map((a) => document.querySelector(a.getAttribute("href")));
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          const idx = sections.indexOf(en.target);
          if (idx >= 0) setActive(navLinks, navLinks[idx]);
        }
      });
    }, { rootMargin: "-35% 0px -55% 0px" });
    sections.forEach((s) => s && io.observe(s));
  }

  // Initial render
  renderLab1();
  renderLab2();
  renderLab3a();
  renderLab3b();
  renderLab4();
  renderLab5();
  renderLab6();
  renderLab7();
})();

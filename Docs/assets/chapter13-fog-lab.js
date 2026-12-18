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
        } else if (mode === "noScale") {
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

  // ==================== LAB 4 & STEP 12: LAYER 2 DERIVATION ====================
  function drawArrow(ctx, x1, y1, x2, y2, color, width = 2, dash = []) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const len = 7 + width;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - len * Math.cos(ang - 0.42), y2 - len * Math.sin(ang - 0.42));
    ctx.lineTo(x2 - len * Math.cos(ang + 0.42), y2 - len * Math.sin(ang + 0.42));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function renderLab4() {
    const near = clamp(Number($("in_near").value) || 2, 0.4, 3.5);
    const fov = clamp(Number($("in_fov").value) || 90, 30, 120);
    const linD = clamp(Number($("l4_d").value) || 3, 0.5, 4.0);
    const scaleOn = $("in_scaleOn").checked;
    const aspect = 1.5;
    const camY = 5;

    $("pb_near").textContent = f1(near);
    $("pb_fov").textContent = Math.round(fov);
    $("pb_d").textContent = f1(linD);
    $("l4_dOut").textContent = f1(linD) + " m";

    const halfFov = fov * 0.5;
    const halfRad = halfFov * Math.PI / 180;
    const tanV = Math.tan(halfRad);
    const hh = near * tanV;
    const hw = hh * aspect;

    // 2D bottom-center corner
    const cy = -hh, cz = near;
    const cLen = Math.hypot(cy, cz);
    const scale = cLen / near;
    const ny = cy / cLen, nz = cz / cLen;
    const rayY = scaleOn ? cy / near : ny;
    const rayZ = scaleOn ? 1 : nz;

    const wy = camY + linD * rayY;
    const wz = linD * rayZ;

    // Step 6 text & SVG
    $("out_s6").textContent = `fov/2 = ${f1(halfFov)}° (${f3(halfRad)} 弧度) → tan = ${f3(tanV)} → halfHeight = ${f1(near)} × ${f3(tanV)} = ${f3(hh)} m`;
    const triW = clamp(near * 65, 50, 190);
    const triH = clamp(hh * 22, 18, 44);
    $("svg_s6").innerHTML = `
      <polygon points="44,64 ${44 + triW},64 ${44 + triW},${64 - triH}" fill="var(--ok-soft)" stroke="var(--ok)" stroke-width="1.8"/>
      <polygon points="44,64 ${44 + triW},64 ${44 + triW},${64 + triH}" fill="none" stroke="var(--muted)" stroke-dasharray="4 3"/>
      <rect x="${44 + triW - 9}" y="${64 - 9}" width="9" height="9" fill="none" stroke="var(--ink)"/>
      <circle cx="44" cy="64" r="3.5" fill="var(--ink)"/>
      <text x="30" y="68" fill="var(--ink)" font-size="11" font-weight="700">C</text>
      <text x="${44 + triW + 6}" y="68" fill="var(--ink)" font-size="11">M (90°)</text>
      <text x="${44 + triW + 6}" y="${64 - triH + 4}" fill="var(--ok)" font-size="11">T</text>
      <text x="68" y="${64 - Math.min(triH * 0.25, 10)}" fill="var(--amber)" font-size="10.5">${f1(halfFov)}°</text>
      <text x="${44 + triW / 2}" y="79" text-anchor="middle" fill="var(--cyan)" font-size="10.5">邻边 near = ${f1(near)}</text>
      <text x="${44 + triW + 6}" y="${64 - triH / 2 + 4}" fill="var(--ok)" font-size="10.5">对边 ${f3(hh)}</text>
      <text x="44" y="114" fill="var(--muted)" font-size="10">下方虚线为对称下半视野（总角 fov = ${Math.round(fov)}°）</text>
    `;

    // Step 7a
    $("out_s7a").textContent = `forward×${f1(near)} = (0, 0, ${f3(near)})；up×${f3(hh)} = (0, ${f3(hh)}, 0) → corner = (0, ${f3(cy)}, ${f3(cz)})，世界终点 (0, ${f3(camY + cy)}, ${f3(cz)})`;

    // Step 7b
    $("out_s7b").innerHTML = `半宽 = ${f3(hh)} × 1.5 = ${f3(hw)} m → toRight = (${f3(hw)}, 0, 0)<br/>` +
      `topRight = (0,0,${f3(near)}) + (0,${f3(hh)},0) + (${f3(hw)},0,0) = <strong>(${f3(hw)}, ${f3(hh)}, ${f3(near)})</strong><br/>` +
      `bottomLeft = (${f3(-hw)}, ${f3(-hh)}, ${f3(near)}) · bottomRight = (${f3(hw)}, ${f3(-hh)}, ${f3(near)}) · topLeft = (${f3(-hw)}, ${f3(hh)}, ${f3(near)})`;
    $("svg_s7b").innerHTML = `
      <rect x="115" y="24" width="150" height="72" fill="var(--accent-soft)" stroke="var(--accent-hi)" stroke-width="1.8"/>
      <circle cx="190" cy="60" r="3.5" fill="var(--ink)"/>
      <text x="196" y="64" fill="var(--ink)" font-size="10.5">M (0,0,${f1(near)})</text>
      <text x="12" y="26" fill="var(--ink)" font-size="10">topLeft (${f1(-hw)},${f1(hh)},${f1(near)})</text>
      <text x="272" y="26" fill="var(--amber)" font-size="10" font-weight="700">topRight (${f1(hw)},${f1(hh)},${f1(near)})</text>
      <text x="12" y="102" fill="var(--ink)" font-size="10">bottomLeft (${f1(-hw)},${f1(-hh)},${f1(near)})</text>
      <text x="272" y="102" fill="var(--ink)" font-size="10">bottomRight (${f1(hw)},${f1(-hh)},${f1(near)})</text>
    `;

    // Step 8
    const extraSim = (Math.abs(near - 2) < 0.01 && Math.abs(fov - 90) < 0.1) ? "（即 √8 = 2√2 → 2√2 ÷ 2 = √2 ≈ 1.414）" : "";
    $("out_s8").textContent = `|corner| = √(0² + (${f3(cy)})² + ${f3(cz)}²) = ${f3(cLen)} m → scale = ${f3(cLen)} ÷ ${f3(near)} = ${f3(scale)} m ${extraSim}`;
    const pxScale = 70;
    const x1 = 44 + 1 * pxScale, y1 = 28 + clamp(tanV * 40, 14, 48);
    const xN = 44 + clamp(near, 0.5, 3.2) * pxScale, yN = 28 + clamp(hh * 40, 12, 82);
    $("svg_s8").innerHTML = `
      <polygon points="44,28 ${xN},28 ${xN},${yN}" fill="none" stroke="var(--muted)" stroke-width="1.6" stroke-dasharray="4 3"/>
      <polygon points="44,28 ${x1},28 ${x1},${y1}" fill="var(--warn-soft)" stroke="var(--amber)" stroke-width="2"/>
      <circle cx="44" cy="28" r="3.5" fill="var(--ink)"/>
      <text x="30" y="32" fill="var(--ink)" font-size="11" font-weight="700">C</text>
      <text x="${(44 + x1) / 2}" y="21" text-anchor="middle" fill="var(--amber)" font-size="10.5">底 = 1</text>
      <text x="${xN + 5}" y="32" fill="var(--muted)" font-size="10.5">底 = near (${f1(near)})</text>
      <text x="${x1 + 5}" y="${y1 + 4}" fill="var(--amber)" font-size="10">斜边 scale=${f3(scale)}</text>
      <text x="${xN + 5}" y="${Math.min(yN + 4, 118)}" fill="var(--muted)" font-size="10">|corner|=${f3(cLen)}</text>
    `;

    // Step 9
    const o9 = $("out_s9");
    if (scaleOn) {
      o9.className = "live-readout";
      o9.textContent = `Normalize = (0, ${f3(ny)}, ${f3(nz)})；乘 scale=${f3(scale)} → (0, ${f3(rayY)}, ${f3(rayZ)})（约分直算 corner÷${f1(near)} 同此；精确值 z 恒为 1.000）`;
    } else {
      o9.className = "live-readout is-warn";
      o9.textContent = `已取消 *= scale！射线停留在单位长度 (0, ${f3(rayY)}, ${f3(rayZ)})，前向 z = ${f3(rayZ)} ≠ 1.000！`;
    }

    // Step 10
    const o10 = $("out_s10");
    if (scaleOn) {
      o10.className = "live-readout";
      o10.textContent = `W = (0, 5, 0) + ${f1(linD)} × (0, ${f3(rayY)}, ${f3(rayZ)}) = (0, ${f3(wy)}, ${f3(wz)}) → 精准命中 z = ${f1(linD)} m 墙，海拔 W.y = ${f3(wy)} m`;
    } else {
      o10.className = "live-readout is-warn";
      const trueY = camY + linD * (-tanV);
      o10.textContent = `W_bad = (0, 5, 0) + ${f1(linD)} × (0, ${f3(rayY)}, ${f3(rayZ)}) = (0, ${f3(wy)}, ${f3(wz)}) → 没摸到 z=${f1(linD)} 墙（差 ${f3(linD - wz)} m），海拔比真实 ${f3(trueY)} m 虚高！`;
    }

    // Side view canvas
    const sc = $("l4_side");
    const ctx = sc.getContext("2d");
    const cw = sc.width, ch = sc.height;
    ctx.fillStyle = css("--canvas");
    ctx.fillRect(0, 0, cw, ch);

    const padL = 44, padR = 26, padT = 26, padB = 34;
    const maxZ = Math.max(4.4, linD + 0.6, near + 0.6);
    const minY = -0.5, maxY = 6.2;
    const toX = (z) => padL + (z / maxZ) * (cw - padL - padR);
    const toY = (y) => padT + ((maxY - y) / (maxY - minY)) * (ch - padT - padB);

    // Fog band (from Step 12 inputs)
    const fs = Number($("in_fs").value) || 1;
    const fe = Number($("in_fe").value) || 5;
    ctx.fillStyle = "rgba(59,130,246,0.10)";
    ctx.fillRect(padL, toY(Math.min(fe, maxY)), cw - padL - padR, toY(Math.max(fs, minY)) - toY(Math.min(fe, maxY)));
    ctx.font = "11px " + css("--mono");

    // Axes
    ctx.strokeStyle = css("--line-strong");
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, toY(0)); ctx.lineTo(cw - padR, toY(0));
    ctx.moveTo(padL, padT); ctx.lineTo(padL, ch - padB);
    ctx.stroke();
    ctx.fillStyle = css("--muted");
    ctx.fillText("y=0", 12, toY(0) + 4);
    ctx.fillText("+Z (深度 m)", cw - padR - 72, ch - 10);
    ctx.fillText("+Y", 16, padT + 4);

    // 3 vertical planes: z=1, z=near, z=linD
    const planes = [
      { z: 1, label: "z=1 基准", col: css("--amber"), dash: [4, 4] },
      { z: near, label: `z=${f1(near)} 近平面`, col: css("--ink"), dash: [2, 3] },
      { z: linD, label: `z=${f1(linD)} 墙`, col: css("--cyan"), dash: [] }
    ];
    planes.forEach((p, idx) => {
      const px = toX(p.z);
      ctx.save();
      ctx.strokeStyle = p.col;
      ctx.lineWidth = idx === 2 ? 2 : 1.3;
      ctx.setLineDash(p.dash);
      ctx.beginPath();
      ctx.moveTo(px, padT); ctx.lineTo(px, ch - padB);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = p.col;
      ctx.fillText(p.label, px - 24, padT - 8 + (idx === 1 ? 14 : 0));
    });

    // Camera C
    const cxP = toX(0), cyP = toY(camY);
    // corner dashed vector
    drawArrow(ctx, cxP, cyP, toX(cz), toY(camY + cy), css("--muted"), 1.6, [5, 4]);
    ctx.fillStyle = css("--muted");
    ctx.fillText("corner", toX(cz) - 38, toY(camY + cy) - 6);

    // Repeated ray arrows
    const whole = Math.floor(linD);
    const frac = linD - whole;
    const stepCol = scaleOn ? css("--amber") : css("--danger-hi");
    for (let k = 0; k < whole; k++) {
      drawArrow(ctx, toX(k * rayZ), toY(camY + k * rayY), toX((k + 1) * rayZ), toY(camY + (k + 1) * rayY), stepCol, 2.4, scaleOn ? [] : [5, 3]);
    }
    if (frac > 0.02) {
      drawArrow(ctx, toX(whole * rayZ), toY(camY + whole * rayY), toX(wz), toY(wy), stepCol, 2.4, scaleOn ? [] : [5, 3]);
    }

    // Points C and W
    ctx.fillStyle = css("--ink");
    ctx.beginPath(); ctx.arc(cxP, cyP, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText("C(0,5)", 4, cyP - 6);

    const wxP = toX(wz), wyP = clamp(toY(wy), padT, ch - padB);
    ctx.fillStyle = scaleOn ? css("--ok") : css("--danger-hi");
    ctx.beginPath(); ctx.arc(wxP, wyP, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(scaleOn ? `W(y=${f1(wy)}, z=${f1(wz)})` : `W_bad(y=${f2(wy)}, z=${f2(wz)})`, Math.min(wxP - 52, cw - 142), Math.max(wyP + 16, padT + 14));

    // Dual 3D valley preview
    const gb = getGBuffer(200, 132, -8, 5.0, fov);
    putBuf($("l4_3dOk"), shadeFog(gb, { mode: "height", fogStart: fs, fogEnd: fe, dens: 1 }).outColor);
    putBuf($("l4_3dCur"), shadeFog(gb, { mode: scaleOn ? "height" : "noScale", fogStart: fs, fogEnd: fe, dens: 1 }).outColor);
    $("l4_3dCurCap").innerHTML = scaleOn ? "当前：开启 <code>*= scale</code>" : "当前：<span class='v-err'>漏乘 *= scale（边缘上翘）</span>";

    renderStep12(wy);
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
      <text x="88" y="${clamp(yDot + 4, 44, 104)}" fill="var(--ok)" font-size="11.5" font-weight="700">← W.y = ${f2(wy)} m (${f2(ff)})</text>
    `;
  }

  ["in_near", "in_fov", "l4_d", "in_fs", "in_fe", "in_fd"].forEach((id) => $(id).addEventListener("input", renderLab4));
  $("in_scaleOn").addEventListener("change", renderLab4);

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

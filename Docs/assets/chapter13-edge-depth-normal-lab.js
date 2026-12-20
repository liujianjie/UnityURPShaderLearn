/* Chapter 13.4: Edge Detection Using Normals and Depth (3D + 2D Interactive Labs) */
(() => {
  'use strict';

  const C = {
    bg: '#090b0e',
    surface: '#13161c',
    surface2: '#191d25',
    line: '#252b36',
    lineStrong: '#353e4d',
    ink: '#eceff4',
    ink2: '#c2cad6',
    muted: '#828d9e',
    accent: '#3b82f6',
    accentHi: '#60a5fa',
    depth: '#f87171',
    normal: '#38bdf8',
    edge: '#a78bfa',
    ok: '#34d399',
    warn: '#fbbf24',
    amber: '#f59e0b'
  };

  function setupHiDPI(canvas, logicalW, logicalH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(logicalW * dpr);
    canvas.height = Math.round(logicalH * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function drawArrow2D(ctx, x1, y1, x2, y2, color, width = 2.4, head = 8) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return;
    const ux = dx / len;
    const uy = dy / len;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - ux * (head * 0.7), y2 - uy * (head * 0.7));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - ux * head - uy * (head * 0.48), y2 - uy * head + ux * (head * 0.48));
    ctx.lineTo(x2 - ux * head + uy * (head * 0.48), y2 - uy * head - ux * (head * 0.48));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  /* =========================================================================
     0. Sticky nav active highlight
     ========================================================================= */
  const navLinks = Array.from(document.querySelectorAll('.layer-nav a'));
  const layers = ['layer1', 'layer2', 'layer3'].map(id => document.getElementById(id)).filter(Boolean);
  if (navLinks.length && layers.length) {
    window.addEventListener('scroll', () => {
      const y = window.scrollY + 120;
      let activeId = layers[0].id;
      for (const sec of layers) {
        if (sec.offsetTop <= y) activeId = sec.id;
      }
      navLinks.forEach(a => a.classList.toggle('is-active', a.getAttribute('href') === '#' + activeId));
    }, { passive: true });
  }

  /* =========================================================================
     1A. Real 3D Software-Raycasted Triple-Panel Compare (Lab 1A)
     Scene: Zebra-striped 3D cube + cast shadow on floor + foreground parallel
            slab in front of parallel back wall + smooth sphere + sky.
     ========================================================================= */
  const trioCanvas = document.getElementById('trioCanvas');
  const trioStatus = document.getElementById('trioStatus');
  const trioLabelL = document.getElementById('trioLabelL');
  const trioLabelM = document.getElementById('trioLabelM');
  const trioLabelR = document.getElementById('trioLabelR');

  const PW = 340;
  const PH = 300;

  function buildSceneBuffers(w, h) {
    const colorBuf = new Float32Array(w * h * 3);
    const depthBuf = new Float32Array(w * h); // Linear01Depth in [0, 1]
    const normBuf = new Float32Array(w * h * 3); // World normal xyz

    // Camera setup
    const camPos = [0.25, 2.35, -4.6];
    const target = [0.15, 1.05, 1.2];
    const farPlane = 14.0;

    // Camera basis
    function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
    function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    function cross3(a, b) {
      return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0]
      ];
    }
    function norm3(v) {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    }

    const fwd = norm3(sub3(target, camPos));
    const right = norm3(cross3([0, 1, 0], fwd));
    const up = cross3(fwd, right);
    const aspect = w / h;
    const tanHalfFov = Math.tan((42 * Math.PI) / 360);
    const lightDir = norm3([-0.55, 0.82, -0.42]);

    // Helper: ray-AABB intersection
    function hitBox(ro, rd, bMin, bMax) {
      let tmin = -1e9, tmax = 1e9;
      let nHit = [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        const inv = Math.abs(rd[i]) > 1e-8 ? 1 / rd[i] : 1e9;
        let t0 = (bMin[i] - ro[i]) * inv;
        let t1 = (bMax[i] - ro[i]) * inv;
        let sign = -1;
        if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; sign = 1; }
        if (t0 > tmin) {
          tmin = t0;
          nHit = [0, 0, 0];
          nHit[i] = sign;
        }
        if (t1 < tmax) tmax = t1;
        if (tmin > tmax) return null;
      }
      if (tmin <= 0.01) return null;
      return { t: tmin, n: nHit };
    }

    function hitSphere(ro, rd, center, rad) {
      const oc = sub3(ro, center);
      const b = dot3(oc, rd);
      const c = dot3(oc, oc) - rad * rad;
      const disc = b * b - c;
      if (disc < 0) return null;
      const t = -b - Math.sqrt(disc);
      if (t <= 0.01) return null;
      const hp = [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t];
      return { t, n: norm3(sub3(hp, center)) };
    }

    // Scene primitives:
    // 1. Zebra cube (left-front)
    const cubeMin = [-2.05, 0.0, -0.35];
    const cubeMax = [-0.35, 1.70, 1.35];
    // 2. Foreground parallel slab (right-front, SAME normal (0,0,-1) as back wall!)
    const slabMin = [0.55, 0.0, 0.25];
    const slabMax = [1.85, 1.55, 0.55];
    // 3. Back parallel wall (z = 3.85, normal (0,0,-1))
    const wallMin = [-3.6, 0.0, 3.85];
    const wallMax = [3.6, 3.15, 4.25];
    // 4. Smooth sphere (center-back)
    const sphC = [0.05, 1.45, 2.35];
    const sphR = 0.68;

    function inShadow(p) {
      const ro = [p[0] + lightDir[0] * 0.02, p[1] + lightDir[1] * 0.02, p[2] + lightDir[2] * 0.02];
      if (hitBox(ro, lightDir, cubeMin, cubeMax)) return true;
      if (hitBox(ro, lightDir, slabMin, slabMax)) return true;
      if (hitSphere(ro, lightDir, sphC, sphR)) return true;
      return false;
    }

    for (let py = 0; py < h; py++) {
      const ndcY = 1 - ((py + 0.5) / h) * 2;
      for (let px = 0; px < w; px++) {
        const ndcX = ((px + 0.5) / w) * 2 - 1;
        const rd = norm3([
          fwd[0] + right[0] * ndcX * aspect * tanHalfFov + up[0] * ndcY * tanHalfFov,
          fwd[1] + right[1] * ndcX * aspect * tanHalfFov + up[1] * ndcY * tanHalfFov,
          fwd[2] + right[2] * ndcX * aspect * tanHalfFov + up[2] * ndcY * tanHalfFov
        ]);

        let bestT = 1e9;
        let bestN = [0, 0, -1];
        let bestId = 0; // 0 sky, 1 floor, 2 cube, 3 slab, 4 wall, 5 sphere

        // Floor y = 0
        if (rd[1] < -1e-4) {
          const tf = (0 - camPos[1]) / rd[1];
          if (tf > 0.01 && tf < bestT) {
            const hz = camPos[2] + rd[2] * tf;
            if (hz < 4.5 && hz > -4.5) {
              bestT = tf;
              bestN = [0, 1, 0];
              bestId = 1;
            }
          }
        }

        const hc = hitBox(camPos, rd, cubeMin, cubeMax);
        if (hc && hc.t < bestT) { bestT = hc.t; bestN = hc.n; bestId = 2; }

        const hs = hitBox(camPos, rd, slabMin, slabMax);
        if (hs && hs.t < bestT) { bestT = hs.t; bestN = hs.n; bestId = 3; }

        const hw = hitBox(camPos, rd, wallMin, wallMax);
        if (hw && hw.t < bestT) { bestT = hw.t; bestN = hw.n; bestId = 4; }

        const hsp = hitSphere(camPos, rd, sphC, sphR);
        if (hsp && hsp.t < bestT) { bestT = hsp.t; bestN = hsp.n; bestId = 5; }

        const idx = py * w + px;
        let r = 0.14, g = 0.18, b = 0.25;
        let linD = 1.0;

        if (bestId === 0) {
          const skyT = clamp01((ndcY + 0.3) * 0.8);
          r = 0.17 * (1 - skyT) + 0.10 * skyT;
          g = 0.23 * (1 - skyT) + 0.15 * skyT;
          b = 0.32 * (1 - skyT) + 0.24 * skyT;
          linD = 1.0;
          bestN = [0, 0, 0];
        } else {
          const hp = [camPos[0] + rd[0] * bestT, camPos[1] + rd[1] * bestT, camPos[2] + rd[2] * bestT];
          // True vertical depth along camera forward
          const eyeZ = dot3(sub3(hp, camPos), fwd);
          linD = clamp01(eyeZ / farPlane);

          const ndl = Math.max(0.18, dot3(bestN, lightDir));
          const shad = inShadow(hp) ? 0.42 : 1.0;
          const lit = 0.32 + 0.68 * ndl * shad;

          if (bestId === 1) {
            // Subtle floor with sharp cast shadow contrast
            const tile = ((Math.floor(hp[0] * 1.4) + Math.floor(hp[2] * 1.4)) & 1) ? 0.56 : 0.48;
            r = tile * 0.92 * lit;
            g = tile * 0.95 * lit;
            b = tile * 1.00 * lit;
          } else if (bestId === 2) {
            // Zebra-striped cube! Bold high-contrast stripes so color Sobel fails loudly
            const stripeCoord = Math.abs(bestN[1]) > 0.5 ? (hp[0] + hp[2]) * 4.2 : (hp[0] + hp[1]) * 4.6;
            const stripe = Math.sin(stripeCoord * Math.PI) > 0 ? 1 : 0;
            const ar = stripe ? 0.93 : 0.16;
            const ag = stripe ? 0.90 : 0.18;
            const ab = stripe ? 0.84 : 0.22;
            r = ar * lit; g = ag * lit; b = ab * lit;
          } else if (bestId === 3) {
            // Foreground parallel slab (similar muted beige-gray to back wall so color contrast is low!)
            r = 0.67 * lit; g = 0.69 * lit; b = 0.72 * lit;
          } else if (bestId === 4) {
            // Back parallel wall (almost matching gray tone)
            r = 0.64 * lit; g = 0.66 * lit; b = 0.70 * lit;
          } else if (bestId === 5) {
            // Smooth warm sphere
            r = 0.82 * lit; g = 0.58 * lit; b = 0.42 * lit;
          }
        }

        colorBuf[idx * 3] = clamp01(r);
        colorBuf[idx * 3 + 1] = clamp01(g);
        colorBuf[idx * 3 + 2] = clamp01(b);
        depthBuf[idx] = linD;
        normBuf[idx * 3] = bestN[0];
        normBuf[idx * 3 + 1] = bestN[1];
        normBuf[idx * 3 + 2] = bestN[2];
      }
    }
    return { colorBuf, depthBuf, normBuf };
  }

  const sceneData = buildSceneBuffers(PW, PH);

  // Precompute Roberts depth-edge, normal-edge, and Sobel color-edge masks
  function computeEdgeMasks(data, w, h) {
    const depthEdge = new Uint8Array(w * h);
    const normEdge = new Uint8Array(w * h);
    const sobelEdge = new Float32Array(w * h);

    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      lum[i] = 0.2125 * data.colorBuf[i * 3] + 0.7154 * data.colorBuf[i * 3 + 1] + 0.0721 * data.colorBuf[i * 3 + 2];
    }

    function idxOf(x, y) {
      const cx = Math.max(0, Math.min(w - 1, x));
      const cy = Math.max(0, Math.min(h - 1, y));
      return cy * w + cx;
    }

    function checkPair(i1, i2) {
      const d1 = data.depthBuf[i1];
      const d2 = data.depthBuf[i2];
      const diffD = Math.abs(d1 - d2) * 1.0;
      const isDE = diffD >= 0.065 * Math.min(d1, d2) && Math.abs(d1 - d2) > 0.015;

      const nx = Math.abs(data.normBuf[i1 * 3] - data.normBuf[i2 * 3]);
      const ny = Math.abs(data.normBuf[i1 * 3 + 1] - data.normBuf[i2 * 3 + 1]);
      const nz = Math.abs(data.normBuf[i1 * 3 + 2] - data.normBuf[i2 * 3 + 2]);
      const isNE = (nx + ny + nz) >= 0.35;
      return { isDE, isNE };
    }

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const p1 = checkPair(idxOf(x + 1, y - 1), idxOf(x - 1, y + 1));
        const p2 = checkPair(idxOf(x - 1, y - 1), idxOf(x + 1, y + 1));
        depthEdge[i] = (p1.isDE || p2.isDE) ? 1 : 0;
        normEdge[i] = (p1.isNE || p2.isNE) ? 1 : 0;

        // 3x3 Sobel luminance
        const gx =
          -lum[idxOf(x - 1, y - 1)] + lum[idxOf(x + 1, y - 1)] +
          -2 * lum[idxOf(x - 1, y)] + 2 * lum[idxOf(x + 1, y)] +
          -lum[idxOf(x - 1, y + 1)] + lum[idxOf(x + 1, y + 1)];
        const gy =
          -lum[idxOf(x - 1, y - 1)] - 2 * lum[idxOf(x, y - 1)] - lum[idxOf(x + 1, y - 1)] +
          lum[idxOf(x - 1, y + 1)] + 2 * lum[idxOf(x, y + 1)] + lum[idxOf(x + 1, y + 1)];
        sobelEdge[i] = clamp01((Math.abs(gx) + Math.abs(gy)) * 1.15);
      }
    }
    return { depthEdge, normEdge, sobelEdge };
  }

  const edgeMasks = computeEdgeMasks(sceneData, PW, PH);

  let trioMode = 'both'; // both | depth | normal | sobel
  let midMode = 'mask';  // mask | depth | normal

  function renderTrio() {
    if (!trioCanvas) return;
    const ctx = trioCanvas.getContext('2d');
    const gap = 16;
    const padX = 14;
    const padY = 15;

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, trioCanvas.width, trioCanvas.height);

    const imgL = ctx.createImageData(PW, PH);
    const imgM = ctx.createImageData(PW, PH);
    const imgR = ctx.createImageData(PW, PH);

    for (let i = 0; i < PW * PH; i++) {
      const sr = sceneData.colorBuf[i * 3];
      const sg = sceneData.colorBuf[i * 3 + 1];
      const sb = sceneData.colorBuf[i * 3 + 2];

      // Left: original scene
      imgL.data[i * 4] = Math.round(sr * 255);
      imgL.data[i * 4 + 1] = Math.round(sg * 255);
      imgL.data[i * 4 + 2] = Math.round(sb * 255);
      imgL.data[i * 4 + 3] = 255;

      // Middle: mask / depth / normal
      const de = edgeMasks.depthEdge[i];
      const ne = edgeMasks.normEdge[i];
      const se = edgeMasks.sobelEdge[i];

      let mr = 14, mg = 17, mb = 23;
      if (trioMode === 'sobel' && midMode === 'mask') {
        const v = Math.round(se * 255);
        mr = Math.round(v * 0.98); mg = Math.round(v * 0.72); mb = Math.round(v * 0.25);
      } else if (midMode === 'depth') {
        const v = Math.round(sceneData.depthBuf[i] * 255);
        mr = v; mg = v; mb = v;
      } else if (midMode === 'normal') {
        const nx = sceneData.normBuf[i * 3];
        const ny = sceneData.normBuf[i * 3 + 1];
        const nz = sceneData.normBuf[i * 3 + 2];
        if (nx === 0 && ny === 0 && nz === 0) {
          mr = 18; mg = 22; mb = 30;
        } else {
          mr = Math.round((nx * 0.5 + 0.5) * 255);
          mg = Math.round((ny * 0.5 + 0.5) * 255);
          mb = Math.round((nz * 0.5 + 0.5) * 255);
        }
      } else {
        // Dual-color edge mask respecting active mode
        const showD = (trioMode === 'both' || trioMode === 'depth') && de;
        const showN = (trioMode === 'both' || trioMode === 'normal') && ne;
        if (showD && showN) { mr = 167; mg = 139; mb = 250; }
        else if (showD) { mr = 248; mg = 113; mb = 113; }
        else if (showN) { mr = 56; mg = 189; mb = 248; }
      }
      imgM.data[i * 4] = mr;
      imgM.data[i * 4 + 1] = mg;
      imgM.data[i * 4 + 2] = mb;
      imgM.data[i * 4 + 3] = 255;

      // Right: composited edge output
      let eStrength = 0;
      if (trioMode === 'both') eStrength = (de || ne) ? 1 : 0;
      else if (trioMode === 'depth') eStrength = de ? 1 : 0;
      else if (trioMode === 'normal') eStrength = ne ? 1 : 0;
      else if (trioMode === 'sobel') eStrength = se > 0.28 ? clamp01(se * 1.2) : 0;

      const er = 0.06, eg = 0.07, eb = 0.10;
      const rr = sr * (1 - eStrength) + er * eStrength;
      const rg = sg * (1 - eStrength) + eg * eStrength;
      const rb = sb * (1 - eStrength) + eb * eStrength;

      imgR.data[i * 4] = Math.round(rr * 255);
      imgR.data[i * 4 + 1] = Math.round(rg * 255);
      imgR.data[i * 4 + 2] = Math.round(rb * 255);
      imgR.data[i * 4 + 3] = 255;
    }

    const x1 = padX;
    const x2 = padX + PW + gap;
    const x3 = padX + (PW + gap) * 2;
    ctx.putImageData(imgL, x1, padY);
    ctx.putImageData(imgM, x2, padY);
    ctx.putImageData(imgR, x3, padY);

    // Subtle panel borders & callout tags on left/middle
    ctx.strokeStyle = C.lineStrong;
    ctx.lineWidth = 1;
    [x1, x2, x3].forEach(x => ctx.strokeRect(x + 0.5, padY + 0.5, PW - 1, PH - 1));

    // Tiny legend pill on middle panel
    ctx.fillStyle = 'rgba(9, 11, 14, 0.82)';
    ctx.fillRect(x2 + 8, padY + PH - 28, PW - 16, 20);
    ctx.font = '600 11px Inter, "Microsoft YaHei UI", sans-serif';
    ctx.fillStyle = C.ink2;
    if (midMode === 'depth') {
      ctx.fillText('黑 = 近 (d 趋近 0)   →   白 = 远/天空 (d = 1)', x2 + 16, padY + PH - 14);
    } else if (midMode === 'normal') {
      ctx.fillText('绿 = 顶面(0,1,0) · 橄榄黄 = 正面/墙(0,0,-1) · 橙红 = 右面(1,0,0)', x2 + 10, padY + PH - 14);
    } else if (trioMode === 'sobel') {
      ctx.fillText('琥珀色 = 亮度梯度（斑马纹与地面影子全被误描）', x2 + 14, padY + PH - 14);
    } else {
      ctx.fillStyle = C.depth; ctx.fillText('■ 仅深度抓到', x2 + 14, padY + PH - 14);
      ctx.fillStyle = C.normal; ctx.fillText('■ 仅法线抓到', x2 + 108, padY + PH - 14);
      ctx.fillStyle = C.edge; ctx.fillText('■ 双重抓到', x2 + 202, padY + PH - 14);
    }

    // Update labels & explanation strip
    const midNames = {
      mask: trioMode === 'sobel' ? '② 中间产物 · 亮度 Sobel 梯度图' : '② 中间产物 · 双色边缘遮罩',
      depth: '② 中间产物 · 线性深度图 (Linear01Depth)',
      normal: '② 中间产物 · 世界空间法线图'
    };
    const rightNames = {
      both: '③ 加上后 · 深度 + 法线合并（干净结构线）',
      depth: '③ 加上后 · 仅深度（立方体内部折棱消失！）',
      normal: '③ 加上后 · 仅法线（右前方平行板外框消失！）',
      sobel: '③ 加上后 · 颜色 Sobel（条纹与阴影全画花！）'
    };
    trioLabelM.textContent = midNames[midMode];
    trioLabelR.textContent = rightNames[trioMode];

    const msgs = {
      both: '<strong>深度 + 法线合并：</strong>斑马花纹和地面阴影彻底消失！<span class="v-normal">法线</span>稳稳画出左侧立方体顶面↔正面的内部折棱，<span class="v-depth">深度</span>稳稳画出右前方灰色平行板与后方灰墙的遮挡外框，中间光滑圆球也只留干净外圈。',
      depth: '<strong>仅用深度（反例）：</strong>右前方平行板和圆球的外轮廓还在，但盯住<strong>左侧斑马立方体</strong>——顶面和正面交界处深度几乎连续，所有内部折棱全部消失！',
      normal: '<strong>仅用法线（反例）：</strong>左侧立方体内部折棱很清晰，但盯住<strong>右前方灰色平行板</strong>——它与背后灰墙朝向完全相同 <code>(0,0,-1)</code>，遮挡外轮廓直接丢了大半！',
      sobel: '<strong>对比第 12 章亮度 Sobel：</strong>只看像素明暗分不清花纹、影子和真轮廓——斑马立方体被画成一团乱线，地上投影也被描黑，而右前方与后墙颜色接近的平行板反而几乎漏描。'
    };
    trioStatus.innerHTML = msgs[trioMode];
  }

  document.querySelectorAll('[data-trio-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      trioMode = btn.dataset.trioMode;
      document.querySelectorAll('[data-trio-mode]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderTrio();
    });
  });
  document.querySelectorAll('[data-mid-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      midMode = btn.dataset.midMode;
      document.querySelectorAll('[data-mid-mode]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderTrio();
    });
  });
  renderTrio();

  /* =========================================================================
     1B. Real Interactive 3D Three.js Viewport (Lab 1B)
     ========================================================================= */
  const vpEl = document.getElementById('threeViewport');
  const vp3dStatus = document.getElementById('vp3dStatus');
  let vp3dMode = 'scene';

  function initThreeViewport() {
    if (!vpEl || !window.ShadowLabThree) return;
    try {
      const { THREE, OrbitControls } = window.ShadowLabThree;
      const w = vpEl.clientWidth || 960;
      const h = vpEl.clientHeight || 360;

      const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);
      renderer.setClearColor(0x090b0e, 1);
      vpEl.insertBefore(renderer.domElement, vpEl.firstChild);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 40);
      camera.position.set(1.6, 3.1, 6.2);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(0.0, 1.0, 0.2);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.maxDistance = 15;
      controls.minDistance = 2.4;
      controls.update();

      // Lights
      scene.add(new THREE.AmbientLight(0xdbeafe, 0.55));
      const dirLight = new THREE.DirectionalLight(0xffffff, 1.05);
      dirLight.position.set(-4, 7, 5);
      scene.add(dirLight);

      // Zebra canvas texture for cube
      const zCan = document.createElement('canvas');
      zCan.width = 256; zCan.height = 256;
      const zCtx = zCan.getContext('2d');
      zCtx.fillStyle = '#ece8df';
      zCtx.fillRect(0, 0, 256, 256);
      zCtx.fillStyle = '#242933';
      for (let i = -256; i < 512; i += 44) {
        zCtx.beginPath();
        zCtx.moveTo(i, 0); zCtx.lineTo(i + 22, 0);
        zCtx.lineTo(i - 234, 256); zCtx.lineTo(i - 256, 256);
        zCtx.closePath(); zCtx.fill();
      }
      const zebraTex = new THREE.CanvasTexture(zCan);
      zebraTex.wrapS = THREE.RepeatWrapping;
      zebraTex.wrapT = THREE.RepeatWrapping;

      // Custom World Normal & Camera Linear Depth ShaderMaterials
      const matNormalWS = new THREE.ShaderMaterial({
        vertexShader: `
          varying vec3 vNormalWS;
          void main() {
            vNormalWS = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vNormalWS;
          void main() {
            vec3 n = normalize(vNormalWS);
            // 对齐 Unity 左手系约定：朝向镜头的正面与后墙对应 (0, 0, -1) -> RGB(0.5, 0.5, 0.0) 橄榄黄
            vec3 col = vec3(n.x, n.y, -n.z) * 0.5 + 0.5;
            gl_FragColor = vec4(col, 1.0);
          }
        `
      });

      const matLinearDepth = new THREE.ShaderMaterial({
        uniforms: { uFar: { value: 14.0 } },
        vertexShader: `
          varying float vEyeZ;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vEyeZ = -mvPos.z;
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform float uFar;
          varying float vEyeZ;
          void main() {
            float d = clamp(vEyeZ / uFar, 0.0, 1.0);
            gl_FragColor = vec4(vec3(d), 1.0);
          }
        `
      });

      // Meshes with stored default materials
      const sceneMeshes = [];
      function addMesh(geo, mat, pos) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(pos[0], pos[1], pos[2]);
        m.userData.sceneMat = mat;
        scene.add(m);
        sceneMeshes.push(m);
        return m;
      }

      // Floor
      const floorGeo = new THREE.PlaneGeometry(11, 9);
      floorGeo.rotateX(-Math.PI / 2);
      addMesh(floorGeo, new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.9 }), [0, 0, 0.2]);
      const grid = new THREE.GridHelper(10, 10, 0x353e4d, 0x1c212a);
      grid.position.set(0, 0.01, 0.2);
      scene.add(grid);

      // Zebra Cube (left-front)
      addMesh(
        new THREE.BoxGeometry(1.7, 1.7, 1.7),
        new THREE.MeshStandardMaterial({ map: zebraTex, roughness: 0.65 }),
        [-1.35, 0.85, 0.85]
      );

      // Foreground parallel slab (right-front, normal facing +Z toward camera here = scene front)
      addMesh(
        new THREE.BoxGeometry(1.35, 1.6, 0.3),
        new THREE.MeshStandardMaterial({ color: 0x9aa3b2, roughness: 0.75 }),
        [1.15, 0.8, 1.0]
      );

      // Back parallel wall (behind both, same front normal!)
      addMesh(
        new THREE.BoxGeometry(6.8, 3.0, 0.3),
        new THREE.MeshStandardMaterial({ color: 0x8d97a6, roughness: 0.85 }),
        [0.0, 1.5, -2.0]
      );

      // Smooth sphere
      addMesh(
        new THREE.SphereGeometry(0.68, 28, 20),
        new THREE.MeshStandardMaterial({ color: 0xd4956a, roughness: 0.45 }),
        [0.05, 1.35, -0.5]
      );

      // 3D Normal Arrows Group (visible in scene mode)
      const arrows = new THREE.Group();
      const arrowTop = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1.35, 1.72, 0.85), 1.05, 0x34d399, 0.26, 0.16);
      const arrowFront = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1.35, 0.85, 1.72), 1.05, 0x38bdf8, 0.26, 0.16);
      const arrowRight = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(-0.48, 0.85, 0.85), 0.95, 0xf87171, 0.24, 0.15);
      const arrowSlab = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1.15, 0.85, 1.18), 1.0, 0x38bdf8, 0.24, 0.15);
      const arrowWall = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(2.2, 1.7, -1.82), 1.0, 0x38bdf8, 0.24, 0.15);
      arrows.add(arrowTop, arrowFront, arrowRight, arrowSlab, arrowWall);
      scene.add(arrows);

      function apply3DMode(mode) {
        vp3dMode = mode;
        arrows.visible = (mode === 'scene');
        grid.visible = (mode === 'scene');
        sceneMeshes.forEach(m => {
          if (mode === 'scene') m.material = m.userData.sceneMat;
          else if (mode === 'normal') m.material = matNormalWS;
          else m.material = matLinearDepth;
        });
        const msgs = {
          scene: '<strong>3D 实景 + 法线箭头：</strong>左侧斑马立方体顶面（绿箭）和正面（蓝箭）夹角 <code>90°</code>；右侧平行灰板和背后灰墙的蓝色箭头指向<strong>完全一致</strong>，但前后隔开一大截距离。',
          normal: '<strong>世界空间法线着色视图：</strong>整张图彻底无视黑白斑马条纹！同一个平面颜色绝对均匀（顶面绿、右面橙红、正面橄榄黄），只在立方体折棱处发生剧烈色变；注意右侧灰板与后墙朝向同为 <code>(0,0,-1)</code>、呈现完全相同的橄榄黄色，所以单靠法线分不出它俩的遮挡轮廓。',
          depth: '<strong>相机垂直深度灰度视图（Linear01Depth）：</strong>越近越黑、越远越白。此时右侧灰板（偏黑）与背后灰墙（偏灰白）边界一目了然，但立方体顶面和正面在折棱处灰度平滑衔接，单靠深度抓不到内部折棱。'
        };
        vp3dStatus.innerHTML = msgs[mode];
        renderer.render(scene, camera);
      }

      document.querySelectorAll('[data-vp3d]').forEach(btn => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('[data-vp3d]').forEach(b => b.classList.toggle('is-active', b === btn));
          apply3DMode(btn.dataset.vp3d);
        });
      });

      controls.addEventListener('change', () => renderer.render(scene, camera));
      window.addEventListener('resize', () => {
        const nw = vpEl.clientWidth || 720;
        const nh = vpEl.clientHeight || 340;
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
        renderer.render(scene, camera);
      });

      apply3DMode('scene');
    } catch (e) {
      vp3dStatus.textContent = '当前浏览器环境未开启 WebGL，3D 交互视口已静默回退；上方三联实时画布与下方全部 2D 推导实验均可正常交互。';
    }
  }
  initThreeViewport();

  /* =========================================================================
     2. Lab 2: Side-view Cross Section + 7-pixel Vertical 1D Slice
     ========================================================================= */
  const sliceSideCanvas = document.getElementById('sliceSideCanvas');
  const sliceRowsEl = document.getElementById('sliceRows');
  const sliceStatus = document.getElementById('sliceStatus');
  const inSliceSensD = document.getElementById('inSliceSensD');
  const inSliceSensN = document.getElementById('inSliceSensN');
  const outSliceSensD = document.getElementById('outSliceSensD');
  const outSliceSensN = document.getElementById('outSliceSensN');

  const SLICE_PIXELS = [
    { id: 1, surf: '立方体顶面', z: 20, d: 0.20, n: [0, 1, 0], icon: '↑ 朝上' },
    { id: 2, surf: '立方体顶面', z: 20, d: 0.20, n: [0, 1, 0], icon: '↑ 朝上' },
    { id: 3, surf: '立方体正面', z: 20, d: 0.20, n: [0, 0, -1], icon: '⊙ 朝前' },
    { id: 4, surf: '立方体正面', z: 20, d: 0.20, n: [0, 0, -1], icon: '⊙ 朝前' },
    { id: 5, surf: '后方平行墙', z: 50, d: 0.50, n: [0, 0, -1], icon: '⊙ 朝前' },
    { id: 6, surf: '后方平行墙', z: 50, d: 0.50, n: [0, 0, -1], icon: '⊙ 朝前' },
    { id: 7, surf: '后方平行墙', z: 50, d: 0.50, n: [0, 0, -1], icon: '⊙ 朝前' }
  ];

  function renderSlice() {
    const sensD = parseFloat(inSliceSensD.value);
    const sensN = parseFloat(inSliceSensN.value);
    outSliceSensD.textContent = sensD.toFixed(1);
    outSliceSensN.textContent = sensN.toFixed(1);

    // Compute boundary alarm between pixel i-1 and i (marked on lower pixel of transition)
    const results = SLICE_PIXELS.map((p, idx) => {
      if (idx === 0) return { p, dAlarm: false, nAlarm: false };
      const prev = SLICE_PIXELS[idx - 1];
      const diffD = Math.abs(prev.d - p.d) * sensD;
      const dAlarm = diffD >= 0.1 * prev.d && sensD > 0;
      const diffN = (Math.abs(prev.n[0] - p.n[0]) + Math.abs(prev.n[1] - p.n[1]) + Math.abs(prev.n[2] - p.n[2])) * sensN;
      const nAlarm = diffN >= 0.1 && sensN > 0;
      return { p, dAlarm, nAlarm };
    });

    sliceRowsEl.innerHTML = results.map(r => {
      const isEdge = r.dAlarm || r.nAlarm;
      const dBadge = r.dAlarm ? '<span class="pill on-depth">深度报警</span>' : '<span class="pill off">深度稳</span>';
      const nBadge = r.nAlarm ? '<span class="pill on-normal">法线报警</span>' : '<span class="pill off">法线稳</span>';
      const outBadge = isEdge ? '<span class="pill on-edge">描黑边</span>' : '<span class="pill on-ok">留原画</span>';
      return `
        <div class="slice-row ${isEdge ? 'is-edge' : ''}">
          <strong>第 ${r.p.id} 格</strong>
          <span>${r.p.z} m</span>
          <span>${r.p.icon}</span>
          <span style="display:flex;gap:5px;flex-wrap:wrap;">${dBadge}${nBadge}</span>
          <span>${outBadge}</span>
        </div>
      `;
    }).join('');

    // Draw side-view cross-section canvas
    const ctx = setupHiDPI(sliceSideCanvas, 440, 340);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 440, 340);

    ctx.font = '600 12px Inter, "Microsoft YaHei UI", sans-serif';
    ctx.fillStyle = C.muted;
    ctx.fillText('侧视剖面（自上而下竖向切过 7 格像素）', 14, 22);

    // Camera at upper-left (tip = 44, 72) with strictly monotonic ray slopes k1 < k2 < k3 < k4 < k_bot < k5 < k6 < k7
    const camX = 38, camY = 72;
    ctx.fillStyle = C.accentHi;
    ctx.beginPath();
    ctx.moveTo(camX - 18, camY); ctx.lineTo(camX + 6, camY - 12); ctx.lineTo(camX + 6, camY + 12); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.ink2;
    ctx.fillText('相机(俯看)', 10, 102);

    // Floating cube: top (156,92)->(220,92), front (156,92)->(156,148); k_bot = (148-72)/(156-44) = 0.679
    const cubeX = 156;
    const cubeTopY = 92;
    const cubeBotY = 148;
    const cubeW = 64;
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = C.accentHi;
    ctx.lineWidth = 1.6;
    ctx.fillRect(cubeX, cubeTopY, cubeW, cubeBotY - cubeTopY);
    ctx.strokeRect(cubeX, cubeTopY, cubeW, cubeBotY - cubeTopY);

    // Top face highlight
    ctx.strokeStyle = C.ok;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cubeX, cubeTopY); ctx.lineTo(cubeX + cubeW, cubeTopY); ctx.stroke();
    drawArrow2D(ctx, cubeX + cubeW * 0.5, cubeTopY, cubeX + cubeW * 0.5, cubeTopY - 34, C.ok, 2.2, 7);
    ctx.fillStyle = C.ok;
    ctx.fillText('顶面 ↑ (20m)', cubeX + cubeW * 0.5 + 8, cubeTopY - 22);

    // Front face highlight
    ctx.strokeStyle = C.normal;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cubeX, cubeTopY); ctx.lineTo(cubeX, cubeBotY); ctx.stroke();
    drawArrow2D(ctx, cubeX, 122, cubeX - 28, 122, C.normal, 2.2, 7);
    ctx.fillStyle = C.normal;
    ctx.fillText('正面 ⊙ (20m)', 14, 152);

    // Back parallel wall at 50m (wallX = 330; grazing ray from cube bottom hits wall at y = 266)
    const wallX = 330;
    ctx.fillStyle = '#242b38';
    ctx.strokeStyle = C.depth;
    ctx.lineWidth = 2.4;
    ctx.fillRect(wallX, 50, 18, 276);
    ctx.strokeRect(wallX, 50, 18, 276);
    drawArrow2D(ctx, wallX, 174, wallX - 34, 174, C.normal, 2.2, 7);
    ctx.fillStyle = C.ink2;
    ctx.fillText('后方平行墙', 246, 154);
    ctx.fillStyle = C.depth;
    ctx.fillText('50m · 朝向 ⊙', 246, 198);

    // Vertical scanline rays for 7 pixels: k1=0.119, k2=0.152, k3=0.321, k4=0.589 < k_bot=0.679 < k5=0.706, k6=0.776, k7=0.846
    const rayTargets = [
      [212, 92], [176, 92],
      [156, 108], [156, 138],
      [wallX, 274], [wallX, 294], [wallX, 314]
    ];
    rayTargets.forEach((pt, i) => {
      const hitFold = i === 2 && results[2].nAlarm;
      const hitCliff = i === 4 && results[4].dAlarm;
      ctx.strokeStyle = hitFold ? C.normal : (hitCliff ? C.depth : 'rgba(130, 141, 158, 0.36)');
      ctx.lineWidth = (hitFold || hitCliff) ? 2.2 : 1;
      ctx.setLineDash((hitFold || hitCliff) ? [] : [3, 3]);
      ctx.beginPath();
      ctx.moveTo(camX + 6, camY);
      ctx.lineTo(pt[0], pt[1]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = hitFold ? C.normal : (hitCliff ? C.depth : C.ink2);
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], (hitFold || hitCliff) ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '700 10.5px Cascadia Mono, monospace';
      if (i < 2) {
        ctx.fillText(String(i + 1), pt[0] - 3, pt[1] - 9);
      } else if (i < 4) {
        ctx.fillText(String(i + 1), pt[0] + 8, pt[1] + 4);
      } else {
        ctx.fillText(String(i + 1), pt[0] + 24, pt[1] + 4);
      }
    });

    // Callout badges placed cleanly in empty lower-left space below all 7 rays
    if (results[2].nAlarm) {
      ctx.fillStyle = C.normal;
      ctx.font = '700 11px Inter, sans-serif';
      ctx.fillText('2→3 折棱：法线亮蓝灯', 14, 184);
    }
    if (results[4].dAlarm) {
      ctx.fillStyle = C.depth;
      ctx.font = '700 11px Inter, sans-serif';
      ctx.fillText('4→5 遮挡：深度亮红灯 (+30m)', 14, 246);
    }

    const foldOn = results[2].nAlarm;
    const cliffOn = results[4].dAlarm;
    if (foldOn && cliffOn) {
      sliceStatus.innerHTML = '<strong>双通道互补正常：</strong>第 2→3 格跨过立方体内部折棱（深度差 <code>0 m</code>、朝向拐 <code>90°</code>）由<span class="v-normal">法线</span>抓住；第 4→5 格跨过盒底与后墙遮挡（朝向同为 <code>⊙</code>、深度跳 <code>+30 m</code>）由<span class="v-depth">深度</span>抓住。';
    } else if (!foldOn && cliffOn) {
      sliceStatus.innerHTML = '<strong>法线已关闭（灵敏度 = 0）：</strong>第 2→3 格的立方体内部折棱蓝灯彻底熄灭，只剩下第 4→5 格的深度遮挡轮廓！';
    } else if (foldOn && !cliffOn) {
      sliceStatus.innerHTML = '<strong>深度已关闭（灵敏度 = 0）：</strong>第 4→5 格的前后遮挡轮廓红灯彻底熄灭，只剩下第 2→3 格的立方体内部折棱！';
    } else {
      sliceStatus.innerHTML = '<strong>两个灵敏度都为 0：</strong>所有差值被乘成 <code>0</code>，全屏不再触发任何描边。';
    }
  }

  inSliceSensD.addEventListener('input', renderSlice);
  inSliceSensN.addEventListener('input', renderSlice);
  renderSlice();

  /* =========================================================================
     3. Lab 3: Roberts Cross 4-Corner Grid & SampleDistance
     ========================================================================= */
  const robertsCanvas = document.getElementById('robertsCanvas');
  const robertsReadout = document.getElementById('robertsReadout');
  const robertsFormulaVals = document.getElementById('robertsFormulaVals');
  const inRobDist = document.getElementById('inRobDist');
  const outRobDist = document.getElementById('outRobDist');
  let robAngle = 'vert';

  function renderRoberts() {
    const dist = parseFloat(inRobDist.value);
    outRobDist.textContent = dist.toFixed(1);

    const uv0 = [0.500, 0.500];
    const tx = 0.001, ty = 0.002;
    const uv1 = [uv0[0] + tx * dist, uv0[1] + ty * dist];
    const uv2 = [uv0[0] - tx * dist, uv0[1] - ty * dist];
    const uv3 = [uv0[0] - tx * dist, uv0[1] + ty * dist];
    const uv4 = [uv0[0] + tx * dist, uv0[1] - ty * dist];

    robertsFormulaVals.innerHTML = `
      <span class="f-label">固定试算值代入（_SampleDistance = ${dist.toFixed(1)}）</span>
      uv1 = (${uv1[0].toFixed(4)}, ${uv1[1].toFixed(4)}) （右上）<br/>
      uv2 = (${uv2[0].toFixed(4)}, ${uv2[1].toFixed(4)}) （左下）<br/>
      uv3 = (${uv3[0].toFixed(4)}, ${uv3[1].toFixed(4)}) （左上）<br/>
      uv4 = (${uv4[0].toFixed(4)}, ${uv4[1].toFixed(4)}) （右下）
    `;

    // Side evaluation for each corner (+1 = bright/face A, -1 = dark/face B)
    function sideOf(dx, dy) {
      if (robAngle === 'vert') return dx > 0 ? 1 : -1;
      if (robAngle === 'horiz') return dy > 0 ? 1 : -1;
      // 45 deg diagonal along uv1 (+1,+1) <-> uv2 (-1,-1) shifted slightly so uv1 & uv2 sit on same side
      return (dy - dx) > 0.25 ? 1 : -1;
    }

    const s1 = sideOf(1, 1), s2 = sideOf(-1, -1), s3 = sideOf(-1, 1), s4 = sideOf(1, -1);
    const diag1Cross = s1 !== s2;
    const diag2Cross = s3 !== s4;

    const ctx = setupHiDPI(robertsCanvas, 520, 320);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 520, 320);

    const cx = 260, cy = 160, cell = 38;

    // Draw background two-sided region & shaded outline trigger band
    ctx.save();
    ctx.beginPath();
    ctx.rect(24, 18, 472, 284);
    ctx.clip();

    ctx.fillStyle = 'rgba(56, 189, 248, 0.11)';
    if (robAngle === 'vert') {
      ctx.fillRect(cx, 18, 260, 284);
      // Outline band width proportional to dist
      ctx.fillStyle = 'rgba(167, 139, 250, 0.16)';
      ctx.fillRect(cx - dist * cell, 18, dist * cell * 2, 284);
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, 18); ctx.lineTo(cx, 302); ctx.stroke();
    } else if (robAngle === 'horiz') {
      ctx.fillRect(24, 18, 472, cy - 18);
      ctx.fillStyle = 'rgba(167, 139, 250, 0.16)';
      ctx.fillRect(24, cy - dist * cell, 472, dist * cell * 2);
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(24, cy); ctx.lineTo(496, cy); ctx.stroke();
    } else {
      // 45 deg diagonal: y_canvas = cy - (x - cx) - 10
      const shift = -10;
      ctx.beginPath();
      ctx.moveTo(24, 18);
      ctx.lineTo(496, 18);
      ctx.lineTo(24, cy + (cx - 24) + shift);
      ctx.closePath();
      ctx.fill();

      // Band along diagonal
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.22)';
      ctx.lineWidth = dist * cell * 1.45;
      ctx.beginPath();
      ctx.moveTo(cx - 220, cy + 220 + shift);
      ctx.lineTo(cx + 220, cy - 220 + shift);
      ctx.stroke();

      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 220, cy + 220 + shift);
      ctx.lineTo(cx + 220, cy - 220 + shift);
      ctx.stroke();
    }

    // Pixel grid lines
    ctx.strokeStyle = 'rgba(130, 141, 158, 0.22)';
    ctx.lineWidth = 1;
    for (let gx = cx % cell; gx < 496; gx += cell) {
      ctx.beginPath(); ctx.moveTo(gx, 18); ctx.lineTo(gx, 302); ctx.stroke();
    }
    for (let gy = cy % cell; gy < 302; gy += cell) {
      ctx.beginPath(); ctx.moveTo(24, gy); ctx.lineTo(496, gy); ctx.stroke();
    }
    ctx.restore();

    // Border frame
    ctx.strokeStyle = C.lineStrong;
    ctx.strokeRect(24.5, 18.5, 471, 283);

    // 4 Roberts corner points (note canvas Y goes down, UV Y goes up!)
    const off = dist * cell;
    const p1 = [cx + off, cy - off]; // TR (+1,+1)
    const p2 = [cx - off, cy + off]; // BL (-1,-1)
    const p3 = [cx - off, cy - off]; // TL (-1,+1)
    const p4 = [cx + off, cy + off]; // BR (+1,-1)

    // Diagonals
    ctx.lineWidth = diag1Cross ? 3.2 : 2;
    ctx.strokeStyle = diag1Cross ? C.warn : 'rgba(251, 191, 36, 0.35)';
    ctx.setLineDash(diag1Cross ? [] : [5, 4]);
    ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();

    ctx.lineWidth = diag2Cross ? 3.2 : 2;
    ctx.strokeStyle = diag2Cross ? C.ok : 'rgba(52, 211, 153, 0.35)';
    ctx.setLineDash(diag2Cross ? [] : [5, 4]);
    ctx.beginPath(); ctx.moveTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]); ctx.stroke();
    ctx.setLineDash([]);

    // Center point
    ctx.fillStyle = C.ink;
    ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = '600 11px Cascadia Mono, monospace';
    ctx.fillStyle = C.ink;
    ctx.fillText('中心 viewportUV', cx + 8, cy + 4);

    // Corner markers
    const pts = [
      { p: p1, name: 'uv1 (+1,+1)', col: C.warn, ox: 8, oy: -6 },
      { p: p2, name: 'uv2 (-1,-1)', col: C.warn, ox: -84, oy: 16 },
      { p: p3, name: 'uv3 (-1,+1)', col: C.ok, ox: -84, oy: -6 },
      { p: p4, name: 'uv4 (+1,-1)', col: C.ok, ox: 8, oy: 16 }
    ];
    pts.forEach(item => {
      ctx.fillStyle = item.col;
      ctx.beginPath(); ctx.arc(item.p[0], item.p[1], 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = C.bg; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = item.col;
      ctx.fillText(item.name, Math.max(30, Math.min(402, item.p[0] + item.ox)), Math.max(32, Math.min(294, item.p[1] + item.oy)));
    });

    // Legend
    ctx.fillStyle = 'rgba(9, 11, 14, 0.85)';
    ctx.fillRect(30, 24, 216, 22);
    ctx.fillStyle = C.edge;
    ctx.font = '600 11px Inter, sans-serif';
    ctx.fillText(`淡紫带 = 描边触发宽度（随步长 ${dist.toFixed(1)} 增宽）`, 36, 39);

    robertsReadout.innerHTML = `
      <div class="row-kv"><span class="k">每像素贴图采样次数</span><span class="v">4 深 + 4 法 = 8 次（比 Sobel 18 次省 56%）</span></div>
      <div class="row-kv"><span class="k">橙对角线 (uv1 ↔ uv2)</span><span class="v" style="color:${diag1Cross ? C.warn : C.muted}">${diag1Cross ? '跨过边界 → 报警 (0.0)' : '两端同侧 → 不报警 (1.0)'}</span></div>
      <div class="row-kv"><span class="k">绿对角线 (uv3 ↔ uv4)</span><span class="v" style="color:${diag2Cross ? C.ok : C.muted}">${diag2Cross ? '跨过边界 → 报警 (0.0)' : '两端同侧 → 不报警 (1.0)'}</span></div>
      <div class="row-kv"><span class="k">最终合并结果</span><span class="v" style="color:${(diag1Cross || diag2Cross) ? C.edge : C.ok}">${(diag1Cross || diag2Cross) ? '至少 1 条跨界 → 命中边缘！' : '未命中'}</span></div>
      <div class="row-kv"><span class="k">描边宽度</span><span class="v">约 ${(dist * 2).toFixed(1)} 像素宽（距边界 ≤ ${dist.toFixed(1)} 格均亮灯）</span></div>
    `;
  }

  document.querySelectorAll('[data-rob-angle]').forEach(btn => {
    btn.addEventListener('click', () => {
      robAngle = btn.dataset.robAngle;
      document.querySelectorAll('[data-rob-angle]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderRoberts();
    });
  });
  inRobDist.addEventListener('input', renderRoberts);
  renderRoberts();

  /* =========================================================================
     4A. Lab 4A: Dual Ruler rawDepth vs Linear01Depth
     ========================================================================= */
  const linDepthCanvas = document.getElementById('linDepthCanvas');
  const linDepthStatus = document.getElementById('linDepthStatus');
  const inZ2 = document.getElementById('inZ2');
  const outZ2 = document.getElementById('outZ2');
  let depthApi = 'gl';

  function rawDepthGL(z, near = 1, far = 100) {
    return (far / (far - near)) * (1 - near / z);
  }

  function renderLinDepth() {
    const z1 = 50;
    const z2 = parseFloat(inZ2.value);
    outZ2.textContent = `${z2.toFixed(0)} m`;

    const r1GL = rawDepthGL(z1);
    const r2GL = rawDepthGL(z2);
    const r1 = depthApi === 'gl' ? r1GL : 1 - r1GL;
    const r2 = depthApi === 'gl' ? r2GL : 1 - r2GL;
    const r2m = depthApi === 'gl' ? rawDepthGL(2) : 1 - rawDepthGL(2);

    const d1 = z1 / 100;
    const d2 = z2 / 100;
    const rawDiff = Math.abs(r2 - r1);
    const linDiff = Math.abs(d2 - d1);

    const ctx = setupHiDPI(linDepthCanvas, 1040, 250);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 1040, 250);

    const leftX = 70, rightX = 970, spanW = rightX - leftX;

    // Top ruler: rawDepth
    const yTop = 76;
    ctx.font = '700 13px Inter, "Microsoft YaHei UI", sans-serif';
    ctx.fillStyle = C.depth;
    ctx.fillText(
      depthApi === 'gl'
        ? '① 原始深度 rawDepth · OpenGL（近 0 → 远 1，近处 1 米吃掉一半刻度，远处严重挤扁）'
        : '① 原始深度 rawDepth_rev · DX11 Reversed-Z（近 1 → 远 0，方向相反且远处挤贴 0 附近）',
      leftX, 30
    );

    ctx.strokeStyle = C.lineStrong;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(leftX, yTop); ctx.lineTo(rightX, yTop); ctx.stroke();

    // Ticks 0..1
    ctx.font = '11px Cascadia Mono, monospace';
    for (let t = 0; t <= 10; t++) {
      const x = leftX + (t / 10) * spanW;
      ctx.strokeStyle = C.line; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, yTop - 6); ctx.lineTo(x, yTop + 6); ctx.stroke();
      ctx.fillStyle = C.muted;
      ctx.fillText((t / 10).toFixed(1), x - 9, yTop + 21);
    }

    const x2m = leftX + r2m * spanW;
    const xr1 = leftX + r1 * spanW;
    const xr2 = leftX + r2 * spanW;

    // 2m marker
    ctx.fillStyle = C.warn;
    ctx.beginPath(); ctx.arc(x2m, yTop, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(`2m (${r2m.toFixed(3)})`, x2m - 36, yTop - 14);

    // z1 & z2 on raw ruler
    ctx.fillStyle = C.depth;
    ctx.beginPath(); ctx.arc(xr1, yTop, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.edge;
    ctx.beginPath(); ctx.arc(xr2, yTop, 6, 0, Math.PI * 2); ctx.fill();

    // Raw diff callout
    const rawMid = (xr1 + xr2) * 0.5;
    const labelX = Math.max(leftX + 12, Math.min(rightX - 240, rawMid - 110));
    ctx.fillStyle = C.depth;
    ctx.font = '700 12px Cascadia Mono, monospace';
    ctx.fillText(`50m(${r1.toFixed(4)}) vs ${z2}m(${r2.toFixed(4)}) → 仅差 ${rawDiff.toFixed(4)}`, labelX, yTop - 30);

    // Bottom ruler: Linear01Depth
    const yBot = 186;
    ctx.font = '700 13px Inter, "Microsoft YaHei UI", sans-serif';
    ctx.fillStyle = C.ok;
    ctx.fillText('② 拉直后 Linear01Depth(rawDepth, _ZBufferParams) = z / far（两大平台完全一致的 0~1 均匀直尺）', leftX, 144);

    ctx.strokeStyle = C.ok;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(leftX, yBot); ctx.lineTo(rightX, yBot); ctx.stroke();

    ctx.font = '11px Cascadia Mono, monospace';
    for (let t = 0; t <= 10; t++) {
      const x = leftX + (t / 10) * spanW;
      ctx.strokeStyle = C.line; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, yBot - 6); ctx.lineTo(x, yBot + 6); ctx.stroke();
      ctx.fillStyle = C.muted;
      ctx.fillText((t / 10).toFixed(1), x - 9, yBot + 21);
    }

    const xl2m = leftX + 0.02 * spanW;
    const xl1 = leftX + d1 * spanW;
    const xl2 = leftX + d2 * spanW;

    // Highlight gap between d1 and d2
    ctx.fillStyle = 'rgba(52, 211, 153, 0.22)';
    ctx.fillRect(xl1, yBot - 11, xl2 - xl1, 22);

    ctx.fillStyle = C.warn;
    ctx.beginPath(); ctx.arc(xl2m, yBot, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText('2m(0.02)', xl2m - 12, yBot - 14);

    ctx.fillStyle = C.ok;
    ctx.beginPath(); ctx.arc(xl1, yBot, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(`50m (d1=${d1.toFixed(2)})`, xl1 - 68, yBot - 16);

    ctx.fillStyle = C.accentHi;
    ctx.beginPath(); ctx.arc(xl2, yBot, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(`${z2}m (d2=${d2.toFixed(2)})`, Math.max(xl1 + 30, xl2 - 42), yBot - 16);

    ctx.fillStyle = C.ink;
    ctx.font = '700 12px Cascadia Mono, monospace';
    const cmpPhrase = linDiff > 0.12 ? '远大于' : (linDiff > 0.05 ? '大于' : '达到');
    ctx.fillText(`拉直后差值 = ${linDiff.toFixed(2)}（${cmpPhrase} 0.1 × 0.50 = 0.05 → 稳定命中！）`, Math.max(leftX, (xl1 + xl2) * 0.5 - 165), yBot + 42);

    linDepthStatus.innerHTML = depthApi === 'gl'
      ? `<strong>OpenGL 实测（near=1, far=100）：</strong>近处 <code>1 m → 2 m</code> 原始差高达 <code>0.5051</code>，但远处相隔 <code>${z2 - 50} m</code> 的两墙原始差仅 <code>${rawDiff.toFixed(4)}</code>；经 <code>Linear01Depth</code>（<code>_ZBufferParams.xy = (-99, 100)</code>）拉直后精准恢复为 <code>0.50</code> 与 <code>${d2.toFixed(2)}</code>（差 <code>${linDiff.toFixed(2)}</code>）。`
      : `<strong>DX11 Reversed-Z 实测（near=1, far=100）：</strong>原始值近 1 远 0，<code>50 m</code> 仅剩 <code>${r1.toFixed(4)}</code>、<code>${z2} m</code> 跌至 <code>${r2.toFixed(4)}</code>（极贴近 0，相对门槛趋零易炸噪点）；经 <code>Linear01Depth</code>（<code>_ZBufferParams.xy = (99, 1)</code>）拉直后与 OpenGL 完全一致，同样精准得 <code>0.50</code> 与 <code>${d2.toFixed(2)}</code>。`;
  }

  document.querySelectorAll('[data-depth-api]').forEach(btn => {
    btn.addEventListener('click', () => {
      depthApi = btn.dataset.depthApi;
      document.querySelectorAll('[data-depth-api]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderLinDepth();
    });
  });
  inZ2.addEventListener('input', renderLinDepth);
  renderLinDepth();

  /* =========================================================================
     4B. Lab 4B: Fan Rays on Same-Angle Slanted Wall + Relative Threshold
     ========================================================================= */
  const fanWallCanvas = document.getElementById('fanWallCanvas');
  const fanWallReadout = document.getElementById('fanWallReadout');
  const inWallDist = document.getElementById('inWallDist');
  const outWallDist = document.getElementById('outWallDist');
  let threshMode = 'rel';

  function renderFanWall() {
    const z = parseFloat(inWallDist.value); // 10 .. 80 m
    const d1 = z / 100;
    // Fixed-angle slanted wall: fan opening scales linearly with z -> delta d = 0.05 * d1
    const diffD = 0.05 * d1;
    const d2 = d1 + diffD;
    const thresh = threshMode === 'rel' ? 0.1 * d1 : 0.02;
    const isSame = diffD < thresh;

    outWallDist.textContent = `${z.toFixed(0)} m (d1=${d1.toFixed(2)})`;

    const ctx = setupHiDPI(fanWallCanvas, 560, 290);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 560, 290);

    // Camera at left (46, 130)
    const camX = 46, camY = 128;
    ctx.fillStyle = C.accentHi;
    ctx.beginPath();
    ctx.moveTo(camX - 14, camY); ctx.lineTo(camX, camY - 12); ctx.lineTo(camX, camY + 12); ctx.closePath();
    ctx.fill();
    ctx.font = '600 11px Inter, sans-serif';
    ctx.fillStyle = C.ink2;
    ctx.fillText('相机', camX - 18, camY + 28);

    // Two adjacent pixel rays fanning out
    const ang1 = -0.14;
    const ang2 = 0.14;
    const maxLen = 470;
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(camX, camY); ctx.lineTo(camX + Math.cos(ang1) * maxLen, camY + Math.sin(ang1) * maxLen);
    ctx.moveTo(camX, camY); ctx.lineTo(camX + Math.cos(ang2) * maxLen, camY + Math.sin(ang2) * maxLen);
    ctx.stroke();

    // Ghost reference slanted wall at 10m
    const scaleX = 5.2;
    function drawWallAt(distM, isGhost) {
      const wx = camX + distM * scaleX;
      // Intersection of rays with slanted line: x = wx + (y - camY) * 0.65
      // y1 = camY + (x1 - camX) * tan(ang1)
      const t1 = Math.tan(ang1), t2 = Math.tan(ang2);
      const slope = 0.65;
      const x1 = (wx - camX * slope * t1) / (1 - slope * t1);
      const y1 = camY + (x1 - camX) * t1;
      const x2 = (wx - camX * slope * t2) / (1 - slope * t2);
      const y2 = camY + (x2 - camX) * t2;

      ctx.save();
      ctx.strokeStyle = isGhost ? 'rgba(130, 141, 158, 0.45)' : (isSame ? C.ok : C.depth);
      ctx.lineWidth = isGhost ? 2 : 4;
      ctx.setLineDash(isGhost ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(x1 - 14 * slope, y1 - 14);
      ctx.lineTo(x2 + 14 * slope, y2 + 14);
      ctx.stroke();
      ctx.setLineDash([]);

      if (!isGhost) {
        // Draw depth delta bracket
        ctx.fillStyle = 'rgba(248, 113, 113, 0.18)';
        ctx.fillRect(x1, Math.min(y1, y2), x2 - x1, Math.abs(y2 - y1));

        ctx.fillStyle = C.warn;
        ctx.beginPath(); ctx.arc(x1, y1, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x2, y2, 4.5, 0, Math.PI * 2); ctx.fill();

        ctx.font = '700 11px Cascadia Mono, monospace';
        ctx.fillStyle = C.ink;
        ctx.fillText(`z=${distM}m`, Math.min(486, x1 + 8), Math.min(y1, y2) - 18);
        ctx.fillStyle = C.warn;
        ctx.fillText(`Δd=${(0.05 * distM / 100).toFixed(3)}`, Math.min(460, x1 + 4), Math.max(y1, y2) + 20);
      } else {
        ctx.font = '10.5px Cascadia Mono, monospace';
        ctx.fillStyle = C.muted;
        ctx.fillText('10m参考', x1 - 14, y1 - 24);
      }
      ctx.restore();
    }

    if (z !== 10) drawWallAt(10, true);
    drawWallAt(z, false);

    // Bottom threshold bar
    const barX = 46, barY = 236, barW = 468, barMax = 0.085;
    ctx.fillStyle = C.surface2;
    ctx.fillRect(barX, barY, barW, 20);
    ctx.strokeStyle = C.lineStrong;
    ctx.strokeRect(barX, barY, barW, 20);

    // Safe zone width
    const safeW = Math.min(barW, (thresh / barMax) * barW);
    ctx.fillStyle = 'rgba(52, 211, 153, 0.22)';
    ctx.fillRect(barX, barY, safeW, 20);

    // Threshold line
    ctx.strokeStyle = C.ok;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(barX + safeW, barY - 6); ctx.lineTo(barX + safeW, barY + 26); ctx.stroke();

    // diffDepth marker
    const diffW = Math.min(barW, (diffD / barMax) * barW);
    ctx.fillStyle = isSame ? C.accentHi : C.depth;
    ctx.fillRect(barX, barY + 5, diffW, 10);

    ctx.font = '600 11px Cascadia Mono, monospace';
    ctx.fillStyle = C.ink2;
    ctx.fillText(`diffDepth = ${diffD.toFixed(3)}`, barX, barY - 10);
    ctx.fillStyle = C.ok;
    ctx.fillText(`安全门槛 = ${thresh.toFixed(3)}`, Math.min(barX + barW - 120, Math.max(barX + 125, barX + safeW - 42)), barY - 10);
    ctx.fillStyle = isSame ? C.ok : C.depth;
    ctx.fillText(isSame ? '✓ 未超门槛（平整斜墙，不误描）' : '✗ 冲破门槛（整面远斜墙被误涂成杂黑斑！）', barX, barY + 40);

    fanWallReadout.innerHTML = `
      <div class="row-kv"><span class="k">距镜头倍数（相对 10 m）</span><span class="v">${(z / 10).toFixed(1)} 倍（扇形开口宽 ${(z / 10).toFixed(1)} 倍）</span></div>
      <div class="row-kv"><span class="k">相邻两像素线性深度</span><span class="v">d1 = ${d1.toFixed(3)}，d2 = ${d2.toFixed(3)}</span></div>
      <div class="row-kv"><span class="k">放大深度差 diffDepth</span><span class="v" style="color:${C.warn}">${diffD.toFixed(3)}</span></div>
      <div class="row-kv"><span class="k">当前门槛 (${threshMode === 'rel' ? '0.1 × d1' : '固定 0.02'})</span><span class="v" style="color:${C.ok}">${thresh.toFixed(3)}</span></div>
      <div class="row-kv"><span class="k">isSameDepth 判定</span><span class="v" style="color:${isSame ? C.ok : C.depth}">${isSame ? '1（光滑斜墙，通过）' : '0（误判为边缘黑斑！）'}</span></div>
    `;
  }

  document.querySelectorAll('[data-thresh-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      threshMode = btn.dataset.threshMode;
      document.querySelectorAll('[data-thresh-mode]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderFanWall();
    });
  });
  inWallDist.addEventListener('input', renderFanWall);
  renderFanWall();

  /* =========================================================================
     5A. Lab 5A: 3D Normal Diff (.xyz vs .xy Bug)
     ========================================================================= */
  const normDiffCanvas = document.getElementById('normDiffCanvas');
  const normDiffReadout = document.getElementById('normDiffReadout');
  let normCase = 'cube';
  let normComp = 'xyz';

  const NORM_CASES = {
    cube: { label: '立方体 90° 折棱（顶面 vs 正面）', n1: [0, 1, 0], n2: [0, 0, -1], expectEdge: true },
    zflip: { label: 'Z 轴翻折斜面反例', n1: [0.6, 0, 0.8], n2: [0.6, 0, -0.8], expectEdge: true },
    parallel: { label: '前后平行墙（同朝向）', n1: [0, 0, -1], n2: [0, 0, -1], expectEdge: false }
  };

  function renderNormDiff() {
    const c = NORM_CASES[normCase];
    const dx = Math.abs(c.n1[0] - c.n2[0]);
    const dy = Math.abs(c.n1[1] - c.n2[1]);
    const dz = Math.abs(c.n1[2] - c.n2[2]);
    const sum = normComp === 'xyz' ? (dx + dy + dz) : (dx + dy);
    const isSame = sum < 0.1;
    const missedBug = c.expectEdge && isSame;

    const ctx = setupHiDPI(normDiffCanvas, 540, 250);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 540, 250);

    // Left: isometric 3D normal arrow view
    const ox = 115, oy = 148, sc = 76;
    function proj3(v) {
      // x right, y up, z into/out (oblique projection)
      return [ox + (v[0] - v[2] * 0.55) * sc, oy - (v[1] - v[2] * 0.32) * sc];
    }
    // Faint axes
    ctx.strokeStyle = 'rgba(130, 141, 158, 0.25)';
    ctx.lineWidth = 1;
    [[1.1, 0, 0], [0, 1.1, 0], [0, 0, 1.1], [0, 0, -1.1]].forEach(ax => {
      const p = proj3(ax);
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(p[0], p[1]); ctx.stroke();
    });
    ctx.font = '10.5px Cascadia Mono, monospace';
    ctx.fillStyle = C.muted;
    ctx.fillText('+X', proj3([1.15, 0, 0])[0], proj3([1.15, 0, 0])[1]);
    ctx.fillText('+Y', proj3([0, 1.15, 0])[0] - 8, proj3([0, 1.15, 0])[1] - 4);
    ctx.fillText('+Z', proj3([0, 0, 1.15])[0] - 12, proj3([0, 0, 1.15])[1] + 10);
    ctx.fillText('-Z', proj3([0, 0, -1.15])[0], proj3([0, 0, -1.15])[1]);

    const p1 = proj3(c.n1);
    const p2 = proj3(c.n2);
    drawArrow2D(ctx, ox, oy, p1[0], p1[1], C.ok, 3, 9);
    drawArrow2D(ctx, ox, oy, p2[0], p2[1], C.normal, 3, 9);

    ctx.fillStyle = C.ok;
    ctx.fillText(`n1(${c.n1.join(',')})`, 14, 24);
    ctx.fillStyle = C.normal;
    ctx.fillText(`n2(${c.n2.join(',')})`, 14, 42);

    // Right: X/Y/Z component bars + sum vs 0.1 threshold
    const bx = 258, bw = 248, maxV = 2.1;
    const rows = [
      { label: '|Δx|', val: dx, col: C.depth, dropped: false },
      { label: '|Δy|', val: dy, col: C.ok, dropped: false },
      { label: '|Δz|', val: dz, col: C.normal, dropped: normComp === 'xy' },
      { label: normComp === 'xyz' ? '总和(.xyz)' : '总和(.xy)', val: sum, col: missedBug ? C.depth : C.edge, dropped: false }
    ];

    rows.forEach((r, idx) => {
      const y = 36 + idx * 48;
      ctx.font = '700 12px Cascadia Mono, monospace';
      ctx.fillStyle = r.dropped ? C.muted : C.ink2;
      ctx.fillText(r.label, bx, y + 15);

      const barLeft = bx + 78;
      const barMaxW = bw - 122;
      ctx.fillStyle = C.surface2;
      ctx.fillRect(barLeft, y + 2, barMaxW, 18);

      const w = Math.min(barMaxW, (r.val / maxV) * barMaxW);
      ctx.fillStyle = r.dropped ? 'rgba(130, 141, 158, 0.25)' : r.col;
      ctx.fillRect(barLeft, y + 2, w, 18);

      if (r.dropped) {
        ctx.strokeStyle = C.depth;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(barLeft, y + 11); ctx.lineTo(barLeft + barMaxW, y + 11); ctx.stroke();
        ctx.fillStyle = C.depth;
        ctx.font = '600 11px Inter, sans-serif';
        ctx.fillText(`被丢弃(${r.val.toFixed(1)})`, barLeft + barMaxW + 6, y + 15);
      } else {
        ctx.fillStyle = C.ink;
        ctx.fillText(r.val.toFixed(2), barLeft + barMaxW + 8, y + 15);
      }

      // 0.1 threshold line on total row
      if (idx === 3) {
        const tx = barLeft + (0.1 / maxV) * barMaxW;
        ctx.strokeStyle = C.warn;
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 2]);
        ctx.beginPath(); ctx.moveTo(tx, y - 6); ctx.lineTo(tx, y + 26); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = C.warn;
        ctx.font = '10.5px Cascadia Mono, monospace';
        ctx.fillText('门槛 0.1', tx - 12, y + 38);
      }
    });

    const len1 = Math.hypot(c.n1[0], c.n1[1], c.n1[2]);
    normDiffReadout.innerHTML = `
      <div class="row-kv"><span class="k">当前测试面</span><span class="v">${c.label}</span></div>
      <div class="row-kv"><span class="k">长度验算 √(x²+y²+z²)</span><span class="v">${len1.toFixed(2)}（单位长度，不随距离缩放）</span></div>
      <div class="row-kv"><span class="k">三分量绝对差</span><span class="v">(${dx.toFixed(1)}, ${dy.toFixed(1)}, ${dz.toFixed(1)})</span></div>
      <div class="row-kv"><span class="k">${normComp === 'xyz' ? 'URP 三分量相加' : '旧版错误只加 .xy'}</span><span class="v" style="color:${missedBug ? C.depth : C.warn}">${sum.toFixed(2)}</span></div>
      <div class="row-kv"><span class="k">与固定门槛 0.1 比较</span><span class="v" style="color:${missedBug ? C.depth : (isSame ? C.ok : C.normal)}">${isSame ? (missedBug ? 'isSameNormal = 1（漏描穿帮！）' : 'isSameNormal = 1（朝向相同）') : 'isSameNormal = 0（抓住法线折棱！）'}</span></div>
    `;
  }

  document.querySelectorAll('[data-norm-case]').forEach(btn => {
    btn.addEventListener('click', () => {
      normCase = btn.dataset.normCase;
      document.querySelectorAll('[data-norm-case]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderNormDiff();
    });
  });
  document.querySelectorAll('[data-norm-comp]').forEach(btn => {
    btn.addEventListener('click', () => {
      normComp = btn.dataset.normComp;
      document.querySelectorAll('[data-norm-comp]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderNormDiff();
    });
  });
  renderNormDiff();

  /* =========================================================================
     5B. Lab 5B: 4-Corner Spatial Layout + CheckSame Multiplication Gate
     ========================================================================= */
  const gateCanvas = document.getElementById('gateCanvas');
  const gateReadout = document.getElementById('gateReadout');
  let gateCase = 'diag45';

  const GATE_CASES = {
    diag45: {
      name: '案例 A · 45° 斜向折棱（仅左下 uv2 跨入正面）',
      c: [
        { k: 'uv1', face: '顶面', d: 0.20, n: [0, 1, 0], col: '#1f3b2e' },
        { k: 'uv2', face: '正面', d: 0.20, n: [0, 0, -1], col: '#1c334a' },
        { k: 'uv3', face: '顶面', d: 0.20, n: [0, 1, 0], col: '#1f3b2e' },
        { k: 'uv4', face: '顶面', d: 0.20, n: [0, 1, 0], col: '#1f3b2e' }
      ]
    },
    horiz: {
      name: '水平折棱（上排顶面、下排正面）',
      c: [
        { k: 'uv1', face: '顶面', d: 0.20, n: [0, 1, 0], col: '#1f3b2e' },
        { k: 'uv2', face: '正面', d: 0.20, n: [0, 0, -1], col: '#1c334a' },
        { k: 'uv3', face: '顶面', d: 0.20, n: [0, 1, 0], col: '#1f3b2e' },
        { k: 'uv4', face: '正面', d: 0.20, n: [0, 0, -1], col: '#1c334a' }
      ]
    },
    occlude: {
      name: '案例 B · 前后平行遮挡（右侧露后墙）',
      c: [
        { k: 'uv1', face: '后墙', d: 0.50, n: [0, 0, -1], col: '#3b2429' },
        { k: 'uv2', face: '前板', d: 0.20, n: [0, 0, -1], col: '#1c334a' },
        { k: 'uv3', face: '前板', d: 0.20, n: [0, 0, -1], col: '#1c334a' },
        { k: 'uv4', face: '后墙', d: 0.50, n: [0, 0, -1], col: '#3b2429' }
      ]
    },
    flat: {
      name: '纯平墙面（4 角同深同法线）',
      c: [
        { k: 'uv1', face: '正面', d: 0.20, n: [0, 0, -1], col: '#1c334a' },
        { k: 'uv2', face: '正面', d: 0.20, n: [0, 0, -1], col: '#1c334a' },
        { k: 'uv3', face: '正面', d: 0.20, n: [0, 0, -1], col: '#1c334a' },
        { k: 'uv4', face: '正面', d: 0.20, n: [0, 0, -1], col: '#1c334a' }
      ]
    }
  };

  function evalPair(a, b, sensN = 1.0, sensD = 1.0) {
    const diffN = (Math.abs(a.n[0] - b.n[0]) + Math.abs(a.n[1] - b.n[1]) + Math.abs(a.n[2] - b.n[2])) * sensN;
    const isSameN = diffN < 0.1 ? 1 : 0;
    const diffD = Math.abs(a.d - b.d) * sensD;
    const isSameD = diffD < 0.1 * a.d ? 1 : 0;
    const same = (isSameD * isSameN) ? 1.0 : 0.0;
    return { diffN, isSameN, diffD, threshD: 0.1 * a.d, isSameD, same };
  }

  function renderGate() {
    const g = GATE_CASES[gateCase];
    const [u1, u2, u3, u4] = g.c;
    const p12 = evalPair(u1, u2);
    const p34 = evalPair(u3, u4);
    const edge = 1.0 * p12.same * p34.same;

    const ctx = setupHiDPI(gateCanvas, 540, 270);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 540, 270);

    // Left: 2x2 corner cells
    // Order: TL=uv3, TR=uv1, BL=uv2, BR=uv4
    const cells = [
      { x: 24, y: 36, u: u3 },
      { x: 118, y: 36, u: u1 },
      { x: 24, y: 130, u: u2 },
      { x: 118, y: 130, u: u4 }
    ];
    ctx.font = '600 11.5px Inter, sans-serif';
    ctx.fillStyle = C.muted;
    ctx.fillText('4 角空间落位', 24, 22);

    cells.forEach(cell => {
      ctx.fillStyle = cell.u.col;
      ctx.fillRect(cell.x, cell.y, 90, 90);
      ctx.strokeStyle = C.lineStrong;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(cell.x, cell.y, 90, 90);
      ctx.fillStyle = C.ink;
      ctx.font = '700 12px Cascadia Mono, monospace';
      ctx.fillText(cell.u.k, cell.x + 8, cell.y + 20);
      ctx.font = '600 11px Inter, sans-serif';
      ctx.fillStyle = C.ink2;
      ctx.fillText(cell.u.face, cell.x + 48, cell.y + 20);
      ctx.font = '11px Cascadia Mono, monospace';
      ctx.fillStyle = C.depth;
      ctx.fillText(`d=${cell.u.d.toFixed(2)}`, cell.x + 8, cell.y + 46);
      ctx.fillStyle = C.normal;
      ctx.fillText(`(${cell.u.n.join(',')})`, cell.x + 8, cell.y + 68);
    });

    // Right: Multiplication signal gate
    ctx.font = '600 11.5px Inter, sans-serif';
    ctx.fillStyle = C.muted;
    ctx.fillText('乘法“一票否决”信号链', 238, 22);

    function drawNode(x, y, w, h, topTxt, valTxt, okState, alarmCol = C.depth) {
      ctx.fillStyle = okState ? 'rgba(52, 211, 153, 0.14)' : (alarmCol === C.normal ? 'rgba(56, 189, 248, 0.16)' : 'rgba(248, 113, 113, 0.16)');
      ctx.strokeStyle = okState ? C.ok : alarmCol;
      ctx.lineWidth = 1.6;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.font = '600 10.5px Inter, sans-serif';
      ctx.fillStyle = C.ink2;
      ctx.fillText(topTxt, x + 7, y + 16);
      ctx.font = '700 13px Cascadia Mono, monospace';
      ctx.fillStyle = okState ? C.ok : alarmCol;
      ctx.fillText(valTxt, x + 7, y + 34);
    }

    // Diagonal 1 inputs
    drawNode(238, 40, 82, 42, '深12', String(p12.isSameD), p12.isSameD === 1, C.depth);
    drawNode(238, 90, 82, 42, '法12', String(p12.isSameN), p12.isSameN === 1, C.normal);
    drawNode(346, 65, 86, 42, 'Check12', p12.same.toFixed(1), p12.same === 1, p12.isSameD === 0 ? C.depth : C.normal);

    // Diagonal 2 inputs
    drawNode(238, 150, 82, 42, '深34', String(p34.isSameD), p34.isSameD === 1, C.depth);
    drawNode(238, 200, 82, 42, '法34', String(p34.isSameN), p34.isSameN === 1, C.normal);
    drawNode(346, 175, 86, 42, 'Check34', p34.same.toFixed(1), p34.same === 1, p34.isSameD === 0 ? C.depth : C.normal);

    // Final edge node
    ctx.fillStyle = edge === 0 ? 'rgba(167, 139, 250, 0.2)' : 'rgba(52, 211, 153, 0.14)';
    ctx.strokeStyle = edge === 0 ? C.edge : C.ok;
    ctx.lineWidth = 2;
    ctx.fillRect(452, 112, 74, 58);
    ctx.strokeRect(452, 112, 74, 58);
    ctx.font = '600 11px Cascadia Mono, monospace';
    ctx.fillStyle = C.ink;
    ctx.fillText('edge', 464, 132);
    ctx.font = '700 16px Cascadia Mono, monospace';
    ctx.fillStyle = edge === 0 ? C.edge : C.ok;
    ctx.fillText(edge.toFixed(1), 464, 156);

    // Connectors
    ctx.strokeStyle = C.muted; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(320, 61); ctx.lineTo(346, 80);
    ctx.moveTo(320, 111); ctx.lineTo(346, 92);
    ctx.moveTo(320, 171); ctx.lineTo(346, 190);
    ctx.moveTo(320, 221); ctx.lineTo(346, 202);
    ctx.moveTo(432, 86); ctx.lineTo(452, 134);
    ctx.moveTo(432, 196); ctx.lineTo(452, 148);
    ctx.stroke();

    gateReadout.innerHTML = `
      <div class="row-kv"><span class="k">当前像素落位</span><span class="v">${g.name}</span></div>
      <div class="row-kv"><span class="k">对角线 1 (uv1 ↔ uv2)</span><span class="v">深=${p12.isSameD} × 法=${p12.isSameN} → CheckSame = ${p12.same.toFixed(1)}</span></div>
      <div class="row-kv"><span class="k">对角线 2 (uv3 ↔ uv4)</span><span class="v">深=${p34.isSameD} × 法=${p34.isSameN} → CheckSame = ${p34.same.toFixed(1)}</span></div>
      <div class="row-kv"><span class="k">最终乘法合并</span><span class="v" style="color:${edge === 0 ? C.edge : C.ok}">1.0 × ${p12.same.toFixed(1)} × ${p34.same.toFixed(1)} = ${edge.toFixed(1)}（${edge === 0 ? '画描边色' : '平地留原画'}）</span></div>
    `;
  }

  document.querySelectorAll('[data-gate-case]').forEach(btn => {
    btn.addEventListener('click', () => {
      gateCase = btn.dataset.gateCase;
      document.querySelectorAll('[data-gate-case]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderGate();
    });
  });
  renderGate();

  /* =========================================================================
     6. Lab 6: Live URP 14 Frag Code + Color Swatches + BlitScaleBias Bug
     ========================================================================= */
  const codeLinesBox = document.getElementById('codeLinesBox');
  const codeSwatches = document.getElementById('codeSwatches');
  const codeStatus = document.getElementById('codeStatus');
  const uvBugCanvas = document.getElementById('uvBugCanvas');
  const inCodeDist = document.getElementById('inCodeDist');
  const outCodeDist = document.getElementById('outCodeDist');
  const inCodeEdgeOnly = document.getElementById('inCodeEdgeOnly');
  const inCodeSensN = document.getElementById('inCodeSensN');
  const inCodeSensD = document.getElementById('inCodeSensD');
  const outCodeEdgeOnly = document.getElementById('outCodeEdgeOnly');
  const outCodeSensN = document.getElementById('outCodeSensN');
  const outCodeSensD = document.getElementById('outCodeSensD');
  const btnToggleUvBug = document.getElementById('btnToggleUvBug');

  let codeCase = 'diag45';
  let showUvBug = false;

  const SRC_COL = [0.80, 0.60, 0.40];
  const EDGE_COL = [0.10, 0.10, 0.12];
  const BG_COL = [0.96, 0.95, 0.92];

  function lerpCol(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  function rgbCss(c) {
    return `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
  }
  function fmtCol(c) {
    return `(${c[0].toFixed(2)}, ${c[1].toFixed(2)}, ${c[2].toFixed(2)}, 1.0)`;
  }

  function renderCodeLab() {
    const sampleDist = parseFloat(inCodeDist.value);
    const edgeOnly = parseFloat(inCodeEdgeOnly.value);
    const sensN = parseFloat(inCodeSensN.value);
    const sensD = parseFloat(inCodeSensD.value);
    outCodeDist.textContent = sampleDist.toFixed(1);
    outCodeEdgeOnly.textContent = edgeOnly.toFixed(2);
    outCodeSensN.textContent = sensN.toFixed(1);
    outCodeSensD.textContent = sensD.toFixed(1);

    const uv1x = (0.500 + 0.001 * sampleDist).toFixed(4);
    const uv1y = (0.500 + 0.002 * sampleDist).toFixed(4);
    const uv2x = (0.500 - 0.001 * sampleDist).toFixed(4);
    const uv2y = (0.500 - 0.002 * sampleDist).toFixed(4);

    const g = GATE_CASES[codeCase];
    const [u1, u2, u3, u4] = g.c;
    const p12 = evalPair(u1, u2, sensN, sensD);
    const p34 = evalPair(u3, u4, sensN, sensD);
    const edge = 1.0 * p12.same * p34.same;

    const withEdge = lerpCol(EDGE_COL, SRC_COL, edge);
    const onlyEdge = lerpCol(EDGE_COL, BG_COL, edge);
    const finalCol = lerpCol(withEdge, onlyEdge, edgeOnly);

    const lines = [
      { n: 'L1', html: `<span class="ckw">half4</span> <span class="cfn">Frag</span>(Varyings input) : SV_Target { <span class="ccom">// Varyings=顶点传来的数据包; SV_Target=写目标画布</span>`, hl: false },
      { n: 'L2', html: `  UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input); <span class="ccom">// VR 双眼贴图层，单屏跳过</span>`, hl: false },
      { n: 'L3', html: `  <span class="ckw">half4</span> srcColor = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord); <span class="cval">${fmtCol(SRC_COL)}</span>`, hl: true },
      { n: 'L4', html: `  <span class="ckw">float2</span> viewportUV = input.positionCS.xy / _ScaledScreenParams.xy; <span class="cval">(0.500, 0.500)</span>`, hl: true },
      { n: 'L5', html: `  <span class="ckw">float2</span> texelSize = _ScaledScreenParams.zw - 1.0; <span class="ccom">// 不用大贴图 _BlitTexture_TexelSize</span> <span class="cval">(0.001, 0.002)</span>`, hl: true },
      { n: 'L6', html: `  <span class="ckw">float2</span> uv1 = viewportUV + texelSize * <span class="ckw">float2</span>( 1,  1) * _SampleDistance; <span class="cval">(${uv1x}, ${uv1y})</span>`, hl: false },
      { n: 'L7', html: `  <span class="ckw">float2</span> uv2 = viewportUV + texelSize * <span class="ckw">float2</span>(-1, -1) * _SampleDistance; <span class="cval">(${uv2x}, ${uv2y})</span>`, hl: false },
      { n: 'L8', html: `  <span class="ckw">float2</span> uv3 = viewportUV + texelSize * <span class="ckw">float2</span>(-1,  1) * _SampleDistance; <span class="cval">(${uv2x}, ${uv1y})</span>`, hl: false },
      { n: 'L9', html: `  <span class="ckw">float2</span> uv4 = viewportUV + texelSize * <span class="ckw">float2</span>( 1, -1) * _SampleDistance; <span class="cval">(${uv1x}, ${uv2y})</span>`, hl: false },
      { n: 'L10', html: `  <span class="ckw">float</span> d1 = <span class="cfn">Linear01Depth</span>(<span class="cfn">SampleSceneDepth</span>(uv1), _ZBufferParams); <span class="cval">d1=${u1.d.toFixed(2)}, d2=${u2.d.toFixed(2)}</span>`, hl: false },
      { n: 'L11', html: `  <span class="ckw">float3</span> n1 = <span class="cfn">SampleSceneNormals</span>(uv1); <span class="ccom">// 按相同方式取 d2..d4 与 n2..n4</span> <span class="cval">diffN12=${p12.diffN.toFixed(2)}</span>`, hl: false },
      { n: 'L12', html: `  <span class="ckw">half</span> edge = 1.0;`, hl: false },
      { n: 'L13', html: `  edge *= <span class="cfn">CheckSame</span>(d1, n1, d2, n2); <span class="cval">${p12.same.toFixed(1)} (深${p12.isSameD}×法${p12.isSameN})</span>`, hl: true },
      { n: 'L14', html: `  edge *= <span class="cfn">CheckSame</span>(d3, n3, d4, n4); <span class="cval">edge = ${edge.toFixed(1)}</span>`, hl: true },
      { n: 'L15', html: `  <span class="ckw">half4</span> withEdgeColor = <span class="cfn">lerp</span>(_EdgeColor, srcColor, edge); <span class="cval">${fmtCol(withEdge)}</span>`, hl: true },
      { n: 'L16', html: `  <span class="ckw">half4</span> onlyEdgeColor = <span class="cfn">lerp</span>(_EdgeColor, _BackgroundColor, edge); <span class="cval">${fmtCol(onlyEdge)}</span>`, hl: false },
      { n: 'L17', html: `  <span class="ckw">return</span> <span class="cfn">lerp</span>(withEdgeColor, onlyEdgeColor, _EdgeOnly); <span class="cval">${fmtCol(finalCol)}</span>`, hl: true },
      { n: 'L18', html: `}`, hl: false }
    ];

    codeLinesBox.innerHTML = lines.map(l => `
      <div class="cline ${l.hl ? 'hl' : ''}">
        <span class="cln">${l.n}</span>
        <span class="ccode">${l.html}</span>
      </div>
    `).join('');

    codeSwatches.innerHTML = `
      <div class="swatch-card"><div class="swatch-chip" style="background:${rgbCss(SRC_COL)}"></div><div><strong>srcColor 原画</strong><br/><code>(204,153,102)</code></div></div>
      <div class="swatch-card"><div class="swatch-chip" style="background:${rgbCss(withEdge)}"></div><div><strong>withEdgeColor</strong><br/><code>edge=${edge.toFixed(1)}</code></div></div>
      <div class="swatch-card"><div class="swatch-chip" style="background:${rgbCss(onlyEdge)}"></div><div><strong>onlyEdgeColor</strong><br/><code>白底线稿</code></div></div>
      <div class="swatch-card" style="border-color:var(--accent-hi)"><div class="swatch-chip" style="background:${rgbCss(finalCol)}"></div><div><strong>最终输出颜色</strong><br/><code>_EdgeOnly=${edgeOnly.toFixed(2)}</code></div></div>
    `;

    // Render UV Bug mini canvas
    const ctx = setupHiDPI(uvBugCanvas, 440, 230);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 440, 230);

    const sx = 24, sy = 34, sw = 392, sh = 176;
    ctx.strokeStyle = C.lineStrong;
    ctx.strokeRect(sx, sy, sw, sh);

    // Original cube centered at (0.5, 0.5)
    const cx = sx + sw * 0.5;
    const cy = sy + sh * 0.5;
    const cw = 72, ch = 64;
    ctx.fillStyle = 'rgba(204, 153, 102, 0.72)';
    ctx.fillRect(cx - cw / 2, cy - ch / 2, cw, ch);

    if (!showUvBug) {
      ctx.strokeStyle = C.ok;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(cx - cw / 2, cy - ch / 2, cw, ch);
      ctx.font = '700 12px Inter, sans-serif';
      ctx.fillStyle = C.ok;
      ctx.fillText('✓ 正确：用 viewportUV 采深度/法线，描边严丝合缝贴在立方体上', 16, 22);
    } else {
      // Misaligned: original center (0.5, 0.5) shows up at screen top-right (1.0, 1.0) magnified 2x!
      ctx.save();
      ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
      ctx.strokeStyle = C.depth;
      ctx.lineWidth = 3;
      ctx.strokeRect(sx + sw - cw, sy - ch, cw * 2, ch * 2);
      ctx.restore();

      drawArrow2D(ctx, cx, cy, sx + sw - 18, sy + 18, C.depth, 2, 7);
      ctx.font = '700 11.5px Inter, sans-serif';
      ctx.fillStyle = C.depth;
      ctx.fillText('✗ 错用 input.texcoord（缩窗一半）：描边放大 2 倍漂向右上角 (1,1)！', 10, 22);
    }

    ctx.font = '10.5px Cascadia Mono, monospace';
    ctx.fillStyle = C.muted;
    ctx.fillText('(0,0)', sx + 4, sy + sh - 5);
    ctx.fillText('(1,1)', sx + sw - 34, sy + 14);
    ctx.fillStyle = C.ink;
    ctx.fillText('原画立方体 (0.5,0.5)', cx - 56, cy + ch / 2 + 16);

    codeStatus.innerHTML = showUvBug
      ? '<strong>二次缩放反例生效：</strong>窗口缩半时 <code>_BlitScaleBias = (0.5, 0.5, 0, 0)</code>，屏幕像素 <code>(u, v)</code> 对应的 <code>input.texcoord = (0.5u, 0.5v)</code>。若误拿它读深度/法线，原画正中 <code>(0.50, 0.50)</code> 的立方体轮廓会拖到屏幕右上角 <code>(1.0, 1.0)</code> 才读出，整套描边放大 2 倍并漂向右上角！'
      : `<strong>当前像素实时结论：</strong><code>edge = ${edge.toFixed(1)}</code>（${edge === 0 ? '检测到边缘' : '非边缘平地'}），<code>_EdgeOnly = ${edgeOnly.toFixed(2)}</code> → 最终输出色 <code>${fmtCol(finalCol)}</code>。注意 <code>lerp(_EdgeColor, srcColor, edge)</code> 顺序不能写反，否则平地被涂黑、边缘反留原画色。`;
  }

  document.querySelectorAll('[data-code-case]').forEach(btn => {
    btn.addEventListener('click', () => {
      codeCase = btn.dataset.codeCase;
      document.querySelectorAll('[data-code-case]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderCodeLab();
    });
  });
  btnToggleUvBug.addEventListener('click', () => {
    showUvBug = !showUvBug;
    btnToggleUvBug.classList.toggle('is-active', showUvBug);
    renderCodeLab();
  });
  [inCodeDist, inCodeEdgeOnly, inCodeSensN, inCodeSensD].forEach(el => el.addEventListener('input', renderCodeLab));
  renderCodeLab();

  /* =========================================================================
     7. Lab 7: RenderPassEvent Timing (Before vs After Transparents)
     ========================================================================= */
  const timingCanvas = document.getElementById('timingCanvas');
  const pipeStagesEl = document.getElementById('pipeStages');
  const timingStatus = document.getElementById('timingStatus');
  let timingMode = 'before';

  function renderTiming() {
    pipeStagesEl.innerHTML = `
      <div class="pipe-stage ${timingMode === 'before' ? 'is-target-ok' : ''}">
        <div class="ps-num">STAGE 01</div>
        <div class="ps-name">① 不透明物体</div>
        <div>箱子、墙面写入深度图与法线图</div>
        ${timingMode === 'before' ? '<span class="ps-badge" style="background:var(--ok-soft);color:var(--ok);border:1px solid var(--ok-line)">★ 此处描边（BeforeRenderingTransparents）</span>' : ''}
      </div>
      <div class="pipe-stage">
        <div class="ps-num">STAGE 02</div>
        <div class="ps-name">② 半透明物体</div>
        <div>玻璃、水面叠加透色，但<strong>不写</strong>深度与法线</div>
      </div>
      <div class="pipe-stage ${timingMode === 'after' ? 'is-target-err' : ''}">
        <div class="ps-num">STAGE 03</div>
        <div class="ps-name">③ 后处理</div>
        <div>Bloom、调色等全屏效果</div>
        ${timingMode === 'after' ? '<span class="ps-badge" style="background:var(--danger-soft);color:var(--depth);border:1px solid var(--danger-line)">✗ 此处描边（BeforeRenderingPostProcessing）</span>' : ''}
      </div>
    `;

    const ctx = setupHiDPI(timingCanvas, 1040, 270);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, 1040, 270);

    // Draw 3 panels: [Opaque Scene] -> [Depth/Normal View (Glass invisible!)] -> [Final Output]
    const pw = 318, ph = 224, gap = 22, sx = 20, sy = 26;

    function drawCubeShape(x0, y0, withOutlines) {
      // Top face
      ctx.fillStyle = '#c89b6e';
      ctx.beginPath();
      ctx.moveTo(x0 + 88, y0 + 76); ctx.lineTo(x0 + 162, y0 + 50);
      ctx.lineTo(x0 + 234, y0 + 76); ctx.lineTo(x0 + 160, y0 + 102); ctx.closePath();
      ctx.fill();
      // Front face
      ctx.fillStyle = '#a87d52';
      ctx.beginPath();
      ctx.moveTo(x0 + 88, y0 + 76); ctx.lineTo(x0 + 160, y0 + 102);
      ctx.lineTo(x0 + 160, y0 + 186); ctx.lineTo(x0 + 88, y0 + 160); ctx.closePath();
      ctx.fill();
      // Right face
      ctx.fillStyle = '#825d3a';
      ctx.beginPath();
      ctx.moveTo(x0 + 160, y0 + 102); ctx.lineTo(x0 + 234, y0 + 76);
      ctx.lineTo(x0 + 234, y0 + 160); ctx.lineTo(x0 + 160, y0 + 186); ctx.closePath();
      ctx.fill();

      if (withOutlines) {
        drawCubeOutline(x0, y0, '#090b0e', 3.4);
      }
    }

    function drawCubeOutline(x0, y0, col, lw) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      // Outer + internal fold lines
      ctx.moveTo(x0 + 88, y0 + 76); ctx.lineTo(x0 + 162, y0 + 50);
      ctx.lineTo(x0 + 234, y0 + 76); ctx.lineTo(x0 + 234, y0 + 160);
      ctx.lineTo(x0 + 160, y0 + 186); ctx.lineTo(x0 + 88, y0 + 160); ctx.closePath();
      ctx.moveTo(x0 + 88, y0 + 76); ctx.lineTo(x0 + 160, y0 + 102); ctx.lineTo(x0 + 234, y0 + 76);
      ctx.moveTo(x0 + 160, y0 + 102); ctx.lineTo(x0 + 160, y0 + 186);
      ctx.stroke();
    }

    function drawGlass(x0, y0) {
      ctx.fillStyle = 'rgba(96, 185, 250, 0.56)';
      ctx.fillRect(x0 + 44, y0 + 38, 128, 162);
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 44, y0 + 38, 128, 162);
      // Specular streak on glass
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x0 + 60, y0 + 62); ctx.lineTo(x0 + 108, y0 + 180);
      ctx.stroke();
    }

    // Panel 1: 3D layout
    const x1 = sx;
    ctx.fillStyle = '#18202c'; ctx.fillRect(x1, sy, pw, ph);
    drawCubeShape(x1, sy, false);
    drawGlass(x1, sy);
    ctx.strokeStyle = C.lineStrong; ctx.strokeRect(x1, sy, pw, ph);
    ctx.font = '700 12px Inter, sans-serif'; ctx.fillStyle = C.ink;
    ctx.fillText('① 真实场景：半透明玻璃挡在木箱左半边前', x1 + 8, sy - 8);

    // Panel 2: What depth & normal textures see (NO glass!)
    const x2 = sx + pw + gap;
    ctx.fillStyle = '#0f1217'; ctx.fillRect(x2, sy, pw, ph);
    drawCubeOutline(x2, sy, C.edge, 2.8);
    // Dashed ghost where glass is invisible
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.35)';
    ctx.setLineDash([4, 4]); ctx.lineWidth = 1.4;
    ctx.strokeRect(x2 + 44, sy + 38, 128, 162);
    ctx.setLineDash([]);
    ctx.fillStyle = C.muted; ctx.font = '11px Inter, sans-serif';
    ctx.fillText('玻璃不写深度/法线（隐形）', x2 + 48, sy + 214);
    ctx.strokeStyle = C.lineStrong; ctx.strokeRect(x2, sy, pw, ph);
    ctx.font = '700 12px Inter, sans-serif'; ctx.fillStyle = C.edge;
    ctx.fillText('② 深度 + 法线体检表只看见背后的箱子轮廓', x2 + 8, sy - 8);

    // Panel 3: Final composited result depending on timingMode
    const x3 = sx + (pw + gap) * 2;
    ctx.fillStyle = '#18202c'; ctx.fillRect(x3, sy, pw, ph);
    if (timingMode === 'before') {
      // Correct: opaque -> outline -> glass on top!
      drawCubeShape(x3, sy, true);
      drawGlass(x3, sy);
      ctx.fillStyle = C.ok;
      ctx.font = '700 12px Inter, sans-serif';
      ctx.fillText('③ 正确结果：先描边再画玻璃，黑边乖乖躲在玻璃后', x3 + 6, sy - 8);
      ctx.fillStyle = 'rgba(9,11,14,0.82)'; ctx.fillRect(x3 + 48, sy + 174, 120, 20);
      ctx.fillStyle = C.ok; ctx.font = '700 11px Inter, sans-serif';
      ctx.fillText('✓ 玻璃自然盖住黑边', x3 + 56, sy + 188);
    } else {
      // Glitch: opaque -> glass -> outline stamped ON TOP of glass!
      drawCubeShape(x3, sy, false);
      drawGlass(x3, sy);
      drawCubeOutline(x3, sy, '#050608', 4.0);
      ctx.fillStyle = C.depth;
      ctx.font = '700 12px Inter, sans-serif';
      ctx.fillText('③ 穿帮结果：背后箱子黑边硬生生印在玻璃最表面！', x3 + 4, sy - 8);
      ctx.fillStyle = 'rgba(9,11,14,0.86)'; ctx.fillRect(x3 + 48, sy + 174, 124, 20);
      ctx.fillStyle = C.depth; ctx.font = '700 11px Inter, sans-serif';
      ctx.fillText('✗ 死黑轮廓穿透玻璃', x3 + 56, sy + 188);
    }
    ctx.strokeStyle = timingMode === 'before' ? C.ok : C.depth;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x3, sy, pw, ph);

    timingStatus.innerHTML = timingMode === 'before'
      ? '<strong>BeforeRenderingTransparents（正确）：</strong>URP 画完 ① 不透明箱子后立刻执行边缘检测，再执行 ② 半透明阶段把玻璃盖到最前面，箱子黑边被半透明玻璃自然盖住透色，彻底避免穿帮。'
      : '<strong>BeforeRenderingPostProcessing（半透明穿帮）：</strong>因为玻璃默认不写深度和法线，等到 ② 半透明画完后再做描边时，描边算法只能看见玻璃背后箱子的轮廓，结果把死黑轮廓线直接覆盖印在了玻璃表面！';
  }

  document.querySelectorAll('[data-timing]').forEach(btn => {
    btn.addEventListener('click', () => {
      timingMode = btn.dataset.timing;
      document.querySelectorAll('[data-timing]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderTiming();
    });
  });
  renderTiming();
})();

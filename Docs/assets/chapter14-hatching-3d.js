/* Chapter 14.2: Hatching — Golden Balance (Clean 3D Overview + Slider-Driven Code Walkthrough) */
(() => {
  'use strict';

  const stepContent = document.getElementById('stepContent');
  const stepStatus = document.getElementById('stepStatus');
  const btnPrev = document.getElementById('btnPrev');
  const btnNext = document.getElementById('btnNext');
  const tabBtns = Array.from(document.querySelectorAll('[data-w3dstep]'));
  const dictDetails = document.getElementById('dict');

  const ovMount = document.getElementById('overviewThreeMount');
  const ovBadge = document.getElementById('ovBadge');
  const ovBtnHatch = document.getElementById('ovBtnHatch');
  const ovBtnGray = document.getElementById('ovBtnGray');
  const ovLightAz = document.getElementById('ovLightAz');
  const ovLightOut = document.getElementById('ovLightOut');

  const threeHost = document.getElementById('threeHost');
  const threeMount = document.getElementById('threeMount');
  const threeBadge = document.getElementById('threeBadge');
  const hiddenPool = document.querySelector('.sr-hidden-pool');

  if (!stepContent || !tabBtns.length) return;

  // Auto-open #dict if navigated via hash
  function syncDictHash() {
    if (dictDetails && location.hash === '#dict') dictDetails.open = true;
  }
  syncDictHash();
  window.addEventListener('hashchange', syncDictHash);

  const TEX_DIR = '../Assets/Textures/Chapter14/';
  const HATCH_INFO = [
    { id: 0, file: 'hatch_0.jpg', mean: 0.882, g255: '225', role: '最疏细线' },
    { id: 1, file: 'hatch_1.jpg', mean: 0.735, g255: '187.4', role: '较疏斜线' },
    { id: 2, file: 'hatch_2.jpg', mean: 0.588, g255: '150', role: '中疏交叉' },
    { id: 3, file: 'hatch_3.jpg', mean: 0.436, g255: '111.2', role: '中等交叉' },
    { id: 4, file: 'hatch_4.jpg', mean: 0.284, g255: '72.4', role: '偏密交叉' },
    { id: 5, file: 'hatch_5.jpg', mean: 0.132, g255: '33.7', role: '最密暗部' }
  ];

  const state = {
    step: 1,
    ovGray: false,
    lightAz: 36,
    angleDeg: 60,
    tile: 8,
    diff: 0.50,
    s4Diff: 0.80,
    s6Diff: 0.80,
    atten: 1.00,
    s7Mode: 'normal', // 'normal' | 'nowhite' | 'hard'
    s8Outline: true,
    s8Z: 0.60
  };

  function esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Exact math matching Assets/Shaders/Chapter14/Chapter14-Hatching.shader
  function calcHatch(diff, mode) {
    const d = Math.max(0, Math.min(1, diff));
    const hf = d * 7.0;
    const w = [0, 0, 0, 0, 0, 0];
    let branch = 'b6';

    if (mode === 'hard') {
      if (hf > 6.0) { branch = 'b6'; }
      else if (hf > 5.0) { w[0] = 1; branch = 'b5'; }
      else if (hf > 4.0) { w[1] = 1; branch = 'b4'; }
      else if (hf > 3.0) { w[2] = 1; branch = 'b3'; }
      else if (hf > 2.0) { w[3] = 1; branch = 'b2'; }
      else if (hf > 1.0) { w[4] = 1; branch = 'b1'; }
      else { w[5] = 1; branch = 'b0'; }
    } else {
      if (hf > 6.0) {
        branch = 'b6';
      } else if (hf > 5.0) {
        w[0] = 6.0 - hf;
        branch = 'b5';
      } else if (hf > 4.0) {
        w[0] = hf - 4.0;
        w[1] = 1.0 - w[0];
        branch = 'b4';
      } else if (hf > 3.0) {
        w[1] = hf - 3.0;
        w[2] = 1.0 - w[1];
        branch = 'b3';
      } else if (hf > 2.0) {
        w[2] = hf - 2.0;
        w[3] = 1.0 - w[2];
        branch = 'b2';
      } else if (hf > 1.0) {
        w[3] = hf - 1.0;
        w[4] = 1.0 - w[3];
        branch = 'b1';
      } else {
        w[4] = Math.max(0, Math.min(1, hf));
        w[5] = 1.0 - w[4];
        branch = 'b0';
      }
    }

    const weightSum = w[0] + w[1] + w[2] + w[3] + w[4] + w[5];
    const white = Math.max(0, Math.min(1, 1.0 - weightSum));
    const effWhite = mode === 'nowhite' ? 0.0 : white;
    let mean = effWhite;
    for (let i = 0; i < 6; i++) mean += w[i] * HATCH_INFO[i].mean;

    const active = [];
    for (let i = 0; i < 6; i++) {
      if (w[i] > 0.001) active.push({ id: i, weight: w[i] });
    }
    return { d, hf, w, weightSum, white, effWhite, branch, mean, active };
  }

  function renderCodePanel(title, meta, rows, panelId) {
    const body = rows.map(r => {
      const cls = r.hi === 'ok' ? 'cl is-hi-ok' : r.hi ? 'cl is-hi' : r.dim ? 'cl is-dim' : 'cl';
      const valCls = r.valCls ? ` ${r.valCls}` : '';
      const valHtml = r.id || r.val ? `<span class="cl-val${valCls}">${esc(r.val || '')}</span>` : '';
      return `<div class="${cls}"${r.id ? ` data-cl="${r.id}"` : ''}><span class="cl-n">${esc(r.ln)}</span><code class="cl-t">${esc(r.code)}${valHtml}</code></div>`;
    }).join('');
    return `<div class="code-panel"${panelId ? ` id="${panelId}"` : ''}><div class="code-cap"><strong>${esc(title)}</strong><span>${esc(meta)}</span></div><div class="code-lines">${body}</div></div>`;
  }

  function setBlendStage(stageEl, r, mode, atten) {
    if (!stageEl) return;
    stageEl.style.background = mode === 'nowhite' ? '#000000' : '#ffffff';
    stageEl.style.filter = atten !== undefined && atten < 0.999 ? `brightness(${atten.toFixed(2)})` : 'none';
    if (r.active.length === 2) {
      const a = r.active[0], b = r.active[1];
      const alpha = a.weight / (a.weight + b.weight);
      stageEl.innerHTML = `<img src="${TEX_DIR}hatch_${b.id}.jpg" alt="hatch_${b.id}" style="opacity:1;" />`
        + `<img src="${TEX_DIR}hatch_${a.id}.jpg" alt="hatch_${a.id}" style="opacity:${alpha.toFixed(3)};" />`;
    } else if (r.active.length === 1) {
      const a = r.active[0];
      stageEl.innerHTML = `<img src="${TEX_DIR}hatch_${a.id}.jpg" alt="hatch_${a.id}" style="opacity:${a.weight.toFixed(3)};" />`;
    } else {
      stageEl.innerHTML = '';
    }
  }

  // ---------------------------------------------------------------------------
  // 1. Offline Three.js On-Demand Views (Overview + Shared Step 7/8 View)
  // ---------------------------------------------------------------------------
  let sharedTextures = null;
  let ovView = null;
  let stepView = null;

  function buildSharedTextures(THREE) {
    const TEX_SIZE = 256;
    const list = [];
    for (let level = 0; level < 6; level++) {
      const c = document.createElement('canvas');
      c.width = TEX_SIZE;
      c.height = TEX_SIZE;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      let seed = 2026 + level * 131;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const pass = (deg, count, alpha, width, jitter) => {
        const rad = deg * Math.PI / 180;
        const dx = Math.cos(rad), dy = Math.sin(rad);
        ctx.strokeStyle = `rgba(20, 22, 28, ${alpha})`;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        for (let i = 0; i < count; i++) {
          const u = (i + 0.5) / count + (rand() - 0.5) * jitter;
          const cx = u * TEX_SIZE, cy = rand() * TEX_SIZE;
          const len = TEX_SIZE * (0.36 + rand() * 0.48);
          for (let ox = -1; ox <= 1; ox++) {
            for (let oy = -1; oy <= 1; oy++) {
              const bx = cx + ox * TEX_SIZE, by = cy + oy * TEX_SIZE;
              ctx.beginPath();
              ctx.moveTo(bx - dx * len, by - dy * len);
              ctx.lineTo(bx + dx * len, by + dy * len);
              ctx.stroke();
            }
          }
        }
      };
      if (level >= 0) pass(-36, 18, 0.46, 2.0, 0.04);
      if (level >= 1) pass(-34, 24, 0.52, 2.1, 0.04);
      if (level >= 2) pass(52, 26, 0.50, 2.1, 0.04);
      if (level >= 3) pass(-37, 34, 0.62, 2.4, 0.03);
      if (level >= 4) pass(54, 38, 0.68, 2.7, 0.03);
      if (level >= 5) pass(8, 48, 0.78, 3.2, 0.03);
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.needsUpdate = true;
      list.push(tex);
    }
    return list;
  }

  function createHatchView(mountEl, initW, initH) {
    if (!window.ShadowLabThree || !mountEl) return null;
    const { THREE, OrbitControls } = window.ShadowLabThree;
    if (!sharedTextures) sharedTextures = buildSharedTextures(THREE);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (err) {
      mountEl.innerHTML = `<div style="padding:16px;color:#f87171;font-size:12px;">WebGL 初始化失败：${esc(err.message || err)}</div>`;
      return null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.setClearColor('#283142', 1);
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.1, 40);
    camera.position.set(0.2, 0.35, 3.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.minDistance = 2.2;
    controls.maxDistance = 8.0;
    controls.update();

    const lightDir = new THREE.Vector3(0.55, 0.45, 0.70).normalize();
    const sunBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    const arrow = new THREE.ArrowHelper(lightDir.clone().negate(), lightDir.clone().multiplyScalar(1.85), 0.52, 0xfbbf24, 0.14, 0.08);
    scene.add(sunBall);
    scene.add(arrow);

    const geo = new THREE.SphereGeometry(1.06, 64, 48);
    const outlineMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uOutline: { value: 0.030 } },
      vertexShader: /* glsl */ `
        uniform float uOutline;
        void main() {
          vec4 posVS = modelViewMatrix * vec4(position, 1.0);
          vec3 nVS = normalize(normalMatrix * normal);
          nVS.z = -0.5;
          posVS.xyz += normalize(nVS) * uOutline;
          gl_Position = projectionMatrix * posVS;
        }
      `,
      fragmentShader: /* glsl */ `void main() { gl_FragColor = vec4(0.04, 0.05, 0.07, 1.0); }`
    });

    const bodyMat = new THREE.ShaderMaterial({
      side: THREE.FrontSide,
      uniforms: {
        uHatch0: { value: sharedTextures[0] },
        uHatch1: { value: sharedTextures[1] },
        uHatch2: { value: sharedTextures[2] },
        uHatch3: { value: sharedTextures[3] },
        uHatch4: { value: sharedTextures[4] },
        uHatch5: { value: sharedTextures[5] },
        uLightDirWS: { value: lightDir },
        uTileFactor: { value: 8.0 },
        uProbeDiff: { value: 0.50 },
        uShowRing: { value: 1 },
        uNoWhite: { value: 0 },
        uHardBand: { value: 0 },
        uGrayOnly: { value: 0 }
      },
      vertexShader: /* glsl */ `
        uniform float uTileFactor;
        varying vec2 vUv;
        varying vec3 vNormalWS;
        void main() {
          vNormalWS = normalize(mat3(modelMatrix) * normal);
          vUv = uv * uTileFactor;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uHatch0;
        uniform sampler2D uHatch1;
        uniform sampler2D uHatch2;
        uniform sampler2D uHatch3;
        uniform sampler2D uHatch4;
        uniform sampler2D uHatch5;
        uniform vec3 uLightDirWS;
        uniform float uProbeDiff;
        uniform int uShowRing;
        uniform int uNoWhite;
        uniform int uHardBand;
        uniform int uGrayOnly;
        varying vec2 vUv;
        varying vec3 vNormalWS;
        void main() {
          float ndl = dot(normalize(vNormalWS), normalize(uLightDirWS));
          float diff = max(0.0, ndl);
          vec3 col;
          if (uGrayOnly == 1) {
            float g = clamp(0.10 + diff * 0.85, 0.0, 1.0);
            col = vec3(g);
          } else {
            float hf = diff * 7.0;
            vec3 w0 = vec3(0.0);
            vec3 w1 = vec3(0.0);
            if (uHardBand == 1) {
              if (hf > 6.0) { }
              else if (hf > 5.0) { w0.x = 1.0; }
              else if (hf > 4.0) { w0.y = 1.0; }
              else if (hf > 3.0) { w0.z = 1.0; }
              else if (hf > 2.0) { w1.x = 1.0; }
              else if (hf > 1.0) { w1.y = 1.0; }
              else { w1.z = 1.0; }
            } else {
              if (hf > 6.0) { }
              else if (hf > 5.0) { w0.x = 6.0 - hf; }
              else if (hf > 4.0) { w0.x = hf - 4.0; w0.y = 1.0 - w0.x; }
              else if (hf > 3.0) { w0.y = hf - 3.0; w0.z = 1.0 - w0.y; }
              else if (hf > 2.0) { w0.z = hf - 2.0; w1.x = 1.0 - w0.z; }
              else if (hf > 1.0) { w1.x = hf - 1.0; w1.y = 1.0 - w1.x; }
              else { w1.y = clamp(hf, 0.0, 1.0); w1.z = 1.0 - w1.y; }
            }
            float wSum = w0.x + w0.y + w0.z + w1.x + w1.y + w1.z;
            float ww = (uNoWhite == 1) ? 0.0 : clamp(1.0 - wSum, 0.0, 1.0);
            col = texture2D(uHatch0, vUv).rgb * w0.x
                + texture2D(uHatch1, vUv).rgb * w0.y
                + texture2D(uHatch2, vUv).rgb * w0.z
                + texture2D(uHatch3, vUv).rgb * w1.x
                + texture2D(uHatch4, vUv).rgb * w1.y
                + texture2D(uHatch5, vUv).rgb * w1.z
                + vec3(ww);
          }
          if (uShowRing == 1) {
            float ringDist = (uProbeDiff <= 0.005) ? abs(ndl) : abs(diff - uProbeDiff);
            float ring = 1.0 - smoothstep(0.012, 0.026, ringDist);
            col = mix(col, vec3(0.23, 0.51, 0.96), ring * 0.92);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    const outlineMesh = new THREE.Mesh(geo, outlineMat);
    const bodyMesh = new THREE.Mesh(geo, bodyMat);
    scene.add(outlineMesh);
    scene.add(bodyMesh);

    const render = () => renderer.render(scene, camera);
    controls.addEventListener('change', render);

    const resize = (hostEl) => {
      const w = Math.max(240, hostEl.clientWidth || initW);
      const h = Math.max(200, hostEl.clientHeight || initH);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      render();
    };

    const setLightAz = (deg) => {
      const rad = deg * Math.PI / 180;
      const dir = new THREE.Vector3(Math.sin(rad) * 0.85, 0.54, Math.cos(rad) * 0.85).normalize();
      bodyMat.uniforms.uLightDirWS.value.copy(dir);
      sunBall.position.copy(dir).multiplyScalar(1.9);
      arrow.position.copy(dir).multiplyScalar(1.85);
      arrow.setDirection(dir.clone().negate());
    };

    setLightAz(state.lightAz);
    return { bodyMat, outlineMesh, render, resize, setLightAz };
  }

  function currentActiveDiff() {
    if (state.step === 2) return Math.max(0, Math.cos(state.angleDeg * Math.PI / 180));
    if (state.step === 4) return state.s4Diff;
    if (state.step === 6) return state.s6Diff;
    return state.diff;
  }

  function syncAllThree() {
    const activeD = currentActiveDiff();
    if (ovView) {
      ovView.setLightAz(state.lightAz);
      ovView.bodyMat.uniforms.uTileFactor.value = state.tile;
      ovView.bodyMat.uniforms.uProbeDiff.value = activeD;
      ovView.bodyMat.uniforms.uGrayOnly.value = state.ovGray ? 1 : 0;
      ovView.bodyMat.uniforms.uShowRing.value = state.ovGray ? 0 : 1;
      ovView.outlineMesh.visible = !state.ovGray;
      ovView.render();
      ovBadge.textContent = state.ovGray
        ? '普通灰球对比（平滑灰度喷枪）'
        : `素描成品 · 蓝环 = diff ${activeD.toFixed(2)}`;
      ovBadge.className = state.ovGray ? 'vp-badge' : 'vp-badge is-ok';
    }
    if (stepView && threeHost.parentElement !== hiddenPool) {
      stepView.setLightAz(state.lightAz);
      stepView.bodyMat.uniforms.uTileFactor.value = state.tile;
      stepView.bodyMat.uniforms.uProbeDiff.value = state.diff;
      stepView.bodyMat.uniforms.uShowRing.value = state.step === 7 ? 1 : 0;
      stepView.bodyMat.uniforms.uNoWhite.value = state.step === 7 && state.s7Mode === 'nowhite' ? 1 : 0;
      stepView.bodyMat.uniforms.uHardBand.value = state.step === 7 && state.s7Mode === 'hard' ? 1 : 0;
      stepView.outlineMesh.visible = state.step === 8 ? state.s8Outline : true;
      stepView.render();

      if (state.step === 7) {
        if (state.s7Mode === 'nowhite') {
          threeBadge.textContent = '对比：去掉 whiteColor（diff > 0.714 变暗/变黑）';
          threeBadge.className = 'vp-badge is-warn';
        } else if (state.s7Mode === 'hard') {
          threeBadge.textContent = '对比：只取单张图（圈状硬接缝）';
          threeBadge.className = 'vp-badge is-warn';
        } else {
          threeBadge.textContent = `正常渲染 · 蓝环 = max(0, dot(N,L)) = ${state.diff.toFixed(2)}`;
          threeBadge.className = 'vp-badge is-ok';
        }
      } else if (state.step === 8) {
        threeBadge.textContent = state.s8Outline ? '开描边：Outline 黑壳 + 正面' : '关描边：仅正面素描球';
        threeBadge.className = state.s8Outline ? 'vp-badge is-ok' : 'vp-badge is-warn';
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Helper: Real Texture Ruler HTML (Steps 3 & 4)
  // ---------------------------------------------------------------------------
  function buildRulerHTML(val, label, pinCls, hiIds, hiWhite) {
    let ticks = '';
    for (let i = 0; i <= 7; i++) {
      ticks += `<span class="ruler-tick" style="left:${(i / 7) * 100}%"><i></i><em>${i}</em></span>`;
    }
    const order = [5, 4, 3, 2, 1, 0, 'w'];
    const thumbs = order.map(item => {
      if (item === 'w') {
        return `<div class="${hiWhite ? 'r-th is-hi-ok' : 'r-th'}" data-rth="w"><div class="rw">白纸</div><b>6~7</b><small>1.000</small></div>`;
      }
      const info = HATCH_INFO[item];
      const tickPos = 5 - item;
      return `<div class="${hiIds.includes(item) ? 'r-th is-hi' : 'r-th'}" data-rth="${item}"><img src="${TEX_DIR}${info.file}" alt="hatch_${item}" /><b>${tickPos}: h${item}</b><small>${info.mean.toFixed(3)}</small></div>`;
    }).join('');
    return `<div class="ruler-wrap"><div class="ruler-bar">${ticks}<div class="ruler-pin ${pinCls || ''}" id="rulerPin" style="left:${(val / 7) * 100}%"><span id="rulerPinLbl">${esc(label)}</span></div></div><div class="ruler-thumbs">${thumbs}</div></div>`;
  }

  function setLineState(panel, key, hiMode, valText, valCls) {
    const el = panel && panel.querySelector(`[data-cl="${key}"]`);
    if (!el) return;
    el.classList.remove('is-hi', 'is-hi-ok');
    if (hiMode === 'ok') el.classList.add('is-hi-ok');
    else if (hiMode) el.classList.add('is-hi');
    const v = el.querySelector('.cl-val');
    if (v) {
      v.textContent = valText || '';
      v.className = valCls ? `cl-val ${valCls}` : 'cl-val';
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Per-Step Live Partial Updaters (Never Rebuild Input Range Parents)
  // ---------------------------------------------------------------------------
  function updateStep2Live() {
    const rad = state.angleDeg * Math.PI / 180;
    const cosVal = Math.cos(rad);
    const diff = Math.max(0, cosVal);
    const rawU = 0.28 * state.tile;
    const repU = rawU - Math.floor(rawU);

    document.getElementById('outS2Ang').textContent = `${state.angleDeg}°`;
    document.getElementById('outS2Tile').textContent = String(state.tile);

    const p = document.getElementById('s2Code');
    setLineState(p, 'uv', true, `(${rawU.toFixed(2)}, ${rawU.toFixed(2)})`);
    setLineState(p, 'diff', diff > 0 ? 'ok' : true, `cos=${cosVal.toFixed(2)} → ${diff.toFixed(2)}`);

    const calc = document.getElementById('s2Calc');
    if (calc) {
      calc.innerHTML = `<div class="calc-title">当前数值代入</div>
        <div class="calc-line">output.uv = (0.28, 0.28) × ${state.tile} = (${rawU.toFixed(2)}, ${rawU.toFixed(2)}) → Repeat 读 (${repU.toFixed(2)}, ${repU.toFixed(2)})</div>
        <div class="calc-line">夹角 ${state.angleDeg}°：cos ${state.angleDeg}° = ${cosVal.toFixed(2)} → diff = max(0, ${cosVal.toFixed(2)}) = ${diff.toFixed(2)}</div>`;
    }

    // Update SVG light arrow & projection (strict equal radius 56px from (150, 70))
    const R = 56;
    const lx = 150 + Math.sin(rad) * R;
    const ly = 70 - Math.cos(rad) * R;
    const lLine = document.getElementById('s2LightLine');
    const pLine = document.getElementById('s2ProjLine');
    const lTxt = document.getElementById('s2LightTxt');
    const pTxt = document.getElementById('s2ProjTxt');
    const color = cosVal >= 0 ? '#34d399' : '#f87171';
    if (lLine) { lLine.setAttribute('x2', lx.toFixed(1)); lLine.setAttribute('y2', ly.toFixed(1)); }
    if (pLine) { pLine.setAttribute('x1', lx.toFixed(1)); pLine.setAttribute('y1', ly.toFixed(1)); pLine.setAttribute('y2', ly.toFixed(1)); pLine.setAttribute('stroke', color); }
    if (lTxt) lTxt.textContent = `lightDirWS (${state.angleDeg}°)`;
    if (pTxt) { pTxt.textContent = cosVal >= 0 ? `投影 = +${cosVal.toFixed(2)}` : `投影 = ${cosVal.toFixed(2)} → 0`; pTxt.setAttribute('fill', color); }

    const tileCur = document.getElementById('s2TileCur');
    const tileLbl = document.getElementById('s2TileLbl');
    if (tileCur) tileCur.style.backgroundSize = `${(100 / state.tile).toFixed(2)}% ${(100 / state.tile).toFixed(2)}%`;
    if (tileLbl) tileLbl.innerHTML = `当前 <code>_TileFactor = ${state.tile}</code>（${state.tile}×${state.tile} 铺贴）`;

    syncAllThree();
  }

  function updateStep3Live() {
    const r = calcHatch(state.diff, 'normal');
    document.getElementById('outS3Diff').textContent = state.diff.toFixed(2);
    const p = document.getElementById('s3Code');
    setLineState(p, 'hf', true, `${r.d.toFixed(2)}×7 = ${r.hf.toFixed(2)}`);
    ['b6', 'b5', 'b4', 'b3', 'b2', 'b1', 'b0'].forEach(k => setLineState(p, k, k === r.branch ? 'ok' : false, k === r.branch ? '← 命中!' : ''));

    const pin = document.getElementById('rulerPin');
    const lbl = document.getElementById('rulerPinLbl');
    if (pin) pin.style.left = `${(r.hf / 7) * 100}%`;
    if (lbl) lbl.textContent = `hf = ${r.hf.toFixed(2)}`;
    const activeIds = r.active.map(t => t.id);
    stepContent.querySelectorAll('[data-rth]').forEach(el => {
      const k = el.dataset.rth;
      if (k === 'w') el.className = r.white > 0.001 ? 'r-th is-hi-ok' : 'r-th';
      else el.className = activeIds.includes(Number(k)) ? 'r-th is-hi' : 'r-th';
    });

    for (let i = 0; i < 6; i++) {
      const slot = document.getElementById(`s3Slot${i}`);
      const val = document.getElementById(`s3Val${i}`);
      if (slot) slot.classList.toggle('is-on', r.w[i] > 0.001);
      if (val) val.textContent = r.w[i].toFixed(2);
    }
    const meta = document.getElementById('s3TitleHf');
    if (meta) meta.textContent = `hf = ${r.hf.toFixed(2)}`;
    syncAllThree();
  }

  function updateStep4Live() {
    const r = calcHatch(state.s4Diff, 'normal');
    document.getElementById('outS4Diff').textContent = state.s4Diff.toFixed(2);
    const p = document.getElementById('s4Code');
    setLineState(p, 'hf', true, `hf = ${r.hf.toFixed(2)}`);
    setLineState(p, 'b6', r.branch === 'b6' ? 'ok' : false, r.branch === 'b6' ? '← 命中 (全白)' : '');
    setLineState(p, 'b5', r.branch === 'b5' ? 'ok' : false, r.branch === 'b5' ? '← 命中' : '');
    setLineState(p, 'w0', r.branch === 'b5' ? 'ok' : false, r.branch === 'b5' ? `w0 = 6-${r.hf.toFixed(2)} = ${r.w[0].toFixed(2)}` : '');

    const pin = document.getElementById('rulerPin');
    const lbl = document.getElementById('rulerPinLbl');
    if (pin) pin.style.left = `${(r.hf / 7) * 100}%`;
    if (lbl) lbl.textContent = `hf = ${r.hf.toFixed(2)}`;
    const h0 = document.querySelector('[data-rth="0"]');
    const hw = document.querySelector('[data-rth="w"]');
    if (h0) h0.className = r.w[0] > 0.001 ? 'r-th is-hi' : 'r-th';
    if (hw) hw.className = r.white > 0.001 ? 'r-th is-hi-ok' : 'r-th';

    const pct0 = Math.round(r.w[0] * 100);
    const pctW = 100 - pct0;
    const bar = document.getElementById('s4Bar');
    const barTxt = document.getElementById('s4BarTxt');
    if (barTxt) barTxt.textContent = `hatch_0: ${pct0}% · 待补纯白: ${pctW}%`;
    if (bar) {
      bar.innerHTML = (pct0 > 0 ? `<div class="seg seg-a" style="width:${pct0}%;">${pct0 >= 16 ? `h0 ${pct0}%` : ''}</div>` : '')
        + (pctW > 0 ? `<div class="seg seg-w" style="width:${pctW}%;">${pctW >= 18 ? `待补白 ${pctW}%` : ''}</div>` : '');
    }
    syncAllThree();
  }

  function updateStep5Live() {
    const r = calcHatch(state.diff, 'normal');
    document.getElementById('outS5Diff').textContent = state.diff.toFixed(2);
    const p = document.getElementById('s5Code');
    for (let i = 0; i < 6; i++) {
      setLineState(p, `t${i}`, r.w[i] > 0.001 ? 'ok' : false, r.w[i] > 0.001 ? `× ${r.w[i].toFixed(2)}` : '');
    }

    const trio = document.getElementById('s5Trio');
    const tbl = document.getElementById('s5TableBody');
    if (trio && tbl) {
      if (r.active.length === 2) {
        const a = r.active[0], b = r.active[1];
        const alpha = a.weight / (a.weight + b.weight);
        trio.innerHTML = `
          <div class="swatch-card"><div class="blend-stage"><img src="${TEX_DIR}hatch_${a.id}.jpg" alt="h${a.id}"/></div><strong>hatch_${a.id}</strong><span>占比 ${a.weight.toFixed(2)}</span></div>
          <div class="swatch-card"><div class="blend-stage"><img src="${TEX_DIR}hatch_${b.id}.jpg" alt="h${b.id}"/></div><strong>hatch_${b.id}</strong><span>占比 ${b.weight.toFixed(2)}</span></div>
          <div class="swatch-card is-out"><div class="blend-stage"><img src="${TEX_DIR}hatch_${b.id}.jpg" style="opacity:1;" alt="base"/><img src="${TEX_DIR}hatch_${a.id}.jpg" style="opacity:${alpha.toFixed(3)};" alt="top"/></div><strong>混合结果</strong><span>顶层 α=${alpha.toFixed(2)}</span></div>`;
        tbl.innerHTML = `
          <tr><td>共有旧黑线</td><td><code>0.0</code> 和 <code>0.0</code></td><td><code>0×${a.weight.toFixed(2)}+0×${b.weight.toFixed(2)} = 0.00</code>（实黑）</td></tr>
          <tr><td>仅 h${b.id} 新增线</td><td><code>1.0</code> 和 <code>0.0</code></td><td><code>1×${a.weight.toFixed(2)}+0×${b.weight.toFixed(2)} = ${a.weight.toFixed(2)}</code>（渐显）</td></tr>
          <tr><td>空白纸面</td><td><code>1.0</code> 和 <code>1.0</code></td><td><code>1×${a.weight.toFixed(2)}+1×${b.weight.toFixed(2)} = 1.00</code>（白纸）</td></tr>`;
      } else if (r.active.length === 1) {
        const a = r.active[0];
        trio.innerHTML = `
          <div class="swatch-card"><div class="blend-stage"><img src="${TEX_DIR}hatch_${a.id}.jpg" alt="h${a.id}"/></div><strong>hatch_${a.id}</strong><span>占比 ${a.weight.toFixed(2)}</span></div>
          <div class="swatch-card"><div class="blend-stage"><div class="white-card">纯白纸</div></div><strong>whiteColor</strong><span>占比 ${r.white.toFixed(2)}</span></div>
          <div class="swatch-card is-out"><div class="blend-stage"><img src="${TEX_DIR}hatch_${a.id}.jpg" style="opacity:${a.weight.toFixed(3)};" alt="blend"/></div><strong>混合结果</strong><span>顶层 α=${a.weight.toFixed(2)}</span></div>`;
        tbl.innerHTML = `
          <tr><td>h${a.id} 黑线淡出</td><td><code>0.0</code> 和白 <code>1.0</code></td><td><code>0×${a.weight.toFixed(2)}+1×${r.white.toFixed(2)} = ${r.white.toFixed(2)}</code>（淡灰）</td></tr>
          <tr><td>空白纸面</td><td><code>1.0</code> 和白 <code>1.0</code></td><td><code>1×${a.weight.toFixed(2)}+1×${r.white.toFixed(2)} = 1.00</code>（纯白）</td></tr>`;
      } else {
        trio.innerHTML = `
          <div class="swatch-card"><div class="blend-stage"><div class="white-card">6 格全 0</div></div><strong>排线贴图</strong><span>占比 0.00</span></div>
          <div class="swatch-card"><div class="blend-stage"><div class="white-card">纯白纸</div></div><strong>whiteColor</strong><span>占比 1.00</span></div>
          <div class="swatch-card is-out"><div class="blend-stage"><div class="white-card">纯白输出</div></div><strong>混合结果</strong><span>无黑线</span></div>`;
        tbl.innerHTML = `<tr><td>任意像素</td><td>排线 <code>0.0</code> + 白 <code>1.0</code></td><td><code>1.00</code>（干净高光留白）</td></tr>`;
      }
    }
    syncAllThree();
  }

  function updateStep6Live() {
    const r = calcHatch(state.s6Diff, 'normal');
    document.getElementById('outS6Diff').textContent = state.s6Diff.toFixed(2);
    document.getElementById('outS6Atten').textContent = state.atten.toFixed(2);

    const p = document.getElementById('s6Code');
    setLineState(p, 'wsum', true, `= ${r.weightSum.toFixed(2)}`);
    setLineState(p, 'white', r.white > 0.001 ? 'ok' : true, `(${r.white.toFixed(2)}, ${r.white.toFixed(2)}, ${r.white.toFixed(2)})`);
    setLineState(p, 'atten', state.atten < 0.99 ? 'ok' : true, `atten = ${state.atten.toFixed(2)}`);

    const bar = document.getElementById('s6Bar');
    const barMeta = document.getElementById('s6BarMeta');
    if (bar && barMeta) {
      let segs = '';
      const clsList = ['seg-a', 'seg-b'];
      r.active.forEach((t, idx) => {
        const pct = t.weight * 100;
        segs += `<div class="seg ${clsList[idx % 2]}" style="width:${pct.toFixed(1)}%;">${pct >= 14 ? `h${t.id} ${Math.round(pct)}%` : ''}</div>`;
      });
      if (r.white > 0.001) {
        const pct = r.white * 100;
        segs += `<div class="seg seg-w" style="width:${pct.toFixed(1)}%;">${pct >= 16 ? `白纸 ${Math.round(pct)}%` : ''}</div>`;
      }
      bar.innerHTML = segs;
      barMeta.textContent = `weightSum = ${r.weightSum.toFixed(2)} · whiteColor = ${r.white.toFixed(2)} · 总和 100%`;
    }

    setBlendStage(document.getElementById('s6BlendStage'), r, 'normal', state.atten);
    const prevTxt = document.getElementById('s6PrevTxt');
    if (prevTxt) {
      const outMean = r.mean * state.atten;
      prevTxt.innerHTML = `<strong>最终输出预览（乘 <code>atten = ${state.atten.toFixed(2)}</code>）</strong>
        <p style="margin:4px 0 0;color:var(--muted);">合成均亮 <code>${r.mean.toFixed(3)}</code> × <code>${state.atten.toFixed(2)}</code> = <code>${outMean.toFixed(3)}</code>${state.atten < 0.9 ? '（进入阴影后整体变暗）' : '（无遮挡保持原亮）'}。</p>`;
    }
    syncAllThree();
  }

  function updateStep7Live() {
    const r = calcHatch(state.diff, state.s7Mode);
    document.getElementById('outS7Diff').textContent = state.diff.toFixed(2);
    document.getElementById('outS7Tile').textContent = String(state.tile);

    const p = document.getElementById('s7CodeTrace');
    setLineState(p, 'uv', true, `× ${state.tile}`);
    setLineState(p, 'diff', true, `diff = ${state.diff.toFixed(2)}`);
    setLineState(p, 'hf', true, `hf = ${r.hf.toFixed(2)}`);
    ['b6', 'b5', 'b4', 'b3', 'b2', 'b1', 'b0'].forEach(k => {
      if (k === r.branch) {
        const tag = state.s7Mode === 'hard'
          ? `← 硬切: ${r.active.length ? `w${r.active[0].id}=1.00` : '纯白=1.00'}`
          : '← 当前命中';
        setLineState(p, k, 'ok', tag);
      } else {
        setLineState(p, k, false, '');
      }
    });
    setLineState(p, 'wsum', true, `= ${r.weightSum.toFixed(2)}`);
    setLineState(p, 'white', r.white > 0.001 ? true : false,
      state.s7Mode === 'nowhite' ? '已跳过! 补黑 (0,0,0)' : `(${r.white.toFixed(2)}, ${r.white.toFixed(2)}, ${r.white.toFixed(2)})`,
      state.s7Mode === 'nowhite' && r.white > 0.001 ? 'is-warn' : '');

    setBlendStage(document.getElementById('s7BlendStage'), r, state.s7Mode, 1.0);
    const meta = document.getElementById('s7BlendMeta');
    if (meta) {
      const parts = r.active.map(t => `<code>hatch_${t.id}</code> ${Math.round(t.weight * 100)}%`);
      if (r.white > 0.001) {
        parts.push(state.s7Mode === 'nowhite'
          ? `<code style="color:var(--warn-hi)">补黑 0</code> ${Math.round(r.white * 100)}%`
          : `<code>纯白纸</code> ${Math.round(r.white * 100)}%`);
      }
      meta.innerHTML = `<div><strong>当前像素配方：</strong>${parts.join(' + ')}</div>`
        + `<div><code>weightSum = ${r.weightSum.toFixed(2)}</code> · 均亮 <code>${r.mean.toFixed(3)}</code></div>`
        + `<div style="color:var(--muted);font-size:11.5px;margin-top:2px;">双层 CSS：顶层 × α + 底层 × (1 − α)</div>`;
    }
    syncAllThree();
  }

  function updateStep8Live() {
    const z = state.s8Z;
    const x = Math.sqrt(Math.max(0.01, 1.0 - z * z));
    const len = Math.sqrt(x * x + 0.25);
    const nx = x / len;
    const nz = -0.5 / len;
    const ox = nx * 0.005;
    const oz = nz * 0.005;
    const newZ = -4.0 + oz;

    document.getElementById('outS8Z').textContent = (z >= 0 ? '+' : '') + z.toFixed(2);
    const calc = document.getElementById('s8Calc');
    if (calc) {
      calc.innerHTML = `<div class="calc-title">当前向量算例（假设 posVS = (0, 0, -4.000)）</div>
        <div class="calc-line">normalVS = (${x.toFixed(2)}, 0, ${z >= 0 ? '+' : ''}${z.toFixed(2)}) → 压 z → (${x.toFixed(2)}, 0, -0.50)</div>
        <div class="calc-line">长度 = √(${x.toFixed(2)}² + 0.50²) = ${len.toFixed(3)} → normalize ≈ (${nx.toFixed(3)}, 0, ${nz.toFixed(3)})</div>
        <div class="calc-line">新 posVS ≈ (${ox.toFixed(4)}, 0, ${newZ.toFixed(4)})（Z 更偏负，稳退正面后方）</div>`;
    }

    // Update SVG arrows: origin at (270, 78) on back shell; camera is left (-X side means +Z toward camera here!)
    const origLine = document.getElementById('s8OrigArrow');
    const fixLine = document.getElementById('s8FixArrow');
    const origLbl = document.getElementById('s8OrigLbl');
    if (origLine) {
      // +Z points left (toward camera), -Z points right (away from camera)
      const ox2 = 270 - z * 42;
      const oy2 = 84 - x * 24;
      origLine.setAttribute('x2', ox2.toFixed(1));
      origLine.setAttribute('y2', oy2.toFixed(1));
      origLine.setAttribute('stroke', z > 0 ? '#f87171' : '#34d399');
      const lead = document.getElementById('s8OrigLead');
      if (lead) {
        lead.setAttribute('x2', ox2.toFixed(1));
        lead.setAttribute('y2', oy2.toFixed(1));
        lead.setAttribute('stroke', z > 0 ? '#f87171' : '#34d399');
      }
    }
    if (fixLine) {
      const fx2 = 270 - nz * 42;
      const fy2 = 84 - nx * 24;
      fixLine.setAttribute('x2', fx2.toFixed(1));
      fixLine.setAttribute('y2', fy2.toFixed(1));
      const fLead = document.getElementById('s8FixLead');
      if (fLead) {
        fLead.setAttribute('x1', fx2.toFixed(1));
        fLead.setAttribute('y1', fy2.toFixed(1));
      }
    }
    if (origLbl) {
      origLbl.textContent = z > 0 ? `原 z=+${z.toFixed(2)} 朝前风险` : `原 z=${z.toFixed(2)} 已朝后`;
      origLbl.setAttribute('fill', z > 0 ? '#f87171' : '#34d399');
    }
    syncAllThree();
  }

  // ---------------------------------------------------------------------------
  // 4. Render All 8 Steps
  // ---------------------------------------------------------------------------
  function renderStep() {
    const s = state.step;
    tabBtns.forEach(b => b.classList.toggle('is-active', Number(b.dataset.w3dstep) === s));
    stepStatus.textContent = `第 ${s} 步 / 共 8 步`;
    btnPrev.disabled = s === 1;
    btnNext.disabled = s === 8;
    btnNext.textContent = s === 8 ? '已到第 8 步 ✓' : '下一步 →';

    if (threeHost.parentElement !== hiddenPool) hiddenPool.appendChild(threeHost);

    if (s === 1) {
      const cards = HATCH_INFO.map(info => `
        <div class="tex-card">
          <img src="${TEX_DIR}${info.file}" alt="${info.file}" />
          <strong>hatch_${info.id}</strong>
          <span>${info.role}</span>
          <small>均亮 ${info.mean.toFixed(3)} (${info.g255}/255)</small>
        </div>`).join('')
        + `<div class="tex-card"><div class="tex-white-swatch">纯白纸<br/>(1,1,1)</div><strong>whiteColor</strong><span>最亮档位</span><small>均亮 1.000 (255/255)</small></div>`;

      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 01 · 先认清 7 张描图纸</div><h2>6 张白底黑线真贴图 + 1 份纯白纸</h2></div>
          <span class="step-loc">Hatching.shader · L3-L16</span>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>这 6 张图对应灯箱底层的 6 张描图纸（白纸 <code>255→1.0</code>、黑线 <code>0→0.0</code>），再加上 1 份纯白纸 <code>(1, 1, 1)</code> 组成 <strong>7 个亮度档位</strong>。每张更暗的图都保留了上一张的旧黑线，再往空隙添新线。</p>
            </div>
            ${renderCodePanel('Properties 面板声明', 'Hatching.shader · L3-L16', [
              { ln: 3, code: 'Properties {' },
              { ln: 5, code: '    _Color ("Color Tint", Color) = (1, 1, 1, 1)', dim: true },
              { ln: 6, code: '    _TileFactor ("Tile Factor", Float) = 1', dim: true },
              { ln: 7, code: '    _Outline ("Outline", Range(0, 1)) = 0.1', dim: true },
              { ln: 8, code: '    _OutlineColor ("Outline Color", Color) = (0, 0, 0, 1)', dim: true },
              { ln: 10, code: '    [NoScaleOffset] _Hatch0 ("Hatch 0", 2D) = "white" {}', hi: true },
              { ln: 11, code: '    [NoScaleOffset] _Hatch1 ("Hatch 1", 2D) = "white" {}', hi: true },
              { ln: 12, code: '    [NoScaleOffset] _Hatch2 ("Hatch 2", 2D) = "white" {}', hi: true },
              { ln: 13, code: '    [NoScaleOffset] _Hatch3 ("Hatch 3", 2D) = "white" {}', hi: true },
              { ln: 14, code: '    [NoScaleOffset] _Hatch4 ("Hatch 4", 2D) = "white" {}', hi: true },
              { ln: 15, code: '    [NoScaleOffset] _Hatch5 ("Hatch 5", 2D) = "white" {}', hi: true },
              { ln: 16, code: '}' }
            ])}
            <div class="calc-box">
              <div class="calc-title">为什么要把“纯白纸”也算作第 7 张？</div>
              <div class="calc-note" style="margin-top:0;color:var(--ink-2);">显卡把 6 张图的颜色乘各自占比再相加；如果最亮处 6 个占比全是 <code>0</code>，加出来是纯黑 <code>(0,0,0)</code>，所以第 7 档 <code>whiteColor</code> 负责补足剩下的份额。</div>
            </div>
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">仓库真实贴图（Assets/Textures/Chapter14/）<span>0 号最疏 · 5 号最密</span></div>
              <div class="tex-grid-7">${cards}</div>
              <p class="vis-cap">材质 <code>HatchingMat.mat</code>：<code>_TileFactor = 8</code> · <code>_Outline = 0.005</code> · <code>_Color = (1,1,1,1)</code></p>
            </div>
          </div>
        </div>`;
      syncAllThree();
    } else if (s === 2) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 02 · 顶点着色器 ForwardVert 开头</div><h2>算出平铺坐标 uv 与受光亮度 diff</h2></div>
          <span class="step-loc">Hatching.shader · L151-L163</span>
        </div>
        <div class="ctrl-bar">
          <div class="ctrl-row">
            <label class="ctrl-label">光线夹角 θ <input id="slS2Ang" type="range" min="0" max="150" step="1" value="${state.angleDeg}" /><output id="outS2Ang">${state.angleDeg}°</output></label>
            <button type="button" class="btn" data-ang="0">0° 正照</button>
            <button type="button" class="btn" data-ang="60">60° 点 P</button>
            <button type="button" class="btn" data-ang="120">120° 背光</button>
          </div>
          <div class="ctrl-row">
            <label class="ctrl-label">平铺倍数 _TileFactor <input id="slS2Tile" type="range" min="1" max="12" step="1" value="${state.tile}" /><output id="outS2Tile">${state.tile}</output></label>
            <button type="button" class="btn" data-tile="1">1 太粗</button>
            <button type="button" class="btn" data-tile="8">8 材质实值</button>
            <span class="ctrl-hint">拖动看箭头投影、平铺网格与顶部全貌球同步变</span>
          </div>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>把 <code>input.uv</code> 乘 <code>_TileFactor</code> 铺成细密小砖；再取世界空间里<strong>从表面指向光源</strong>的 <code>lightDirWS</code> 与法线 <code>normalWS</code> 点乘得 <code>cosθ</code>，用 <code>max(0.0h, ...)</code> 把背光负数截为 <code>0</code>。</p>
            </div>
            ${renderCodePanel('ForwardVert 连续上下文', 'Hatching.shader · L151-L163', [
              { ln: 151, code: 'ForwardVaryings ForwardVert(ForwardAttributes input) {' },
              { ln: 154, code: '    VertexPositionInputs posInputs = GetVertexPositionInputs(input.positionOS.xyz);', dim: true },
              { ln: 155, code: '    output.positionCS = posInputs.positionCS;', dim: true },
              { ln: 156, code: '    output.positionWS = posInputs.positionWS;', dim: true },
              { id: 'uv', ln: 157, code: '    output.uv = input.uv * _TileFactor;', hi: true, val: '' },
              { ln: 160, code: '    Light mainLight = GetMainLight();', hi: true },
              { ln: 161, code: '    half3 lightDirWS = SafeNormalize(mainLight.direction);', hi: true },
              { ln: 162, code: '    half3 normalWS = TransformObjectToWorldNormal(input.normalOS);', hi: true },
              { id: 'diff', ln: 163, code: '    half diff = max(0.0h, dot(lightDirWS, normalWS));', hi: true, val: '' }
            ], 's2Code')}
            <div class="calc-box is-ok" id="s2Calc"></div>
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">光线夹角与投影（世界空间 WS）<span>两箭头等长 = 1</span></div>
              <svg viewBox="0 0 420 190" aria-label="法线与光线夹角投影图">
                <circle cx="150" cy="148" r="78" fill="#13161c" stroke="#353e4d" stroke-width="2"/>
                <line x1="60" y1="70" x2="240" y2="70" stroke="#353e4d" stroke-width="1.2" stroke-dasharray="4 3"/>
                <line x1="150" y1="70" x2="150" y2="14" stroke="#60a5fa" stroke-width="2.6"/>
                <line x1="150" y1="70" x2="150" y2="132" stroke="#586274" stroke-width="1.4" stroke-dasharray="3 2"/>
                <text x="158" y="22" fill="#60a5fa" font-size="11.5" font-family="monospace">normalWS (长1)</text>
                <line id="s2LightLine" x1="150" y1="70" x2="198.5" y2="42" stroke="#fbbf24" stroke-width="2.6"/>
                <line id="s2ProjLine" x1="198.5" y1="42" x2="150" y2="42" stroke="#34d399" stroke-width="1.8" stroke-dasharray="3 2"/>
                <rect x="228" y="28" width="166" height="22" rx="4" fill="#090b0e" stroke="#fbbf24" stroke-opacity="0.5"/>
                <text id="s2LightTxt" x="236" y="43" fill="#fbbf24" font-size="11" font-family="monospace">lightDirWS (60°)</text>
                <rect x="18" y="28" width="122" height="22" rx="4" fill="#090b0e" stroke="#34d399" stroke-opacity="0.5"/>
                <text id="s2ProjTxt" x="26" y="43" fill="#34d399" font-size="11" font-family="monospace">投影 = +0.50</text>
                <circle cx="150" cy="70" r="5" fill="#eceff4" stroke="#3b82f6" stroke-width="2"/>
                <text x="122" y="88" fill="#eceff4" font-size="11.5" font-weight="700" font-family="monospace">点 P</text>
              </svg>
            </div>
            <div class="vis-box">
              <div class="vis-title">真实贴图平铺对比（hatch_2.jpg）<span>Repeat 采样</span></div>
              <div class="tile-pair">
                <div><div class="tile-sample is-1x"><span class="tile-dot" style="left:28%;top:72%;"></span></div><div class="tile-label">固定 <code>_TileFactor = 1</code>（对比）</div></div>
                <div><div class="tile-sample" id="s2TileCur" style="background-size:12.5% 12.5%;"><span class="tile-dot" style="left:28%;top:72%;"></span></div><div class="tile-label" id="s2TileLbl"></div></div>
              </div>
            </div>
          </div>
        </div>`;

      updateStep2Live();
      document.getElementById('slS2Ang').addEventListener('input', e => { state.angleDeg = Number(e.target.value); updateStep2Live(); });
      document.getElementById('slS2Tile').addEventListener('input', e => { state.tile = Number(e.target.value); updateStep2Live(); });
      stepContent.querySelectorAll('[data-ang]').forEach(b => b.addEventListener('click', () => {
        state.angleDeg = Number(b.dataset.ang);
        document.getElementById('slS2Ang').value = String(state.angleDeg);
        updateStep2Live();
      }));
      stepContent.querySelectorAll('[data-tile]').forEach(b => b.addEventListener('click', () => {
        state.tile = Number(b.dataset.tile);
        document.getElementById('slS2Tile').value = String(state.tile);
        updateStep2Live();
      }));
    } else if (s === 3) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 03 · ForwardVert 分配 6 张描图纸占比</div><h2>乘 7.0 拉成 0~7 推子标尺，拖滑块看分支切换</h2></div>
          <span class="step-loc">Hatching.shader · L165-L204</span>
        </div>
        <div class="ctrl-bar">
          <div class="ctrl-row">
            <label class="ctrl-label">受光亮度 diff <input id="slS3Diff" type="range" min="0" max="1" step="0.01" value="${state.diff.toFixed(2)}" /><output id="outS3Diff">${state.diff.toFixed(2)}</output></label>
            <button type="button" class="btn" data-d3="0.10">0.10 暗部</button>
            <button type="button" class="btn" data-d3="0.50">0.50 P</button>
            <button type="button" class="btn" data-d3="0.80">0.80 Q</button>
            <button type="button" class="btn" data-d3="0.95">0.95 R</button>
          </div>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p><strong>为什么乘 <code>7.0</code> 而不是 <code>6.0</code>？</strong> 乘 <code>7.0</code> 后 <code>hatchFactor</code>（简记 <code>hf</code>）在 <code>(6.0, 7.0]</code>（即 <code>diff &gt; 0.857</code>）整段都是干净纯白高光，且刻度全为整数。</p>
              <p><strong>必须从大到小写 <code>else if</code>：</strong>若从小到大写 <code>else if</code>，中灰数会被前面小条件截胡；若不用 <code>else</code>，后面的分支会覆盖前面的结果。顶点算完 3 个角后，显卡通过<strong>三角形线性插值</strong>把权重传进片元。</p>
            </div>
            ${renderCodePanel('ForwardVert 完整 7 段分支', 'Hatching.shader · L165-L204', [
              { ln: 165, code: 'output.hatchWeights0 = half3(0, 0, 0); // (w0,w1,w2)' },
              { ln: 166, code: 'output.hatchWeights1 = half3(0, 0, 0); // (w3,w4,w5)' },
              { id: 'hf', ln: 168, code: 'half hatchFactor = diff * 7.0h;', hi: true, val: '' },
              { id: 'b6', ln: 173, code: 'if (hatchFactor > 6.0h) { /* 全 0 留白 */ }' },
              { id: 'b5', ln: 177, code: 'else if (hatchFactor > 5.0h) { w0 = 6.0h - hf; }' },
              { id: 'b4', ln: 181, code: 'else if (hatchFactor > 4.0h) { w0 = hf - 4; w1 = 1 - w0; }' },
              { id: 'b3', ln: 186, code: 'else if (hatchFactor > 3.0h) { w1 = hf - 3; w2 = 1 - w1; }' },
              { id: 'b2', ln: 191, code: 'else if (hatchFactor > 2.0h) { w2 = hf - 2; w3 = 1 - w2; }' },
              { id: 'b1', ln: 196, code: 'else if (hatchFactor > 1.0h) { w3 = hf - 1; w4 = 1 - w3; }' },
              { id: 'b0', ln: 201, code: 'else { w4 = saturate(hf); w5 = 1 - w4; }' }
            ], 's3Code')}
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">0~7 推子标尺（每格缩略图对应左端刻度档）<span id="s3TitleHf">hf = 3.50</span></div>
              ${buildRulerHTML(state.diff * 7, `hf = ${(state.diff * 7).toFixed(2)}`, '', [1, 2], false)}
              <div class="wboxes">
                <div class="wbox">
                  <div class="wbox-name">hatchWeights0 (.x / .y / .z)</div>
                  <div class="wbox-row">
                    <div class="wslot" id="s3Slot0"><small>.x (h0)</small><strong id="s3Val0">0.00</strong></div>
                    <div class="wslot" id="s3Slot1"><small>.y (h1)</small><strong id="s3Val1">0.50</strong></div>
                    <div class="wslot" id="s3Slot2"><small>.z (h2)</small><strong id="s3Val2">0.50</strong></div>
                  </div>
                </div>
                <div class="wbox">
                  <div class="wbox-name">hatchWeights1 (.x / .y / .z)</div>
                  <div class="wbox-row">
                    <div class="wslot" id="s3Slot3"><small>.x (h3)</small><strong id="s3Val3">0.00</strong></div>
                    <div class="wslot" id="s3Slot4"><small>.y (h4)</small><strong id="s3Val4">0.00</strong></div>
                    <div class="wslot" id="s3Slot5"><small>.z (h5)</small><strong id="s3Val5">0.00</strong></div>
                  </div>
                </div>
              </div>
              <p class="vis-cap"><code>L163 max(0.0h, ...)</code> 与 <code>L203 saturate(hf)</code> 两道保险共同挡住背光负数；拖动滑块看相邻两格始终此消彼长。</p>
            </div>
          </div>
        </div>`;

      updateStep3Live();
      document.getElementById('slS3Diff').addEventListener('input', e => { state.diff = Number(e.target.value); updateStep3Live(); });
      stepContent.querySelectorAll('[data-d3]').forEach(b => b.addEventListener('click', () => {
        state.diff = Number(b.dataset.d3);
        document.getElementById('slS3Diff').value = state.diff.toFixed(2);
        updateStep3Live();
      }));
    } else if (s === 4) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 04 · 亮部与高光分支</div><h2>为什么 5~6 这格写成 6.0h - hatchFactor？</h2></div>
          <span class="step-loc">Hatching.shader · L173-L180</span>
        </div>
        <div class="ctrl-bar">
          <div class="ctrl-row">
            <label class="ctrl-label">亮部亮度 diff <input id="slS4Diff" type="range" min="0.72" max="1.00" step="0.01" value="${state.s4Diff.toFixed(2)}" /><output id="outS4Diff">${state.s4Diff.toFixed(2)}</output></label>
            <button type="button" class="btn" data-d4="0.73">0.73 刚进 5~6</button>
            <button type="button" class="btn" data-d4="0.80">0.80 Q</button>
            <button type="button" class="btn" data-d4="0.85">0.85 快到 6</button>
            <button type="button" class="btn" data-d4="0.95">0.95 纯白 R</button>
          </div>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>在 <code>(4, 5]</code> 到 <code>(0, 1]</code> 这几段，左右两邻都是描图纸，两个权重都要填进盒子里。但跨过刻度 <code>5.0</code> 后，右边邻着的是<strong>纯白纸</strong>，盒子里没有纯白纸的槽位，所以只需算出 <code>hatch_0</code> 占多少，余量留到片元补白。</p>
              <p>越靠近 <code>6.0</code> 应该越白：纯白份额 = <code>hf - 5.0</code>，反推出 <code>hatch_0</code> 份额 = <code>1.0 - (hf - 5.0) = 6.0 - hf</code>。</p>
            </div>
            ${renderCodePanel('ForwardVert 亮部与纯白分支', 'Hatching.shader · L168-L185', [
              { id: 'hf', ln: 168, code: 'half hatchFactor = diff * 7.0h;', hi: true, val: '' },
              { id: 'b6', ln: 173, code: 'if (hatchFactor > 6.0h)', val: '' },
              { ln: 175, code: '    // 6 格全保持 0，片元补 100% 纯白', dim: true },
              { id: 'b5', ln: 177, code: 'else if (hatchFactor > 5.0h)', val: '' },
              { ln: 178, code: '{', dim: true },
              { id: 'w0', ln: 179, code: '    output.hatchWeights0.x = 6.0h - hatchFactor;', val: '' },
              { ln: 180, code: '}', dim: true },
              { ln: 181, code: 'else if (hatchFactor > 4.0h)', dim: true },
              { ln: 183, code: '    output.hatchWeights0.x = hatchFactor - 4.0h;', dim: true }
            ], 's4Code')}
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">0~7 推子标尺（重点看 5.0 → 7.0 亮区）<span>单调变亮</span></div>
              ${buildRulerHTML(state.s4Diff * 7, `hf = ${(state.s4Diff * 7).toFixed(2)}`, 'is-ok', [0], true)}
              <div style="margin-top:14px;">
                <div class="stack-item-head"><strong>5~6 区间份额分配</strong><span id="s4BarTxt"></span></div>
                <div class="stack-bar" id="s4Bar"></div>
              </div>
              <p class="vis-cap"><code>hf</code> 从 <code>5.0</code> 滑到 <code>6.0</code> 时，<code>hatch_0</code> 从 <code>100%</code> 平稳降到 <code>0%</code>，正好无缝接上 <code>&gt; 6.0h</code> 的纯白高光区。</p>
            </div>
          </div>
        </div>`;

      updateStep4Live();
      document.getElementById('slS4Diff').addEventListener('input', e => { state.s4Diff = Number(e.target.value); updateStep4Live(); });
      stepContent.querySelectorAll('[data-d4]').forEach(b => b.addEventListener('click', () => {
        state.s4Diff = Number(b.dataset.d4);
        document.getElementById('slS4Diff').value = state.s4Diff.toFixed(2);
        updateStep4Live();
      }));
    } else if (s === 5) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 05 · 片元着色器 ForwardFrag 前半段</div><h2>采样 6 张图乘占比，为什么旧线不会发虚？</h2></div>
          <span class="step-loc">Hatching.shader · L210-L217</span>
        </div>
        <div class="ctrl-bar">
          <div class="ctrl-row">
            <label class="ctrl-label">受光亮度 diff <input id="slS5Diff" type="range" min="0" max="1" step="0.01" value="${state.diff.toFixed(2)}" /><output id="outS5Diff">${state.diff.toFixed(2)}</output></label>
            <button type="button" class="btn" data-d5="0.27">0.27 暗部</button>
            <button type="button" class="btn" data-d5="0.50">0.50 P</button>
            <button type="button" class="btn" data-d5="0.80">0.80 Q (淡出)</button>
            <span class="ctrl-hint">切到 0.80 对比“与白纸混时线条柔和淡出”</span>
          </div>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>因为每张更暗的描图纸都保留了上一张的旧黑线，两张图互混时旧线 <code>0.0 × wA + 0.0 × wB = 0.00</code> 稳稳保持实黑，新线逐步浮现；直到最亮段 <code>hatch_0</code> 与纯白纸混合时，细线才按比例淡出成浅灰融入白纸。</p>
            </div>
            ${renderCodePanel('ForwardFrag 采样与加权', 'Hatching.shader · L210-L217', [
              { ln: 210, code: 'half4 ForwardFrag(ForwardVaryings input) : SV_Target {' },
              { id: 't0', ln: 212, code: '    half3 hatchTex0 = SAMPLE_TEXTURE2D(_Hatch0, sampler_Hatch0, input.uv).rgb * input.hatchWeights0.x;', val: '' },
              { id: 't1', ln: 213, code: '    half3 hatchTex1 = SAMPLE_TEXTURE2D(_Hatch1, sampler_Hatch1, input.uv).rgb * input.hatchWeights0.y;', val: '' },
              { id: 't2', ln: 214, code: '    half3 hatchTex2 = SAMPLE_TEXTURE2D(_Hatch2, sampler_Hatch2, input.uv).rgb * input.hatchWeights0.z;', val: '' },
              { id: 't3', ln: 215, code: '    half3 hatchTex3 = SAMPLE_TEXTURE2D(_Hatch3, sampler_Hatch3, input.uv).rgb * input.hatchWeights1.x;', val: '' },
              { id: 't4', ln: 216, code: '    half3 hatchTex4 = SAMPLE_TEXTURE2D(_Hatch4, sampler_Hatch4, input.uv).rgb * input.hatchWeights1.y;', val: '' },
              { id: 't5', ln: 217, code: '    half3 hatchTex5 = SAMPLE_TEXTURE2D(_Hatch5, sampler_Hatch5, input.uv).rgb * input.hatchWeights1.z;', val: '' }
            ], 's5Code')}
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">真实贴图动态混合（双层 CSS 等价加权）<span>顶层 × α + 底层 × (1 − α)</span></div>
              <div class="blend-trio" id="s5Trio"></div>
              <table class="mini-table">
                <thead><tr><th>像素位置</th><th>两档原值</th><th>加权相加结果</th></tr></thead>
                <tbody id="s5TableBody"></tbody>
              </table>
            </div>
          </div>
        </div>`;

      updateStep5Live();
      document.getElementById('slS5Diff').addEventListener('input', e => { state.diff = Number(e.target.value); updateStep5Live(); });
      stepContent.querySelectorAll('[data-d5]').forEach(b => b.addEventListener('click', () => {
        state.diff = Number(b.dataset.d5);
        document.getElementById('slS5Diff').value = state.diff.toFixed(2);
        updateStep5Live();
      }));
    } else if (s === 6) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 06 · ForwardFrag 后半段收口</div><h2>差额补纯白 whiteColor，再乘染色与阴影输出</h2></div>
          <span class="step-loc">Hatching.shader · L220-L231</span>
        </div>
        <div class="ctrl-bar">
          <div class="ctrl-row">
            <label class="ctrl-label">受光亮度 diff <input id="slS6Diff" type="range" min="0" max="1" step="0.01" value="${state.s6Diff.toFixed(2)}" /><output id="outS6Diff">${state.s6Diff.toFixed(2)}</output></label>
            <button type="button" class="btn" data-d6="0.50">0.50 P</button>
            <button type="button" class="btn" data-d6="0.80">0.80 Q</button>
            <button type="button" class="btn" data-d6="0.95">0.95 R</button>
          </div>
          <div class="ctrl-row">
            <label class="ctrl-label">阴影衰减 atten <input id="slS6Atten" type="range" min="0.20" max="1.00" step="0.05" value="${state.atten.toFixed(2)}" /><output id="outS6Atten">${state.atten.toFixed(2)}</output></label>
            <button type="button" class="btn" data-a6="1.00">1.00 无遮挡</button>
            <button type="button" class="btn" data-a6="0.30">0.30 阴影</button>
          </div>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>6 张图结果相加后若总占比不足 <code>1.0</code>，用 <code>saturate(1.0h - weightSum)</code> 算出差额（加 <code>saturate</code> 防插值误差略超 <code>1.0</code> 出现负数），乘纯白 <code>(1, 1, 1)</code> 补齐；最后乘染色 <code>_Color.rgb</code> 与阴影衰减 <code>atten</code> 输出。</p>
            </div>
            ${renderCodePanel('ForwardFrag 补白纸与输出', 'Hatching.shader · L220-L231', [
              { id: 'wsum', ln: 220, code: '    half weightSum = input.hatchWeights0.x + ... + input.hatchWeights1.z;', hi: true, val: '' },
              { id: 'white', ln: 222, code: '    half3 whiteColor = half3(1.0h, 1.0h, 1.0h) * saturate(1.0h - weightSum);', hi: 'ok', val: '' },
              { ln: 224, code: '    half3 hatchColor = hatchTex0 + ... + hatchTex5 + whiteColor;', hi: true },
              { ln: 226, code: '    float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);', dim: true },
              { ln: 227, code: '    Light mainLight = GetMainLight(shadowCoord);', dim: true },
              { id: 'atten', ln: 228, code: '    half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;', hi: true, val: '' },
              { ln: 230, code: '    return half4(hatchColor * _Color.rgb * atten, 1.0h);', hi: 'ok' },
              { ln: 231, code: '}' }
            ], 's6Code')}
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">当前像素 100% 配方堆叠条<span>总占比恒为 100%</span></div>
              <div class="stack-item-head"><strong>实时占比分布</strong><span id="s6BarMeta"></span></div>
              <div class="stack-bar" id="s6Bar"></div>
              <div class="q-preview-row">
                <div class="blend-stage" id="s6BlendStage"></div>
                <div id="s6PrevTxt"></div>
              </div>
              <p class="vis-cap">把 <code>atten</code> 拖到 <code>0.30</code> 可直观看到当前写法直接把白纸和线条一起压暗；如需阴影里自动长出更密排线，可在片元先乘 <code>atten</code> 再查 7 档标尺。</p>
            </div>
          </div>
        </div>`;

      updateStep6Live();
      document.getElementById('slS6Diff').addEventListener('input', e => { state.s6Diff = Number(e.target.value); updateStep6Live(); });
      document.getElementById('slS6Atten').addEventListener('input', e => { state.atten = Number(e.target.value); updateStep6Live(); });
      stepContent.querySelectorAll('[data-d6]').forEach(b => b.addEventListener('click', () => {
        state.s6Diff = Number(b.dataset.d6);
        document.getElementById('slS6Diff').value = state.s6Diff.toFixed(2);
        updateStep6Live();
      }));
      stepContent.querySelectorAll('[data-a6]').forEach(b => b.addEventListener('click', () => {
        state.atten = Number(b.dataset.a6);
        document.getElementById('slS6Atten').value = state.atten.toFixed(2);
        updateStep6Live();
      }));
    } else if (s === 7) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 07 · 全链路联动验算</div><h2>代码高亮、2D 真贴图混合与 3D 素描球同步变</h2></div>
          <span class="step-loc">Hatching.shader · L157-L230</span>
        </div>
        <div class="ctrl-bar">
          <div class="ctrl-row">
            <label class="ctrl-label">亮度 diff <input id="slS7Diff" type="range" min="0" max="1" step="0.01" value="${state.diff.toFixed(2)}" /><output id="outS7Diff">${state.diff.toFixed(2)}</output></label>
            <button type="button" class="btn" data-preset="0.50">P · 0.50</button>
            <button type="button" class="btn" data-preset="0.80">Q · 0.80</button>
            <button type="button" class="btn" data-preset="0.95">R · 0.95</button>
            <label class="ctrl-label" style="flex:0 1 240px;">平铺倍数 <input id="slS7Tile" type="range" min="1" max="12" step="1" value="${state.tile}" /><output id="outS7Tile">${state.tile}</output></label>
          </div>
          <div class="ctrl-row">
            <span style="font-size:12px;color:var(--muted);">可选对比：</span>
            <button type="button" class="btn btn-ok ${state.s7Mode === 'normal' ? 'is-active' : ''}" data-s7mode="normal">正常渲染</button>
            <button type="button" class="btn btn-warn ${state.s7Mode === 'nowhite' ? 'is-active' : ''}" data-s7mode="nowhite">去掉 whiteColor</button>
            <button type="button" class="btn btn-warn ${state.s7Mode === 'hard' ? 'is-active' : ''}" data-s7mode="hard">只取单张图</button>
          </div>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            ${renderCodePanel('实时追踪：ForwardVert + ForwardFrag', 'Hatching.shader · L157-L230', [
              { id: 'uv', ln: 157, code: 'output.uv = input.uv * _TileFactor;', val: '' },
              { id: 'diff', ln: 163, code: 'half diff = max(0.0h, dot(lightDirWS, normalWS));', val: '' },
              { id: 'hf', ln: 168, code: 'half hatchFactor = diff * 7.0h;', val: '' },
              { id: 'b6', ln: 173, code: 'if (hf > 6.0h) { /* 6 格全 0 */ }', val: '' },
              { id: 'b5', ln: 177, code: 'else if (hf > 5.0h) { w0 = 6.0h - hf; }', val: '' },
              { id: 'b4', ln: 181, code: 'else if (hf > 4.0h) { w0 = hf - 4; w1 = 1 - w0; }', val: '' },
              { id: 'b3', ln: 186, code: 'else if (hf > 3.0h) { w1 = hf - 3; w2 = 1 - w1; }', val: '' },
              { id: 'b2', ln: 191, code: 'else if (hf > 2.0h) { w2 = hf - 2; w3 = 1 - w2; }', val: '' },
              { id: 'b1', ln: 196, code: 'else if (hf > 1.0h) { w3 = hf - 1; w4 = 1 - w3; }', val: '' },
              { id: 'b0', ln: 201, code: 'else { w4 = saturate(hf); w5 = 1 - w4; }', val: '' },
              { id: 'wsum', ln: 220, code: 'half weightSum = w0 + w1 + w2 + w3 + w4 + w5;', val: '' },
              { id: 'white', ln: 222, code: 'half3 whiteColor = (1,1,1) * saturate(1 - weightSum);', val: '' },
              { ln: 230, code: 'return half4(hatchColor * _Color.rgb * atten, 1.0h);', dim: true }
            ], 's7CodeTrace')}
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">真实 2D 贴图混合方块<span>实时同步</span></div>
              <div class="live-mix-row">
                <div class="blend-stage" id="s7BlendStage"></div>
                <div class="live-meta" id="s7BlendMeta"></div>
              </div>
            </div>
            <div class="vis-box">
              <div class="vis-title">离线 3D 素描球<span>蓝环 = max(0, dot(N,L)) = diff</span></div>
              <div id="s7ThreeSlot"></div>
            </div>
          </div>
        </div>`;

      document.getElementById('s7ThreeSlot').appendChild(threeHost);
      if (stepView) stepView.resize(threeHost);
      updateStep7Live();

      const slD = document.getElementById('slS7Diff');
      slD.addEventListener('input', e => { state.diff = Number(e.target.value); updateStep7Live(); });
      document.getElementById('slS7Tile').addEventListener('input', e => { state.tile = Number(e.target.value); updateStep7Live(); });
      stepContent.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
        state.diff = Number(b.dataset.preset);
        slD.value = state.diff.toFixed(2);
        updateStep7Live();
      }));
      stepContent.querySelectorAll('[data-s7mode]').forEach(b => b.addEventListener('click', () => {
        state.s7Mode = b.dataset.s7mode;
        stepContent.querySelectorAll('[data-s7mode]').forEach(btn => btn.classList.toggle('is-active', btn === b));
        updateStep7Live();
      }));
    } else if (s === 8) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 08 · Outline 描边（书写序 1/2，实际与主体同在阶段 3 执行）</div><h2>背面沿法线向外推一圈，再用正面挡住中间</h2></div>
          <span class="step-loc">Hatching.shader · L66-L115</span>
        </div>
        <div class="ctrl-bar">
          <div class="ctrl-row">
            <label class="ctrl-label">背面原法线 z <input id="slS8Z" type="range" min="-0.80" max="0.80" step="0.05" value="${state.s8Z.toFixed(2)}" /><output id="outS8Z">${(state.s8Z >= 0 ? '+' : '') + state.s8Z.toFixed(2)}</output></label>
            <button type="button" class="btn" data-z8="0.60">+0.60 朝前风险</button>
            <button type="button" class="btn" data-z8="-0.60">-0.60 已朝后</button>
            <span class="ctrl-hint">拖动看强制压 z = -0.5 如何稳稳偏向相机后方</span>
          </div>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p><strong>Outline</strong> 用 <code>Cull Front</code> 只画背面黑壳，沿观察空间法线外扩 <code>_Outline = 0.005</code>；<strong>ForwardLit</strong> 用 <code>Cull Back</code> 画正面。依靠<strong>深度测试</strong>（近挡远），正面盖住中间黑底，外圈露出一圈细黑边。</p>
            </div>
            ${renderCodePanel('OutlineVert 与 OutlineFrag', 'Hatching.shader · L66-L115', [
              { ln: 70, code: 'Cull Front  // 扔掉正面，只画背面黑壳', hi: true },
              { ln: 93, code: 'float3 posWS = TransformObjectToWorld(input.positionOS.xyz);' },
              { ln: 94, code: 'float3 posVS = TransformWorldToView(posWS);' },
              { ln: 98, code: 'float3 normalWS = TransformObjectToWorldNormal(input.normalOS);' },
              { ln: 99, code: 'float3 normalVS = TransformWorldToViewDir(normalWS, true);' },
              { ln: 103, code: 'normalVS.z = -0.5;', hi: 'ok', val: '压向相机后方' },
              { ln: 104, code: 'posVS += normalize(normalVS) * _Outline;', hi: 'ok', val: '外扩 0.005' },
              { ln: 106, code: 'output.positionCS = TransformWViewToHClip(posVS);' },
              { ln: 112, code: 'return half4(_OutlineColor.rgb, 1.0h);', hi: true }
            ])}
            <div class="calc-box is-ok" id="s8Calc"></div>
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">双壳截面示意图（观察空间 VS，相机在左朝 -Z 看）<span>深度测试遮挡</span></div>
              <svg viewBox="0 0 420 162" aria-label="背面黑壳与正面素描球截面">
                <defs>
                  <marker id="arrCam" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#60a5fa"/></marker>
                  <marker id="arrFix" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#34d399"/></marker>
                  <marker id="arrOrig" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#f87171"/></marker>
                </defs>
                <!-- Camera body on left + lens cone opening right + rightward -Z arrow -->
                <rect x="14" y="72" width="22" height="24" rx="3" fill="#1e293b" stroke="#60a5fa" stroke-width="1.6"/>
                <polygon points="36,78 48,71 48,97 36,90" fill="#60a5fa" fill-opacity="0.35" stroke="#60a5fa" stroke-width="1.2"/>
                <line x1="52" y1="84" x2="114" y2="84" stroke="#60a5fa" stroke-width="2" marker-end="url(#arrCam)"/>
                <text x="16" y="60" fill="#60a5fa" font-size="11" font-family="monospace">相机朝 -Z →</text>
                <!-- Exact semicircles centered at (210, 84): back arc rightmost vertex is (270, 84) -->
                <path d="M 210 24 A 60 60 0 0 1 210 144" fill="none" stroke="#f87171" stroke-width="7"/>
                <path d="M 210 32 A 52 52 0 0 0 210 136" fill="none" stroke="#eceff4" stroke-width="6"/>
                <!-- Original normal (dashed) & forced z=-0.5 normal (green solid) anchored at (270, 84) -->
                <line id="s8OrigArrow" x1="270" y1="84" x2="245" y2="65" stroke="#f87171" stroke-width="2.2" stroke-dasharray="3 2" marker-end="url(#arrOrig)"/>
                <line id="s8FixArrow" x1="270" y1="84" x2="292" y2="64" stroke="#34d399" stroke-width="2.4" marker-end="url(#arrFix)"/>
                <circle cx="270" cy="84" r="3" fill="#eceff4"/>
                <!-- Lead lines -->
                <line id="s8OrigLead" x1="176" y1="36" x2="245" y2="65" stroke="#f87171" stroke-width="1" stroke-opacity="0.65" stroke-dasharray="2 2"/>
                <rect x="116" y="14" width="136" height="22" rx="4" fill="#090b0e" stroke="#f87171" stroke-opacity="0.55"/>
                <text id="s8OrigLbl" x="123" y="29" fill="#f87171" font-size="10" font-family="monospace">原 z=+0.60 朝前风险</text>
                <line id="s8FixLead" x1="292" y1="64" x2="318" y2="96" stroke="#34d399" stroke-width="1" stroke-opacity="0.65" stroke-dasharray="2 2"/>
                <rect x="282" y="96" width="128" height="22" rx="4" fill="#090b0e" stroke="#34d399" stroke-opacity="0.55"/>
                <text x="289" y="111" fill="#34d399" font-size="10.5" font-family="monospace">z=-0.5 向后外扩</text>
                <!-- Front shell label -->
                <line x1="130" y1="122" x2="164" y2="112" stroke="#eceff4" stroke-width="1.2" stroke-dasharray="3 2"/>
                <rect x="16" y="112" width="114" height="22" rx="4" fill="#090b0e" stroke="#353e4d"/>
                <text x="23" y="127" fill="#eceff4" font-size="10.5" font-family="monospace">Cull Back 正面球</text>
                <text x="210" y="156" text-anchor="middle" fill="#828d9e" font-size="10">虚线=原法线 · 绿实线=压 z=-0.5 后稳定向后推</text>
              </svg>
            </div>
            <div class="vis-box">
              <div class="vis-title">3D 效果切换<span>Outline 开关</span></div>
              <div class="ctrl-row" style="margin-bottom:8px;">
                <button type="button" class="btn btn-ok ${state.s8Outline ? 'is-active' : ''}" id="btnOutlineOn">开描边</button>
                <button type="button" class="btn btn-warn ${!state.s8Outline ? 'is-active' : ''}" id="btnOutlineOff">关描边</button>
              </div>
              <div id="s8ThreeSlot"></div>
            </div>
          </div>
        </div>`;

      document.getElementById('s8ThreeSlot').appendChild(threeHost);
      if (stepView) stepView.resize(threeHost);
      updateStep8Live();

      document.getElementById('slS8Z').addEventListener('input', e => { state.s8Z = Number(e.target.value); updateStep8Live(); });
      stepContent.querySelectorAll('[data-z8]').forEach(b => b.addEventListener('click', () => {
        state.s8Z = Number(b.dataset.z8);
        document.getElementById('slS8Z').value = state.s8Z.toFixed(2);
        updateStep8Live();
      }));

      const bOn = document.getElementById('btnOutlineOn');
      const bOff = document.getElementById('btnOutlineOff');
      bOn.addEventListener('click', () => {
        state.s8Outline = true;
        bOn.classList.add('is-active');
        bOff.classList.remove('is-active');
        syncAllThree();
      });
      bOff.addEventListener('click', () => {
        state.s8Outline = false;
        bOff.classList.add('is-active');
        bOn.classList.remove('is-active');
        syncAllThree();
      });
    }
  }

  // Init Two On-Demand Three.js Views
  if (ovMount) {
    ovView = createHatchView(ovMount, Math.max(260, ovMount.clientWidth || 460), Math.max(220, ovMount.clientHeight || 290));
  }
  if (threeMount) {
    stepView = createHatchView(threeMount, 480, 290);
  }

  // Wire Top Overview Controls
  ovBtnHatch.addEventListener('click', () => {
    state.ovGray = false;
    ovBtnHatch.classList.add('is-active');
    ovBtnGray.classList.remove('is-active');
    syncAllThree();
  });
  ovBtnGray.addEventListener('click', () => {
    state.ovGray = true;
    ovBtnGray.classList.add('is-active');
    ovBtnHatch.classList.remove('is-active');
    syncAllThree();
  });
  ovLightAz.addEventListener('input', e => {
    state.lightAz = Number(e.target.value);
    ovLightOut.textContent = `${state.lightAz}°`;
    syncAllThree();
  });

  // Wire Stepper Navigation
  tabBtns.forEach(b => b.addEventListener('click', () => { state.step = Number(b.dataset.w3dstep); renderStep(); }));
  btnPrev.addEventListener('click', () => { if (state.step > 1) { state.step--; renderStep(); } });
  btnNext.addEventListener('click', () => { if (state.step < 8) { state.step++; renderStep(); } });

  window.addEventListener('resize', () => {
    if (ovView && ovMount) ovView.resize(ovMount);
    if (stepView && threeHost.parentElement !== hiddenPool) stepView.resize(threeHost);
  });

  renderStep();
})();

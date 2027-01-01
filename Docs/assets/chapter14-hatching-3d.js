/* Chapter 14.2: Hatching — Single-Pixel Code Walkthrough (Steps 1-8) + Synced 2D Real Textures & Offline Three.js Sphere */
(() => {
  'use strict';

  const stepContent = document.getElementById('stepContent');
  const stepStatus = document.getElementById('stepStatus');
  const btnPrev = document.getElementById('btnPrev');
  const btnNext = document.getElementById('btnNext');
  const tabBtns = Array.from(document.querySelectorAll('[data-w3dstep]'));
  const threeHost = document.getElementById('threeHost');
  const threeMount = document.getElementById('threeMount');
  const threeBadge = document.getElementById('threeBadge');
  const hiddenPool = document.querySelector('.sr-hidden-pool');

  if (!stepContent || !tabBtns.length) return;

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
    diff: 0.50,
    s7Mode: 'normal', // 'normal' | 'nowhite' | 'hard'
    s8Outline: true
  };

  // ---------------------------------------------------------------------------
  // 1. Exact Hatching Math (1:1 parity with Chapter14-Hatching.shader L155-L214)
  // ---------------------------------------------------------------------------
  function calcHatch(diff, mode) {
    const hf = diff * 7.0;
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
    const effectiveWhite = mode === 'nowhite' ? 0.0 : white;
    let mean = effectiveWhite * 1.0;
    for (let i = 0; i < 6; i++) mean += w[i] * HATCH_INFO[i].mean;

    // Pair description for 2D CSS real texture blend
    const activeTex = [];
    for (let i = 0; i < 6; i++) {
      if (w[i] > 0.001) activeTex.push({ id: i, weight: w[i] });
    }
    return { hf, w, weightSum, white, effectiveWhite, branch, mean, activeTex };
  }

  function esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderCodePanel(title, meta, rows) {
    const body = rows.map(r => {
      const cls = r.hi === 'ok' ? 'cl is-hi-ok' : r.hi ? 'cl is-hi' : r.dim ? 'cl is-dim' : 'cl';
      const valHtml = r.val ? `<span class="cl-val ${r.valCls || ''}">${esc(r.val)}</span>` : '';
      return `<div class="${cls}"${r.id ? ` data-cl="${r.id}"` : ''}><span class="cl-n">${esc(r.ln)}</span><code class="cl-t">${esc(r.code)}${valHtml}</code></div>`;
    }).join('');
    return `<div class="code-panel"><div class="code-cap"><strong>${esc(title)}</strong><span>${esc(meta)}</span></div><div class="code-lines">${body}</div></div>`;
  }

  // ---------------------------------------------------------------------------
  // 2. Offline Three.js Sphere (Zero CORS, Procedural TAM Matched to Repo Means)
  // ---------------------------------------------------------------------------
  let threeReady = false;
  let renderer = null;
  let scene = null;
  let camera = null;
  let controls = null;
  let bodyMat = null;
  let outlineMesh = null;
  let rafId = 0;

  function initThree() {
    if (!window.ShadowLabThree || !threeMount) return;
    const { THREE, OrbitControls } = window.ShadowLabThree;

    const TEX_SIZE = 256;
    const hatchTextures = [];
    function buildLevel(level) {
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
      function pass(deg, count, alpha, width, jitter) {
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
      }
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
      return tex;
    }
    for (let lv = 0; lv < 6; lv++) hatchTextures.push(buildLevel(lv));

    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (err) {
      threeMount.innerHTML = `<div style="padding:18px;color:#f87171;font-size:12px;">WebGL 初始化失败：${esc(err.message || err)}</div>`;
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(480, 300);
    renderer.setClearColor('#283142', 1);
    threeMount.innerHTML = '';
    threeMount.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, 480 / 300, 0.1, 40);
    camera.position.set(0.2, 0.35, 3.8);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.2;
    controls.maxDistance = 8.0;
    controls.update();

    const lightDir = new THREE.Vector3(0.55, 0.45, 0.70).normalize();
    const sunBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    sunBall.position.copy(lightDir).multiplyScalar(1.9);
    scene.add(sunBall);
    const arrow = new THREE.ArrowHelper(lightDir.clone().negate(), lightDir.clone().multiplyScalar(1.85), 0.55, 0xfbbf24, 0.14, 0.08);
    scene.add(arrow);

    const sphereGeo = new THREE.SphereGeometry(1.06, 64, 48);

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
      fragmentShader: /* glsl */ `
        void main() { gl_FragColor = vec4(0.04, 0.05, 0.07, 1.0); }
      `
    });

    bodyMat = new THREE.ShaderMaterial({
      side: THREE.FrontSide,
      uniforms: {
        uHatch0: { value: hatchTextures[0] },
        uHatch1: { value: hatchTextures[1] },
        uHatch2: { value: hatchTextures[2] },
        uHatch3: { value: hatchTextures[3] },
        uHatch4: { value: hatchTextures[4] },
        uHatch5: { value: hatchTextures[5] },
        uLightDirWS: { value: lightDir },
        uTileFactor: { value: 8.0 },
        uProbeDiff: { value: 0.50 },
        uShowRing: { value: 1 },
        uNoWhite: { value: 0 },
        uHardBand: { value: 0 }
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
        varying vec2 vUv;
        varying vec3 vNormalWS;

        void main() {
          float ndl = dot(normalize(vNormalWS), normalize(uLightDirWS));
          float diff = max(0.0, ndl);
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
          vec3 col = texture2D(uHatch0, vUv).rgb * w0.x
                   + texture2D(uHatch1, vUv).rgb * w0.y
                   + texture2D(uHatch2, vUv).rgb * w0.z
                   + texture2D(uHatch3, vUv).rgb * w1.x
                   + texture2D(uHatch4, vUv).rgb * w1.y
                   + texture2D(uHatch5, vUv).rgb * w1.z
                   + vec3(ww);

          if (uShowRing == 1) {
            float ringDist = (uProbeDiff <= 0.005) ? abs(ndl) : abs(diff - uProbeDiff);
            float ring = 1.0 - smoothstep(0.012, 0.026, ringDist);
            col = mix(col, vec3(0.23, 0.51, 0.96), ring * 0.92);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    outlineMesh = new THREE.Mesh(sphereGeo, outlineMat);
    const bodyMesh = new THREE.Mesh(sphereGeo, bodyMat);
    scene.add(outlineMesh);
    scene.add(bodyMesh);
    threeReady = true;

    function animate() {
      rafId = requestAnimationFrame(animate);
      if (threeHost.parentElement !== hiddenPool) {
        controls.update();
        renderer.render(scene, camera);
      }
    }
    animate();
    window.addEventListener('resize', resizeThree);
    window.__hatchCleanup = () => cancelAnimationFrame(rafId);
  }

  function resizeThree() {
    if (!threeReady || threeHost.parentElement === hiddenPool) return;
    const w = Math.max(240, threeHost.clientWidth || 480);
    const h = Math.max(200, threeHost.clientHeight || 300);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    renderer.render(scene, camera);
  }

  function syncThree() {
    if (!threeReady) return;
    bodyMat.uniforms.uProbeDiff.value = state.diff;
    bodyMat.uniforms.uShowRing.value = state.step === 7 ? 1 : 0;
    bodyMat.uniforms.uNoWhite.value = state.step === 7 && state.s7Mode === 'nowhite' ? 1 : 0;
    bodyMat.uniforms.uHardBand.value = state.step === 7 && state.s7Mode === 'hard' ? 1 : 0;
    outlineMesh.visible = state.step === 8 ? state.s8Outline : true;

    if (state.step === 7) {
      if (state.s7Mode === 'nowhite') {
        threeBadge.textContent = '对比：假如漏补 whiteColor（diff > 0.714 变暗/变黑）';
        threeBadge.className = 'vp-badge is-warn';
      } else if (state.s7Mode === 'hard') {
        threeBadge.textContent = '对比：假如硬切单张图（圈状断层）';
        threeBadge.className = 'vp-badge is-warn';
      } else {
        threeBadge.textContent = `正常渲染 · 蓝环 = max(0, dot(N,L)) = ${state.diff.toFixed(2)}`;
        threeBadge.className = 'vp-badge is-ok';
      }
    } else if (state.step === 8) {
      threeBadge.textContent = state.s8Outline ? '开描边：Pass 1 黑壳 + Pass 2 正面' : '关描边：仅 Pass 2 正面素描球';
      threeBadge.className = state.s8Outline ? 'vp-badge is-ok' : 'vp-badge is-warn';
    }
    renderer.render(scene, camera);
  }

  // ---------------------------------------------------------------------------
  // 3. Helper: Real Texture Ruler HTML (Steps 3 & 4)
  // ---------------------------------------------------------------------------
  function buildRulerHTML(pins, highlightIds, okHighlightWhite) {
    let ticks = '';
    for (let i = 0; i <= 7; i++) {
      ticks += `<span class="ruler-tick" style="left:${(i / 7) * 100}%"><i></i><em>${i}</em></span>`;
    }
    let pinHtml = '';
    pins.forEach(p => {
      pinHtml += `<div class="ruler-pin ${p.cls || ''}" style="left:${(p.val / 7) * 100}%"><span>${esc(p.label)}</span></div>`;
    });
    const order = [5, 4, 3, 2, 1, 0, 'w'];
    const thumbs = order.map(item => {
      if (item === 'w') {
        const cls = okHighlightWhite ? 'r-th is-hi-ok' : 'r-th';
        return `<div class="${cls}"><div class="rw">白纸</div><b>6~7</b><small>1.000</small></div>`;
      }
      const info = HATCH_INFO[item];
      const tickPos = 5 - item;
      const cls = highlightIds.includes(item) ? 'r-th is-hi' : 'r-th';
      return `<div class="${cls}"><img src="${TEX_DIR}${info.file}" alt="hatch_${item}" /><b>${tickPos}: h${item}</b><small>${info.mean.toFixed(3)}</small></div>`;
    }).join('');
    return `<div class="ruler-wrap"><div class="ruler-bar">${ticks}${pinHtml}</div><div class="ruler-thumbs">${thumbs}</div></div>`;
  }

  // ---------------------------------------------------------------------------
  // 4. Step 7 Live Sub-updaters (never re-render the range input itself)
  // ---------------------------------------------------------------------------
  function updateStep7Live() {
    const r = calcHatch(state.diff, state.s7Mode);
    const outDiff = document.getElementById('outS7Diff');
    if (outDiff) outDiff.textContent = state.diff.toFixed(2);

    // Highlight active lines inside #s7CodeTrace
    const trace = document.getElementById('s7CodeTrace');
    if (trace) {
      trace.querySelectorAll('[data-cl]').forEach(el => {
        const k = el.dataset.cl;
        el.classList.remove('is-hi', 'is-hi-ok');
        const valEl = el.querySelector('.cl-val');
        if (k === 'diff') {
          el.classList.add('is-hi');
          if (valEl) valEl.textContent = `diff = ${state.diff.toFixed(2)}`;
        } else if (k === 'hf') {
          el.classList.add('is-hi');
          if (valEl) valEl.textContent = `hf = ${r.hf.toFixed(2)}`;
        } else if (k === r.branch) {
          el.classList.add('is-hi-ok');
          if (valEl) {
            if (state.s7Mode === 'hard') {
              const single = r.activeTex.length ? `w${r.activeTex[0].id}=1.00` : '纯白=1.00';
              valEl.textContent = `← 硬切: ${single}`;
            } else {
              valEl.textContent = '← 当前命中';
            }
          }
        } else if (['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6'].includes(k)) {
          if (valEl) valEl.textContent = '';
        } else if (k === 'wsum') {
          if (valEl) valEl.textContent = `= ${r.weightSum.toFixed(2)}`;
        } else if (k === 'white') {
          el.classList.toggle('is-hi', r.white > 0.001);
          if (valEl) {
            valEl.textContent = state.s7Mode === 'nowhite'
              ? '已跳过! 补黑 (0,0,0)'
              : `= (${r.white.toFixed(2)}, ${r.white.toFixed(2)}, ${r.white.toFixed(2)})`;
            valEl.className = state.s7Mode === 'nowhite' && r.white > 0.001 ? 'cl-val is-warn' : 'cl-val';
          }
        }
      });
    }

    // Update 2D CSS real texture blend preview
    const stage = document.getElementById('s7BlendStage');
    const meta = document.getElementById('s7BlendMeta');
    if (stage && meta) {
      const bg = state.s7Mode === 'nowhite' ? '#000000' : '#ffffff';
      stage.style.background = bg;
      let layers = '';
      if (r.activeTex.length === 2) {
        // Two hatch textures summing to 1.0: dst = B (opacity 1), src = A (opacity wA / (wA+wB))
        const a = r.activeTex[0], b = r.activeTex[1];
        const alpha = a.weight / (a.weight + b.weight);
        layers = `<img src="${TEX_DIR}hatch_${b.id}.jpg" alt="hatch_${b.id}" style="opacity:1;" />`
               + `<img src="${TEX_DIR}hatch_${a.id}.jpg" alt="hatch_${a.id}" style="opacity:${alpha.toFixed(3)};" />`;
      } else if (r.activeTex.length === 1) {
        // Single hatch texture blended with pure white or pure black background
        const a = r.activeTex[0];
        layers = `<img src="${TEX_DIR}hatch_${a.id}.jpg" alt="hatch_${a.id}" style="opacity:${a.weight.toFixed(3)};" />`;
      }
      stage.innerHTML = layers;

      const parts = r.activeTex.map(t => `<code>hatch_${t.id}</code> ${Math.round(t.weight * 100)}%`);
      if (r.white > 0.001) {
        parts.push(state.s7Mode === 'nowhite'
          ? `<code style="color:var(--warn-hi)">补黑 0</code> ${Math.round(r.white * 100)}%`
          : `<code>纯白纸</code> ${Math.round(r.white * 100)}%`);
      }
      meta.innerHTML = `<div><strong>当前像素配方：</strong>${parts.join(' + ')}</div>`
        + `<div>权重和 <code>weightSum = ${r.weightSum.toFixed(2)}</code> · 估算均亮 <code>${r.mean.toFixed(3)}</code></div>`
        + `<div style="color:var(--muted);font-size:11.5px;margin-top:2px;">CSS 公式：顶层 × α + 底层 × (1 − α)</div>`;
    }

    syncThree();
  }

  // ---------------------------------------------------------------------------
  // 5. Render All 8 Steps
  // ---------------------------------------------------------------------------
  function renderStep() {
    const s = state.step;
    tabBtns.forEach(b => b.classList.toggle('is-active', Number(b.dataset.w3dstep) === s));
    stepStatus.textContent = `第 ${s} 步 / 共 8 步`;
    btnPrev.disabled = s === 1;
    btnNext.disabled = s === 8;
    btnNext.textContent = s === 8 ? '已到第 8 步 ✓' : '下一步 →';

    // Always park Three.js safely before rebuilding innerHTML
    if (threeHost.parentElement !== hiddenPool) hiddenPool.appendChild(threeHost);

    if (s === 1) {
      const cards = HATCH_INFO.map(info => `
        <div class="tex-card">
          <img src="${TEX_DIR}${info.file}" alt="${info.file}" />
          <strong>hatch_${info.id}</strong>
          <span>${info.role}</span>
          <small>均亮 ${info.mean.toFixed(3)} (${info.g255}/255)</small>
        </div>`).join('')
        + `<div class="tex-card">
            <div class="tex-white-swatch">纯白纸<br/>(1,1,1)</div>
            <strong>whiteColor</strong>
            <span>最亮档位</span>
            <small>均亮 1.000 (255/255)</small>
          </div>`;

      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 01 · 先认清手里的材料</div><h2>6 张白底黑线真贴图 + 1 份纯白纸</h2></div>
          <span class="step-loc">Hatching.shader · L3-L16</span>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>显卡不擅长渲染时一根一根画铅笔线，但它最擅长读贴图并做加减乘。所以美术提前准备了 <strong>6 张白底黑线的灰度图</strong>，再加上 1 份虚拟的纯白纸 <code>(1, 1, 1)</code>，从暗到亮排成 <strong>7 个亮度档位</strong>。</p>
              <p>画图软件里白纸是 <code>255</code>、黑线是 <code>0</code>，进 Shader 会除以 <code>255</code> 变成 <code>1.0</code> 和 <code>0.0</code>。每张更暗的图都保留了上一张的旧黑线，再往空隙添新线。</p>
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
              <div class="calc-note" style="margin-top:0;color:var(--ink-2);">显卡把 6 张图的颜色乘各自占比再相加；如果最亮处 6 个占比全是 <code>0</code>，加出来是纯黑 <code>(0,0,0)</code>，所以第 7 档 <code>whiteColor</code> 会补足剩下的份额。</div>
            </div>
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">仓库真实贴图（Assets/Textures/Chapter14/）<span>0 号最疏 · 5 号最密</span></div>
              <div class="tex-grid-7">${cards}</div>
              <p class="vis-cap">注意编号方向：<code>hatch_0</code> 最亮、<code>hatch_5</code> 最暗。下面第 2~6 步我们顺着 <code>Pass 2 (ForwardLit)</code> 里的真实代码，一步步算出点 P、Q、R 的颜色。</p>
            </div>
          </div>
        </div>`;
    } else if (s === 2) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 02 · 顶点着色器 ForwardVert 开头</div><h2>先算出平铺坐标 uv 与受光亮度 diff</h2></div>
          <span class="step-loc">Hatching.shader · L149-L161</span>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>直接拿 <code>0~1</code> 的 <code>input.uv</code> 去读贴图，整颗球只裹了 1 张图，线条会粗得像斑马纹；材质里把 <code>_TileFactor</code> 设为 <code>8</code>，把贴图横竖各铺 <code>8</code> 次。</p>
              <p>再从主光源拿到<strong>从表面指向光源</strong>的单位方向 <code>lightDirWS</code>，与垂直表面的单位法线 <code>normalWS</code> 做点乘得 <code>cosθ</code>。用 <code>max(0.0h, ...)</code> 把背光处的负数截为 <code>0</code>。（若把光源方向反写成“从光源射向表面”，迎光面会变 <code>-1</code> 被截成全黑。）</p>
            </div>
            ${renderCodePanel('ForwardVert 连续上下文', 'Hatching.shader · L149-L161', [
              { ln: 149, code: 'ForwardVaryings ForwardVert(ForwardAttributes input) {' },
              { ln: 152, code: '    VertexPositionInputs posInputs = GetVertexPositionInputs(input.positionOS.xyz);', dim: true },
              { ln: 153, code: '    output.positionCS = posInputs.positionCS;', dim: true },
              { ln: 154, code: '    output.positionWS = posInputs.positionWS;', dim: true },
              { ln: 155, code: '    output.uv = input.uv * _TileFactor;', hi: true, val: '(2.24, 2.24)' },
              { ln: 158, code: '    Light mainLight = GetMainLight();', hi: true },
              { ln: 159, code: '    half3 lightDirWS = SafeNormalize(mainLight.direction);', hi: true },
              { ln: 160, code: '    half3 normalWS = TransformObjectToWorldNormal(input.normalOS);', hi: true },
              { ln: 161, code: '    half diff = max(0.0h, dot(lightDirWS, normalWS));', hi: true, val: 'P: 0.50' }
            ])}
            <div class="calc-box is-ok">
              <div class="calc-title">固定观察点 P 手算</div>
              <div class="calc-line">output.uv = (0.28, 0.28) × 8 = (2.24, 2.24) → Repeat 读 (0.24, 0.24)</div>
              <div class="calc-line">60° 投影 = 邻边 ÷ 斜边 = cos 60° = 0.50 → diff = max(0, 0.50) = 0.50</div>
              <div class="calc-note">背光 120° 时垂足落反向延长线得 -0.50，被 max(0, -0.50) 截为 0.00。</div>
            </div>
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">点 P 受光夹角（世界空间 WS）<span>cos 60° = 0.50</span></div>
              <svg viewBox="0 0 420 190" aria-label="法线与光线 60 度夹角投影图">
                <circle cx="150" cy="148" r="78" fill="#13161c" stroke="#353e4d" stroke-width="2"/>
                <line x1="60" y1="70" x2="240" y2="70" stroke="#353e4d" stroke-width="1.2" stroke-dasharray="4 3"/>
                <line x1="150" y1="70" x2="150" y2="14" stroke="#60a5fa" stroke-width="2.6"/>
                <line x1="150" y1="70" x2="150" y2="132" stroke="#586274" stroke-width="1.4" stroke-dasharray="3 2"/>
                <text x="158" y="22" fill="#60a5fa" font-size="11.5" font-family="monospace">normalWS (长1)</text>
                <line x1="150" y1="70" x2="198.5" y2="42" stroke="#fbbf24" stroke-width="2.6"/>
                <line x1="198.5" y1="42" x2="150" y2="42" stroke="#34d399" stroke-width="1.5" stroke-dasharray="3 2"/>
                <rect x="206" y="31" width="126" height="22" rx="4" fill="#090b0e" stroke="#fbbf24" stroke-opacity="0.5"/>
                <text x="214" y="46" fill="#fbbf24" font-size="11" font-family="monospace">lightDirWS (60°)</text>
                <rect x="44" y="32" width="98" height="20" rx="4" fill="#090b0e" stroke="#34d399" stroke-opacity="0.5"/>
                <text x="51" y="46" fill="#34d399" font-size="10.5" font-family="monospace">投影 = +0.50</text>
                <line x1="150" y1="70" x2="198.5" y2="98" stroke="#f87171" stroke-width="1.8" stroke-dasharray="4 2"/>
                <rect x="206" y="88" width="144" height="22" rx="4" fill="#090b0e" stroke="#f87171" stroke-opacity="0.5"/>
                <text x="214" y="103" fill="#f87171" font-size="10.5" font-family="monospace">120° 投影=-0.50→0</text>
                <circle cx="150" cy="70" r="5" fill="#eceff4" stroke="#3b82f6" stroke-width="2"/>
                <text x="122" y="88" fill="#eceff4" font-size="11.5" font-weight="700" font-family="monospace">点 P</text>
              </svg>
            </div>
            <div class="vis-box">
              <div class="vis-title">真实贴图平铺对比（hatch_2.jpg）<span>Repeat 采样</span></div>
              <div class="tile-pair">
                <div>
                  <div class="tile-sample is-1x"><span class="tile-dot" style="left:28%;top:72%;"></span></div>
                  <div class="tile-label"><code>_TileFactor = 1</code>（太粗）</div>
                </div>
                <div>
                  <div class="tile-sample is-8x"><span class="tile-dot" style="left:28%;top:72%;"></span></div>
                  <div class="tile-label"><code>_TileFactor = 8</code>（8×8 细密）</div>
                </div>
              </div>
            </div>
          </div>
        </div>`;
    } else if (s === 3) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 03 · ForwardVert 分配 6 张图占比</div><h2>乘 7.0 拉成 0~7 标尺，追踪中灰点 P</h2></div>
          <span class="step-loc">Hatching.shader · L163-L202</span>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p><strong>为什么乘 <code>7.0</code> 而不是 <code>6.0</code>？</strong> 若乘 <code>6.0</code>，只有正对光源 <code>diff = 1.0</code> 那一个点是纯白；乘 <code>7.0</code> 后，<code>hatchFactor</code>（下文简记 <code>hf</code>）在 <code>(6.0, 7.0]</code>（即 <code>diff &gt; 0.857</code>）整段都是干净纯白高光，刻度也是整数。</p>
              <p><strong>必须从大到小写 <code>if / else if</code>：</strong>否则 <code>3.50</code> 会同时满足多个条件，后面的分支会把前面算好的值覆盖。开头先清零两个 3 格盒子，再按编号由亮到暗（<code>0</code> 最疏 → <code>5</code> 最密）拦截。</p>
            </div>
            ${renderCodePanel('ForwardVert 完整 7 段分支', 'Hatching.shader · L163-L202', [
              { ln: 163, code: 'output.hatchWeights0 = half3(0, 0, 0); // (w0,w1,w2)' },
              { ln: 164, code: 'output.hatchWeights1 = half3(0, 0, 0); // (w3,w4,w5)' },
              { ln: 166, code: 'half hatchFactor = diff * 7.0h;', hi: true, val: '0.50×7 = 3.50' },
              { ln: 171, code: 'if (hatchFactor > 6.0h) { /* 全 0 留白 */ }' },
              { ln: 175, code: 'else if (hatchFactor > 5.0h) { w0 = 6.0h - hf; }' },
              { ln: 179, code: 'else if (hatchFactor > 4.0h) { w0 = hf - 4; w1 = 1 - w0; }' },
              { ln: 184, code: 'else if (hatchFactor > 3.0h) {', hi: 'ok', val: '← 命中!' },
              { ln: 186, code: '    output.hatchWeights0.y = hatchFactor - 3.0h;', hi: 'ok', val: 'w1 = 0.50' },
              { ln: 187, code: '    output.hatchWeights0.z = 1.0h - w1;', hi: 'ok', val: 'w2 = 0.50' },
              { ln: 188, code: '}' },
              { ln: 189, code: 'else if (hatchFactor > 2.0h) { w2 = hf - 2; w3 = 1 - w2; }', dim: true },
              { ln: 194, code: 'else if (hatchFactor > 1.0h) { w3 = hf - 1; w4 = 1 - w3; }', dim: true },
              { ln: 199, code: 'else { w4 = saturate(hf); w5 = 1 - w4; }', dim: true }
            ])}
            <div class="calc-box">
              <div class="calc-title">两道负数保险 + 进入片元</div>
              <div class="calc-note" style="margin-top:0;color:var(--ink-2);"><code>L161 max(0.0h, ...)</code> 和 <code>L201 saturate(hf)</code> 共同兜底背光负数（若同时删掉这两行，<code>-3.50</code> 掉进 <code>else</code> 会算出越界的 <code>w4=-3.50, w5=4.50</code>）。顶点算完 3 个角的权重后，显卡光栅化阶段会做<strong>三角形线性插值</strong>传给片元。</div>
            </div>
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">0~7 标尺（注意编号与亮度方向相反）<span>点 P: hf = 3.50</span></div>
              ${buildRulerHTML([{ val: 3.50, label: 'P: 3.50' }], [1, 2], false)}
              <div class="wboxes">
                <div class="wbox">
                  <div class="wbox-name">hatchWeights0 (.x / .y / .z)</div>
                  <div class="wbox-row">
                    <div class="wslot"><small>.x (h0)</small><strong>0.00</strong></div>
                    <div class="wslot is-on"><small>.y (h1)</small><strong>0.50</strong></div>
                    <div class="wslot is-on"><small>.z (h2)</small><strong>0.50</strong></div>
                  </div>
                </div>
                <div class="wbox">
                  <div class="wbox-name">hatchWeights1 (.x / .y / .z)</div>
                  <div class="wbox-row">
                    <div class="wslot"><small>.x (h3)</small><strong>0.00</strong></div>
                    <div class="wslot"><small>.y (h4)</small><strong>0.00</strong></div>
                    <div class="wslot"><small>.z (h5)</small><strong>0.00</strong></div>
                  </div>
                </div>
              </div>
              <p class="vis-cap">标尺上 <code>3.50</code> 落在刻度 <code>3 (hatch_2)</code> 与刻度 <code>4 (hatch_1)</code> 正中间，所以两张图各占 <code>50%</code>，其余 4 格保持 <code>0.00</code>（下方缩略图对应每格左端刻度编号）。</p>
            </div>
          </div>
        </div>`;
    } else if (s === 4) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 04 · 亮部与高光分支</div><h2>换亮部点 Q，看 5~6 怎么用 6.0 - hf 留白</h2></div>
          <span class="step-loc">Hatching.shader · L171-L178</span>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>前面 <code>(4, 5]</code> 到 <code>(0, 1]</code> 都是两张贴图交班，左右两张都要填进 <code>hatchWeights0/1</code>。但跨过刻度 <code>5.0</code> 后，右邻居是<strong>纯白纸</strong>，盒子里没给它留格子，所以这里只需先定 <code>hatch_0</code> 占多少，余量留到片元补白。</p>
              <p>越靠近 <code>6.0</code> 应该越白：纯白份额 = <code>hf - 5.0</code>，反推 <code>hatch_0</code> 份额 = <code>1.0 - (hf - 5.0) = 6.0 - hf</code>。</p>
            </div>
            ${renderCodePanel('ForwardVert 亮部与纯白分支', 'Hatching.shader · L166-L183', [
              { ln: 166, code: 'half hatchFactor = diff * 7.0h;', hi: true, val: 'Q: 5.60 | R: 6.65' },
              { ln: 171, code: 'if (hatchFactor > 6.0h)', hi: true, val: 'R 命中' },
              { ln: 173, code: '{ /* 6 格全保持 0，片元补 100% 纯白 */ }', hi: true },
              { ln: 175, code: 'else if (hatchFactor > 5.0h)', hi: 'ok', val: 'Q 命中' },
              { ln: 176, code: '{', hi: 'ok' },
              { ln: 177, code: '    output.hatchWeights0.x = 6.0h - hatchFactor;', hi: 'ok', val: 'w0 = 0.40' },
              { ln: 178, code: '}', hi: 'ok' },
              { ln: 179, code: 'else if (hatchFactor > 4.0h)', dim: true },
              { ln: 181, code: '{ w0 = hf - 4.0h; w1 = 1.0h - w0; }', dim: true }
            ])}
            <details class="sub-fold">
              <summary>顺带看一眼：《Unity Shader 入门精要》原书 L94 的反转小乌龙</summary>
              <p style="margin:0 0 6px;color:var(--ink-2);">原书照搬下方惯性错写成了 <code>hf - 5.0</code>，忘了右邻是纯白纸（用均亮 = 各档占比 × 实测均亮之和，<code>h0=0.882, h1=0.735, 白=1.000</code>）：</p>
              <table class="mini-table">
                <thead><tr><th>hf</th><th>原书 <code>hf-5.0</code></th><th>本仓库 <code>6.0-hf</code></th></tr></thead>
                <tbody>
                  <tr><td><code>4.90</code></td><td><code>0.90×0.882+0.10×0.735 = 0.867</code></td><td>同左 <code>0.867</code></td></tr>
                  <tr><td><code>5.10</code></td><td><code>0.10×0.882+0.90×1 = 0.988</code> (猛跳白环)</td><td><code>0.90×0.882+0.10×1 = 0.894</code></td></tr>
                  <tr><td><code>5.90</code></td><td><code>0.90×0.882+0.10×1 = 0.894</code> (反跌变暗)</td><td><code>0.10×0.882+0.90×1 = 0.988</code></td></tr>
                  <tr><td><code>6.01</code></td><td><code>1.00×1 = 1.000</code></td><td>同左 <code>1.000</code></td></tr>
                </tbody>
              </table>
            </details>
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">0~7 标尺上的点 Q 与点 R<span>留出 60% / 100% 给纯白</span></div>
              ${buildRulerHTML([
                { val: 5.60, label: 'Q: 5.60', cls: 'is-q' },
                { val: 6.65, label: 'R: 6.65', cls: 'is-r' }
              ], [0], true)}
              <div style="margin-top:14px;">
                <div class="stack-item-head"><strong>点 Q (diff = 0.80, hf = 5.60)</strong><span>hatch_0: 40% · 待补纯白: 60%</span></div>
                <div class="stack-bar">
                  <div class="seg seg-h0" style="width:40%;">h0 40%</div>
                  <div class="seg seg-w" style="width:60%;">留空待补白 60%</div>
                </div>
              </div>
              <div style="margin-top:10px;">
                <div class="stack-item-head"><strong>点 R (diff = 0.95, hf = 6.65)</strong><span>6 格全 0 · 待补纯白: 100%</span></div>
                <div class="stack-bar">
                  <div class="seg seg-w" style="width:100%;">留空待补白 100%</div>
                </div>
              </div>
              <p class="vis-cap"><code>5.0 → 6.0</code> 这段里，<code>w0</code> 从 <code>1.0</code> 一路降到 <code>0.0</code>；正好 <code>hf = 6.00</code> 时命中 <code>&gt; 5.0h</code> 算出 <code>w0 = 0.0</code>，与 <code>&gt; 6.0h</code> 无缝衔接。</p>
            </div>
          </div>
        </div>`;
    } else if (s === 5) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 05 · 片元着色器 ForwardFrag 前半段</div><h2>采样 6 张图乘占比，为什么旧线不发虚？</h2></div>
          <span class="step-loc">Hatching.shader · L208-L215</span>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>进到 <code>ForwardFrag</code> 后，Shader 先把 6 张图按 <code>input.uv</code> 采出来，各自乘上插值后的权重。点 <strong>P</strong> 里 <code>w0/w3/w4/w5</code> 都是 <code>0</code>，真正起作用的是 <code>hatch_1 × 0.50</code> 与 <code>hatch_2 × 0.50</code>。</p>
              <p>右侧合成图用两层 CSS <code>opacity</code> 实现：公式为 <code>顶层 × α + 底层 × (1 − α)</code>（这里 <code>α</code> 是图层透明度，区分于颜色 Alpha 通道）。对于任意相邻两档 <code>hatch_A/B</code>，底层放 B（<code>α=1</code>）、顶层放 A（<code>α = wA / (wA+wB)</code>），两档占比之和为 <code>1</code> 时就精确等价加权平均。</p>
            </div>
            ${renderCodePanel('ForwardFrag 采样与加权', 'Hatching.shader · L208-L215', [
              { ln: 208, code: 'half4 ForwardFrag(ForwardVaryings input) : SV_Target {' },
              { ln: 210, code: '    half3 hatchTex0 = SAMPLE_TEXTURE2D(_Hatch0, sampler_Hatch0, input.uv).rgb * input.hatchWeights0.x;', dim: true },
              { ln: 211, code: '    half3 hatchTex1 = SAMPLE_TEXTURE2D(_Hatch1, sampler_Hatch1, input.uv).rgb * input.hatchWeights0.y;', hi: 'ok', val: '× 0.50' },
              { ln: 212, code: '    half3 hatchTex2 = SAMPLE_TEXTURE2D(_Hatch2, sampler_Hatch2, input.uv).rgb * input.hatchWeights0.z;', hi: 'ok', val: '× 0.50' },
              { ln: 213, code: '    half3 hatchTex3 = SAMPLE_TEXTURE2D(_Hatch3, sampler_Hatch3, input.uv).rgb * input.hatchWeights1.x;', dim: true },
              { ln: 214, code: '    half3 hatchTex4 = SAMPLE_TEXTURE2D(_Hatch4, sampler_Hatch4, input.uv).rgb * input.hatchWeights1.y;', dim: true },
              { ln: 215, code: '    half3 hatchTex5 = SAMPLE_TEXTURE2D(_Hatch5, sampler_Hatch5, input.uv).rgb * input.hatchWeights1.z;', dim: true }
            ])}
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">点 P 真实贴图混合（含点 Q 淡出对比）<span>双层 CSS 合成</span></div>
              <div class="blend-trio">
                <div class="swatch-card">
                  <div class="blend-stage"><img src="${TEX_DIR}hatch_1.jpg" alt="hatch_1" /></div>
                  <strong>hatch_1</strong><span>权重 0.50</span>
                </div>
                <div class="swatch-card">
                  <div class="blend-stage"><img src="${TEX_DIR}hatch_2.jpg" alt="hatch_2" /></div>
                  <strong>hatch_2</strong><span>权重 0.50</span>
                </div>
                <div class="swatch-card is-out">
                  <div class="blend-stage">
                    <img src="${TEX_DIR}hatch_2.jpg" alt="hatch_2 base" style="opacity:1;" />
                    <img src="${TEX_DIR}hatch_1.jpg" alt="hatch_1 top" style="opacity:0.5;" />
                  </div>
                  <strong>混合结果</strong><span>顶层 α = 0.50</span>
                </div>
              </div>
              <table class="mini-table">
                <thead><tr><th>像素位置</th><th>两档原值</th><th>加权相加结果</th></tr></thead>
                <tbody>
                  <tr><td>P · 两图共有旧黑线</td><td><code>0.0</code> 和 <code>0.0</code></td><td><code>0×0.5+0×0.5 = 0.00</code>（实黑）</td></tr>
                  <tr><td>P · 仅 h2 新加线</td><td><code>1.0</code> 和 <code>0.0</code></td><td><code>1×0.5+0×0.5 = 0.50</code>（淡灰浮现）</td></tr>
                  <tr><td>P · 空白纸面</td><td><code>1.0</code> 和 <code>1.0</code></td><td><code>1×0.5+1×0.5 = 1.00</code>（白纸）</td></tr>
                  <tr><td>Q · h0 黑线淡出</td><td><code>0.0</code> 和白 <code>1.0</code></td><td><code>0×0.4+1×0.6 = 0.60</code>（浅灰融入白纸）</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>`;
    } else if (s === 6) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 06 · ForwardFrag 后半段收口</div><h2>差额补纯白 whiteColor，再乘染色与阴影输出</h2></div>
          <span class="step-loc">Hatching.shader · L218-L229</span>
        </div>
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p>6 张图结果相加后，点 <strong>Q</strong> 总占比只有 <code>0.40</code>，点 <strong>R</strong> 是 <code>0.00</code>（输出纯黑）。先把 6 个占比加起来得 <code>weightSum</code>，再用 <code>saturate(1.0h - weightSum)</code> 算出还差多少（加 <code>saturate</code> 防止插值误差让总和略超 <code>1.0</code> 时变负数），乘纯白 <code>(1, 1, 1)</code> 补齐。</p>
              <p>最后乘整体染色 <code>_Color.rgb</code>（默认纯白不变色）与衰减系数 <code>atten</code>：无遮挡时 <code>atten = 1.00</code>；若落进阴影（如 <code>atten = 0.30</code>），当前写法会把点 R 的纯白直接算成 <code>(0.30, 0.30, 0.30)</code> 深灰。</p>
            </div>
            ${renderCodePanel('ForwardFrag 补白纸与输出', 'Hatching.shader · L218-L229', [
              { ln: 218, code: '    half weightSum = input.hatchWeights0.x + ... + input.hatchWeights1.z;', hi: true, val: 'Q: 0.40' },
              { ln: 220, code: '    half3 whiteColor = half3(1.0h, 1.0h, 1.0h) * saturate(1.0h - weightSum);', hi: 'ok', val: 'Q: (0.60,0.60,0.60)' },
              { ln: 222, code: '    half3 hatchColor = hatchTex0 + ... + hatchTex5 + whiteColor;', hi: true },
              { ln: 224, code: '    float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);', dim: true },
              { ln: 225, code: '    Light mainLight = GetMainLight(shadowCoord);', dim: true },
              { ln: 226, code: '    half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;', hi: true, val: '无遮挡: 1.00' },
              { ln: 228, code: '    return half4(hatchColor * _Color.rgb * atten, 1.0h);', hi: 'ok' },
              { ln: 229, code: '}' }
            ])}
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">3 个观察点的 100% 配方对照<span>总占比恒为 100%</span></div>
              <div class="stack-list">
                <div>
                  <div class="stack-item-head"><strong>点 P (diff = 0.50)</strong><span>weightSum = 1.00 · whiteColor = (0,0,0)</span></div>
                  <div class="stack-bar">
                    <div class="seg seg-h1" style="width:50%;">h1 50%</div>
                    <div class="seg seg-h2" style="width:50%;">h2 50%</div>
                  </div>
                </div>
                <div>
                  <div class="stack-item-head"><strong>点 Q (diff = 0.80)</strong><span>weightSum = 0.40 · whiteColor = (0.60,0.60,0.60)</span></div>
                  <div class="stack-bar">
                    <div class="seg seg-h0" style="width:40%;">h0 40%</div>
                    <div class="seg seg-w" style="width:60%;">whiteColor 60%</div>
                  </div>
                </div>
                <div>
                  <div class="stack-item-head"><strong>点 R (diff = 0.95)</strong><span>weightSum = 0.00 · whiteColor = (1,1,1)</span></div>
                  <div class="stack-bar">
                    <div class="seg seg-w" style="width:100%;">whiteColor 100%</div>
                  </div>
                </div>
              </div>
              <div class="q-preview-row">
                <div class="blend-stage" style="background:#ffffff;">
                  <img src="${TEX_DIR}hatch_0.jpg" alt="hatch_0 faded" style="opacity:0.40;" />
                </div>
                <div>
                  <strong style="color:var(--ink);">点 Q 真实预览（40% hatch_0 + 60% 纯白）</strong>
                  <p style="margin:4px 0 0;color:var(--muted);">纯白背景拿走 60% 份额，疏细铅笔线柔和淡出，没有发黑。</p>
                </div>
              </div>
            </div>
          </div>
        </div>`;
    } else if (s === 7) {
      stepContent.innerHTML = `
        <div class="step-head">
          <div><div class="step-kicker">STEP 07 · 全链路联动实验</div><h2>拖 1 个亮度滑块，看代码、真图与 3D 球同步变</h2></div>
          <span class="step-loc">ForwardVert + ForwardFrag 联动</span>
        </div>
        <div class="ctrl-bar" style="margin-bottom:14px;">
          <div class="ctrl-row">
            <label class="ctrl-label">亮度 diff <input id="slS7Diff" type="range" min="0" max="1" step="0.01" value="${state.diff.toFixed(2)}" /><output id="outS7Diff">${state.diff.toFixed(2)}</output></label>
            <button type="button" class="btn" data-preset="0.50">点 P · 0.50</button>
            <button type="button" class="btn" data-preset="0.80">点 Q · 0.80</button>
            <button type="button" class="btn" data-preset="0.95">高光 R · 0.95</button>
          </div>
          <div class="ctrl-row">
            <span style="font-size:12px;color:var(--muted);">可选对比：</span>
            <button type="button" class="btn btn-ok ${state.s7Mode === 'normal' ? 'is-active' : ''}" data-s7mode="normal">正常渲染</button>
            <button type="button" class="btn btn-warn ${state.s7Mode === 'nowhite' ? 'is-active' : ''}" data-s7mode="nowhite">假如漏补 whiteColor</button>
            <button type="button" class="btn btn-warn ${state.s7Mode === 'hard' ? 'is-active' : ''}" data-s7mode="hard">假如硬切单张图</button>
            <span style="font-size:11.5px;color:var(--muted);">试试拖动滑块 → 看代码命中行、真实方块和球面蓝环一起移动</span>
          </div>
        </div>
        <div class="lesson-grid">
          <div class="col-left" id="s7CodeTrace">
            ${renderCodePanel('实时追踪：ForwardVert + ForwardFrag', 'Hatching.shader · L161-L228', [
              { id: 'diff', ln: 161, code: 'half diff = max(0.0h, dot(lightDirWS, normalWS));', val: 'diff = 0.50' },
              { id: 'hf', ln: 166, code: 'half hatchFactor = diff * 7.0h;', val: 'hf = 3.50' },
              { id: 'b6', ln: 171, code: 'if (hf > 6.0h) { /* 6 格全 0 */ }', val: '' },
              { id: 'b5', ln: 175, code: 'else if (hf > 5.0h) { w0 = 6.0h - hf; }', val: '' },
              { id: 'b4', ln: 179, code: 'else if (hf > 4.0h) { w0 = hf - 4; w1 = 1 - w0; }', val: '' },
              { id: 'b3', ln: 184, code: 'else if (hf > 3.0h) { w1 = hf - 3; w2 = 1 - w1; }', val: '' },
              { id: 'b2', ln: 189, code: 'else if (hf > 2.0h) { w2 = hf - 2; w3 = 1 - w2; }', val: '' },
              { id: 'b1', ln: 194, code: 'else if (hf > 1.0h) { w3 = hf - 1; w4 = 1 - w3; }', val: '' },
              { id: 'b0', ln: 199, code: 'else { w4 = saturate(hf); w5 = 1 - w4; }', val: '' },
              { id: 'wsum', ln: 218, code: 'half weightSum = w0 + w1 + w2 + w3 + w4 + w5;', val: '= 1.00' },
              { id: 'white', ln: 220, code: 'half3 whiteColor = (1,1,1) * saturate(1 - weightSum);', val: '= (0,0,0)' },
              { ln: 228, code: 'return half4(hatchColor * _Color.rgb * atten, 1.0h);', dim: true }
            ])}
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
      resizeThree();
      updateStep7Live();

      const sl = document.getElementById('slS7Diff');
      sl.addEventListener('input', e => {
        state.diff = Number(e.target.value);
        updateStep7Live();
      });
      stepContent.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
        state.diff = Number(b.dataset.preset);
        sl.value = state.diff.toFixed(2);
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
        <div class="lesson-grid">
          <div class="col-left">
            <div class="step-prose">
              <p><strong>Pass 1（Outline）</strong>开启 <code>Cull Front</code> 只画背对相机的背面，把每个顶点沿观察空间法线向外推 <code>_Outline = 0.005</code> 并涂纯黑；<strong>Pass 2（ForwardLit）</strong>开启 <code>Cull Back</code> 画正面素描球（两者在 URP 中都在阶段 3 不透明队列绘制）。依靠<strong>深度测试</strong>（近处挡住远处），正面挡住中间黑底，只在外圈露出一圈细黑边。</p>
              <p><strong>为什么强制写 <code>normalVS.z = -0.5</code>？</strong> 棱角处共享顶点的平均朝向（平滑法线）可能略翘向相机（<code>z &gt; 0</code>）。观察空间相机恒朝 <code>-Z</code> 看，强压成 <code>-0.5</code>（即使原 <code>z</code> 已为负也会稍微掰偏，但仍朝相机后方）再归一化，就能稳稳向后外扩不戳破正面。</p>
            </div>
            ${renderCodePanel('OutlineVert 与 OutlineFrag（阶段 3 · 前台 1/2）', 'Hatching.shader · L66-L115', [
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
            <div class="calc-box is-ok">
              <div class="calc-title">具体向量算例（假设 posVS = (0, 0, -4.000)）</div>
              <div class="calc-line">normalVS = (0.8, 0, +0.6) → 压 z → (0.8, 0, -0.5)</div>
              <div class="calc-line">长度 = √(0.8² + 0² + (-0.5)²) = √0.89 ≈ 0.943</div>
              <div class="calc-line">normalize ≈ (0.848, 0, -0.530) × 0.005 ≈ (0.0042, 0, -0.0027)</div>
              <div class="calc-line">新 posVS ≈ (0.0042, 0, -4.0027)（Z 更偏负，稳退正面后方）</div>
            </div>
          </div>
          <div class="col-right">
            <div class="vis-box">
              <div class="vis-title">双壳截面示意图（观察空间 VS，相机朝 -Z）<span>深度测试遮挡中间</span></div>
              <svg viewBox="0 0 420 156" aria-label="背面黑壳与正面素描球截面">
                <polygon points="18,78 46,62 46,94" fill="#60a5fa"/>
                <line x1="46" y1="78" x2="108" y2="78" stroke="#60a5fa" stroke-width="1.5" stroke-dasharray="4 3"/>
                <text x="16" y="52" fill="#60a5fa" font-size="11" font-family="monospace">相机朝 -Z →</text>
                <path d="M 210 18 A 60 60 0 0 1 210 138" fill="none" stroke="#f87171" stroke-width="7"/>
                <path d="M 210 26 A 52 52 0 0 0 210 130" fill="none" stroke="#eceff4" stroke-width="6"/>
                <line x1="270" y1="78" x2="300" y2="90" stroke="#f87171" stroke-width="2"/>
                <rect x="278" y="34" width="128" height="22" rx="4" fill="#090b0e" stroke="#f87171" stroke-opacity="0.5"/>
                <text x="285" y="49" fill="#f87171" font-size="10.5" font-family="monospace">Cull Front 黑壳背面</text>
                <rect x="278" y="96" width="128" height="22" rx="4" fill="#090b0e" stroke="#353e4d"/>
                <text x="285" y="111" fill="#c2cad6" font-size="10.5" font-family="monospace">z=-0.5 向后外扩</text>
                <line x1="130" y1="120" x2="164" y2="108" stroke="#eceff4" stroke-width="1.2" stroke-dasharray="3 2"/>
                <rect x="16" y="110" width="114" height="22" rx="4" fill="#090b0e" stroke="#353e4d"/>
                <text x="23" y="125" fill="#eceff4" font-size="10.5" font-family="monospace">Cull Back 正面球</text>
                <text x="210" y="150" text-anchor="middle" fill="#828d9e" font-size="10">正面更近挡住中间黑底，外圈露出 _Outline 黑边</text>
              </svg>
            </div>
            <div class="vis-box">
              <div class="vis-title">3D 效果切换<span>Pass 1 开关</span></div>
              <div class="ctrl-row" style="margin-bottom:8px;">
                <button type="button" class="btn btn-ok ${state.s8Outline ? 'is-active' : ''}" id="btnOutlineOn">开描边</button>
                <button type="button" class="btn btn-warn ${!state.s8Outline ? 'is-active' : ''}" id="btnOutlineOff">关描边</button>
              </div>
              <div id="s8ThreeSlot"></div>
            </div>
          </div>
        </div>`;

      document.getElementById('s8ThreeSlot').appendChild(threeHost);
      resizeThree();
      syncThree();

      const bOn = document.getElementById('btnOutlineOn');
      const bOff = document.getElementById('btnOutlineOff');
      bOn.addEventListener('click', () => {
        state.s8Outline = true;
        bOn.classList.add('is-active');
        bOff.classList.remove('is-active');
        syncThree();
      });
      bOff.addEventListener('click', () => {
        state.s8Outline = false;
        bOff.classList.add('is-active');
        bOn.classList.remove('is-active');
        syncThree();
      });
    }
  }

  // Wire Navigation
  tabBtns.forEach(b => b.addEventListener('click', () => {
    state.step = Number(b.dataset.w3dstep);
    renderStep();
  }));
  btnPrev.addEventListener('click', () => { if (state.step > 1) { state.step--; renderStep(); } });
  btnNext.addEventListener('click', () => { if (state.step < 8) { state.step++; renderStep(); } });

  initThree();
  renderStep();
})();

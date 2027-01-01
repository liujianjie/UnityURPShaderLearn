/* Chapter 15.1: Dissolve — Golden Balance (Clean 3D Overview + Slider-Driven 8-Step Walkthrough) */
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
  const ovBtnDissolve = document.getElementById('ovBtnDissolve');
  const ovBtnSolid = document.getElementById('ovBtnSolid');
  const ovBurnRange = document.getElementById('ovBurnRange');
  const ovBurnOut = document.getElementById('ovBurnOut');

  const threeHost = document.getElementById('threeHost');
  const threeMount = document.getElementById('threeMount');
  const threeBadge = document.getElementById('threeBadge');
  const hiddenPool = document.querySelector('.sr-hidden-pool');

  if (!stepContent || !tabBtns.length) return;

  function syncDictHash() {
    if (dictDetails && location.hash === '#dict') dictDetails.open = true;
  }
  syncDictHash();
  window.addEventListener('hashchange', syncDictHash);

  const TEX_DIR = '../Assets/Textures/Chapter15/';
  const ALBEDO = [0.41, 0.35, 0.28];
  const AMBIENT_LIGHT = [0.25, 0.25, 0.25];
  const C_FIRST = [0.84, 0.85, 0.43];
  const C_SECOND = [0.62, 0.31, 0.31];
  const SAMPLE_POINTS = [0.10, 0.28, 0.30, 0.35, 0.40, 0.45, 0.65];

  const state = {
    step: 1,
    ovSolid: false,
    ovBurn: 0.38,
    s1CullOff: true,
    s2BurnAmt: 0.30,
    s2BurnR: 0.35,
    s3R: 191,
    s4Theta: 0,
    s5LineWidth: 0.20,
    s5BurnR: 0.35,
    s6BurnLine: 0.844,
    s6UsePow5: true,
    s7BurnAmt: 0.30,
    s7BurnR: 0.35,
    s7UseStep: false,
    s8BurnAmt: 0.42,
    s8Mode: 'normal' // 'normal' | 'noshadowclip' | 'noculloff'
  };

  function esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerp3(a, b, t) {
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  }

  function smoothstep(edge0, edge1, x) {
    const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return u * u * (3 - 2 * u);
  }

  function rgbCss(c) {
    const r = Math.round(clamp(c[0], 0, 1) * 255);
    const g = Math.round(clamp(c[1], 0, 1) * 255);
    const b = Math.round(clamp(c[2], 0, 1) * 255);
    return `rgb(${r}, ${g}, ${b})`;
  }

  function fmt3(c, d = 3) {
    return `(${c[0].toFixed(d)}, ${c[1].toFixed(d)}, ${c[2].toFixed(d)})`;
  }

  function calcBurnColor(bl, usePow) {
    const mixed = lerp3(C_FIRST, C_SECOND, bl);
    const final = usePow
      ? [Math.pow(mixed[0], 5), Math.pow(mixed[1], 5), Math.pow(mixed[2], 5)]
      : mixed.slice();
    return { mixed, final };
  }

  function calcStep3Normal(rByte) {
    const r01 = rByte / 255;
    const gByte = 128;
    const g01 = gByte / 255;
    const nx = r01 * 2 - 1;
    const ny = g01 * 2 - 1;
    const nz = Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny));
    const b01 = nz * 0.5 + 0.5;
    const bByte = Math.round(clamp(b01, 0, 1) * 255);
    const rNorm = (rByte / 255) * 2 - 1;
    const gNorm = (gByte / 255) * 2 - 1;
    const bNorm = (bByte / 255) * 2 - 1;
    const len = Math.sqrt(rNorm * rNorm + gNorm * gNorm + bNorm * bNorm);
    return {
      rByte, gByte, bByte,
      rgb01: [rByte / 255, gByte / 255, bByte / 255],
      nRaw: [rNorm, gNorm, bNorm],
      len
    };
  }

  // Exact lines from Assets/Shaders/Chapter15/Chapter15-Dissolve.shader
  // Automatically dedents common leading spaces and puts trailing // comments on a clean sub-line
  // so narrow columns never break Chinese words or clip code on the right.
  function renderCodePanel(title, meta, rows) {
    const indents = rows
      .filter((r) => r.code.trim().length > 0)
      .map((r) => (r.code.match(/^ */) || [''])[0].length);
    const minIndent = indents.length ? Math.min(...indents) : 0;

    const body = rows.map((r) => {
      const cls = r.cls || 'is-dim';
      const valCls = r.valCls || '';
      const raw = r.code.slice(minIndent);
      const comIdx = raw.indexOf('//');
      let codePart = raw;
      let comPart = '';
      if (comIdx > 0) {
        codePart = raw.slice(0, comIdx).trimEnd();
        comPart = raw.slice(comIdx).trim();
      }
      const valHtml = `<span class="cl-val ${valCls}">${esc(r.val || '')}</span>`;
      const comHtml = comPart ? `<span class="cl-com">${esc(comPart)}</span>` : '';
      return `<div class="cl ${cls}" data-ln="${r.ln}"><span class="cl-n">${r.ln}</span><span class="cl-t"><span class="cl-code">${esc(codePart)}</span>${valHtml}${comHtml}</span></div>`;
    }).join('');
    return `<div class="code-panel"><div class="code-cap"><strong>${esc(title)}</strong><span>${esc(meta)}</span></div><div class="code-lines">${body}</div></div>`;
  }

  function setLineVal(ln, text, cls) {
    const row = stepContent.querySelector(`.cl[data-ln="${ln}"]`);
    if (!row) return;
    let badge = row.querySelector('.cl-val');
    if (!text) {
      if (badge) badge.textContent = '';
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'cl-val';
      row.querySelector('.cl-t').appendChild(badge);
    }
    badge.textContent = text;
    badge.className = 'cl-val' + (cls ? ' ' + cls : '');
  }

  function setLineState(ln, stateCls) {
    const row = stepContent.querySelector(`.cl[data-ln="${ln}"]`);
    if (!row) return;
    row.classList.remove('is-hi', 'is-hi-ok', 'is-hi-bad', 'is-dim');
    row.classList.add(stateCls);
  }

  function setActiveBtn(groupId, matcher) {
    const wrap = document.getElementById(groupId);
    if (!wrap) return;
    wrap.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('is-active', matcher(b));
    });
  }

  // =========================================================================
  // Offline Procedural Three.js 3D Scene (shared by Overview & Step 8)
  // =========================================================================
  const NOISE_SIZE = 128;
  let sharedNoise = null;
  let sharedCrateTex = null;
  let sharedNoiseTex = null;

  function hash2(ix, iy, seed) {
    const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function valueNoisePeriodic(x, y, period, seed) {
    const fx = ((x % period) + period) % period;
    const fy = ((y % period) + period) % period;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const ix1 = (ix + 1) % period;
    const iy1 = (iy + 1) % period;
    const a = hash2(ix, iy, seed);
    const b = hash2(ix1, iy, seed);
    const c = hash2(ix, iy1, seed);
    const d = hash2(ix1, iy1, seed);
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
  }

  function buildProceduralData(THREE) {
    if (sharedNoise) return;

    // Smooth FBM noise matching burn_noise.png feel (range stretched cleanly to 0.06..0.96)
    const raw = new Float32Array(NOISE_SIZE * NOISE_SIZE);
    let mn = 1e9;
    let mx = -1e9;
    for (let y = 0; y < NOISE_SIZE; y++) {
      for (let x = 0; x < NOISE_SIZE; x++) {
        const u = x / NOISE_SIZE;
        const v = y / NOISE_SIZE;
        let val = 0;
        val += 0.52 * valueNoisePeriodic(u * 4, v * 4, 4, 3);
        val += 0.28 * valueNoisePeriodic(u * 8, v * 8, 8, 11);
        val += 0.14 * valueNoisePeriodic(u * 16, v * 16, 16, 23);
        val += 0.06 * valueNoisePeriodic(u * 32, v * 32, 32, 41);
        raw[y * NOISE_SIZE + x] = val;
        if (val < mn) mn = val;
        if (val > mx) mx = val;
      }
    }
    sharedNoise = new Float32Array(NOISE_SIZE * NOISE_SIZE);
    const noiseRGBA = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
    for (let i = 0; i < raw.length; i++) {
      const t = 0.06 + 0.90 * ((raw[i] - mn) / Math.max(1e-5, mx - mn));
      sharedNoise[i] = t;
      const b = Math.round(clamp(t, 0, 1) * 255);
      noiseRGBA[i * 4] = b;
      noiseRGBA[i * 4 + 1] = b;
      noiseRGBA[i * 4 + 2] = b;
      noiseRGBA[i * 4 + 3] = 255;
    }
    sharedNoiseTex = new THREE.DataTexture(noiseRGBA, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
    sharedNoiseTex.wrapS = THREE.RepeatWrapping;
    sharedNoiseTex.wrapT = THREE.RepeatWrapping;
    sharedNoiseTex.magFilter = THREE.LinearFilter;
    sharedNoiseTex.minFilter = THREE.LinearFilter;
    sharedNoiseTex.needsUpdate = true;

    // Procedural wooden crate CanvasTexture (offline, zero CORS/getImageData issues)
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#6c5844';
    ctx.fillRect(0, 0, 256, 256);

    // Vertical planks
    for (let p = 0; p < 4; p++) {
      const x0 = 28 + p * 50;
      const shade = p % 2 === 0 ? '#76604a' : '#66523e';
      ctx.fillStyle = shade;
      ctx.fillRect(x0, 28, 48, 200);
      ctx.fillStyle = '#33281e';
      ctx.fillRect(x0 + 48, 28, 2, 200);
    }
    // Wood grain lines
    for (let i = 0; i < 64; i++) {
      const gx = 28 + ((i * 37) % 200);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(42, 30, 20, 0.22)' : 'rgba(182, 152, 118, 0.14)';
      ctx.fillRect(gx, 28, 2, 200);
    }
    // Cross braces
    ctx.strokeStyle = '#8b7156';
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.moveTo(26, 26); ctx.lineTo(230, 230);
    ctx.moveTo(230, 26); ctx.lineTo(26, 230);
    ctx.stroke();
    ctx.strokeStyle = '#3e3023';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 28, 200, 200);
    // Outer frame
    ctx.strokeStyle = '#7e654b';
    ctx.lineWidth = 28;
    ctx.strokeRect(14, 14, 228, 228);
    ctx.strokeStyle = '#2d2218';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 252, 252);
    ctx.strokeRect(28, 28, 200, 200);

    sharedCrateTex = new THREE.CanvasTexture(c);
    sharedCrateTex.wrapS = THREE.RepeatWrapping;
    sharedCrateTex.wrapT = THREE.RepeatWrapping;
    sharedCrateTex.needsUpdate = true;
  }

  function makeMaskTex(THREE) {
    const rgba = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
    const tex = new THREE.DataTexture(rgba, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    return { tex, rgba };
  }

  function updateMaskTex(maskObj, burnAmt, solidAll) {
    const { tex, rgba } = maskObj;
    for (let i = 0; i < sharedNoise.length; i++) {
      const keep = solidAll ? 255 : (sharedNoise[i] - burnAmt >= 0 ? 255 : 0);
      const o = i * 4;
      rgba[o] = keep;
      rgba[o + 1] = keep;
      rgba[o + 2] = keep;
      rgba[o + 3] = 255;
    }
    tex.needsUpdate = true;
  }

  function createDissolveViewport(mountEl, opts) {
    if (!mountEl || !window.ShadowLabThree) return null;
    const { THREE, OrbitControls } = window.ShadowLabThree;
    buildProceduralData(THREE);

    const w = mountEl.clientWidth || 420;
    const h = mountEl.clientHeight || 290;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x090b0e, 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.BasicShadowMap;
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 60);
    camera.position.set(opts.camPos[0], opts.camPos[1], opts.camPos[2]);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.target.set(0.35, 0.08, 0.05);
    controls.minDistance = 2.6;
    controls.maxDistance = 9.0;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    // Soft studio lighting tuned so cutout shadows pop unmistakably on pale floor
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x475569, 0.62);
    scene.add(hemi);

    // Light positioned behind-left-top so the crate casts a crisp cutout shadow into front-right view
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
    dirLight.position.set(-3.4, 4.3, -1.6);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 16;
    const d = 3.8;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.bias = -0.001;
    scene.add(dirLight);

    // Light slate-gray studio ground so dark cutout shadow vs bright sunlight hole is unmistakable
    const floorGeo = new THREE.PlaneGeometry(11, 11);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xb6becb,
      roughness: 0.94,
      metalness: 0.0
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.58;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(11, 22, 0x8f99aa, 0xa2abb9);
    grid.position.y = -0.578;
    scene.add(grid);

    // Dissolve shader material
    const maskObj = makeMaskTex(THREE);
    updateMaskTex(maskObj, opts.burnAmt, false);

    // Front-upper-right fill direction for crate shading readability (matches bright studio crate look)
    const lightDirVec = new THREE.Vector3(2.2, 3.2, 2.8).normalize();
    const boxGeo = new THREE.BoxGeometry(1.50, 1.50, 1.50);
    const boxMat = new THREE.ShaderMaterial({
      uniforms: {
        uMainTex: { value: sharedCrateTex },
        uBurnMap: { value: sharedNoiseTex },
        uBurnAmount: { value: opts.burnAmt },
        uLineWidth: { value: 0.20 },
        uLightDir: { value: lightDirVec },
        uC1: { value: new THREE.Vector3(0.84, 0.85, 0.43) },
        uC2: { value: new THREE.Vector3(0.62, 0.31, 0.31) },
        uUseEdge: { value: 1.0 }
      },
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalWS;
        void main() {
          vUv = uv;
          vNormalWS = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMainTex;
        uniform sampler2D uBurnMap;
        uniform float uBurnAmount;
        uniform float uLineWidth;
        uniform vec3 uLightDir;
        uniform vec3 uC1;
        uniform vec3 uC2;
        uniform float uUseEdge;
        varying vec2 vUv;
        varying vec3 vNormalWS;

        void main() {
          float noise = texture2D(uBurnMap, vUv).r;
          float diff = noise - uBurnAmount;
          if (diff < 0.0) discard;

          vec3 albedo = texture2D(uMainTex, vUv).rgb;
          vec3 N = normalize(vNormalWS);
          if (!gl_FrontFacing) N = -N;
          float ndl = max(0.0, dot(N, uLightDir));
          vec3 ambient = albedo * (gl_FrontFacing ? 0.38 : 0.20);
          vec3 diffuse = albedo * ndl * (gl_FrontFacing ? 0.92 : 0.45);
          vec3 lit = ambient + diffuse;

          float activeMask = step(0.0001, uBurnAmount) * uUseEdge;
          float bl = 1.0 - smoothstep(0.0, uLineWidth, diff);
          vec3 mixCol = mix(uC1, uC2, bl);
          // Warm charred ember tone echoing Step 6 pow(c, 5) deepening (deep orange-brown rim, not neon red)
          vec3 powCol = pow(clamp(mixCol, 0.0, 1.0), vec3(5.0));
          vec3 ember = clamp(powCol * 1.45 + mixCol * 0.28 * vec3(1.0, 0.62, 0.32), 0.0, 1.0);

          vec3 col = mix(lit, ember, bl * activeMask);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    const cutoutDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      alphaMap: maskObj.tex,
      alphaTest: 0.5,
      side: THREE.FrontSide
    });
    const solidDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      side: THREE.FrontSide
    });

    const box = new THREE.Mesh(boxGeo, boxMat);
    box.position.set(0, 0.25, 0);
    box.rotation.set(0, 0.45, 0);
    box.castShadow = true;
    box.receiveShadow = false;
    box.customDepthMaterial = cutoutDepthMat;
    scene.add(box);

    function renderNow() {
      renderer.render(scene, camera);
    }

    function resize() {
      const nw = mountEl.clientWidth || 420;
      const nh = mountEl.clientHeight || 290;
      if (nw < 10 || nh < 10) return;
      renderer.setSize(nw, nh);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderNow();
    }

    function setParams(burnAmt, solidAll, skipShadowClip, skipCullOff) {
      boxMat.uniforms.uBurnAmount.value = solidAll ? 0.0 : burnAmt;
      boxMat.uniforms.uUseEdge.value = solidAll ? 0.0 : 1.0;
      const targetSide = skipCullOff ? THREE.FrontSide : THREE.DoubleSide;
      if (boxMat.side !== targetSide) {
        boxMat.side = targetSide;
        boxMat.needsUpdate = true;
      }
      box.customDepthMaterial = (solidAll || skipShadowClip) ? solidDepthMat : cutoutDepthMat;
      updateMaskTex(maskObj, burnAmt, solidAll);
      renderNow();
    }

    controls.addEventListener('change', renderNow);
    renderNow();

    return { renderNow, resize, setParams };
  }

  // Two on-demand WebGL viewports (zero idle requestAnimationFrame loops)
  const ovView = createDissolveViewport(ovMount, {
    camPos: [2.5, 3.15, 4.35],
    burnAmt: state.ovBurn
  });
  let stepView = null;

  function ensureStepView() {
    if (!stepView && threeMount) {
      stepView = createDissolveViewport(threeMount, {
        camPos: [2.55, 3.10, 4.30],
        burnAmt: state.s8BurnAmt
      });
    }
    return stepView;
  }

  function syncOverview() {
    if (!ovView) return;
    ovView.setParams(state.ovBurn, state.ovSolid, false, false);
    ovBtnDissolve.classList.toggle('is-active', !state.ovSolid);
    ovBtnSolid.classList.toggle('is-active', state.ovSolid);
    ovBurnOut.textContent = state.ovBurn.toFixed(2);
    ovBurnRange.disabled = state.ovSolid;
    ovBadge.textContent = state.ovSolid
      ? '完好木箱 · 无丢弃无焦痕'
      : `消融成品 · _BurnAmount = ${state.ovBurn.toFixed(2)}`;
    ovBadge.className = 'vp-badge ' + (state.ovSolid ? '' : 'is-ok');
  }

  ovBtnDissolve.addEventListener('click', () => { state.ovSolid = false; syncOverview(); });
  ovBtnSolid.addEventListener('click', () => { state.ovSolid = true; syncOverview(); });
  ovBurnRange.addEventListener('input', () => {
    state.ovBurn = parseFloat(ovBurnRange.value);
    syncOverview();
  });

  window.addEventListener('resize', () => {
    if (ovView) ovView.resize();
    if (stepView && state.step === 8) stepView.resize();
  });

  // =========================================================================
  // Per-Step Markup & Live Visual Update Functions
  // =========================================================================
  function mountStep(n) {
    state.step = clamp(n, 1, 8);
    if (state.step !== 8 && threeHost.parentElement !== hiddenPool) {
      hiddenPool.appendChild(threeHost);
    }

    tabBtns.forEach((b) => {
      b.classList.toggle('is-active', parseInt(b.dataset.w3dstep, 10) === state.step);
    });
    stepStatus.textContent = `第 ${state.step} 步 / 共 8 步`;
    btnPrev.disabled = state.step === 1;
    btnNext.disabled = state.step === 8;

    if (state.step === 1) renderStep1();
    else if (state.step === 2) renderStep2();
    else if (state.step === 3) renderStep3();
    else if (state.step === 4) renderStep4();
    else if (state.step === 5) renderStep5();
    else if (state.step === 6) renderStep6();
    else if (state.step === 7) renderStep7();
    else renderStep8();
  }

  // ---- Step 1: 3 textures + Cull Off ----
  function renderStep1() {
    stepContent.innerHTML = `
      <div class="step-head">
        <div>
          <div class="step-kicker">第 1 步 · 直觉与素材</div>
          <h2>认 3 张贴图与双面开关（Cull Off）</h2>
        </div>
        <span class="step-loc">Chapter15-Dissolve.shader · L4–L10, L21</span>
      </div>
      <div class="ctrl-bar">
        <div class="ctrl-row">
          <div class="btn-group" id="s1ModeBtns" role="group" aria-label="双面开关">
            <button type="button" class="btn btn-ok is-active" data-cull="off">开启 Cull Off（看到内壁）</button>
            <button type="button" class="btn btn-warn" data-cull="back">默认 Cull Back（洞里空心）</button>
          </div>
          <span class="ctrl-hint">点上方开关 → 看虚线视线穿过正面破洞后能否击中箱子内壁</span>
        </div>
      </div>
      <div class="lesson-grid">
        <div class="col-left">
          <div class="step-prose">
            <p>要做一只带凹凸木纹、随机破洞和灼烧焦边的木箱，Shader 只需从材质面板接进 <strong>3 张贴图 + 2 个焦边颜色 + 2 个滑块</strong>。每张贴图在面板里都能单独设置缩放和偏移，所以下方代码会分别准备 <code>uvMainTex</code>、<code>uvBumpMap</code>、<code>uvBurnMap</code> 三套独立坐标。</p>
            <p>还有一个容易漏掉的开关在 <code>L21</code>：显卡默认只画朝向相机的面（<code>Cull Back</code>）。一旦木箱正面烧出洞，视线穿透洞口看向对面箱壁的内侧，默认会被直接扔掉而变空心。写上 <strong><code>Cull Off</code></strong>，正反两面都画，洞里就能看见阴暗的木箱内壁。</p>
          </div>
          ${renderCodePanel('Chapter15-Dissolve.shader', '属性区与剔除开关 · L4–L10, L21', [
            { ln: 4, cls: 'is-hi', code: '        _BurnAmount("Burn Amount", Range(0.0, 1.0)) = 0.0   // 控制燃烧程度', val: '演示 0.30' },
            { ln: 5, cls: 'is-hi', code: '        _LineWidth("Burn Line Width", Range(0.0, 0.2)) = 0.1 // 控制燃烧边缘宽度', val: '演示 0.20' },
            { ln: 6, cls: 'is-dim', code: '        _MainTex("Base(RGB)", 2D) = "white"{}                // 主纹理' },
            { ln: 7, cls: 'is-dim', code: '        _BumpMap("Normal Map", 2D) = "bump"{}                // 法线贴图' },
            { ln: 8, cls: 'is-dim', code: '        _BurnFirstColor("Burn First Color", Color) = (1, 0, 0, 1) // 燃烧的第一种颜色', val: '材质实值 (0.84,0.85,0.43)' },
            { ln: 9, cls: 'is-dim', code: '        _BurnSecondColor("Burn Second Color", Color) = (1, 1, 0, 1) // 燃烧的第二种颜色', val: '材质实值 (0.62,0.31,0.31)' },
            { ln: 10, cls: 'is-dim', code: '        _BurnMap("Burn Map", 2D) = "white"{}                 // 燃烧效果的贴图' },
            { ln: 21, cls: 'is-hi-ok', code: '            Cull Off // 关闭背面剔除', val: '正反都画', valCls: 'is-ok' }
          ])}
        </div>
        <div class="col-right">
          <div class="vis-box">
            <div class="vis-title">仓库真实素材贴图<span>3 张各司其职</span></div>
            <div class="tex-grid-3">
              <div class="tex-card">
                <img src="${TEX_DIR}Crate_Diffuse.jpg" alt="Crate_Diffuse 木纹贴图" />
                <strong>Crate_Diffuse.jpg</strong>
                <span>木箱底色（_MainTex）</span>
                <small>512×512 · 均值 0.41,0.35,0.28</small>
              </div>
              <div class="tex-card">
                <img src="${TEX_DIR}Crate_Normal.jpg" alt="Crate_Normal 法线贴图" />
                <strong>Crate_Normal.jpg</strong>
                <span>凹凸朝向（_BumpMap）</span>
                <small>512×512 · 蓝通道均值 0.98</small>
              </div>
              <div class="tex-card">
                <img src="${TEX_DIR}burn_noise.png" alt="burn_noise 燃点海拔图" />
                <strong>burn_noise.png</strong>
                <span>燃点海拔（_BurnMap）</span>
                <small>0.09~0.93 · 均值 0.51</small>
              </div>
            </div>
            <div class="color-pair">
              <div class="cp-card">
                <div class="cp-dot" style="background:${rgbCss(C_FIRST)}"></div>
                <div><strong>_BurnFirstColor</strong><span>外侧淡黄焦色 (0.84, 0.85, 0.43)</span></div>
              </div>
              <div class="cp-card">
                <div class="cp-dot" style="background:${rgbCss(C_SECOND)}"></div>
                <div><strong>_BurnSecondColor</strong><span>内侧暗炭红 (0.62, 0.31, 0.31)</span></div>
              </div>
            </div>
          </div>
          <div class="vis-box">
            <div class="vis-title">俯视剖面：视线穿透破洞看到什么？<span id="s1SvgMeta">Cull Off · 双面绘制</span></div>
            <div id="s1SvgHost"></div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('s1ModeBtns').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cull]');
      if (!btn) return;
      state.s1CullOff = btn.dataset.cull === 'off';
      updateStep1();
    });
    updateStep1();
  }

  function updateStep1() {
    const on = state.s1CullOff;
    setActiveBtn('s1ModeBtns', (b) => (b.dataset.cull === 'off') === on);
    setLineState(21, on ? 'is-hi-ok' : 'is-hi-bad');
    setLineVal(21, on ? '正反都画（可见内壁）' : 'Cull Back（剔除内壁）', on ? 'is-ok' : 'is-bad');
    document.getElementById('s1SvgMeta').textContent = on ? 'Cull Off · 看到内壁' : 'Cull Back · 穿透变空心';
    document.getElementById('s1SvgHost').innerHTML = `
      <svg viewBox="0 0 380 140" aria-label="木箱剖面与背面剔除示意">
        <rect x="0" y="0" width="380" height="140" fill="#090b0e"/>
        <circle cx="44" cy="70" r="14" fill="#191d25" stroke="#60a5fa" stroke-width="2"/>
        <text x="44" y="74" text-anchor="middle" fill="#60a5fa" font-size="10" font-weight="700">相机</text>
        <!-- Crate top/bottom walls -->
        <rect x="148" y="20" width="140" height="10" fill="#353e4d"/>
        <rect x="148" y="110" width="140" height="10" fill="#353e4d"/>
        <!-- Front wall with hole -->
        <rect x="148" y="20" width="12" height="28" fill="#8b7156"/>
        <rect x="148" y="92" width="12" height="28" fill="#8b7156"/>
        <text x="154" y="59" text-anchor="middle" fill="#fbbf24" font-size="9.5" font-family="monospace">洞</text>
        <!-- Back inner wall -->
        <rect x="276" y="20" width="12" height="100" fill="${on ? '#5c4b3a' : 'none'}" stroke="${on ? '#34d399' : '#f87171'}" stroke-width="2" ${on ? '' : 'stroke-dasharray="5 3"'}/>
        <!-- Sight ray -->
        <line x1="60" y1="70" x2="${on ? 274 : 352}" y2="70" stroke="${on ? '#34d399' : '#f87171'}" stroke-width="2.2" stroke-dasharray="6 4"/>
        ${on
          ? `<circle cx="276" cy="70" r="4.5" fill="#34d399"/>
             <rect x="296" y="54" width="76" height="32" rx="5" fill="#13161c" stroke="#34d399"/>
             <text x="334" y="68" text-anchor="middle" fill="#34d399" font-size="10" font-weight="700">击中内壁</text>
             <text x="334" y="81" text-anchor="middle" fill="#c2cad6" font-size="9">不穿帮</text>`
          : `<text x="334" y="55" text-anchor="middle" fill="#f87171" font-size="10" font-weight="700">穿过背景</text>
             <text x="334" y="90" text-anchor="middle" fill="#828d9e" font-size="9">内壁被剔除</text>`
        }
        <text x="218" y="135" text-anchor="middle" fill="#828d9e" font-size="9.5">正面破洞后，背面内壁的朝向背对相机</text>
      </svg>`;
  }

  // ---- Step 2: clip(burn.r - _BurnAmount) ----
  function renderStep2() {
    stepContent.innerHTML = `
      <div class="step-head">
        <div>
          <div class="step-kicker">第 2 步 · 挖洞判据</div>
          <h2>采样燃点海拔图与 clip() 丢弃</h2>
        </div>
        <span class="step-loc">Chapter15-Dissolve.shader · L86–L90</span>
      </div>
      <div class="ctrl-bar">
        <div class="ctrl-row">
          <label class="ctrl-label">水位线 _BurnAmount <input id="s2Amt" type="range" min="0" max="1" step="0.01" value="${state.s2BurnAmt}" /><output id="s2AmtOut">${state.s2BurnAmt.toFixed(2)}</output></label>
          <label class="ctrl-label">像素燃点 burn.r <input id="s2R" type="range" min="0.05" max="0.95" step="0.01" value="${state.s2BurnR}" /><output id="s2ROut">${state.s2BurnR.toFixed(2)}</output></label>
        </div>
        <div class="ctrl-row">
          <div class="btn-group" id="s2Presets">
            <button type="button" class="btn" data-r="0.28">水下丢弃 (0.28)</button>
            <button type="button" class="btn is-active" data-r="0.35">默认试算 (0.35)</button>
            <button type="button" class="btn" data-r="0.65">安全岸上 (0.65)</button>
          </div>
          <span class="ctrl-hint">把水位线拖过 0.35 → 看当前柱子立刻变暗并打 × 丢弃</span>
        </div>
      </div>
      <div class="lesson-grid">
        <div class="col-left">
          <div class="step-prose">
            <p>先用数字走一遍：假设当前木板像素的燃点海拔是 <code>0.35</code>，火焰水位线在 <code>0.30</code>，两者相减得 <code>+0.05</code>——还在岸上，保留继续画；如果另一像素的燃点只有 <code>0.28</code>，相减得 <code>−0.02</code>——淹在水底，直接扔掉变成破洞。</p>
            <p>代码里，<code>tex2D(_BurnMap, i.uvBurnMap).rgb</code> 读出的是顶点数据包 <code>i</code> 传来的燃点图颜色；因为黑白灰图红绿蓝三通道相等，取 <code>.r</code> 就代表海拔高度。接着把 <code>burn.r - _BurnAmount</code> 交给 <code>clip()</code>，<strong>负数立刻丢弃，零或正数保留</strong>。</p>
          </div>
          ${renderCodePanel('Chapter15-Dissolve.shader', '片元采样与裁剪 · L86–L90', [
            { ln: 86, cls: 'is-dim', code: '            float4 frag(v2f i) : SV_Target{' },
            { ln: 87, cls: 'is-hi', code: '                float3 burn = tex2D(_BurnMap, i.uvBurnMap).rgb; // 采样燃烧贴图' },
            { ln: 88, cls: 'is-dim', code: '' },
            { ln: 89, cls: 'is-dim', code: '                // 根据燃烧值和阙值进行裁剪' },
            { ln: 90, cls: 'is-hi', code: '                clip(burn.r - _BurnAmount); // 小于0被丢弃，采样的燃烧贴图灰白色靠近1，黑色靠近0，所以黑色先消失' }
          ])}
          <div class="calc-box" id="s2Calc"></div>
        </div>
        <div class="col-right">
          <div class="vis-box">
            <div class="vis-title">7 像素燃点海拔剖面图<span>虚线 = 水位线 _BurnAmount</span></div>
            <div id="s2SvgHost"></div>
            <div class="vis-cap">越黑海拔越低（如 <code>0.10</code>），水位线一涨最先被淹没丢弃；越白海拔越高（如 <code>0.65</code>），撑到最后才消失。</div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('s2Amt').addEventListener('input', (e) => {
      state.s2BurnAmt = parseFloat(e.target.value);
      updateStep2();
    });
    document.getElementById('s2R').addEventListener('input', (e) => {
      state.s2BurnR = parseFloat(e.target.value);
      updateStep2();
    });
    document.getElementById('s2Presets').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-r]');
      if (!btn) return;
      state.s2BurnAmt = 0.30;
      state.s2BurnR = parseFloat(btn.dataset.r);
      document.getElementById('s2Amt').value = '0.30';
      document.getElementById('s2R').value = String(state.s2BurnR);
      updateStep2();
    });
    updateStep2();
  }

  function updateStep2() {
    const amt = state.s2BurnAmt;
    const r = state.s2BurnR;
    const diff = r - amt;
    const keep = diff >= 0;

    document.getElementById('s2AmtOut').textContent = amt.toFixed(2);
    document.getElementById('s2ROut').textContent = r.toFixed(2);
    setActiveBtn('s2Presets', (b) => Math.abs(parseFloat(b.dataset.r) - r) < 0.005 && Math.abs(amt - 0.30) < 0.005);

    setLineVal(87, `burn.r = ${r.toFixed(2)}`, '');
    setLineState(90, keep ? 'is-hi-ok' : 'is-hi-bad');
    setLineVal(90, `diff = ${diff >= 0 ? '+' : ''}${diff.toFixed(2)} → ${keep ? '保留' : '丢弃'}`, keep ? 'is-ok' : 'is-bad');

    const box = document.getElementById('s2Calc');
    box.className = 'calc-box ' + (keep ? 'is-ok' : 'is-bad');
    box.innerHTML = `<div class="calc-title">实时裁切判断</div>
      <div class="calc-line">diff = ${r.toFixed(2)} - ${amt.toFixed(2)} = ${diff >= 0 ? '+' : ''}${diff.toFixed(2)} → ${keep ? '≥ 0，继续往下画颜色' : '< 0，clip() 立刻扔掉此像素'}</div>`;

    const baseY = 178;
    const maxH = 136;
    const waterY = baseY - amt * maxH;
    const bars = SAMPLE_POINTS.map((v, idx) => {
      const x = 18 + idx * 42;
      const h = v * maxH;
      const y = baseY - h;
      const isDrop = v - amt < 0;
      const lblY = (isDrop && Math.abs((y - 5) - waterY) < 9) ? (y + 13) : (y - 5);
      return `
        <rect x="${x}" y="${y.toFixed(1)}" width="26" height="${h.toFixed(1)}" rx="3"
          fill="${isDrop ? '#191d25' : '#3b82f6'}" fill-opacity="${isDrop ? '0.65' : '0.45'}"
          stroke="${isDrop ? '#f87171' : '#60a5fa'}" stroke-width="1.4" ${isDrop ? 'stroke-dasharray="3 2"' : ''}/>
        <text x="${x + 13}" y="${lblY.toFixed(1)}" text-anchor="middle" fill="${isDrop ? '#f87171' : '#eceff4'}" font-size="9" font-family="monospace">${v.toFixed(2)}</text>
        ${isDrop ? `<text x="${x + 13}" y="${(baseY - 6).toFixed(1)}" text-anchor="middle" fill="#f87171" font-size="11" font-weight="700">×</text>` : ''}
      `;
    }).join('');

    const curH = r * maxH;
    const curY = baseY - curH;
    const labelY = clamp(waterY, 28, baseY - 12);
    document.getElementById('s2SvgHost').innerHTML = `
      <svg viewBox="0 0 432 206" aria-label="燃点海拔剖面与水位线">
        <rect x="0" y="0" width="432" height="206" fill="#090b0e"/>
        <line x1="12" y1="${baseY}" x2="348" y2="${baseY}" stroke="#353e4d" stroke-width="1.5"/>
        <!-- Submerged zone fill -->
        <rect x="12" y="${waterY.toFixed(1)}" width="336" height="${(baseY - waterY).toFixed(1)}" fill="rgba(239,68,68,0.08)"/>
        ${bars}
        <!-- Active user-selected sample bar -->
        <rect x="318" y="${curY.toFixed(1)}" width="22" height="${curH.toFixed(1)}" rx="3"
          fill="${keep ? '#34d399' : '#f87171'}" fill-opacity="0.72" stroke="#eceff4" stroke-width="1.8"/>
        <text x="329" y="${(curY - 6).toFixed(1)}" text-anchor="middle" fill="${keep ? '#34d399' : '#f87171'}" font-size="9" font-weight="700" font-family="monospace">当前</text>
        <!-- Water line spanning cleanly into right label gutter (zero overlap with bars) -->
        <line x1="12" y1="${waterY.toFixed(1)}" x2="348" y2="${waterY.toFixed(1)}" stroke="#fbbf24" stroke-width="2" stroke-dasharray="6 4"/>
        <rect x="352" y="${(labelY - 10).toFixed(1)}" width="72" height="20" rx="4" fill="#13161c" stroke="#fbbf24" stroke-width="1.1"/>
        <text x="388" y="${(labelY + 3).toFixed(1)}" text-anchor="middle" fill="#fbbf24" font-size="9" font-weight="700" font-family="monospace">水线 ${amt.toFixed(2)}</text>
        <text x="216" y="198" text-anchor="middle" fill="#828d9e" font-size="9.5">7 个代表像素燃点高度 · 最右柱为当前滑块 burn.r = ${r.toFixed(2)}</text>
      </svg>`;
  }

  // ---- Step 3: UnpackNormal ----
  function renderStep3() {
    stepContent.innerHTML = `
      <div class="step-head">
        <div>
          <div class="step-kicker">第 3 步 · 还原凹凸朝向</div>
          <h2>解码法线贴图（UnpackNormal）</h2>
        </div>
        <span class="step-loc">Chapter15-Dissolve.shader · L92–L93</span>
      </div>
      <div class="ctrl-bar">
        <div class="ctrl-row">
          <label class="ctrl-label">法线图红通道 R <input id="s3R" type="range" min="64" max="220" step="1" value="${state.s3R}" /><output id="s3ROut">${state.s3R}</output></label>
          <div class="btn-group" id="s3Presets">
            <button type="button" class="btn" data-rv="64">左倾 (64)</button>
            <button type="button" class="btn" data-rv="128">平整 (128)</button>
            <button type="button" class="btn is-active" data-rv="191">默认右倾 (191)</button>
          </div>
        </div>
        <div class="ctrl-hint">拖动红通道 R（蓝通道 B 自动微调保持箭头长度约 1）→ 看紫蓝像素如何解码出左右倾斜</div>
      </div>
      <div class="lesson-grid">
        <div class="col-left">
          <div class="step-prose">
            <p>还没被烧穿的木板，要靠法线贴图做出凹缝和木棱的光影。但图片像素只能存 <code>0 ~ 255</code> 的整数（进着色器自动除以 <code>255</code> 变 <code>0 ~ 1</code>），存不下负数方向。</p>
            <p>所以法线贴图在保存前，先把 <code>-1 ~ +1</code> 的箭头分量用 <code>方向 × 0.5 + 0.5</code> 压进了 <code>0 ~ 1</code>。这里 <strong><code>UnpackNormal</code></strong> 做的正是反操作：<strong><code>颜色.xyz × 2 - 1</code></strong>，把箭头方向还原回切线空间。</p>
          </div>
          ${renderCodePanel('Chapter15-Dissolve.shader', '法线采样与解码 · L92–L93', [
            { ln: 92, cls: 'is-dim', code: '                // 采样法线贴图并且解码法线' },
            { ln: 93, cls: 'is-hi', code: '                float3 tangentNormal = UnpackNormal(tex2D(_BumpMap, i.uvBumpMap));' }
          ])}
          <div class="calc-box" id="s3Calc"></div>
        </div>
        <div class="col-right">
          <div class="vis-box">
            <div class="vis-title">颜色 → 凹凸朝向箭头解码<span>切线空间 X/Z 剖面</span></div>
            <div id="s3SvgHost"></div>
            <div class="vis-cap">平整朝外对应 <code>RGB(128,128,255)</code>，所以整张法线贴图看起来总是偏紫蓝色。</div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('s3R').addEventListener('input', (e) => {
      state.s3R = parseInt(e.target.value, 10);
      updateStep3();
    });
    document.getElementById('s3Presets').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-rv]');
      if (!btn) return;
      state.s3R = parseInt(btn.dataset.rv, 10);
      document.getElementById('s3R').value = String(state.s3R);
      updateStep3();
    });
    updateStep3();
  }

  function updateStep3() {
    const d = calcStep3Normal(state.s3R);
    document.getElementById('s3ROut').textContent = String(d.rByte);
    setActiveBtn('s3Presets', (b) => parseInt(b.dataset.rv, 10) === d.rByte);

    setLineVal(93, `(${d.nRaw[0].toFixed(2)}, ${d.nRaw[1].toFixed(2)}, ${d.nRaw[2].toFixed(3)})`, 'is-ok');

    const box = document.getElementById('s3Calc');
    box.innerHTML = `<div class="calc-title">原值逐项复算（除以 255 → ×2 − 1）</div>
      <div class="calc-line">RGB(${d.rByte}, ${d.gByte}, ${d.bByte}) ÷ 255 = (${d.rgb01[0].toFixed(5)}, ${d.rgb01[1].toFixed(5)}, ${d.rgb01[2].toFixed(5)})</div>
      <div class="calc-line">× 2 − 1 = (${d.nRaw[0].toFixed(5)}, ${d.nRaw[1].toFixed(5)}, ${d.nRaw[2].toFixed(5)})</div>
      <div class="calc-note">长度验证：sqrt(${d.nRaw[0].toFixed(5)}² + ${d.nRaw[1].toFixed(5)}² + ${d.nRaw[2].toFixed(5)}²) = <strong>${d.len.toFixed(4)}</strong> ≈ 1.000</div>`;

    const ox = 258;
    const oy = 148;
    const scale = 96;
    const tx = ox + d.nRaw[0] * scale;
    const ty = oy - d.nRaw[2] * scale;
    document.getElementById('s3SvgHost').innerHTML = `
      <svg viewBox="0 0 380 190" aria-label="法线贴图像素解码为箭头">
        <rect x="0" y="0" width="380" height="190" fill="#090b0e"/>
        <!-- Swatch -->
        <rect x="24" y="42" width="76" height="76" rx="8" fill="rgb(${d.rByte},${d.gByte},${d.bByte})" stroke="#eceff4" stroke-width="1.5"/>
        <text x="62" y="138" text-anchor="middle" fill="#eceff4" font-size="10.5" font-family="monospace">${d.rByte}, ${d.gByte}, ${d.bByte}</text>
        <text x="62" y="154" text-anchor="middle" fill="#828d9e" font-size="9.5">紫蓝贴图像素</text>
        <!-- Transform arrow -->
        <line x1="112" y1="80" x2="156" y2="80" stroke="#60a5fa" stroke-width="2.2"/>
        <polygon points="160,80 152,75 152,85" fill="#60a5fa"/>
        <text x="134" y="64" text-anchor="middle" fill="#60a5fa" font-size="9.5" font-family="monospace">÷255</text>
        <text x="134" y="97" text-anchor="middle" fill="#60a5fa" font-size="9.5" font-family="monospace">×2−1</text>
        <!-- Surface & tangent axes -->
        <line x1="176" y1="${oy}" x2="350" y2="${oy}" stroke="#8b7156" stroke-width="4"/>
        <line x1="${ox}" y1="${oy}" x2="${ox}" y2="34" stroke="#586274" stroke-width="1.4" stroke-dasharray="4 3"/>
        <text x="${ox + 6}" y="44" fill="#828d9e" font-size="9.5" font-family="monospace">+Z 朝外</text>
        <text x="342" y="${oy - 8}" text-anchor="end" fill="#828d9e" font-size="9.5" font-family="monospace">+X</text>
        <!-- Decoded normal arrow -->
        <line x1="${ox}" y1="${oy}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#60a5fa" stroke-width="3"/>
        <circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="4.5" fill="#60a5fa"/>
        <text x="${ox}" y="176" text-anchor="middle" fill="#c2cad6" font-size="10" font-family="monospace">tangentNormal = (${d.nRaw[0].toFixed(2)}, ${d.nRaw[1].toFixed(2)}, ${d.nRaw[2].toFixed(3)})</text>
      </svg>`;
  }

  // ---- Step 4: Diffuse lighting (dot + max) ----
  function renderStep4() {
    stepContent.innerHTML = `
      <div class="step-head">
        <div>
          <div class="step-kicker">第 4 步 · 表面明暗</div>
          <h2>算木纹漫反射光照（dot 与 max）</h2>
        </div>
        <span class="step-loc">Chapter15-Dissolve.shader · L95–L99</span>
      </div>
      <div class="ctrl-bar">
        <div class="ctrl-row">
          <label class="ctrl-label">光线偏角 θ <input id="s4Theta" type="range" min="0" max="130" step="1" value="${state.s4Theta}" /><output id="s4ThetaOut">${state.s4Theta}°</output></label>
          <div class="btn-group" id="s4Presets">
            <button type="button" class="btn is-active" data-th="0">正对 0°</button>
            <button type="button" class="btn" data-th="60">斜照 60°</button>
            <button type="button" class="btn" data-th="120">背光 120°</button>
          </div>
        </div>
        <div class="ctrl-hint">拖过 90° 到 120° → 看 dot 变负，但 max(0, dot) 把漫反射稳稳拦在 0</div>
      </div>
      <div class="lesson-grid">
        <div class="col-left">
          <div class="step-prose">
            <p>这里直接接受顶点提前换算到切线空间的单位光线箭头 <code>lightDir</code>，与默认法线 <code>tangentNormal = (0.50, 0.00, 0.866)</code>（在 <code>XZ</code> 平面相对 <code>+Z</code> 轴向右偏 <code>30°</code>）做点乘 <code>dot(tangentNormal, lightDir)</code>，得到有符号投影 <code>cosθ</code>。</p>
            <p>正对光线（<code>0°</code>）是 <code>+1.00</code>，斜照 <code>60°</code>（<code>lightDir = (1, 0, 0)</code>）是 <code>+0.50</code>，转到背面 <code>120°</code>（<code>(0.50, 0, −0.866)</code>）是 <code>−0.50</code>。<strong>如果漏写 <code>max(0, ...)</code></strong>，负数漫反射会从环境底光 <code>ambient</code> 里倒扣亮度变成负色死黑。环境底光也要乘 <code>albedo</code>，因为红木板在微光下依然反射红棕色。</p>
          </div>
          ${renderCodePanel('Chapter15-Dissolve.shader', '漫反射与环境光 · L95–L99', [
            { ln: 95, cls: 'is-dim', code: '                // 计算漫反射光照' },
            { ln: 96, cls: 'is-dim', code: '                fixed3 lightDir = normalize(i.lightDir);' },
            { ln: 97, cls: 'is-dim', code: '                float3 albedo = tex2D(_MainTex, i.uvMainTex).rgb;', val: '(0.41, 0.35, 0.28)' },
            { ln: 98, cls: 'is-hi', code: '                fixed3 ambient = UNITY_LIGHTMODEL_AMBIENT.xyz * albedo;' },
            { ln: 99, cls: 'is-hi', code: '                fixed3 diffuse = _LightColor0.rgb * albedo * max(0, dot(tangentNormal, lightDir));' }
          ])}
          <div class="calc-box" id="s4Calc"></div>
        </div>
        <div class="col-right">
          <div class="vis-box">
            <div class="vis-title">法线与光线夹角投影<span>固定 N = (0.50, 0, 0.866)</span></div>
            <div id="s4SvgHost"></div>
            <div class="swatch-trio" id="s4Swatches"></div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('s4Theta').addEventListener('input', (e) => {
      state.s4Theta = parseInt(e.target.value, 10);
      updateStep4();
    });
    document.getElementById('s4Presets').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-th]');
      if (!btn) return;
      state.s4Theta = parseInt(btn.dataset.th, 10);
      document.getElementById('s4Theta').value = String(state.s4Theta);
      updateStep4();
    });
    updateStep4();
  }

  function updateStep4() {
    const theta = state.s4Theta;
    document.getElementById('s4ThetaOut').textContent = `${theta}°`;
    setActiveBtn('s4Presets', (b) => parseInt(b.dataset.th, 10) === theta);

    // N is tilted +30 deg from +Z toward +X
    const nRad = (30 * Math.PI) / 180;
    const nVec = [Math.sin(nRad), 0, Math.cos(nRad)];
    const lRad = ((30 + theta) * Math.PI) / 180;
    const lVec = [Math.sin(lRad), 0, Math.cos(lRad)];
    const dotVal = nVec[0] * lVec[0] + nVec[2] * lVec[2];
    const ndl = Math.max(0, dotVal);
    const amb = [0.10, 0.09, 0.07];
    const diff = ALBEDO.map((c) => c * ndl);
    const sum = [amb[0] + diff[0], amb[1] + diff[1], amb[2] + diff[2]];

    setLineVal(98, fmt3(amb, 2), '');
    setLineState(99, dotVal < 0 ? 'is-hi-bad' : 'is-hi-ok');
    setLineVal(99, `dot=${dotVal.toFixed(2)} → max=${ndl.toFixed(2)}`, dotVal < 0 ? 'is-warn' : 'is-ok');

    const box = document.getElementById('s4Calc');
    box.className = 'calc-box ' + (dotVal < 0 ? 'is-warn' : 'is-ok');
    box.innerHTML = `<div class="calc-title">点乘与截断代入（演示白光 (1,1,1)、底光 0.25）</div>
      <div class="calc-line">lightDir = (${lVec[0].toFixed(2)}, 0.00, ${lVec[2].toFixed(3)}) · dot = ${dotVal.toFixed(2)} → max(0, dot) = ${ndl.toFixed(2)}</div>
      <div class="calc-line">ambient ≈ ${fmt3(amb, 2)} · diffuse = ${fmt3(diff, 2)} · 合计 = ${fmt3(sum, 2)}</div>
      ${dotVal < 0 ? `<div class="calc-note">若漏写 max(0, ...)，diffuse 会是 ${fmt3(ALBEDO.map((c) => c * dotVal), 2)}，从 ambient 倒扣变黑。</div>` : ''}`;

    const ox = 168;
    const oy = 114;
    const R = 78;
    const nx = ox + nVec[0] * R;
    const nz = oy - nVec[2] * R;
    const lx = ox + lVec[0] * R;
    const lz = oy - lVec[2] * R;
    const px = ox + nVec[0] * (dotVal * R);
    const pz = oy - nVec[2] * (dotVal * R);
    const backX = ox - nVec[0] * 56;
    const backZ = oy + nVec[2] * 56;

    document.getElementById('s4SvgHost').innerHTML = `
      <svg viewBox="0 0 380 185" aria-label="法线与光线有符号投影">
        <rect x="0" y="0" width="380" height="185" fill="#090b0e"/>
        <line x1="50" y1="${oy}" x2="320" y2="${oy}" stroke="#353e4d" stroke-width="1.5"/>
        <!-- Normal line & reverse extension -->
        <line x1="${backX.toFixed(1)}" y1="${backZ.toFixed(1)}" x2="${ox}" y2="${oy}" stroke="#586274" stroke-width="1.4" stroke-dasharray="4 3"/>
        <line x1="${ox}" y1="${oy}" x2="${nx.toFixed(1)}" y2="${nz.toFixed(1)}" stroke="#60a5fa" stroke-width="2.6"/>
        <circle cx="${nx.toFixed(1)}" cy="${nz.toFixed(1)}" r="4" fill="#60a5fa"/>
        <text x="${(nx - 6).toFixed(1)}" y="${(nz - 9).toFixed(1)}" text-anchor="middle" fill="#60a5fa" font-size="10" font-weight="700" font-family="monospace">N (偏30°)</text>
        <!-- Projection drop line & signed segment -->
        <line x1="${lx.toFixed(1)}" y1="${lz.toFixed(1)}" x2="${px.toFixed(1)}" y2="${pz.toFixed(1)}" stroke="${dotVal >= 0 ? '#34d399' : '#f87171'}" stroke-width="1.4" stroke-dasharray="3 2"/>
        <line x1="${ox}" y1="${oy}" x2="${px.toFixed(1)}" y2="${pz.toFixed(1)}" stroke="${dotVal >= 0 ? '#34d399' : '#f87171'}" stroke-width="4" opacity="0.65"/>
        <!-- Light vector -->
        <line x1="${ox}" y1="${oy}" x2="${lx.toFixed(1)}" y2="${lz.toFixed(1)}" stroke="#fbbf24" stroke-width="2.4"/>
        <circle cx="${lx.toFixed(1)}" cy="${lz.toFixed(1)}" r="4" fill="#fbbf24"/>
        <text x="${(lx + 18).toFixed(1)}" y="${(lz + 3).toFixed(1)}" fill="#fbbf24" font-size="10" font-weight="700" font-family="monospace">L</text>
        <!-- Label box -->
        <rect x="14" y="14" width="128" height="44" rx="5" fill="#13161c" stroke="#252b36"/>
        <text x="24" y="32" fill="#eceff4" font-size="10" font-family="monospace">dot = ${dotVal.toFixed(2)}</text>
        <text x="24" y="48" fill="${dotVal >= 0 ? '#34d399' : '#f87171'}" font-size="10" font-family="monospace">max(0,dot) = ${ndl.toFixed(2)}</text>
      </svg>`;

    document.getElementById('s4Swatches').innerHTML = `
      <div class="sw-card"><div class="sw-box" style="background:${rgbCss(amb)}"></div><strong>ambient 环境底光</strong><span>${fmt3(amb, 2)}</span></div>
      <div class="sw-card"><div class="sw-box" style="background:${rgbCss(diff)}"></div><strong>diffuse 漫反射</strong><span>${fmt3(diff, 2)}</span></div>
      <div class="sw-card is-out"><div class="sw-box" style="background:${rgbCss(sum)}"></div><strong>合计 lit (atten=1)</strong><span>${fmt3(sum, 2)}</span></div>`;
  }

  // ---- Step 5: 1 - smoothstep ----
  function renderStep5() {
    stepContent.innerHTML = `
      <div class="step-head">
        <div>
          <div class="step-kicker">第 5 步 · 焦痕宽度曲线</div>
          <h2>1 − smoothstep 圈出平滑焦痕带</h2>
        </div>
        <span class="step-loc">Chapter15-Dissolve.shader · L101–L102</span>
      </div>
      <div class="ctrl-bar">
        <div class="ctrl-row">
          <label class="ctrl-label">焦痕带宽 _LineWidth <input id="s5Lw" type="range" min="0.02" max="0.20" step="0.01" value="${state.s5LineWidth}" /><output id="s5LwOut">${state.s5LineWidth.toFixed(2)}</output></label>
          <label class="ctrl-label">像素燃点 burn.r <input id="s5R" type="range" min="0.30" max="0.65" step="0.01" value="${state.s5BurnR}" /><output id="s5ROut">${state.s5BurnR.toFixed(2)}</output></label>
        </div>
        <div class="ctrl-row">
          <div class="btn-group" id="s5Presets">
            <button type="button" class="btn" data-r="0.30">洞口 (0.30)</button>
            <button type="button" class="btn is-active" data-r="0.35">内焰 (0.35)</button>
            <button type="button" class="btn" data-r="0.40">中线 (0.40)</button>
            <button type="button" class="btn" data-r="0.65">安全区 (0.65)</button>
          </div>
          <span class="ctrl-hint">固定水位线 0.30；把 burn.r 拖到 0.30 → smoothstep 是 0，翻转后 burnLine = 1.000</span>
        </div>
      </div>
      <div class="lesson-grid">
        <div class="col-left">
          <div class="step-prose">
            <p>先拿默认内焰点 <code>burn.r = 0.35</code> 代入：离水线高度 <code>diff = 0.35 − 0.30 = 0.05</code>，占带宽比例 <code>u = clamp(0.05 / 0.20, 0, 1) = 0.25</code>，代入 S 曲线得 <code>smoothstep(0, 0.20, 0.05) = 0.25² × (3 − 2 × 0.25) = 0.156</code>。</p>
            <p>但洞口（<code>diff = 0</code>）的 <code>smoothstep</code> 是 <code>0</code>、安全区是 <code>1</code>——刚好反了！外面再套 <code>1 −</code> 翻转得到 <strong><code>burnLine = 1 - smoothstep(0.0, _LineWidth, diff)</code></strong>，结果 <code>1 − 0.156 = 0.844</code>。原代码 <code>_LineWidth</code> 允许 <code>0</code>，但公式要除以 <code>_LineWidth</code>，在 <code>0</code> 处会除零出错，所以本页滑块下限设为 <code>0.02</code>。<em>（注：原代码 <code>L102</code> 注释里写的“靠近 0.8”是手误，远离边缘时 <code>burnLine</code> 实际靠近 <code>0</code>。）</em></p>
          </div>
          ${renderCodePanel('Chapter15-Dissolve.shader', '焦化度计算 · L101–L102', [
            { ln: 101, cls: 'is-dim', code: '                // 计算边缘发光效果' },
            { ln: 102, cls: 'is-hi', code: '                fixed burnLine = 1 - smoothstep(0.0, _LineWidth, burn.r - _BurnAmount);     // 被消失的像素（边缘）burnline是靠近1，远离消失的像素（边缘）burnline是靠近0.8' }
          ])}
          <div class="calc-box" id="s5Calc"></div>
        </div>
        <div class="col-right">
          <div class="vis-box">
            <div class="vis-title">双曲线对照：正方向 vs 翻转后<span>水位线固定 0.30</span></div>
            <div id="s5SvgHost"></div>
            <div class="grad-strip" id="s5GradBar"></div>
            <div class="grad-cap"><span>洞口 diff=0（burnLine=1）</span><span>焦带外沿 diff=_LineWidth（burnLine=0）</span></div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('s5Lw').addEventListener('input', (e) => {
      state.s5LineWidth = parseFloat(e.target.value);
      updateStep5();
    });
    document.getElementById('s5R').addEventListener('input', (e) => {
      state.s5BurnR = parseFloat(e.target.value);
      updateStep5();
    });
    document.getElementById('s5Presets').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-r]');
      if (!btn) return;
      state.s5LineWidth = 0.20;
      state.s5BurnR = parseFloat(btn.dataset.r);
      document.getElementById('s5Lw').value = '0.20';
      document.getElementById('s5R').value = String(state.s5BurnR);
      updateStep5();
    });
    updateStep5();
  }

  function updateStep5() {
    const lw = state.s5LineWidth;
    const r = state.s5BurnR;
    const amt = 0.30;
    const diff = r - amt;
    const u = clamp(diff / lw, 0, 1);
    const sm = smoothstep(0, lw, diff);
    const bl = 1 - sm;

    document.getElementById('s5LwOut').textContent = lw.toFixed(2);
    document.getElementById('s5ROut').textContent = r.toFixed(2);
    setActiveBtn('s5Presets', (b) => Math.abs(parseFloat(b.dataset.r) - r) < 0.005 && Math.abs(lw - 0.20) < 0.005);

    setLineVal(102, `smoothstep=${sm.toFixed(3)} → burnLine=${bl.toFixed(3)}`, 'is-ok');

    document.getElementById('s5Calc').innerHTML = `<div class="calc-title">5 关键点校验：u = 0 / 0.25 / 0.5 / 0.75 / 1 → smoothstep = 0 / 0.156 / 0.5 / 0.844 / 1</div>
      <div class="calc-line">diff = ${r.toFixed(2)} − 0.30 = ${diff.toFixed(2)} · u = clamp(${diff.toFixed(2)} / ${lw.toFixed(2)}, 0, 1) = ${u.toFixed(2)}</div>
      <div class="calc-line">smoothstep = ${sm.toFixed(3)} · <strong>burnLine = 1 − ${sm.toFixed(3)} = ${bl.toFixed(3)}</strong></div>`;

    const x0 = 42, xMax = 352, yTop = 26, yBot = 148;
    const maxDiff = 0.35;
    const toX = (d) => x0 + (clamp(d, 0, maxDiff) / maxDiff) * (xMax - x0);
    const toY = (v) => yBot - v * (yBot - yTop);

    let ptsPos = [];
    let ptsInv = [];
    for (let i = 0; i <= 70; i++) {
      const d = (i / 70) * maxDiff;
      const s = smoothstep(0, lw, d);
      ptsPos.push(`${toX(d).toFixed(1)},${toY(s).toFixed(1)}`);
      ptsInv.push(`${toX(d).toFixed(1)},${toY(1 - s).toFixed(1)}`);
    }
    const cx = toX(diff);
    const cyInv = toY(bl);
    const lwX = toX(lw);

    document.getElementById('s5SvgHost').innerHTML = `
      <svg viewBox="0 0 380 182" aria-label="smoothstep 与 1-smoothstep 对比曲线">
        <rect x="0" y="0" width="380" height="182" fill="#090b0e"/>
        <rect x="${x0}" y="${yTop}" width="${(lwX - x0).toFixed(1)}" height="${yBot - yTop}" fill="rgba(59,130,246,0.08)"/>
        <line x1="${x0}" y1="${yBot}" x2="${xMax}" y2="${yBot}" stroke="#353e4d" stroke-width="1.4"/>
        <line x1="${x0}" y1="${yBot}" x2="${x0}" y2="${yTop}" stroke="#353e4d" stroke-width="1.4"/>
        <line x1="${lwX.toFixed(1)}" y1="${yTop}" x2="${lwX.toFixed(1)}" y2="${yBot}" stroke="#fbbf24" stroke-width="1.3" stroke-dasharray="4 3"/>
        <polyline fill="none" stroke="#64748b" stroke-width="1.7" stroke-dasharray="5 3" points="${ptsPos.join(' ')}"/>
        <polyline fill="none" stroke="#60a5fa" stroke-width="2.6" points="${ptsInv.join(' ')}"/>
        <line x1="${cx.toFixed(1)}" y1="${yTop}" x2="${cx.toFixed(1)}" y2="${yBot}" stroke="#34d399" stroke-width="1.3" stroke-dasharray="3 2"/>
        <circle cx="${cx.toFixed(1)}" cy="${cyInv.toFixed(1)}" r="4.5" fill="#60a5fa" stroke="#eceff4" stroke-width="1.3"/>
        <text x="20" y="${yTop + 4}" fill="#828d9e" font-size="9.5" font-family="monospace">1.0</text>
        <text x="20" y="${yBot + 3}" fill="#828d9e" font-size="9.5" font-family="monospace">0.0</text>
        <text x="${x0}" y="166" text-anchor="middle" fill="#828d9e" font-size="9" font-family="monospace">0.00</text>
        <text x="${lwX.toFixed(1)}" y="166" text-anchor="middle" fill="#fbbf24" font-size="9" font-family="monospace">带宽 ${lw.toFixed(2)}</text>
        <text x="${xMax}" y="166" text-anchor="end" fill="#828d9e" font-size="9" font-family="monospace">0.35</text>
        <rect x="208" y="10" width="154" height="32" rx="4" fill="#13161c" stroke="#252b36"/>
        <text x="216" y="23" fill="#60a5fa" font-size="9" font-family="monospace">— 1−smoothstep = ${bl.toFixed(3)}</text>
        <text x="216" y="36" fill="#828d9e" font-size="9" font-family="monospace">-- smoothstep   = ${sm.toFixed(3)}</text>
      </svg>`;

    const gradStops = [];
    for (let i = 0; i <= 10; i++) {
      const f = i / 10;
      const b = 1 - smoothstep(0, 1, f);
      const col = lerp3(ALBEDO.map((x) => x * 1.15), [0.85, 0.36, 0.14], b);
      gradStops.push(`${rgbCss(col)} ${i * 10}%`);
    }
    document.getElementById('s5GradBar').style.background = `linear-gradient(to right, ${gradStops.join(', ')})`;
  }

  // ---- Step 6: lerp dual color + pow(burnColor, 5) ----
  function renderStep6() {
    stepContent.innerHTML = `
      <div class="step-head">
        <div>
          <div class="step-kicker">第 6 步 · 焦边着色</div>
          <h2>双色插值与 pow(burnColor, 5) 压出炭火色</h2>
        </div>
        <span class="step-loc">Chapter15-Dissolve.shader · L103–L104</span>
      </div>
      <div class="ctrl-bar">
        <div class="ctrl-row">
          <label class="ctrl-label">焦化度 burnLine <input id="s6Bl" type="range" min="0" max="1" step="0.001" value="${state.s6BurnLine}" /><output id="s6BlOut">${state.s6BurnLine.toFixed(3)}</output></label>
          <div class="btn-group" id="s6PowBtns">
            <button type="button" class="btn btn-ok is-active" data-p="on">保留 pow(c, 5)</button>
            <button type="button" class="btn btn-warn" data-p="off">去掉 5 次方（发粉）</button>
          </div>
        </div>
        <div class="ctrl-row">
          <div class="btn-group" id="s6Presets">
            <button type="button" class="btn" data-bl="0.156">外沿 (0.156)</button>
            <button type="button" class="btn" data-bl="0.500">中线 (0.500)</button>
            <button type="button" class="btn is-active" data-bl="0.844">内焰 (0.844)</button>
            <button type="button" class="btn" data-bl="1.000">洞口 (1.000)</button>
          </div>
          <span class="ctrl-hint">切“去掉 5 次方”对比一下 → 洞口立刻变得发粉发浅</span>
        </div>
      </div>
      <div class="lesson-grid">
        <div class="col-left">
          <div class="step-prose">
            <p>先用 <code>lerp(_BurnFirstColor, _BurnSecondColor, burnLine)</code> 把外侧淡黄 <code>(0.84, 0.85, 0.43)</code> 和内侧炭红 <code>(0.62, 0.31, 0.31)</code> 混合；默认 <code>0.84375</code> 得 <code>(0.65438, 0.39438, 0.32875)</code>。</p>
            <p>接着做 <strong><code>pow(burnColor, 5)</code></strong>：在 <code>0~1</code> 里小数越乘越小，弱的绿/蓝分量掉得极快——红绿比从 <code>1.66 : 1</code> 拉大到约 <code>12.6 : 1</code>！<strong>为什么不提前把暗色填进材质？</strong>拿中线 <code>0.50</code> 检验：先 5 次方再混合得 <code>(0.255, 0.223, 0.009)</code>（偏黄绿）；先混合再 5 次方得 <code>(0.207, 0.066, 0.007)</code>——绿通道暗了 <strong>3.4 倍</strong>，过渡更像深沉余烬。</p>
          </div>
          ${renderCodePanel('Chapter15-Dissolve.shader', '双色混合与 5 次方压深 · L103–L104', [
            { ln: 103, cls: 'is-hi', code: '                fixed3 burnColor = lerp(_BurnFirstColor, _BurnSecondColor, burnLine);       // 靠近被消失范围的圈是第二种颜色，远离的是第一种颜色' },
            { ln: 104, cls: 'is-hi', code: '                burnColor = pow(burnColor, 5);' }
          ])}
          <div class="calc-box" id="s6Calc"></div>
        </div>
        <div class="col-right">
          <div class="vis-box">
            <div class="vis-title">色块与 R/G/B 通道塌缩对比<span>0~1 小数连乘 5 次</span></div>
            <div class="swatch-pair" id="s6Swatches"></div>
            <div class="ch-bars" id="s6Bars"></div>
            <div style="margin-top:12px;">
              <div class="grad-strip" id="s6GradRaw"></div>
              <div class="grad-cap"><span>去掉 5 次方（偏粉浅）</span><span>burnLine: 0 → 1</span></div>
              <div class="grad-strip" id="s6GradPow" style="margin-top:8px;"></div>
              <div class="grad-cap"><span>保留 pow(c, 5)（深炭火余烬）</span><span>burnLine: 0 → 1</span></div>
            </div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('s6Bl').addEventListener('input', (e) => {
      state.s6BurnLine = parseFloat(e.target.value);
      updateStep6();
    });
    document.getElementById('s6PowBtns').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-p]');
      if (!btn) return;
      state.s6UsePow5 = btn.dataset.p === 'on';
      updateStep6();
    });
    document.getElementById('s6Presets').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-bl]');
      if (!btn) return;
      state.s6BurnLine = parseFloat(btn.dataset.bl);
      document.getElementById('s6Bl').value = String(state.s6BurnLine);
      updateStep6();
    });

    // Build static comparison gradients once
    const sRaw = [];
    const sPow = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const m = lerp3(C_FIRST, C_SECOND, t);
      sRaw.push(`${rgbCss(m)} ${i * 10}%`);
      sPow.push(`${rgbCss(m.map((v) => Math.pow(v, 5)))} ${i * 10}%`);
    }
    document.getElementById('s6GradRaw').style.background = `linear-gradient(to right, ${sRaw.join(', ')})`;
    document.getElementById('s6GradPow').style.background = `linear-gradient(to right, ${sPow.join(', ')})`;

    updateStep6();
  }

  function updateStep6() {
    const bl = state.s6BurnLine;
    const usePow = state.s6UsePow5;
    const exactBl = Math.abs(bl - 0.844) < 0.0005 ? 0.84375 : bl;
    const { mixed, final } = calcBurnColor(exactBl, usePow);

    document.getElementById('s6BlOut').textContent = bl.toFixed(3);
    setActiveBtn('s6PowBtns', (b) => (b.dataset.p === 'on') === usePow);
    setActiveBtn('s6Presets', (b) => Math.abs(parseFloat(b.dataset.bl) - bl) < 0.002);

    setLineVal(103, fmt3(mixed, 3), '');
    setLineState(104, usePow ? 'is-hi-ok' : 'is-dim');
    setLineVal(104, usePow ? fmt3(final, 3) : '已跳过', usePow ? 'is-ok' : 'is-warn');

    const ratioBefore = mixed[0] / Math.max(0.001, mixed[1]);
    const ratioAfter = final[0] / Math.max(0.001, final[1]);
    document.getElementById('s6Calc').innerHTML = `<div class="calc-title">当前焦化度代入（burnLine = ${bl.toFixed(3)}）</div>
      <div class="calc-line">lerp 后 = ${fmt3(mixed, 3)}（R:G = ${ratioBefore.toFixed(2)}:1）</div>
      <div class="calc-line">${usePow ? `pow(c,5) 后 = ${fmt3(final, 3)}（R:G = ${ratioAfter.toFixed(1)}:1）` : '已去掉 5 次方，直接使用原 lerp 色'}</div>`;

    document.getElementById('s6Swatches').innerHTML = `
      <div class="sw-card"><div class="sw-big" style="background:${rgbCss(mixed)}"></div><strong>lerp 混合原色</strong><span>${fmt3(mixed, 3)}</span></div>
      <div class="sw-card is-out"><div class="sw-big" style="background:${rgbCss(final)}"></div><strong>${usePow ? 'pow(c, 5) 压深后' : '未压深（等同左侧）'}</strong><span>${fmt3(final, 3)}</span></div>`;

    const names = [['R', '#f87171'], ['G', '#34d399'], ['B', '#60a5fa']];
    document.getElementById('s6Bars').innerHTML = names.map(([ch, col], i) => `
      <div class="ch-row">
        <strong style="color:${col}">${ch}</strong>
        <div class="ch-track">
          <div class="ch-fill-base" style="width:${(mixed[i] * 100).toFixed(1)}%;background:${col}"></div>
          <div class="ch-fill-pow" style="width:${(final[i] * 100).toFixed(1)}%;background:${col}"></div>
        </div>
        <span class="ch-val">${mixed[i].toFixed(3)} → ${final[i].toFixed(3)}</span>
      </div>`).join('');
  }

  // ---- Step 7: Final blend & _BurnAmount=0 protection ----
  function renderStep7() {
    stepContent.innerHTML = `
      <div class="step-head">
        <div>
          <div class="step-kicker">第 7 步 · 最终像素合成</div>
          <h2>混合木纹与火边，及 0 进度漏焦斑保护</h2>
        </div>
        <span class="step-loc">Chapter15-Dissolve.shader · L107–L111</span>
      </div>
      <div class="ctrl-bar">
        <div class="ctrl-row">
          <label class="ctrl-label">水位线 _BurnAmount <input id="s7Amt" type="range" min="0" max="0.40" step="0.01" value="${state.s7BurnAmt}" /><output id="s7AmtOut">${state.s7BurnAmt.toFixed(2)}</output></label>
          <label class="ctrl-label">像素燃点 burn.r <input id="s7R" type="range" min="0.10" max="0.65" step="0.01" value="${state.s7BurnR}" /><output id="s7ROut">${state.s7BurnR.toFixed(2)}</output></label>
        </div>
        <div class="ctrl-row">
          <div class="btn-group" id="s7Presets">
            <button type="button" class="btn is-active" data-p="default">默认试算 (0.30 / 0.35)</button>
            <button type="button" class="btn" data-p="leak">测试 0 进度漏斑 (0.00 / 0.12)</button>
          </div>
          <div class="btn-group" id="s7StepBtns">
            <button type="button" class="btn btn-warn is-active" data-s="off">现行写法（无 step）</button>
            <button type="button" class="btn btn-ok" data-s="on">加 step(0.0001, _BurnAmount)</button>
          </div>
        </div>
      </div>
      <div class="lesson-grid">
        <div class="col-left">
          <div class="step-prose">
            <p><code>UNITY_LIGHT_ATTENUATION</code> 宏会自动声明并填入阴影衰减 <code>atten</code>。木纹受光总色写成 <code>lit = ambient + diffuse × atten</code>——<strong><code>atten</code> 只乘 <code>diffuse</code></strong>，因为阴影挡住直射太阳光，但环境散射底光依然照着阴暗面，所以阴影里是暗木色而不是死黑。</p>
            <p><strong>0 进度边界细节</strong>：当 <code>_BurnAmount = 0</code> 且带宽 <code>0.20</code> 时，<code>burn_noise.png</code> 中约 <code>0.4%</code> 的暗斑（如 <code>0.12</code>）仍满足 <code>0.12 &lt; 0.20</code>，会算出 <code>burnLine = 0.352</code> 提前漏焦。在混合权重上多乘 <strong><code>step(0.0001, _BurnAmount)</code></strong> 就能清零（阈值必须大于 <code>0</code>，因为 <code>step(0, 0) = 1</code> 关不掉）。</p>
          </div>
          ${renderCodePanel('Chapter15-Dissolve.shader', '阴影衰减与最终输出 · L107–L111', [
            { ln: 107, cls: 'is-dim', code: '                UNITY_LIGHT_ATTENUATION(atten, i, i.worldPos);', val: 'atten = 1.00' },
            { ln: 108, cls: 'is-dim', code: '' },
            { ln: 109, cls: 'is-dim', code: '                // 最终颜色计算' },
            { ln: 110, cls: 'is-hi', code: '                fixed3 finalColor = lerp(ambient + diffuse * atten, burnColor, burnLine); // 靠近被消失范围的圈是burnColor，远离的是正常环境光漫反射颜色' },
            { ln: 111, cls: 'is-dim', code: '                return fixed4(finalColor, 1.0);' }
          ])}
          <div class="calc-box" id="s7Calc"></div>
        </div>
        <div class="col-right">
          <div class="vis-box">
            <div class="vis-title">三格像素合成槽<span>按实际权重混合</span></div>
            <div class="swatch-trio" id="s7Swatches"></div>
            <div class="stack-bar" id="s7Bar"></div>
            <div class="grad-cap"><span id="s7BarL">木纹占比</span><span id="s7BarR">焦火占比</span></div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('s7Amt').addEventListener('input', (e) => {
      state.s7BurnAmt = parseFloat(e.target.value);
      updateStep7();
    });
    document.getElementById('s7R').addEventListener('input', (e) => {
      state.s7BurnR = parseFloat(e.target.value);
      updateStep7();
    });
    document.getElementById('s7Presets').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-p]');
      if (!btn) return;
      if (btn.dataset.p === 'default') { state.s7BurnAmt = 0.30; state.s7BurnR = 0.35; }
      else { state.s7BurnAmt = 0.00; state.s7BurnR = 0.12; }
      document.getElementById('s7Amt').value = String(state.s7BurnAmt);
      document.getElementById('s7R').value = String(state.s7BurnR);
      updateStep7();
    });
    document.getElementById('s7StepBtns').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-s]');
      if (!btn) return;
      state.s7UseStep = btn.dataset.s === 'on';
      updateStep7();
    });
    updateStep7();
  }

  function updateStep7() {
    const amt = state.s7BurnAmt;
    const r = state.s7BurnR;
    const useStep = state.s7UseStep;
    const lw = 0.20;
    const diff = r - amt;
    const clipped = diff < 0;

    document.getElementById('s7AmtOut').textContent = amt.toFixed(2);
    document.getElementById('s7ROut').textContent = r.toFixed(2);
    setActiveBtn('s7Presets', (b) => {
      if (b.dataset.p === 'default') return Math.abs(amt - 0.30) < 0.005 && Math.abs(r - 0.35) < 0.005;
      return Math.abs(amt - 0.00) < 0.005 && Math.abs(r - 0.12) < 0.005;
    });
    setActiveBtn('s7StepBtns', (b) => (b.dataset.s === 'on') === useStep);

    const lit = [0.51, 0.44, 0.35];
    const u = clamp(diff / lw, 0, 1);
    const sm = smoothstep(0, lw, diff);
    const rawBl = clipped ? 0 : (1 - sm);
    const gate = amt >= 0.0001 ? 1 : 0;
    const effBl = useStep ? rawBl * gate : rawBl;
    const burnCol = calcBurnColor(rawBl, true).final;
    const finalCol = lerp3(lit, burnCol, effBl);

    const isLeak = !clipped && amt < 0.0001 && effBl > 0.001;
    setLineState(110, clipped ? 'is-hi-bad' : (isLeak ? 'is-hi-bad' : 'is-hi-ok'));
    setLineVal(110, clipped ? '水下已 clip 丢弃' : `权重=${effBl.toFixed(3)} → ${fmt3(finalCol, 3)}`, clipped || isLeak ? 'is-bad' : 'is-ok');

    const box = document.getElementById('s7Calc');
    box.className = 'calc-box ' + (isLeak ? 'is-bad' : (useStep && amt < 0.0001 ? 'is-ok' : ''));
    if (clipped) {
      box.innerHTML = `<div class="calc-title">该像素已被第 2 步丢弃</div>
        <div class="calc-line">burn.r (${r.toFixed(2)}) − _BurnAmount (${amt.toFixed(2)}) = ${diff.toFixed(2)} &lt; 0，不会执行到 L110。</div>`;
    } else {
      box.innerHTML = `<div class="calc-title">${isLeak ? '检测到 0 进度漏焦斑！' : (useStep ? '加保护写法：lerp(lit, burnColor, burnLine * step(0.0001, _BurnAmount))' : '现行写法代入：lerp(lit, burnColor, burnLine)')}</div>
        <div class="calc-line">u = ${u.toFixed(2)} → smoothstep = ${sm.toFixed(3)} → raw burnLine = ${rawBl.toFixed(3)}${useStep ? ` × step=${gate} → 实际权重 ${effBl.toFixed(3)}` : ''}</div>
        <div class="calc-line">lit ${fmt3(lit, 2)} 与 burnColor ${fmt3(burnCol, 3)} → <strong>finalColor = ${fmt3(finalCol, 3)}</strong></div>`;
    }

    const pLit = ((1 - effBl) * 100).toFixed(1);
    const pBurn = (effBl * 100).toFixed(1);
    document.getElementById('s7Swatches').innerHTML = `
      <div class="sw-card"><div class="sw-box" style="background:${rgbCss(lit)}"></div><strong>木纹受光 lit</strong><span>${fmt3(lit, 2)}</span></div>
      <div class="sw-card"><div class="sw-box" style="background:${rgbCss(burnCol)}"></div><strong>炭火 burnColor</strong><span>${fmt3(burnCol, 3)}</span></div>
      <div class="sw-card is-out"><div class="sw-box" style="background:${rgbCss(clipped ? [0.05, 0.06, 0.08] : finalCol)}"></div><strong>${clipped ? '已丢弃（洞）' : '最终 finalColor'}</strong><span>${clipped ? 'clip()' : fmt3(finalCol, 3)}</span></div>`;
    document.getElementById('s7Bar').innerHTML = `
      <div class="seg seg-lit" style="width:${pLit}%">${parseFloat(pLit) >= 18 ? pLit + '%' : ''}</div>
      <div class="seg seg-burn" style="width:${pBurn}%">${parseFloat(pBurn) >= 18 ? pBurn + '%' : ''}</div>`;
    document.getElementById('s7BarL').textContent = `木纹占比 ${pLit}%`;
    document.getElementById('s7BarR').textContent = `焦火占比 ${pBurn}%`;
  }

  // ---- Step 8: 3D Full Pipeline & ShadowCaster ----
  function renderStep8() {
    stepContent.innerHTML = `
      <div class="step-head">
        <div>
          <div class="step-kicker">第 8 步 · 全链路联动</div>
          <h2>3D 联动与 ShadowCaster 破洞阴影</h2>
        </div>
        <span class="step-loc">Chapter15-Dissolve.shader · L146–L153</span>
      </div>
      <div class="ctrl-bar">
        <div class="ctrl-row">
          <label class="ctrl-label">燃烧进度 _BurnAmount <input id="s8Amt" type="range" min="0" max="0.90" step="0.01" value="${state.s8BurnAmt}" /><output id="s8AmtOut">${state.s8BurnAmt.toFixed(2)}</output></label>
        </div>
        <div class="ctrl-row">
          <div class="btn-group" id="s8ModeBtns" role="group" aria-label="渲染检查模式">
            <button type="button" class="btn btn-ok is-active" data-m="normal">正常破洞阴影 + 双面内壁</button>
            <button type="button" class="btn btn-warn" data-m="noshadowclip">漏写阴影 clip（幽灵方影）</button>
            <button type="button" class="btn btn-warn" data-m="noculloff">关 Cull Off（洞里空心）</button>
          </div>
          <span class="ctrl-hint">点“漏写阴影 clip” → 看木箱已破但地上影子瞬间变回实心方块</span>
        </div>
      </div>
      <div class="lesson-grid">
        <div class="col-left">
          <div class="step-prose">
            <p>生成阴影时，显卡把相机搬到太阳位置单独跑一遍 <code>ShadowCaster</code>（<code>L115–L155</code>），把每个格子里沿<strong>垂直于光源视平面</strong>方向最近的深度记进阴影深度图。若漏写 <code>L149</code> 的 <code>clip(burn.r - _BurnAmount)</code>，太阳眼里仍是一只完整实心方箱，地上就会出现“幽灵方影”。</p>
            <p>另外注意剔除作用域：<code>L21</code> 的 <code>Cull Off</code> 只写在主绘制遍数内，没覆盖 <code>ShadowCaster</code>（后者仍用默认 <code>Cull Back</code>，太阳视角只画朝太阳的正面、自动剔除背对太阳的箱子背面）。因此正面破洞后后壁不会挡光，阳光直接穿过洞口照亮地面；而主画面写 <code>Cull Off</code> 是为了让<strong>玩家相机</strong>看见洞里的内壁。</p>
          </div>
          ${renderCodePanel('Chapter15-Dissolve.shader', 'ShadowCaster 片元函数 · L146–L153', [
            { ln: 146, cls: 'is-dim', code: '            fixed4 frag(v2f i):SV_Target{' },
            { ln: 147, cls: 'is-hi', code: '                fixed3 burn = tex2D(_BurnMap, i.uvBurnMap).rgb;     // 采样消融贴图' },
            { ln: 148, cls: 'is-dim', code: '' },
            { ln: 149, cls: 'is-hi-ok', code: '                clip(burn.r - _BurnAmount);                         // 关键点：根据消融值裁剪片元' },
            { ln: 150, cls: 'is-dim', code: '' },
            { ln: 151, cls: 'is-dim', code: '                SHADOW_CASTER_FRAGMENT(i);                          // 输出阴影信息  使用V2F_SHADOW_CASTER数据' },
            { ln: 152, cls: 'is-dim', code: '' },
            { ln: 153, cls: 'is-dim', code: '            }' }
          ])}
        </div>
        <div class="col-right">
          <div class="vis-box" id="s8MountBox"></div>
        </div>
      </div>
    `;

    const mountBox = document.getElementById('s8MountBox');
    mountBox.appendChild(threeHost);
    const view = ensureStepView();
    if (view) view.resize();

    document.getElementById('s8Amt').addEventListener('input', (e) => {
      state.s8BurnAmt = parseFloat(e.target.value);
      updateStep8();
    });
    document.getElementById('s8ModeBtns').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-m]');
      if (!btn) return;
      state.s8Mode = btn.dataset.m;
      updateStep8();
    });
    updateStep8();
  }

  function updateStep8() {
    const amt = state.s8BurnAmt;
    const mode = state.s8Mode;
    document.getElementById('s8AmtOut').textContent = amt.toFixed(2);
    setActiveBtn('s8ModeBtns', (b) => b.dataset.m === mode);

    const skipShadow = mode === 'noshadowclip';
    const skipCull = mode === 'noculloff';
    setLineState(149, skipShadow ? 'is-hi-bad' : 'is-hi-ok');
    setLineVal(149, skipShadow ? '已跳过（幽灵方影）' : `同步 clip（水位 ${amt.toFixed(2)}）`, skipShadow ? 'is-bad' : 'is-ok');

    if (mode === 'normal') {
      threeBadge.textContent = '正常破洞阴影 + 双面内壁';
      threeBadge.className = 'vp-badge is-ok';
    } else if (skipShadow) {
      threeBadge.textContent = '漏写阴影 clip → 地上变实心方影';
      threeBadge.className = 'vp-badge is-warn';
    } else {
      threeBadge.textContent = '关 Cull Off → 洞里内壁消失变空心';
      threeBadge.className = 'vp-badge is-warn';
    }

    const view = ensureStepView();
    if (view) {
      view.setParams(amt, false, skipShadow, skipCull);
    }
  }

  // Tab & prev/next wiring
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => mountStep(parseInt(btn.dataset.w3dstep, 10)));
  });
  btnPrev.addEventListener('click', () => mountStep(state.step - 1));
  btnNext.addEventListener('click', () => mountStep(state.step + 1));

  // Initial render
  syncOverview();
  mountStep(1);
})();

/* Chapter 14.1: Toon Shading — Real Offline Three.js Dual-Pass 3D Stage (Why → What → How) */
(() => {
  'use strict';

  const vp = document.getElementById('toon3dViewport');
  const stagePanel = document.getElementById('toon3dPanel');
  if (!vp || !stagePanel || !window.ShadowLabThree) {
    if (vp) {
      vp.innerHTML = '<div style="padding:24px;color:#f87171;font-size:13px;">未能加载本地 Three.js（assets/three-shadowlab.js）。</div>';
    }
    return;
  }

  const { THREE, OrbitControls } = window.ShadowLabThree;

  // ---------------------------------------------------------------------------
  // 1. Renderer, Scene, Camera, Controls
  // ---------------------------------------------------------------------------
  const initW = Math.max(300, vp.clientWidth || 640);
  const initH = Math.max(300, vp.clientHeight || 440);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  } catch (err) {
    vp.innerHTML = `<div style="padding:24px;color:#f87171;font-size:13px;">WebGL 初始化失败：${String(err.message || err)}</div>`;
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH);
  renderer.setClearColor('#2e384b', 1);
  vp.innerHTML = '';
  vp.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.1, 60);
  camera.position.set(0.3, 0.65, 4.9);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2.4;
  controls.maxDistance = 12.5;
  controls.target.set(0, 0.05, 0);
  controls.update();

  // Subtle floor grid & disc for spatial grounding
  const grid = new THREE.GridHelper(10, 20, 0x252b36, 0x161a22);
  grid.position.y = -1.65;
  scene.add(grid);

  // Light direction gizmo (placed OUTSIDE the model so it never skewers or blocks the mesh)
  const lightGroup = new THREE.Group();
  const sunSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
  );
  const lightArrow = new THREE.ArrowHelper(
    new THREE.Vector3(-0.55, -0.6, -0.58).normalize(),
    new THREE.Vector3(1.55, 1.55, 1.55),
    0.72,
    0xfbbf24,
    0.18,
    0.10
  );
  lightGroup.add(lightArrow);
  lightGroup.add(sunSphere);
  scene.add(lightGroup);

  // ---------------------------------------------------------------------------
  // 2. Geometries (knot for concave piercing, sphere for ramp/spec, box for split seams)
  // ---------------------------------------------------------------------------
  // Real thin wavy shield/mask mesh with concave creases:
  // Because its smooth normals along the tilted back folds tilt toward +Z, un-flattened outline
  // physically punches straight through the front skin — and setting normalVS.z = -0.5 pulls every patch cleanly behind!
  function makeDentGeo() {
    const g = new THREE.SphereGeometry(1.18, 96, 64);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const r = Math.hypot(x, y);
      // Thin shell profile + sharp concentric fold wave
      const wave = 0.24 * Math.sin(r * 5.2);
      const signZ = z >= 0 ? 1 : -1;
      // Front stays at wave + 0.045, back sits just behind at wave - 0.045 (real thin armor/cloth shell)
      const rim = Math.max(0, 1 - Math.pow(r / 1.18, 4));
      z = wave * rim + signZ * Math.max(0.035, Math.abs(z) * 0.065);
      pos.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  }

  const geos = {
    knot: new THREE.TorusKnotGeometry(0.84, 0.28, 148, 28, 2, 3),
    dent: makeDentGeo(),
    sphere: new THREE.SphereGeometry(1.22, 64, 48),
    box: new THREE.BoxGeometry(1.68, 1.68, 1.68)
  };

  // ---------------------------------------------------------------------------
  // 3. Dual-Pass GLSL Shaders (1:1 parity with Chapter14-ToonShading.shader)
  // ---------------------------------------------------------------------------
  const outlineVert = /* glsl */ `
    uniform float uOutline;
    uniform float uFlattenZ;
    uniform float uNormalZ;
    void main() {
      vec4 posVS = modelViewMatrix * vec4(position, 1.0);
      vec3 nVS = normalize(normalMatrix * normal);
      if (uFlattenZ > 0.5) {
        nVS.z = uNormalZ;
      }
      posVS.xyz += normalize(nVS) * uOutline;
      gl_Position = projectionMatrix * posVS;
    }
  `;

  const outlineFrag = /* glsl */ `
    uniform vec3 uOutlineColor;
    void main() {
      gl_FragColor = vec4(uOutlineColor, 1.0);
    }
  `;

  const toonVert = /* glsl */ `
    varying vec3 vNormalWS;
    varying vec3 vPosWS;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vPosWS = wp.xyz;
      vNormalWS = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `;

  const toonFrag = /* glsl */ `
    uniform vec3 uBaseColor;
    uniform vec3 uLightDirWS;
    uniform vec3 uOutlineHint;
    uniform int uLightingMode;  // 0: smooth realistic, 1: std lambert+ramp, 2: half-lambert+ramp
    uniform int uRampStyle;     // 0: 3-band, 1: 2D cool-warm, 2: 2-band, 3: 4-band
    uniform float uAtten;       // 0..1 shadow patch attenuation
    uniform int uSpecMode;      // 0: soft blinn-phong, 1: hard step (aliased), 2: fwidth+smoothstep
    uniform float uSpecScale;
    uniform float uUseStepGuard;
    uniform float uOpacity;
    varying vec3 vNormalWS;
    varying vec3 vPosWS;

    vec3 sampleRamp(float u, int style) {
      u = clamp(u, 0.0, 1.0);
      if (style == 2) {
        float g = (u < 0.48) ? 0.34 : 1.0;
        return vec3(g);
      }
      if (style == 3) {
        float g = (u < 0.25) ? 0.26 : (u < 0.50) ? 0.52 : (u < 0.75) ? 0.76 : 1.0;
        return vec3(g);
      }
      if (style == 1) {
        // 2D cool-to-warm diagonal ramp (v = diff)
        float band = (u < 0.34) ? 0.34 : (u < 0.67) ? 0.68 : 1.0;
        vec3 tint = mix(vec3(0.56, 0.72, 1.05), vec3(1.06, 0.96, 0.80), u);
        return tint * band;
      }
      float g = (u < 0.33) ? 0.30 : (u < 0.67) ? 0.64 : 1.0;
      return vec3(g);
    }

    void main() {
      vec3 N = normalize(vNormalWS);
      vec3 L = normalize(uLightDirWS);
      vec3 V = normalize(cameraPosition - vPosWS);
      vec3 H = normalize(L + V);

      float ndotl = dot(N, L);
      float ndoth = dot(N, H);

      // Subtle simulated shadow band on lower-left quadrant to visualize atten multiplication
      float inShadow = (uAtten < 0.99 && (vPosWS.x < 0.22 && vPosWS.y < 0.12)) ? 1.0 : 0.0;
      float atten = mix(1.0, uAtten, inShadow);

      vec3 col;
      if (uLightingMode == 0) {
        float lam = max(0.0, ndotl) * atten;
        float spec = pow(max(0.0, ndoth), 32.0) * 0.85 * atten;
        col = uBaseColor * (0.16 + 0.84 * lam) + vec3(spec);
      } else {
        float mapped = (uLightingMode == 1)
          ? max(0.0, ndotl)
          : (ndotl * 0.5 + 0.5);
        float diff = clamp(mapped * atten, 0.0, 1.0);
        vec3 ramp = (uLightingMode == 1 && mapped <= 0.002)
          ? vec3(0.025)
          : sampleRamp(diff, uRampStyle);
        vec3 ambient = (uLightingMode == 1) ? uBaseColor * 0.015 : uBaseColor * 0.10;
        vec3 diffuse = uBaseColor * ramp * 0.92;

        float specMask = 0.0;
        if (uSpecMode == 0) {
          specMask = pow(max(0.0, ndoth), 32.0) * 0.85;
        } else if (uSpecMode == 1) {
          float s = (ndoth + uSpecScale - 1.0 > 0.0) ? 1.0 : 0.0;
          float guard = (uUseStepGuard > 0.5) ? step(0.0001, uSpecScale) : 1.0;
          specMask = s * guard;
        } else if (uSpecMode == 2) {
          float w = max(fwidth(ndoth) * 2.0, 1e-5);
          // Slightly widen visual cue when demonstrating the unguarded center dot bug so readers spot it easily
          float effW = (uUseStepGuard < 0.5 && uSpecScale < 0.001) ? max(w, 0.012) : w;
          float s = smoothstep(-effW, effW, ndoth + uSpecScale - 1.0);
          float guard = (uUseStepGuard > 0.5) ? step(0.0001, uSpecScale) : 1.0;
          specMask = s * guard;
        }
        col = ambient + diffuse + vec3(0.98, 0.99, 1.0) * specMask;
      }

      gl_FragColor = vec4(col, uOpacity);
    }
  `;

  const outlineMat = new THREE.ShaderMaterial({
    vertexShader: outlineVert,
    fragmentShader: outlineFrag,
    side: THREE.BackSide,
    depthWrite: true,
    depthTest: true,
    uniforms: {
      uOutline: { value: 0.085 },
      uFlattenZ: { value: 1.0 },
      uNormalZ: { value: -0.5 },
      uOutlineColor: { value: new THREE.Color(0x06070a) }
    }
  });

  const toonMat = new THREE.ShaderMaterial({
    vertexShader: toonVert,
    fragmentShader: toonFrag,
    side: THREE.FrontSide,
    depthWrite: true,
    depthTest: true,
    transparent: false,
    uniforms: {
      uBaseColor: { value: new THREE.Color(0xf0cb96) },
      uLightDirWS: { value: new THREE.Vector3(0.55, 0.6, 0.58).normalize() },
      uOutlineHint: { value: new THREE.Color(0xf87171) },
      uLightingMode: { value: 2 },
      uRampStyle: { value: 0 },
      uAtten: { value: 1.0 },
      uSpecMode: { value: 2 },
      uSpecScale: { value: 0.045 },
      uUseStepGuard: { value: 1.0 },
      uOpacity: { value: 1.0 }
    }
  });

  const outlineMesh = new THREE.Mesh(geos.knot, outlineMat);
  outlineMesh.position.y = 0.05;
  outlineMesh.renderOrder = 1;
  scene.add(outlineMesh);

  const toonMesh = new THREE.Mesh(geos.knot, toonMat);
  toonMesh.position.y = 0.05;
  toonMesh.renderOrder = 2;
  scene.add(toonMesh);

  // ---------------------------------------------------------------------------
  // 4. Unified Scene State + 6-Step Why → What → How Curriculum
  // ---------------------------------------------------------------------------
  const state = {
    step: 1,
    model: 'knot',
    lightAz: 38,     // degrees around Y
    lightEl: 34,     // elevation degrees
    xray: false,
    showOutline: true,
    outline: 0.085,
    flattenZ: true,
    normalZ: -0.5,
    lightingMode: 2, // 0: smooth, 1: std lambert+ramp, 2: half-lambert+ramp
    rampStyle: 0,    // 0: 3-band, 1: 2D cool-warm, 2: 2-band, 3: 4-band
    atten: 1.0,
    specMode: 2,     // 0: soft, 1: hard(no fwidth), 2: fwidth+smoothstep
    specScale: 0.045,
    useStepGuard: true,
    frontZWrite: true
  };

  function setCameraPreset(pos, target = [0, 0.05, 0]) {
    camera.position.set(pos[0], pos[1], pos[2]);
    controls.target.set(target[0], target[1], target[2]);
    controls.update();
  }

  function applyStateTo3D() {
    if (outlineMesh.geometry !== geos[state.model]) {
      outlineMesh.geometry = geos[state.model];
      toonMesh.geometry = geos[state.model];
    }

    // Light vector from surface -> sun
    const az = state.lightAz * Math.PI / 180;
    const el = state.lightEl * Math.PI / 180;
    const lx = Math.cos(el) * Math.sin(az);
    const ly = Math.sin(el);
    const lz = Math.cos(el) * Math.cos(az);
    const L = new THREE.Vector3(lx, ly, lz).normalize();
    toonMat.uniforms.uLightDirWS.value.copy(L);
    // Position small sun well outside the mesh; arrow points inward toward surface
    sunSphere.position.copy(L.clone().multiplyScalar(2.65));
    lightArrow.position.copy(L.clone().multiplyScalar(2.55));
    lightArrow.setDirection(L.clone().negate());
    lightArrow.setLength(0.48, 0.14, 0.08);

    // Outline pass
    outlineMesh.visible = state.showOutline;
    outlineMat.uniforms.uOutline.value = state.outline;
    outlineMat.uniforms.uFlattenZ.value = state.flattenZ ? 1.0 : 0.0;
    outlineMat.uniforms.uNormalZ.value = state.normalZ;
    outlineMat.uniforms.uOutlineColor.value.setHex(state.xray ? 0xf87171 : 0x050609);

    // Front pass
    toonMat.uniforms.uLightingMode.value = state.lightingMode;
    toonMat.uniforms.uRampStyle.value = state.rampStyle;
    toonMat.uniforms.uAtten.value = state.atten;
    toonMat.uniforms.uSpecMode.value = state.specMode;
    toonMat.uniforms.uSpecScale.value = state.specScale;
    toonMat.uniforms.uUseStepGuard.value = state.useStepGuard ? 1.0 : 0.0;
    toonMat.uniforms.uOpacity.value = state.xray ? 0.42 : 1.0;

    const wantTrans = state.xray;
    if (toonMat.transparent !== wantTrans) {
      toonMat.transparent = wantTrans;
      toonMat.needsUpdate = true;
    }

    // ZWrite bug demo: when frontZWrite is false, force front to render FIRST so back shell swallows it!
    toonMat.depthWrite = state.frontZWrite && !state.xray;
    if (!state.frontZWrite) {
      toonMesh.renderOrder = 1;
      outlineMesh.renderOrder = 2;
    } else {
      outlineMesh.renderOrder = 1;
      toonMesh.renderOrder = 2;
    }

    // Sync top viewport chips
    document.querySelectorAll('[data-model]').forEach(b => {
      b.classList.toggle('is-active', b.dataset.model === state.model);
    });
    const xBtn = document.getElementById('btn3dXray');
    if (xBtn) {
      xBtn.classList.toggle('is-active', state.xray);
      xBtn.style.display = (state.step === 3 || state.step === 4) ? 'none' : '';
    }
    renderer.render(scene, camera);
  }

  function loadStepPreset(n) {
    state.step = n;
    state.xray = false;
    state.frontZWrite = true;
    state.showOutline = true;
    state.atten = 1.0;
    state.rampStyle = 0;
    state.useStepGuard = true;
    state.normalZ = -0.5;

    if (n === 1) {
      state.model = 'knot';
      state.outline = 0.075;
      state.flattenZ = true;
      state.lightingMode = 2;
      state.specMode = 2;
      state.specScale = 0.045;
      state.lightAz = 38; state.lightEl = 34;
      setCameraPreset([0.4, 0.7, 6.2]);
    } else if (n === 2) {
      // WHY-FIRST: Real thin wavy shell where un-flattened outline truly pierces through the front!
      state.model = 'dent';
      state.outline = 0.22;
      state.flattenZ = false;
      state.lightingMode = 2;
      state.specMode = 2;
      state.specScale = 0.045;
      state.lightAz = 34; state.lightEl = 28;
      setCameraPreset([0.75, 0.55, 4.9]);
    } else if (n === 3) {
      // WHY-FIRST: Start with standard Lambert (pitch-black back hemisphere!) on Sphere; hide spec so focus stays on shadow line
      state.model = 'sphere';
      state.outline = 0.06;
      state.flattenZ = true;
      state.lightingMode = 1;
      state.rampStyle = 0;
      state.atten = 1.0;
      state.specMode = 3;
      state.specScale = 0.0;
      state.lightAz = 82; state.lightEl = 18;
      setCameraPreset([-0.8, 0.4, 5.5]);
    } else if (n === 4) {
      // WHY-FIRST: Start with aliased hard-cut specular on Sphere
      state.model = 'sphere';
      state.outline = 0.05;
      state.flattenZ = true;
      state.lightingMode = 2;
      state.specMode = 1;
      state.specScale = 0.055;
      state.useStepGuard = true;
      state.lightAz = 34; state.lightEl = 26;
      ddState.s4Sub = 1;
      ddState.s4Spec = 0.960;
      ddState.s4CurveSmooth = true;
      ddState.nearQuad = true;
      setCameraPreset([0.1, 0.3, 5.6]);
    } else if (n === 5) {
      // WHY-FIRST: Start with broken dual UniversalForward (outline vanished!)
      state.model = 'knot';
      state.showOutline = false;
      state.outline = 0.085;
      state.flattenZ = true;
      state.lightingMode = 2;
      state.specMode = 2;
      state.specScale = 0.045;
      state.frontZWrite = true;
      setCameraPreset([0.4, 0.7, 6.2]);
    } else {
      // Step 6: Hard-edge cube showing split outline corners
      state.model = 'box';
      state.showOutline = true;
      state.outline = 0.14;
      state.flattenZ = true;
      state.lightingMode = 2;
      state.specMode = 2;
      state.specScale = 0.045;
      state.lightAz = 38; state.lightEl = 32;
      setCameraPreset([3.2, 2.3, 4.5]);
    }
    applyStateTo3D();
    renderPanel();
  }

  function renderPanel() {
    document.querySelectorAll('#w3dTabs .btn').forEach(b => {
      const idx = Number(b.dataset.w3dstep);
      b.classList.toggle('is-active', idx === state.step);
      b.setAttribute('aria-selected', idx === state.step ? 'true' : 'false');
    });
    const prevBtn = document.getElementById('w3dPrev');
    const nextBtn = document.getElementById('w3dNext');
    if (prevBtn) prevBtn.disabled = state.step === 1;
    if (nextBtn) {
      nextBtn.disabled = state.step === 6;
      nextBtn.textContent = state.step === 6 ? '已看完 6/6 ✓' : '下一步 →';
    }

    const badge = document.getElementById('w3dStatusBadge');
    let html = '';

    if (state.step === 1) {
      const isToon = state.lightingMode === 2;
      badge.textContent = isToon ? '当前：卡通成品' : '当前：写实连续光照';
      badge.className = isToon ? 'vp-badge is-ok' : 'vp-badge';
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 为什么要做卡通渲染？</div>
          <p>默认写实 3D 光影是一条丝滑渐变，高光发虚、外圈没有黑框，放在二次元角色身上显油腻、不像手绘漫画。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 亲手切换对比（拖左边 3D 转着看）</div>
          <div class="btn-group">
            <button class="btn ${!isToon ? 'is-active' : ''}" id="b1Real">看写实 3D 原样</button>
            <button class="btn btn-ok ${isToon ? 'is-active' : ''}" id="b1Toon">切到完整卡通成品</button>
          </div>
          <p style="margin-top:8px;">点两下就能看出，卡通画只做了 <strong>3 件事</strong>：套黑边外壳、把明暗切成色块、把高光剪成白片。</p>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 接下来 5 步逐个“踩坑再修好”</div>
          <p>第 2 步修凹槽黑斑穿模 → 第 3 步救死黑背光面 → 第 4 步消高光锯齿与残点 → 第 5 步防 URP 丢描边/全黑 → 第 6 步看硬棱方块裂口局限。</p>
        </div>`;
    } else if (state.step === 2) {
      const fixed = state.flattenZ && state.normalZ <= -0.1;
      badge.textContent = fixed ? '已修复：凹槽黑斑退回背后' : '坏现场：凹槽黑壳戳破正面！';
      badge.className = fixed ? 'vp-badge is-ok' : 'vp-badge is-bad';
      const curBadZ = (-4.05 + 0.60 * state.outline).toFixed(3);
      const curFixZ = (-4.05 + (-0.50 / Math.hypot(0.80, -0.50)) * state.outline).toFixed(3);
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 没压法线 Z 时，3D 褶皱面炸出大黑斑！</div>
          <p>看左边这张带<strong>立体褶皱的薄壳</strong>！黑壳往外推时，褶皱背后的法线朝向倾斜的前方（<code>z &gt; 0</code>），直接把背面黑壳<strong>推穿了正面皮肤</strong>。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 点按钮亲眼看黑斑缩回去</div>
          <div class="btn-group">
            <button class="btn btn-danger ${!state.flattenZ ? 'is-active' : ''}" id="b2Bad">坏现场：原法线外扩</button>
            <button class="btn btn-ok ${state.flattenZ ? 'is-active' : ''}" id="b2Fix">修复：压成 normalVS.z = -0.5</button>
          </div>
          <div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px 16px;">
            <label class="ctrl">_Outline <input id="s2Out" type="range" min="0.03" max="0.28" step="0.01" value="${state.outline.toFixed(2)}" /><output>${state.outline.toFixed(2)}</output></label>
          </div>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 压缩成 2 行代码（L53 / L55）</div>
          <pre class="mini-code">normal.z = -0.5f;                       // 往远离相机 -Z 压
pos += float4(normalize(normal),0)*_Outline;</pre>
          <p style="margin-top:6px;">试算（<code>_Outline=${state.outline.toFixed(2)}</code>）：背面点 <code>-4.050</code> 不改 z 冲到 <code>${curBadZ}</code>（比正面 <code>-4.000</code> 近，穿模！）；压成 <code>-0.50</code> 归一化后退回 <code>${curFixZ}</code>。想知道 L52 逆转置矩阵？<a href="#step-normal-matrix">点下方 3 步图解</a>。</p>
        </div>`;
    } else if (state.step === 3) {
      const isBad = state.lightingMode === 1;
      badge.textContent = isBad ? '坏现场：背光半球死黑！' : '已修复：半兰伯特柔和分层';
      badge.className = isBad ? 'vp-badge is-bad' : 'vp-badge is-ok';
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 传统 Lambert 让背光面死黑一团</div>
          <p>看左边 3D 球：用 <code>max(0, dot(N, L))</code> 时，刚转过明暗交界线的整个背光半球全被砍成 <code>0</code>，死黑一片没有层次。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 救活背光面 + 试阴影与 2D 冷暖色卡</div>
          <div class="btn-group">
            <button class="btn btn-danger ${isBad ? 'is-active' : ''}" id="b3Bad">坏现场：普通 Lambert</button>
            <button class="btn btn-ok ${!isBad ? 'is-active' : ''}" id="b3Fix">修复：半兰伯特 ×0.5+0.5</button>
          </div>
          <div class="btn-group" style="margin-top:8px;">
            <button class="btn ${state.atten < 0.9 ? 'is-active' : ''}" id="b3Shad">${state.atten < 0.9 ? '✓ 已开阴影 (atten=0.30)' : '模拟左下阴影 (atten=0.30)'}</button>
            <button class="btn ${state.rampStyle === 1 ? 'is-active' : ''}" id="b3CW">${state.rampStyle === 1 ? '✓ 2D 冷暖色卡' : '换 2D 冷暖色卡'}</button>
          </div>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 压缩成 3 行代码（L138-L142）</div>
          <pre class="mini-code">diff = (dot(N, L) * 0.5 + 0.5) * atten;
ramp = tex2D(_Ramp, float2(diff, diff)).rgb;
diffuse = _LightColor0.rgb * albedo * ramp;</pre>
          <p style="margin-top:6px;">微背光点 <code>-0.20</code>：普通得 <code>0</code>（死黑）；半兰伯特无影得 <code>0.40</code>（中灰），受影 <code>×0.30</code> 得 <code>0.12</code>（跌入最暗档）。</p>
        </div>`;
    } else if (state.step === 4) {
      const bugAliased = state.specMode === 1 && state.specScale > 0.001;
      const bugDot = state.specScale < 0.001 && !state.useStepGuard;
      badge.textContent = bugDot ? '坏现场 B：高光为 0 仍留中心白点！' : bugAliased ? '坏现场 A：纯硬切边缘有锯齿！' : '已修复：边缘顺滑且可彻底关净';
      badge.className = (bugAliased || bugDot) ? 'vp-badge is-bad' : 'vp-badge is-ok';
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 纯硬切高光长锯齿，拖到 0 还会留白点！</div>
          <p>直接用 <code>if</code> 硬切白片会随视角拉远出现狗牙锯齿；而且把高光大小拖到 0 后，正中心 <code>spec = 1.0</code> 处还会钉着一颗关不掉的 <code>0.5</code> 残点。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 挨个点两个坏现场再修复</div>
          <div class="btn-group">
            <button class="btn btn-danger ${bugAliased ? 'is-active' : ''}" id="b4BadA">坏现场 A：纯硬切锯齿</button>
            <button class="btn btn-ok ${(state.specMode === 2 && state.specScale > 0.001) ? 'is-active' : ''}" id="b4FixA">修复：fwidth 抗锯齿</button>
          </div>
          <div class="btn-group" style="margin-top:8px;">
            <button class="btn btn-danger ${bugDot ? 'is-active' : ''}" id="b4BadB">坏现场 B：高光=0 删 step</button>
            <button class="btn btn-ok ${(state.specScale < 0.001 && state.useStepGuard) ? 'is-active' : ''}" id="b4FixB">修复：开 step(0.0001)</button>
          </div>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 核心代码（L146 / L148）</div>
          <pre class="mini-code">float w = fwidth(spec) * 2.0; // 按相邻像素跳幅自动撑宽
specMask = smoothstep(-w, w, spec + _SpecularScale - 1)
         * step(0.0001, _SpecularScale);</pre>
          <p style="margin-top:6px;">门槛必须写 <code>0.0001</code> 而非 <code>0</code>——因为 <code>step(0, 0) = 1</code> 仍会放行中心白点！</p>
        </div>`;
    } else if (state.step === 5) {
      const bugNoOut = !state.showOutline;
      const bugAllBlack = !state.frontZWrite;
      badge.textContent = bugNoOut ? '坏现场 1：描边 Pass 被 URP 跳过！' : bugAllBlack ? '坏现场 2：正面没写深度被吞全黑！' : '已修复：双 Pass 正常叠加';
      badge.className = (bugNoOut || bugAllBlack) ? 'vp-badge is-bad' : 'vp-badge is-ok';
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 搬进 URP 后最常见两个翻车现场</div>
          <p>① 两个 Pass 都写 <code>UniversalForward</code> 时，URP 只认第一个，黑边<strong>彻底消失</strong>；② 正面关了 <code>ZWrite</code> 时，背面黑壳会把正面<strong>整张吞成全黑剪影</strong>！</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 点按钮在 3D 模型上亲眼翻车再修好</div>
          <div class="btn-group">
            <button class="btn btn-danger ${bugNoOut ? 'is-active' : ''}" id="b5Bad1">坏现场 1：双 UniversalForward</button>
            <button class="btn btn-danger ${bugAllBlack ? 'is-active' : ''}" id="b5Bad2">坏现场 2：正面 ZWrite Off</button>
          </div>
          <div style="margin-top:8px;">
            <button class="btn btn-ok ${(!bugNoOut && !bugAllBlack) ? 'is-active' : ''}" id="b5Fix">修复：SRPDefaultUnlit + ZWrite On</button>
          </div>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · URP 14 白名单（DrawObjectsPass.cs L133）</div>
          <pre class="mini-code">"SRPDefaultUnlit"  // 描边 Pass（或自定义名+RenderObjects）
"UniversalForward" // 主体 Pass（两个都写会被吞掉）</pre>
          <p style="margin-top:6px;">多角色交错时，<code>RenderObjects</code> 是集中调度入口，仍须配合模板测试/深度偏移防黑边切进别人脸上。</p>
        </div>`;
    } else {
      badge.textContent = '天然局限：硬棱方块棱角裂口';
      badge.className = 'vp-badge is-warn';
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 鼠标转转方块，8 个角为什么裂开了？</div>
          <p>硬棱方块每个顶角其实是 <strong>3 个法线朝向不同的重合顶点</strong>。各自沿着面法线外扩时被往 3 个方向扯开，描边就在棱角处断开裂口！</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 工业界 3 条常用进阶路线</div>
          <p>1. <strong>平滑法线</strong>：预烘焙拐角平均法线存进顶点色，外扩时读它就不裂；<br/>
             2. <strong>深度法线后处理</strong>：补内部折棱（见 <a href="Chapter13-EdgeDetectNormalsAndDepth.html">Ch 13.4</a>）；<br/>
             3. <strong>角色专属</strong>：脸部 SDF 阴影图 + 头发天使环高光。</p>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 想啃底层细节？</div>
          <p>往下滑可以看 <strong>7 格色卡切片</strong>、<strong>前置配图词典</strong> 和 <strong>法线逆转置 3 步交互图</strong>；完整 URP 14 可编译 Shader 代码见 <a href="Chapter14-ToonShading.md">配套笔记 (.md)</a>。</p>
        </div>`;
    }

    stagePanel.innerHTML = html + `<button class="dd-jump" id="btnJumpDD">↓ 展开 / 定位本步详细原理与逐行推导</button>`;
    const jumpBtn = document.getElementById('btnJumpDD');
    if (jumpBtn) {
      jumpBtn.addEventListener('click', () => {
        const dd = document.getElementById('toon3dDeepDive');
        if (dd) {
          dd.open = true;
          dd.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    // Bind step-specific controls
    const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    const bindRange = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('input', (e) => fn(Number(e.target.value))); };

    bind('b1Real', () => { state.lightingMode = 0; state.showOutline = false; state.specMode = 0; applyStateTo3D(); renderPanel(); });
    bind('b1Toon', () => { state.lightingMode = 2; state.showOutline = true; state.specMode = 2; applyStateTo3D(); renderPanel(); });

    bind('b2Bad', () => { state.flattenZ = false; applyStateTo3D(); renderPanel(); });
    bind('b2Fix', () => { state.flattenZ = true; state.normalZ = -0.5; applyStateTo3D(); renderPanel(); });
    bind('b2Xray', () => { state.xray = !state.xray; applyStateTo3D(); renderPanel(); });
    bindRange('s2Out', (v) => { state.outline = v; applyStateTo3D(); const out = document.querySelector('#s2Out + output'); if (out) out.textContent = v.toFixed(2); renderDeepDive(); });

    bind('b3Bad', () => { state.lightingMode = 1; applyStateTo3D(); renderPanel(); });
    bind('b3Fix', () => { state.lightingMode = 2; applyStateTo3D(); renderPanel(); });
    bind('b3Shad', () => { state.atten = state.atten < 0.9 ? 1.0 : 0.30; applyStateTo3D(); renderPanel(); });
    bind('b3CW', () => { state.rampStyle = state.rampStyle === 1 ? 0 : 1; applyStateTo3D(); renderPanel(); });

    bind('b4BadA', () => { state.specMode = 1; state.specScale = 0.055; state.useStepGuard = true; ddState.s4CurveSmooth = false; applyStateTo3D(); renderPanel(); });
    bind('b4FixA', () => { state.specMode = 2; state.specScale = 0.055; state.useStepGuard = true; ddState.s4CurveSmooth = true; applyStateTo3D(); renderPanel(); });
    bind('b4BadB', () => { state.specMode = 2; state.specScale = 0.0; state.useStepGuard = false; ddState.s4CurveSmooth = true; ddState.s4Spec = 1.000; ddState.s4Sub = 3; state.lightAz = 48; state.lightEl = 18; setCameraPreset([0.0, 0.3, 5.2]); applyStateTo3D(); renderPanel(); });
    bind('b4FixB', () => { state.specMode = 2; state.specScale = 0.0; state.useStepGuard = true; ddState.s4CurveSmooth = true; ddState.s4Spec = 1.000; ddState.s4Sub = 3; applyStateTo3D(); renderPanel(); });

    bind('b5Bad1', () => { state.showOutline = false; state.frontZWrite = true; applyStateTo3D(); renderPanel(); });
    bind('b5Bad2', () => { state.showOutline = true; state.frontZWrite = false; applyStateTo3D(); renderPanel(); });
    bind('b5Fix', () => { state.showOutline = true; state.frontZWrite = true; applyStateTo3D(); renderPanel(); });

    renderDeepDive();
  }

  // ---------------------------------------------------------------------------
  // 5. Synced Per-Step Deep-Dive Principle Drawer (SVG + fixed math + line trace)
  // ---------------------------------------------------------------------------
  const ddState = {
    ndotl: -0.20,
    nearQuad: true,
    s4Sub: 1,
    s4Spec: 0.960,
    s4CurveSmooth: true,
    zOrder: 'A',
    zMode: 'both' // both | outlineOff | frontOff
  };

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  function smoothstepJS(a, b, x) {
    if (Math.abs(b - a) < 1e-6) return x >= b ? 1 : 0;
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }
  function ramp3Val(u) { return u < 0.33 ? 0.32 : u < 0.67 ? 0.62 : 1.0; }

  function renderDeepDive() {
    const titleEl = document.getElementById('ddTitle');
    const subEl = document.getElementById('ddSub');
    const body = document.getElementById('toon3dDeepBody');
    if (!body) return;

    const titles = {
      1: '第 1 步底层原理：双 Pass 怎么凭空套出一圈黑边？',
      2: '第 2 步底层原理：观察空间剖面与 normalVS.z = -0.5 逐行验算',
      3: '第 3 步底层原理：半兰伯特映射、阴影衰减 atten 与 (diff, diff) 采样',
      4: '第 4 步底层原理：高光移项、2×2 fwidth 抗锯齿与 step(0.0001) 推导',
      5: '第 5 步底层原理：URP 14 白名单工牌、Z-Buffer 深度账本与 RenderObjects',
      6: '第 6 步底层原理：硬棱拐角为什么撕裂，平滑法线怎么缝合？'
    };
    if (titleEl) titleEl.textContent = titles[state.step] || '';
    if (subEl) subEl.textContent = `${state.step}/6 · 随上方 3D 实时同步`;

    if (state.step === 1) {
      body.innerHTML = `
        <table class="mini-table">
          <thead>
            <tr><th>工序</th><th>对应通道</th><th>做了什么</th><th>没做会怎样</th></tr>
          </thead>
          <tbody>
            <tr><td><strong>1. 黑边外壳</strong></td><td><code>Pass 1 · Cull Front</code></td><td>扔掉正面、只画背面，沿法线往外撑大涂纯黑</td><td>外圈融入背景，失去漫画轮廓</td></tr>
            <tr><td><strong>2. 硬色块</strong></td><td><code>Pass 2 · _Ramp 查表</code></td><td>把连续明暗按 0~1 横向色卡切成 2/3/4 级台阶</td><td>像油腻写实 3D 球，不像手绘</td></tr>
            <tr><td><strong>3. 锐利高光</strong></td><td><code>Pass 2 · smoothstep</code></td><td>把发虚光晕剪成边缘极窄抗锯齿的纯白圆片</td><td>高光边缘发虚或出现狗牙锯齿</td></tr>
          </tbody>
        </table>
        <div class="nm-summary"><strong>为什么中间黑底不会把球涂黑？</strong>因为正常开启深度测试后，正面离相机比背面更近；中间重叠区域全被正面彩色盖住，只有外扩出来的那一圈背面通过了测试，成为匀称黑边。</div>
      `;
    } else if (state.step === 2) {
      const nz = state.flattenZ ? state.normalZ : 0.60;
      const oLen = state.outline;
      const nx = 0.80;
      const len = Math.hypot(nx, nz);
      const ux = nx / len, uz = nz / len;
      const newX = 1.0 + ux * oLen;
      const newZ = -4.05 + uz * oLen;
      const badZ = -4.05 + 0.60 * oLen;
      const pierced = newZ > -4.00;
      const col = pierced ? '#f87171' : '#34d399';
      const frontY = 104, startX = 225, startY = 120;
      const endX = startX + ux * oLen * 210;
      const endY = startY - uz * oLen * 210;
      const badEndX = startX + 0.80 * oLen * 210;
      const badEndY = startY - 0.60 * oLen * 210;

      const lblRaw = `不改z戳到 ${badZ.toFixed(3)}`;
      const lblMain = pierced ? `穿模! ${newZ.toFixed(3)}` : `安全 ${newZ.toFixed(3)}`;
      const lblMainX = Math.min(342, Math.max(20, endX + 10));
      const lblMainY = pierced ? Math.min(frontY - 18, endY - 12) : Math.max(frontY + 26, endY + 18);
      const lblMainW = pierced ? 96 : 90;

      body.innerHTML = `
        <div class="split-2">
          <div class="svg-box">
            <svg viewBox="0 0 460 228" aria-label="观察空间背面外扩俯视剖面与固定试算">
              <defs>
                <marker id="ddOlOk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="${col}"/></marker>
                <marker id="ddOlBad" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#f87171"/></marker>
              </defs>
              <circle cx="225" cy="22" r="7" fill="none" stroke="#38bdf8" stroke-width="2"/>
              <circle cx="225" cy="22" r="2.5" fill="#38bdf8"/>
              <text x="240" y="26" fill="#38bdf8" font-size="11" font-family="monospace">相机原点（往下是 -Z 远）</text>
              <line x1="68" y1="${frontY}" x2="400" y2="${frontY}" stroke="#38bdf8" stroke-width="1.4" stroke-dasharray="5 4"/>
              <text x="12" y="${frontY + 4}" fill="#38bdf8" font-size="10.5" font-family="monospace">z=-4.000</text>
              <path d="M 105 182 Q 112 96 225 120 Q 338 96 345 182" fill="#090b0e" stroke="#64748b" stroke-width="3.5"/>
              <text x="225" y="210" text-anchor="middle" fill="#a7b1c2" font-size="10.5" font-family="monospace">背面壳（代表黑色，图中用灰线示出 · Cull Front）</text>
              <path d="M 118 172 Q 126 90 225 ${frontY} Q 324 90 332 172" fill="none" stroke="#60a5fa" stroke-width="3"/>
              <text x="340" y="132" fill="#60a5fa" font-size="10.5" font-family="monospace">正面皮肤</text>
              ${!pierced ? `<line x1="${startX}" y1="${startY}" x2="${badEndX.toFixed(1)}" y2="${badEndY.toFixed(1)}" stroke="#f87171" stroke-width="1.6" stroke-dasharray="4 3" marker-end="url(#ddOlBad)" opacity="0.9"/><rect x="${(badEndX+6).toFixed(1)}" y="${(badEndY-18).toFixed(1)}" width="114" height="17" rx="4" fill="#11151d" stroke="#f87171" stroke-opacity="0.55" stroke-width="0.9"/><text x="${(badEndX+12).toFixed(1)}" y="${(badEndY-6).toFixed(1)}" fill="#f87171" font-size="10" font-family="monospace">${lblRaw}</text>` : ''}
              <circle cx="${startX}" cy="${startY}" r="4.5" fill="#eceff4"/>
              <line x1="${startX}" y1="${startY}" x2="${endX.toFixed(1)}" y2="${endY.toFixed(1)}" stroke="${col}" stroke-width="3" marker-end="url(#ddOlOk)"/>
              <circle cx="${endX.toFixed(1)}" cy="${endY.toFixed(1)}" r="4.5" fill="${col}"/>
              <rect x="${lblMainX.toFixed(1)}" y="${(lblMainY - 12).toFixed(1)}" width="${lblMainW}" height="18" rx="4" fill="#11151d" stroke="${col}" stroke-opacity="0.6" stroke-width="0.9"/>
              <text x="${(lblMainX + 7).toFixed(1)}" y="${lblMainY.toFixed(1)}" fill="${col}" font-size="10.5" font-weight="600" font-family="monospace">${lblMain}</text>
            </svg>
          </div>
          <div class="code-trace">
            <div class="trace-row">
              <span class="trace-ln">L50</span>
              <span class="trace-code">float4 pos = mul(UNITY_MATRIX_MV, v.vertex);</span>
              <span class="trace-note">固定背面试算点 <code>posVS = (1.000, 0, -4.050)</code>，正面参考点 <code>z = -4.000</code></span>
            </div>
            <div class="trace-row">
              <span class="trace-ln">L52</span>
              <span class="trace-code">float3 normal = mul((float3x3)UNITY_MATRIX_IT_MV, v.normal);</span>
              <span class="trace-note">用逆转置矩阵防拉伸/斜切拉歪（<a href="#step-normal-matrix">见下方 3 步图解</a>），原法线 <code>(0.800, 0, +0.600)</code></span>
            </div>
            <div class="trace-row">
              <span class="trace-ln">L53</span>
              <span class="trace-code">${state.flattenZ ? `normal.z = ${nz.toFixed(2)}f;` : '// 未改写 normal.z，保留 +0.60'}</span>
              <span class="trace-note">${state.flattenZ ? '改后长度' : '保持长度'} <code>√(0.80² + (${nz >= 0 ? '+' : ''}${nz.toFixed(2)})²) =</code> <span class="val-pill">${len.toFixed(3)}</span>（必须拉回 1.000 保描边均匀）</span>
            </div>
            <div class="trace-row">
              <span class="trace-ln">L55</span>
              <span class="trace-code">pos += float4(normalize(normal), 0) * ${oLen.toFixed(2)};</span>
              <span class="trace-note">单位向量 <span class="val-pill">(${ux.toFixed(3)}, 0, ${uz >= 0 ? '+' : ''}${uz.toFixed(3)})</span> → 新位置 <span class="val-pill ${pierced ? 'val-danger' : 'val-ok'}">(${newX.toFixed(3)}, 0, ${newZ.toFixed(3)})</span></span>
            </div>
          </div>
        </div>
        <div class="nm-summary">${pierced
          ? `<strong>当前为什么穿模？</strong>保留 <code>normal.z = +0.60</code> 会把背面黑壳往相机方向（<code>+Z</code>）推到 <code>${newZ.toFixed(3)}</code>，比正面 <code>-4.000</code> 更近，深度测试反而放行了黑壳。点上方「修复」压成 <code>z = -0.50</code> 就能退回正面背后。`
          : `<strong>为什么改 <code>z = -0.50</code> 既不穿模又能露黑边？</strong>负的 <code>z</code> 把箭头微微压向远离相机的 <code>-Z</code>（<code>${newZ.toFixed(3)}</code>，确保比正面 <code>-4.000</code> 更远），同时保留了很大的横向 <code>x</code> 分量（<code>${ux.toFixed(3)}</code>），所以外侧依然稳稳鼓出一圈匀称轮廓。`}</div>
      `;
    } else if (state.step === 3) {
      const useHalf = state.lightingMode !== 1;
      const nd = ddState.ndotl;
      const att = state.atten;
      const is2D = state.rampStyle === 1;
      const mapped = useHalf ? (nd * 0.5 + 0.5) : Math.max(0, nd);
      const u = clamp01(mapped * att);
      const rv = ramp3Val(u);
      const x1 = (v) => 40 + (v + 1) / 2 * 380;
      const x2 = (v) => 40 + v * 380;
      const yV = is2D ? (182 - u * 44) : 160;

      const midMapX = (x1(nd) + x2(mapped)) / 2;
      const mapLabel = `${useHalf ? '×0.5+0.5' : 'max(0,·)'} → ${mapped.toFixed(2)}`;
      const mapPillX = midMapX > 280 ? midMapX - 134 : midMapX + 18;
      body.innerHTML = `
        <div class="nm-controls">
          <label class="ctrl">试算点 dot(N, L) <input id="ddSlNd" type="range" min="-1" max="1" step="0.05" value="${nd.toFixed(2)}" /><output>${nd >= 0 ? '+' : ''}${nd.toFixed(2)}</output></label>
          <span style="font-size:12.5px;color:var(--muted);">当前同步 3D 状态：<b>${useHalf ? '半兰伯特' : '普通 Lambert'}</b> · <b>atten = ${att.toFixed(2)}</b> · <b>${is2D ? '2D 冷暖对角采样' : '1D 水平/同色'}</b></span>
        </div>
        <div class="split-2">
          <div class="svg-box">
            <svg viewBox="0 0 460 208" aria-label="半兰伯特双刻度尺与色卡查表图">
              <defs>
                <linearGradient id="ddRampCW" x1="0" y1="1" x2="0" y2="0">
                  <stop offset="0%" stop-color="rgba(56,189,248,0.45)"/>
                  <stop offset="50%" stop-color="rgba(0,0,0,0)"/>
                  <stop offset="100%" stop-color="rgba(251,191,36,0.48)"/>
                </linearGradient>
              </defs>
              <text x="40" y="22" fill="#a7b1c2" font-size="11" font-family="monospace">上尺：dot(N, L) ∈ [-1, +1]（等距真实比例）</text>
              <line x1="40" y1="40" x2="420" y2="40" stroke="#586274" stroke-width="2"/>
              ${[-1, -0.5, 0, 0.5, 1].map(t => `<line x1="${x1(t)}" y1="35" x2="${x1(t)}" y2="45" stroke="#828d9e"/><text x="${x1(t)}" y="58" text-anchor="middle" fill="#a7b1c2" font-size="10.5" font-family="monospace">${t > 0 ? '+' : ''}${t.toFixed(1)}</text>`).join('')}
              <circle cx="${x1(nd)}" cy="40" r="5.5" fill="#38bdf8"/>
              <line x1="${x1(nd)}" y1="64" x2="${x2(mapped)}" y2="98" stroke="#fbbf24" stroke-width="2" stroke-dasharray="4 3"/>
              <rect x="${mapPillX.toFixed(1)}" y="71" width="116" height="19" rx="4" fill="#11151d" stroke="#fbbf24" stroke-opacity="0.6" stroke-width="0.9"/>
              <text x="${(mapPillX + 58).toFixed(1)}" y="84" text-anchor="middle" fill="#fbbf24" font-size="10.5" font-weight="600" font-family="monospace">${mapLabel}</text>
              ${att < 0.99 ? `<line x1="${x2(mapped)}" y1="104" x2="${x2(u)}" y2="104" stroke="#f87171" stroke-width="2.5"/><text x="${(x2(mapped)+x2(u))/2}" y="97" text-anchor="middle" fill="#f87171" font-size="10.5" font-family="monospace">×${att.toFixed(2)}</text>` : ''}
              <text x="40" y="126" fill="#a7b1c2" font-size="11" font-family="monospace">下尺：Ramp 查表坐标 u ∈ [0, 1]</text>
              <rect x="40" y="138" width="125.4" height="44" fill="rgb(82,82,82)" stroke="#353e4d"/>
              <rect x="165.4" y="138" width="129.2" height="44" fill="rgb(158,158,158)" stroke="#353e4d"/>
              <rect x="294.6" y="138" width="125.4" height="44" fill="rgb(245,245,245)" stroke="#353e4d"/>
              ${is2D ? `<rect x="40" y="138" width="380" height="44" fill="url(#ddRampCW)"/><line x1="40" y1="182" x2="420" y2="138" stroke="#34d399" stroke-width="1.5" stroke-dasharray="4 3"/>` : `<line x1="40" y1="160" x2="420" y2="160" stroke="#34d399" stroke-width="1.5" stroke-dasharray="4 3"/>`}
              <circle cx="${x2(u)}" cy="${yV}" r="6" fill="#fbbf24" stroke="#0c0e12" stroke-width="2"/>
              <text x="40" y="199" fill="#a7b1c2" font-size="10" font-family="monospace">0.00 (暗 0.32)</text>
              <text x="230" y="199" text-anchor="middle" fill="#a7b1c2" font-size="10" font-family="monospace">0.33~0.67 (灰 0.62)</text>
              <text x="420" y="199" text-anchor="end" fill="#a7b1c2" font-size="10" font-family="monospace">1.00 (亮 1.00)</text>
            </svg>
          </div>
          <div class="code-trace">
            <div class="trace-row">
              <span class="trace-ln">L135</span>
              <span class="trace-code">UNITY_LIGHT_ATTENUATION(atten, i, i.worldPos);</span>
              <span class="trace-note">阴影×距离衰减比例 <span class="val-pill">${att.toFixed(2)}</span>（0=全挡，1=满照）</span>
            </div>
            <div class="trace-row">
              <span class="trace-ln">L138</span>
              <span class="trace-code">fixed diff = dot(worldNormal, worldLightDir);</span>
              <span class="trace-note">微背光点例 <code>-0.20</code>（当前试算<span class="val-pill">${nd >= 0 ? '+' : ''}${nd.toFixed(2)}</span>）</span>
            </div>
            <div class="trace-row">
              <span class="trace-ln">L139</span>
              <span class="trace-code">${useHalf ? 'diff = (diff * 0.5 + 0.5) * atten;' : 'diff = max(0, diff) * atten;'}</span>
              <span class="trace-note">${useHalf
                ? `区间跨度 2 → 先 ×0.5 成 [-0.5, 0.5] → 再 +0.5 成 [0, 1]，再 ×${att.toFixed(2)} →`
                : `<code>max(0, ${nd.toFixed(2)}) × ${att.toFixed(2)} =</code>（负数全被截成 0，背光死黑）`} <span class="val-pill val-warn">${u.toFixed(2)}</span></span>
            </div>
            <div class="trace-row">
              <span class="trace-ln">L142</span>
              <span class="trace-code">fixed3 diffuse = _LightColor0.rgb * albedo * tex2D(_Ramp, float2(diff, diff)).rgb;</span>
              <span class="trace-note">查表灰度 <span class="val-pill val-ok">${rv.toFixed(2)}</span>（约 ${Math.round(rv*255)}/255）。对 1D 竖向纯色图，<code>(diff, 0.5)</code> 与 <code>(diff, diff)</code> 等价；换 2D 冷暖图时对角线顺带染冷暖。</span>
            </div>
          </div>
        </div>
      `;
      const sl = document.getElementById('ddSlNd');
      if (sl) sl.addEventListener('input', (e) => { ddState.ndotl = Number(e.target.value); renderDeepDive(); });
    } else if (state.step === 4) {
      const sub = ddState.s4Sub;
      const isNear = ddState.nearQuad;
      const stepperHtml = `
        <div class="nm-stepper">
          <div class="nm-tabs" id="s4SubTabs" role="tablist" aria-label="第 4 步底层原理三小步">
            <button class="btn ${sub === 1 ? 'is-active' : ''}" data-s4sub="1" role="tab" aria-selected="${sub === 1}">1/3 · 为何需要 fwidth？</button>
            <button class="btn ${sub === 2 ? 'is-active' : ''}" data-s4sub="2" role="tab" aria-selected="${sub === 2}">2/3 · 2×2 像素方阵是什么？</button>
            <button class="btn ${sub === 3 ? 'is-active' : ''}" data-s4sub="3" role="tab" aria-selected="${sub === 3}">3/3 · 横轴 specOffset 与 S 滑梯</button>
          </div>
          <div class="nm-nav">
            <button class="btn" id="s4Prev" ${sub === 1 ? 'disabled' : ''}>← 上一小步</button>
            <button class="btn ${sub < 3 ? 'is-active' : ''}" id="s4Next" ${sub === 3 ? 'disabled' : ''}>${sub === 3 ? '已看完 3/3 ✓' : '下一小步 →'}</button>
          </div>
        </div>
      `;

      const bindS4Stepper = () => {
        body.querySelectorAll('#s4SubTabs .btn').forEach(b => {
          b.addEventListener('click', () => { ddState.s4Sub = Number(b.dataset.s4sub); renderDeepDive(); });
        });
        const sp = document.getElementById('s4Prev');
        const sn = document.getElementById('s4Next');
        if (sp) sp.addEventListener('click', () => { if (ddState.s4Sub > 1) { ddState.s4Sub--; renderDeepDive(); } });
        if (sn) sn.addEventListener('click', () => { if (ddState.s4Sub < 3) { ddState.s4Sub++; renderDeepDive(); } });
      };

      if (sub === 1) {
        const thresh = 0.900;
        const step = isNear ? 0.002 : 0.025;
        const vals = Array.from({ length: 9 }, (_, i) => thresh + (i - 4) * step);
        const wFixed = 0.010;
        const wAuto = step * 2.0;

        const grayFill = (v) => {
          const c = Math.round(24 + v * 218);
          return `rgb(${c},${c},${c})`;
        };
        const textFill = (v) => (v > 0.56 ? '#0c0e12' : '#eceff4');
        const rowSvg = (yTop, label, subLabel, labelColor, fn) => {
          const cells = vals.map((val, i) => {
            const out = fn(val);
            const x = 224 + i * 52;
            const hl = i === 4 ? 'stroke="#fbbf24" stroke-width="2"' : 'stroke="#353e4d" stroke-width="1"';
            return `
              <rect x="${x}" y="${yTop}" width="48" height="36" rx="4" fill="${grayFill(out)}" ${hl}/>
              <text x="${x + 24}" y="${yTop + 22}" text-anchor="middle" fill="${textFill(out)}" font-size="11.5" font-weight="700" font-family="monospace">${out.toFixed(2)}</text>
            `;
          }).join('');
          return `
            <text x="16" y="${yTop + 16}" fill="${labelColor}" font-size="12" font-weight="700">${label}</text>
            <text x="16" y="${yTop + 32}" fill="#a7b1c2" font-size="10.5" font-family="monospace">${subLabel}</text>
            ${cells}
          `;
        };
        const hdrCells = vals.map((val, i) => {
          const x = 224 + i * 52;
          return `<text x="${x + 24}" y="48" text-anchor="middle" fill="${i === 4 ? '#fbbf24' : '#a7b1c2'}" font-size="10.5" font-family="monospace">${val.toFixed(3)}</text>`;
        }).join('');

        const fixedNote = isNear
          ? '每格只跳 0.002，写死的 0.010 宽带横跨整整 9+ 像素，边缘糊成灰雾！'
          : '每格狂跳 0.025，写死的 0.010 宽带不到半个像素，退化回狗牙锯齿！';

        body.innerHTML = stepperHtml + `
          <div class="nm-summary" style="margin-top:0;margin-bottom:12px;">
            <strong>一句话结论：</strong><code>fwidth</code> 是一把<strong>自动量尺</strong>，用来让高光边缘不管镜头拉近还是拉远，永远锁在约 <strong>4 个屏幕像素</strong>的柔和宽度。
          </div>
          <div class="nm-controls">
            <div class="btn-group">
              <button class="btn ${isNear ? 'is-active' : ''}" id="s4s1Near">贴近特写（球很大：每格跳 0.002）</button>
              <button class="btn ${!isNear ? 'is-active' : ''}" id="s4s1Far">拉远全景（球很小：每格跳 0.025）</button>
            </div>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>来回点「贴近特写」与「拉远全景」→ 盯住中间黄框 <code>0.900</code> 门槛两侧，看第 2 条（写死宽度）怎么变糊/变锯齿，而第 3 条（<code>fwidth</code> 自动宽度）的 9 个像素数字一动不动。</p>
          <div class="svg-box">
            <svg viewBox="0 0 720 262" aria-label="9 个屏幕像素格对比硬切、写死宽度与 fwidth 自动宽度">
              <text x="16" y="24" fill="#c2cad6" font-size="12" font-weight="600">横跨高光边界（门槛 = 0.900）的 9 个放大屏幕像素格 · spec 值（每格跨 ${step.toFixed(3)}）</text>
              <text x="16" y="48" fill="#828d9e" font-size="10.5" font-family="monospace">方案 / 像素格 spec</text>
              ${hdrCells}
              <line x1="456" y1="56" x2="456" y2="236" stroke="#fbbf24" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.7"/>
              ${rowSvg(64, '1. 纯硬切 (if > 0.900)', '过渡带 0 格 → 锯齿', '#f87171', (v) => (v > thresh ? 1 : 0))}
              ${rowSvg(124, '2. 写死半宽 w = 0.010', isNear ? '近景跨 ~10 格 → 发糊' : '远景 < 1 格 → 锯齿', '#fbbf24', (v) => smoothstepJS(-wFixed, wFixed, v - thresh))}
              ${rowSvg(184, '3. fwidth 自动 (步幅×2)', `w = ${wAuto.toFixed(3)} → 稳稳 4 格柔边`, '#34d399', (v) => smoothstepJS(-wAuto, wAuto, v - thresh))}
              <text x="456" y="248" text-anchor="middle" fill="#fbbf24" font-size="10.5" font-family="monospace">▲ 高光边界线 (0.900)：左侧圈外(0) · 右侧圈内(1)</text>
            </svg>
          </div>
          <div class="nm-summary">
            <strong>为什么不能直接写死一个固定宽度？</strong>${fixedNote}只有先量出“<strong>相邻 1 像素跳了多少</strong>”，再乘以 2 当半宽 <code>w</code>，才能让第 3 条永远稳在 <code>0.00, 0.00, 0.00, 0.16, 0.50, 0.84, 1.00, 1.00, 1.00</code>。
          </div>
        `;
        bindS4Stepper();
        document.getElementById('s4s1Near').addEventListener('click', () => { ddState.nearQuad = true; renderDeepDive(); });
        document.getElementById('s4s1Far').addEventListener('click', () => { ddState.nearQuad = false; renderDeepDive(); });
      } else if (sub === 2) {
        const q = isNear ? [0.960, 0.963, 0.962, 0.965] : [0.960, 0.978, 0.972, 0.990];
        const ddx = q[1] - q[0];
        const ddy = q[2] - q[0];
        const fw = Math.abs(ddx) + Math.abs(ddy);
        const hb = fw * 2.0;

        // Build 6x6 screen pixel mini-grid highlighting the 2x2 quad at col 2..3, row 2..3
        const gridStartX = 18, gridStartY = 44, cellSz = 26;
        const arcCx = 180, arcCy = 188, arcR = isNear ? 128 : 92;
        let miniCells = '';
        for (let r = 0; r < 6; r++) {
          for (let c = 0; c < 6; c++) {
            const x = gridStartX + c * cellSz;
            const y = gridStartY + r * cellSz;
            const inQuad = (r === 2 || r === 3) && (c === 2 || c === 3);
            const dist = Math.hypot(x + cellSz / 2 - arcCx, y + cellSz / 2 - arcCy);
            const inside = dist < arcR;
            const bg = inside ? 'rgba(236, 239, 244, 0.24)' : '#131720';
            const border = inQuad ? '#fbbf24' : '#2c3444';
            miniCells += `<rect x="${x}" y="${y}" width="${cellSz}" height="${cellSz}" fill="${bg}" stroke="${border}" stroke-width="${inQuad ? '1.6' : '0.8'}"/>`;
          }
        }
        const qx = gridStartX + 2 * cellSz, qy = gridStartY + 2 * cellSz;

        body.innerHTML = stepperHtml + `
          <div class="nm-summary" style="margin-top:0;margin-bottom:12px;">
            <strong>一句话结论：</strong>单个像素不知道镜头远近；GPU 硬件永远把屏幕上相邻的 <strong>2×2 共 4 个像素（田字格）</strong> 绑成一个小组同步执行，让每个像素都能偷看右边和下边邻居的值，一相减就量出 1 像素步幅。
          </div>
          <div class="nm-controls">
            <div class="btn-group">
              <button class="btn ${isNear ? 'is-active' : ''}" id="s4s2Near">近景 2×2（fwidth = 0.005）</button>
              <button class="btn ${!isNear ? 'is-active' : ''}" id="s4s2Far">远景 2×2（fwidth = 0.030）</button>
            </div>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>点「远景 2×2」→ 看左侧 6×6 网格里高光圆变陡变小，右侧放大的 4 格田字格里，向右差 <code>ddx</code> 和向下差 <code>ddy</code> 同步暴涨 6 倍。</p>
          <div class="split-2">
            <div class="svg-box">
              <svg viewBox="0 0 460 238" aria-label="6x6 屏幕像素网放大 2x2 田字格并标注 ddx 与 ddy">
                <defs>
                  <marker id="s4ArX" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#38bdf8"/></marker>
                  <marker id="s4ArY" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#34d399"/></marker>
                  <clipPath id="s4GridClip"><rect x="${gridStartX}" y="${gridStartY}" width="${cellSz * 6}" height="${cellSz * 6}"/></clipPath>
                </defs>
                <text x="${gridStartX}" y="28" fill="#c2cad6" font-size="11.5" font-weight="600">屏幕 6×6 像素放大（${isNear ? '近景弧缓' : '远景弧急'}）</text>
                ${miniCells}
                <circle cx="${arcCx}" cy="${arcCy}" r="${arcR}" fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="4 3" clip-path="url(#s4GridClip)"/>
                <rect x="${qx}" y="${qy}" width="${cellSz * 2}" height="${cellSz * 2}" fill="none" stroke="#fbbf24" stroke-width="2.4"/>
                <text x="${qx + cellSz}" y="${gridStartY + cellSz * 6 + 18}" text-anchor="middle" fill="#fbbf24" font-size="10.5" font-family="monospace">GPU 绑定的 2×2 田字格</text>

                <!-- Dashed zoom lines -->
                <line x1="${qx + cellSz * 2}" y1="${qy}" x2="246" y2="48" stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="4 3"/>
                <line x1="${qx + cellSz * 2}" y1="${qy + cellSz * 2}" x2="246" y2="196" stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="4 3"/>

                <!-- Magnified 2x2 quad -->
                <text x="336" y="18" text-anchor="middle" fill="#fbbf24" font-size="11.5" font-weight="600">放大这 4 个相邻像素</text>
                <rect x="246" y="52" width="90" height="72" fill="#172421" stroke="#34d399" stroke-width="2"/>
                <rect x="336" y="52" width="90" height="72" fill="#191d25" stroke="#586274" stroke-width="1.4"/>
                <rect x="246" y="124" width="90" height="72" fill="#191d25" stroke="#586274" stroke-width="1.4"/>
                <rect x="336" y="124" width="90" height="72" fill="#141820" stroke="#353e4d" stroke-width="1.2"/>

                <text x="291" y="83" text-anchor="middle" fill="#34d399" font-size="14" font-weight="700" font-family="monospace">${q[0].toFixed(3)}</text>
                <text x="291" y="100" text-anchor="middle" fill="#a7b1c2" font-size="10">当前像素（基准）</text>

                <text x="381" y="83" text-anchor="middle" fill="#eceff4" font-size="14" font-weight="700" font-family="monospace">${q[1].toFixed(3)}</text>
                <text x="381" y="100" text-anchor="middle" fill="#a7b1c2" font-size="10">右邻居</text>

                <text x="291" y="158" text-anchor="middle" fill="#eceff4" font-size="14" font-weight="700" font-family="monospace">${q[2].toFixed(3)}</text>
                <text x="291" y="175" text-anchor="middle" fill="#a7b1c2" font-size="10">下邻居</text>

                <text x="381" y="158" text-anchor="middle" fill="#828d9e" font-size="14" font-weight="700" font-family="monospace">${q[3].toFixed(3)}</text>
                <text x="381" y="175" text-anchor="middle" fill="#828d9e" font-size="10">右下邻居</text>

                <!-- ddx & ddy arrows -->
                <line x1="312" y1="62" x2="358" y2="62" stroke="#38bdf8" stroke-width="2" marker-end="url(#s4ArX)"/>
                <rect x="294" y="28" width="88" height="17" rx="4" fill="#11151d" stroke="#38bdf8" stroke-opacity="0.7" stroke-width="0.9"/>
                <text x="338" y="40" text-anchor="middle" fill="#38bdf8" font-size="10" font-weight="700" font-family="monospace">ddx=+${ddx.toFixed(3)}</text>

                <line x1="256" y1="102" x2="256" y2="146" stroke="#34d399" stroke-width="2" marker-end="url(#s4ArY)"/>
                <rect x="194" y="114" width="86" height="17" rx="4" fill="#11151d" stroke="#34d399" stroke-opacity="0.7" stroke-width="0.9"/>
                <text x="237" y="126" text-anchor="middle" fill="#34d399" font-size="10" font-weight="700" font-family="monospace">ddy=+${ddy.toFixed(3)}</text>

                <text x="336" y="218" text-anchor="middle" fill="#c2cad6" font-size="10.5" font-family="monospace">fwidth = |ddx| + |ddy| = ${fw.toFixed(3)}</text>
              </svg>
            </div>
            <div style="display:flex;flex-direction:column;gap:10px;">
              <div class="wwh-block is-what">
                <div class="wwh-tag">格子里的 4 个小数是什么？</div>
                <p>它们是这 4 个相邻像素各自算出的 <strong><code>spec = dot(N, H)</code></strong>（朝向反光中心的接近程度，越靠近 <code>1.000</code> 越正对高光中心）。</p>
              </div>
              <div class="wwh-block is-how">
                <div class="wwh-tag">硬件只需做两次减法（实时数值）</div>
                <pre class="mini-code">ddx = 右 - 左 = ${q[1].toFixed(3)} - ${q[0].toFixed(3)} = ${ddx.toFixed(3)}
ddy = 下 - 上 = ${q[2].toFixed(3)} - ${q[0].toFixed(3)} = ${ddy.toFixed(3)}
fwidth(spec) = |ddx| + |ddy| = ${fw.toFixed(3)}
半宽 w = fwidth * 2.0 = ${hb.toFixed(3)}</pre>
                <p style="margin-top:6px;">绝对值 <code>|·|</code> 是为了去掉正负号，只管“跳了多大”，不管数值是变大还是变小。</p>
              </div>
            </div>
          </div>
        `;
        bindS4Stepper();
        document.getElementById('s4s2Near').addEventListener('click', () => { ddState.nearQuad = true; renderDeepDive(); });
        document.getElementById('s4s2Far').addEventListener('click', () => { ddState.nearQuad = false; renderDeepDive(); });
      } else {
        const sc = state.specScale;
        const spec = ddState.s4Spec;
        const thresh = 1 - sc;
        const specOff = spec + sc - 1;
        const q = isNear ? [0.960, 0.963, 0.962, 0.965] : [0.960, 0.978, 0.972, 0.990];
        const ddx = Math.abs(q[1] - q[0]), ddy = Math.abs(q[2] - q[0]);
        const fw = ddx + ddy, hb = fw * 2.0;
        const t = clamp01((specOff - (-hb)) / (2 * hb));
        const sSmooth = t * t * (3 - 2 * t);
        const s = ddState.s4CurveSmooth ? sSmooth : (specOff > 0 ? 1 : 0);
        const stepVal = (!state.useStepGuard || sc >= 0.0001) ? 1 : 0;
        const finalS = s * stepVal;
        const showDotBug = sc < 0.001 && !state.useStepGuard && Math.abs(specOff) < 0.001;

        const ax = (v) => 36 + (v - 0.88) / 0.12 * 388;
        const tX = ax(Math.max(0.88, Math.min(1.0, thresh)));
        const sX = ax(Math.max(0.88, Math.min(1.0, spec)));
        const sx = (v) => 56 + (v + 0.08) / 0.16 * 364;
        const sy = (val) => 152 - val * 102;
        let pts = '';
        for (let i = 0; i <= 80; i++) {
          const xv = -0.08 + (i / 80) * 0.16;
          const yv = (ddState.s4CurveSmooth ? smoothstepJS(-hb, hb, xv) : (xv > 0 ? 1 : 0)) * stepVal;
          pts += `${sx(xv).toFixed(1)},${sy(yv).toFixed(1)} `;
        }
        const curX = Math.max(-0.08, Math.min(0.08, specOff));
        const statusWord = specOff > 0.0005 ? '高于门槛 → 圈内' : specOff < -0.0005 ? '低于门槛 → 圈外' : '刚好踩在边界线上！';

        body.innerHTML = stepperHtml + `
          <div class="nm-summary" style="margin-top:0;margin-bottom:12px;">
            <strong>先认清两根轴：</strong><strong>横轴 <code>specOffset = spec - 门槛</code></strong> 表示“当前像素比高光门槛高出多少”（负数 = 圈外、<code>0</code> = 踩在边界线上、正数 = 圈内）；<strong>纵轴（<code>0.0 ~ 1.0</code>）</strong> 表示“最终画多亮的高光”。
          </div>
          <div class="nm-controls">
            <label class="ctrl">当前像素 spec <input id="s4s3Spec" type="range" min="0.900" max="1.000" step="0.005" value="${spec.toFixed(3)}" /><output>${spec.toFixed(3)}</output></label>
            <div class="btn-group">
              <button class="btn ${isNear ? 'is-active' : ''}" id="s4s3Near">近景 w=0.010</button>
              <button class="btn ${!isNear ? 'is-active' : ''}" id="s4s3Far">远景 w=0.060</button>
            </div>
            <div class="btn-group">
              <button class="btn btn-ok ${ddState.s4CurveSmooth ? 'is-active' : ''}" id="s4s3Smooth">smoothstep S 滑梯</button>
              <button class="btn btn-danger ${!ddState.s4CurveSmooth ? 'is-active' : ''}" id="s4s3Hard">反例：纯硬切</button>
            </div>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>拖动「当前像素 spec」滑块穿过门槛 <code>${thresh.toFixed(3)}</code> → 先看上尺蓝点跨过黄线（差值 <code>specOffset</code> 从负变正），再看下图的黄点沿着 S 滑梯从 <code>0</code> 滑升到 <code>1</code>。${sc < 0.001 && !state.useStepGuard ? '当前正处于<strong>坏现场 B</strong>：<code>spec=1.000</code> 撞上 <code>specOffset=0</code> 仍输出 <code>0.500</code>！' : ''}</p>
          <div class="split-2">
            <div style="display:grid;gap:10px;">
              <div class="svg-box">
                <div style="font-size:11.5px;color:var(--muted);text-align:center;margin-bottom:4px;">① 阈值数轴：specOffset = spec - 门槛 = spec + _SpecularScale - 1</div>
                <svg viewBox="0 0 460 82" aria-label="高光阈值数轴">
                  <rect x="${tX}" y="34" width="${Math.max(0, ax(1.0) - tX)}" height="11" fill="rgba(52,211,153,0.22)" rx="3"/>
                  <line x1="36" y1="39" x2="424" y2="39" stroke="#586274" stroke-width="2"/>
                  ${[0.88, 0.92, 0.96, 1.00].map(tk => `<line x1="${ax(tk)}" y1="34" x2="${ax(tk)}" y2="44" stroke="#828d9e"/><text x="${ax(tk)}" y="59" text-anchor="middle" fill="#a7b1c2" font-size="10.5" font-family="monospace">${tk.toFixed(2)}</text>`).join('')}
                  <line x1="${tX}" y1="18" x2="${tX}" y2="49" stroke="#fbbf24" stroke-width="2"/>
                  <text x="${Math.min(Math.max(tX, 72), 388)}" y="13" text-anchor="middle" fill="#fbbf24" font-size="10.5" font-family="monospace">门槛 ${thresh.toFixed(3)}</text>
                  <line x1="${tX}" y1="39" x2="${sX}" y2="39" stroke="${specOff >= 0 ? '#34d399' : '#f87171'}" stroke-width="3.5"/>
                  <circle cx="${sX}" cy="39" r="5.5" fill="#38bdf8" stroke="#0c0e12" stroke-width="1.5"/>
                  <text x="${Math.min(Math.max(sX, 66), 392)}" y="27" text-anchor="middle" fill="#38bdf8" font-size="10.5" font-family="monospace">当前 ${spec.toFixed(3)}</text>
                  <text x="230" y="76" text-anchor="middle" fill="${specOff > 0 ? '#34d399' : specOff < 0 ? '#f87171' : '#fbbf24'}" font-size="11" font-family="monospace">specOffset = ${(specOff >= 0 ? '+' : '') + specOff.toFixed(3)}（${statusWord}）</text>
                </svg>
              </div>
              <div class="svg-box">
                <svg viewBox="0 0 460 226" aria-label="smoothstep S 滑梯曲线（标注横纵轴含义）">
                  <text x="14" y="18" fill="#c2cad6" font-size="11.5" font-weight="600">② 纵轴：高光输出亮度 (0=无高光, 1=纯白)</text>
                  <rect x="${sx(-hb)}" y="50" width="${Math.max(2, sx(hb) - sx(-hb))}" height="102" fill="rgba(52,211,153,0.12)"/>
                  <text x="${sx(0)}" y="44" text-anchor="middle" fill="#34d399" font-size="10" font-family="monospace">柔边滑梯 [-${hb.toFixed(3)}, +${hb.toFixed(3)}]</text>
                  <line x1="56" y1="50" x2="420" y2="50" stroke="#252b36" stroke-dasharray="3 3"/>
                  <line x1="56" y1="101" x2="420" y2="101" stroke="#252b36" stroke-dasharray="3 3"/>
                  <line x1="${sx(0)}" y1="48" x2="${sx(0)}" y2="156" stroke="#353e4d" stroke-dasharray="3 3"/>
                  <text x="48" y="54" text-anchor="end" fill="#a7b1c2" font-size="11" font-family="monospace">1.0</text>
                  <text x="48" y="105" text-anchor="end" fill="#a7b1c2" font-size="11" font-family="monospace">0.5</text>
                  <text x="48" y="156" text-anchor="end" fill="#a7b1c2" font-size="11" font-family="monospace">0.0</text>
                  <line x1="56" y1="152" x2="420" y2="152" stroke="#586274" stroke-width="1.5"/>
                  <polyline fill="none" stroke="${ddState.s4CurveSmooth ? '#34d399' : '#f87171'}" stroke-width="2.5" points="${pts}"/>
                  <circle cx="${sx(curX)}" cy="${sy(finalS)}" r="6" fill="${showDotBug ? '#f87171' : '#fbbf24'}" stroke="#0c0e12" stroke-width="2"/>
                  <text x="${showDotBug ? sx(curX) + 12 : sx(curX) + (curX > 0.025 ? -10 : 10)}" y="${showDotBug ? sy(finalS) + 20 : Math.max(sy(finalS) - 10, 62)}" text-anchor="${showDotBug ? 'start' : curX > 0.025 ? 'end' : 'start'}" fill="${showDotBug ? '#f87171' : '#fbbf24'}" stroke="#11151d" stroke-width="3.5" paint-order="stroke" font-size="11" font-weight="700" font-family="monospace">${showDotBug ? '(0, 0.500) 关不掉的残点!' : `(${(specOff >= 0 ? '+' : '') + specOff.toFixed(3)}, ${finalS.toFixed(3)})`}</text>
                  <text x="112" y="172" text-anchor="middle" fill="#f87171" font-size="10.5">← 负值：高光圈外</text>
                  <text x="${sx(0)}" y="172" text-anchor="middle" fill="#a7b1c2" font-size="10.5" font-family="monospace">0 (边界线)</text>
                  <text x="364" y="172" text-anchor="middle" fill="#34d399" font-size="10.5">正值：高光圈内 →</text>
                  <text x="238" y="200" text-anchor="middle" fill="#eceff4" font-size="11.5" font-weight="600" font-family="monospace">横轴：specOffset = spec + _SpecularScale - 1</text>
                  <text x="238" y="217" text-anchor="middle" fill="#828d9e" font-size="10" font-family="monospace">当前 3D _SpecularScale = ${sc.toFixed(3)} · step(0.0001) = ${state.useStepGuard ? '开' : '关'}</text>
                </svg>
              </div>
            </div>
            <div>
              <div class="code-trace">
                <div class="trace-row">
                  <span class="trace-ln">L162</span>
                  <span class="trace-code">float spec = dot(normalWS, halfDirWS);</span>
                  <span class="trace-note">当前像素 <span class="val-pill">${spec.toFixed(3)}</span>；门槛 <code>1 - ${sc.toFixed(3)} = ${thresh.toFixed(3)}</code></span>
                </div>
                <div class="trace-row">
                  <span class="trace-ln">L163</span>
                  <span class="trace-code">float w = max(fwidth(spec) * 2.0, 1e-5);</span>
                  <span class="trace-note">来自 2×2 方阵：<code>fwidth = ${fw.toFixed(3)}</code> → 半宽 <code>w = ${hb.toFixed(3)}</code>（<code>1e-5</code> 防平坦区为 0）</span>
                </div>
                <div class="trace-row">
                  <span class="trace-ln">L164</span>
                  <span class="trace-code">half specMask = (half)(smoothstep(-w, w, spec + _SpecularScale - 1.0) * step(0.0001, _SpecularScale));</span>
                  <span class="trace-note">当前实值：<code>specOffset = ${(specOff >= 0 ? '+' : '') + specOff.toFixed(3)}</code> → <code>t = ${t.toFixed(3)}</code> → <code>s = ${s.toFixed(3)}</code> × <code>step结果(${stepVal}) =</code> <span class="val-pill ${showDotBug ? 'val-danger' : 'val-ok'}">${finalS.toFixed(3)}</span></span>
                </div>
                <div class="trace-row">
                  <span class="trace-ln">L165</span>
                  <span class="trace-code">half3 specular = _Specular.rgb * specMask;</span>
                  <span class="trace-note">来源：<code>Chapter14-ToonShading.shader</code> L162–L165（用 <code>float</code> 防移动端闪烁）</span>
                </div>
              </div>
              <details class="dd-subdetails">
                <summary>展开算式：为什么横/竖边界占 4 像素、45° 斜边占 4√2 ≈ 5.66 像素？</summary>
                <p style="margin-top:6px;">① <code>_SpecularScale - 1</code> 为常数，故相邻像素 <code>ΔspecOffset = Δspec</code>。<br/>② <code>[-w, +w]</code> 总宽 <code>2w = 4 × fwidth</code>；横/竖边每像素变 <code>fwidth</code>，故占 <strong>4 像素</strong>。<br/>③ 45° 斜边垂直方向每像素仅变 <code>√((fwidth/2)²+(fwidth/2)²) ≈ 0.707·fwidth</code>，故占 <strong>4√2 ≈ 5.66 像素</strong>。</p>
              </details>
            </div>
          </div>
        `;
        bindS4Stepper();
        const sl = document.getElementById('s4s3Spec');
        if (sl) sl.addEventListener('input', (e) => { ddState.s4Spec = Number(e.target.value); renderDeepDive(); });
        document.getElementById('s4s3Near').addEventListener('click', () => { ddState.nearQuad = true; renderDeepDive(); });
        document.getElementById('s4s3Far').addEventListener('click', () => { ddState.nearQuad = false; renderDeepDive(); });
        document.getElementById('s4s3Smooth').addEventListener('click', () => { ddState.s4CurveSmooth = true; renderDeepDive(); });
        document.getElementById('s4s3Hard').addEventListener('click', () => { ddState.s4CurveSmooth = false; renderDeepDive(); });
      }
    } else if (state.step === 5) {
      const names = ['背景', '左黑边', '正面中心', '右黑边', '背景'];
      const hasBack = [false, true, true, true, false];
      const hasFront = [false, false, true, false, false];
      const zwBack = ddState.zMode !== 'outlineOff';
      const zwFront = ddState.zMode !== 'frontOff';
      let cellsHtml = '';
      for (let i = 0; i < 5; i++) {
        let z = 100.0, col = 'bg', why = '保持背景 100.0m';
        const runBack = () => {
          if (!hasBack[i]) return;
          const zFmt = z === 100 ? '100.0' : z.toFixed(3);
          if (4.156 <= z) { col = 'edge'; why = zwBack ? `4.156≤${zFmt} 写黑记账` : `4.156≤${zFmt} 不记账`; if (zwBack) z = 4.156; }
          else why = `4.156>${zFmt} 被淘汰`;
        };
        const runFront = () => {
          if (!hasFront[i]) return;
          const zFmt = z === 100 ? '100.0' : z.toFixed(3);
          if (4.00 <= z) { col = 'body'; why = zwFront ? `4.000≤${zFmt} 写彩记账` : `4.000≤${zFmt} 不记账`; if (zwFront) z = 4.00; }
        };
        if (ddState.zOrder === 'A') { runBack(); runFront(); } else { runFront(); runBack(); }
        const cls = col === 'bg' ? 'z-bg' : col === 'edge' ? (i === 2 ? 'z-broken' : 'z-edge') : 'z-body';
        cellsHtml += `<div class="zbuf-cell ${cls}"><div class="z-name">${names[i]}</div><div class="z-dist">${col==='bg'?'背景':col==='edge'?'纯黑':'彩色主体'} · ${z.toFixed(z===100?1:3)}m</div><div class="z-why">${why}</div></div>`;
      }
      body.innerHTML = `
        <div class="code-trace" style="margin-bottom:12px;">
          <div class="trace-row">
            <span class="trace-ln">L133</span>
            <span class="trace-code">new ShaderTagId[] { new ShaderTagId("SRPDefaultUnlit"), new ShaderTagId("UniversalForward"), new ShaderTagId("UniversalForwardOnly") }</span>
            <span class="trace-note">URP 14 <code>DrawObjectsPass.cs</code> 默认前向白名单（不写标签默认归入 <code>SRPDefaultUnlit</code>）。</span>
          </div>
        </div>
        <div class="nm-controls">
          <div class="btn-group">
            <button class="btn ${ddState.zOrder==='A'?'is-active':''}" id="ddZA">顺序 A：先背再正</button>
            <button class="btn ${ddState.zOrder==='B'?'is-active':''}" id="ddZB">顺序 B：先正再背</button>
          </div>
          <div class="btn-group">
            <button class="btn btn-ok ${ddState.zMode==='both'?'is-active':''}" id="ddZBoth">正/背 ZWrite On</button>
            <button class="btn btn-danger ${ddState.zMode==='outlineOff'?'is-active':''}" id="ddZOOff">反例 1：描边关写深</button>
            <button class="btn btn-danger ${ddState.zMode==='frontOff'?'is-active':''}" id="ddZFOff">反例 2：正面关写深</button>
          </div>
          <span style="font-size:12px;color:var(--muted);">（示例深度：<code>_Outline = 0.20</code> 时背面壳 <code>4.156m</code>，正面 <code>4.000m</code>）</span>
        </div>
        <div class="zbuf-row">${cellsHtml}</div>
        <div class="svg-box" style="margin-top:12px;">
          <svg viewBox="0 0 680 132" aria-label="多角色重叠时 RenderObjects 定位">
            <circle cx="122" cy="66" r="42" fill="#090b0e" stroke="#f87171" stroke-width="5"/>
            <circle cx="186" cy="66" r="38" fill="#283548" stroke="#38bdf8" stroke-width="2"/>
            <path d="M 156.5 42.1 A 42 42 0 0 1 156.5 89.9" fill="none" stroke="#f87171" stroke-width="5"/>
            <text x="114" y="70" text-anchor="middle" fill="#eceff4" font-size="11" font-family="monospace">A 本体</text>
            <text x="190" y="70" text-anchor="middle" fill="#eceff4" font-size="11" font-family="monospace">B 正面</text>
            <text x="112" y="16" text-anchor="middle" fill="#f87171" font-size="10.5" font-family="monospace">A 描边 3.90m</text>
            <text x="200" y="122" text-anchor="middle" fill="#38bdf8" font-size="10.5" font-family="monospace">B 正面 4.00m</text>
            <text x="256" y="46" fill="#f87171" font-size="13" font-weight="600">多角色重叠反例：3.90m ≤ 4.00m</text>
            <text x="256" y="72" fill="#c2cad6" font-size="12">单靠把描边放进 RenderObjects 排在后面画并不会自动挡住穿插；</text>
            <text x="256" y="96" fill="#a7b1c2" font-size="12">它的真实作用是集中调度入口，方便统一叠模板测试(Stencil)/深度偏移。</text>
          </svg>
        </div>
      `;
      document.getElementById('ddZA').addEventListener('click', () => { ddState.zOrder = 'A'; renderDeepDive(); });
      document.getElementById('ddZB').addEventListener('click', () => { ddState.zOrder = 'B'; renderDeepDive(); });
      document.getElementById('ddZBoth').addEventListener('click', () => { ddState.zMode = 'both'; renderDeepDive(); });
      document.getElementById('ddZOOff').addEventListener('click', () => { ddState.zMode = 'outlineOff'; renderDeepDive(); });
      document.getElementById('ddZFOff').addEventListener('click', () => { ddState.zMode = 'frontOff'; renderDeepDive(); });
    } else {
      body.innerHTML = `
        <div class="svg-box">
          <svg viewBox="0 0 680 175" aria-label="硬棱拐角双法线裂口 vs 平滑平均法线">
            <defs>
              <marker id="ddCornerR" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#f87171"/></marker>
              <marker id="ddCornerG" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#34d399"/></marker>
            </defs>
            <!-- Left: Split seam -->
            <rect x="70" y="75" width="95" height="75" fill="#283548" stroke="#60a5fa" stroke-width="2"/>
            <line x1="70" y1="53" x2="165" y2="53" stroke="#f87171" stroke-width="4"/>
            <line x1="187" y1="75" x2="187" y2="150" stroke="#f87171" stroke-width="4"/>
            <line x1="165" y1="75" x2="165" y2="53" stroke="#f87171" stroke-width="1.5" stroke-dasharray="3 2" marker-end="url(#ddCornerR)"/>
            <line x1="165" y1="75" x2="187" y2="75" stroke="#f87171" stroke-width="1.5" stroke-dasharray="3 2" marker-end="url(#ddCornerR)"/>
            <text x="190" y="54" fill="#f87171" font-size="11.5" font-weight="600">缺口！两条面法线往不同方向扯开</text>
            <text x="118" y="168" text-anchor="middle" fill="#a7b1c2" font-size="11" font-family="monospace">硬棱原法线：(0,1) 与 (1,0)</text>

            <!-- Right: Averaged smooth normal -->
            <rect x="420" y="75" width="95" height="75" fill="#283548" stroke="#60a5fa" stroke-width="2"/>
            <polyline points="420,53 537,53 537,150" fill="none" stroke="#34d399" stroke-width="4"/>
            <line x1="515" y1="75" x2="537" y2="53" stroke="#34d399" stroke-width="1.8" stroke-dasharray="3 2" marker-end="url(#ddCornerG)"/>
            <text x="546" y="56" fill="#34d399" font-size="11.5" font-weight="600">无缝合拢！</text>
            <text x="468" y="168" text-anchor="middle" fill="#a7b1c2" font-size="11" font-family="monospace">平滑法线：normalize((1,1))=(0.707,0.707)</text>
          </svg>
        </div>
        <div class="nm-summary"><strong>为什么立方体 8 个角会断开？</strong>建模软件为保硬边棱角光影，把同一个顶角拆成 3 个独立顶点，分别存着朝上、朝右、朝前的面法线；外扩时它们各走各的，中间自然撕出缺口。预烘焙平均法线存进顶点色/备用 UV 专门给描边读，就能彻底封口。</div>
      `;
    }
  }

  // Bind global viewport toolbar controls
  document.querySelectorAll('[data-model]').forEach(b => {
    b.addEventListener('click', () => {
      state.model = b.dataset.model;
      applyStateTo3D();
    });
  });
  const xBtn = document.getElementById('btn3dXray');
  if (xBtn) {
    xBtn.addEventListener('click', () => {
      state.xray = !state.xray;
      applyStateTo3D();
      renderPanel();
    });
  }
  const azEl = document.getElementById('sl3dLightAz');
  const azOut = document.getElementById('out3dLightAz');
  if (azEl) {
    azEl.addEventListener('input', () => {
      state.lightAz = Number(azEl.value);
      if (azOut) azOut.textContent = state.lightAz + '°';
      applyStateTo3D();
    });
  }

  // Bind step tabs & prev/next
  document.querySelectorAll('#w3dTabs .btn').forEach(b => {
    b.addEventListener('click', () => loadStepPreset(Number(b.dataset.w3dstep)));
  });
  const prevBtn = document.getElementById('w3dPrev');
  const nextBtn = document.getElementById('w3dNext');
  if (prevBtn) prevBtn.addEventListener('click', () => { if (state.step > 1) loadStepPreset(state.step - 1); });
  if (nextBtn) nextBtn.addEventListener('click', () => { if (state.step < 6) loadStepPreset(state.step + 1); });

  // Resize observer
  const handleResize = () => {
    const nw = Math.max(260, vp.clientWidth || 640);
    const nh = Math.max(260, vp.clientHeight || 440);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh);
  };
  window.addEventListener('resize', handleResize);

  // Render loop
  function tick() {
    requestAnimationFrame(tick);
    controls.update();
    renderer.render(scene, camera);
  }

  // Expose tiny helper for screenshot automation
  window.__TOON3D_DEBUG__ = {
    loadStep: loadStepPreset,
    setState: (patch) => { Object.assign(state, patch); applyStateTo3D(); renderPanel(); },
    setCam: setCameraPreset
  };

  loadStepPreset(1);
  tick();
})();

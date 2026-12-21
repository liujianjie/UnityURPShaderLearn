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
          <p style="margin-top:6px;">试算：背面点 <code>-4.05</code> 不改 z 冲到 <code>-3.93</code>（比正面 <code>-4.00</code> 近，穿模！）；压成 <code>-0.5</code> 归一化后退回 <code>-4.156</code>。想知道 L52 逆转置矩阵？<a href="#step-normal-matrix">点下方 3 步图解</a>。</p>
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

    stagePanel.innerHTML = html;

    // Bind step-specific controls
    const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    const bindRange = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('input', (e) => fn(Number(e.target.value))); };

    bind('b1Real', () => { state.lightingMode = 0; state.showOutline = false; state.specMode = 0; applyStateTo3D(); renderPanel(); });
    bind('b1Toon', () => { state.lightingMode = 2; state.showOutline = true; state.specMode = 2; applyStateTo3D(); renderPanel(); });

    bind('b2Bad', () => { state.flattenZ = false; applyStateTo3D(); renderPanel(); });
    bind('b2Fix', () => { state.flattenZ = true; state.normalZ = -0.5; applyStateTo3D(); renderPanel(); });
    bind('b2Xray', () => { state.xray = !state.xray; applyStateTo3D(); renderPanel(); });
    bindRange('s2Out', (v) => { state.outline = v; applyStateTo3D(); const out = document.querySelector('#s2Out + output'); if (out) out.textContent = v.toFixed(2); });

    bind('b3Bad', () => { state.lightingMode = 1; applyStateTo3D(); renderPanel(); });
    bind('b3Fix', () => { state.lightingMode = 2; applyStateTo3D(); renderPanel(); });
    bind('b3Shad', () => { state.atten = state.atten < 0.9 ? 1.0 : 0.30; applyStateTo3D(); renderPanel(); });
    bind('b3CW', () => { state.rampStyle = state.rampStyle === 1 ? 0 : 1; applyStateTo3D(); renderPanel(); });

    bind('b4BadA', () => { state.specMode = 1; state.specScale = 0.055; state.useStepGuard = true; applyStateTo3D(); renderPanel(); });
    bind('b4FixA', () => { state.specMode = 2; state.specScale = 0.055; state.useStepGuard = true; applyStateTo3D(); renderPanel(); });
    bind('b4BadB', () => { state.specMode = 2; state.specScale = 0.0; state.useStepGuard = false; state.lightAz = 48; state.lightEl = 18; setCameraPreset([0.0, 0.3, 5.2]); applyStateTo3D(); renderPanel(); });
    bind('b4FixB', () => { state.specMode = 2; state.specScale = 0.0; state.useStepGuard = true; applyStateTo3D(); renderPanel(); });

    bind('b5Bad1', () => { state.showOutline = false; state.frontZWrite = true; applyStateTo3D(); renderPanel(); });
    bind('b5Bad2', () => { state.showOutline = true; state.frontZWrite = false; applyStateTo3D(); renderPanel(); });
    bind('b5Fix', () => { state.showOutline = true; state.frontZWrite = true; applyStateTo3D(); renderPanel(); });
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

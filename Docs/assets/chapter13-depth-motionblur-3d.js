/* Chapter 13.2 Depth-Texture Motion Blur Frag() 3D Interactive Lab (Three.js) */
(() => {
  'use strict';

  const { THREE } = window.ShadowLabThree;

  const RT_W = 240;
  const RT_H = 160;
  const CAM_Y = 1.35;
  const CAM_Z = 5.2;
  const CAM_FOV = 48;
  const CAM_ASPECT = RT_W / RT_H;
  const CAM_NEAR = 1.15;
  const CAM_FAR = 14.5;

  const MECH_W = 920;

  const STEPS = [
    {
      badge: 'STEP 1 / 4 · 反推 worldPos',
      title: '为什么乘完当前 VP 逆矩阵后，必须再除以 D.w？',
      lead: '正向渲染把坐标除以了深度 w_c；反推乘逆矩阵时，数乘结合律把 1/w_c 透给了第 4 格（原本的 1 变成 1/w_c），整体除以 D.w 恰好抵消缩放、复原世界点 W。',
      premise: '坐标约定：屏幕 <code>uv ∈ [0,1]²</code>；深度图采样值 <code>d ∈ [0,1]</code>；NDC 齐次点 <code>H = (2u−1, 2v−1, 2d−1, 1)</code>；世界点 <code>W = (W_x, W_y, W_z, 1)</code>。',
      mechTitle: '齐次缩放弹簧尺 · 第 4 格如何记下未知深度 w_c 并精准还原 W',
      mechHeight: 280,
      codeTitle: '本步核心代码（ComputeWorldSpacePosition 展开）',
      code:
`float depth = SampleSceneDepth(viewportUV); // 读该像素深度值 d ∈ [0, 1]
float4 H = float4(viewportUV * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0); // 映射到 NDC [-1, 1]（OpenGL 约定）
float4 D = mul(_Chapter13CurrentVPInverse, H);
float3 worldPos = D.xyz / D.w; // 抵消 1/w_c，还原真实世界点 W`
    },
    {
      badge: 'STEP 2 / 4 · 重投回上一帧相机',
      title: '把同一个世界点 W 投回上一帧，怎么得到上一帧 UV？',
      lead: '假定世界点 W 本身没动，乘上一帧矩阵 M_VP,prev 后再做透视除法（÷ P_prev.w）产生“近大远小”，最后把 [-1, 1] 换算到 [0, 1]。',
      premise: '已知上一帧相机在 <code>(0.00, 1.35, 5.20)</code>，将 Step 1 还原出的同一世界点 <code>W</code> 投进上一帧画面。',
      mechTitle: '俯视 XZ 双相机视差图 · 同一横移 ΔX，为什么近处甩得远、远处几乎不动',
      mechHeight: 290,
      codeTitle: '本步核心代码（ComputeNormalizedDeviceCoordinates 展开）',
      code:
`float4 prevCS = mul(_Chapter13PreviousVP, float4(worldPos, 1.0));
float2 prevNDC = prevCS.xy / prevCS.w;        // 透视除法 -> [-1, 1]
float2 prevViewportUV = prevNDC * 0.5 + 0.5;  // 尺子换算 -> [0, 1]`
    },
    {
      badge: 'STEP 3 / 4 · 两帧 UV 相减 & 限速',
      title: '怎么由两帧落点算出速度，为什么还要限速？',
      lead: '两帧都在 [0,1] 视口尺子上，直接相减即屏幕滑动速度；超速时按 MaxVel / speed 等比压回限速圆（方向不变），防止甩头跨屏撕裂。',
      premise: '将 Step 1 的 <code>viewportUV</code> 与 Step 2 的 <code>prevUV</code> 直接相减，并与半径 <code>_MaxVelocity</code> 的限速圆比较。',
      mechTitle: '局部 UV 速度矢量与限速圆 · 超速向量如何方向不变地压回圆周',
      mechHeight: 280,
      codeTitle: '本步核心代码（算速度 + 模长钳制）',
      code:
`float2 velocity = viewportUV - prevViewportUV;
float speed = length(velocity);
if (speed > _Chapter13MaxVelocity)
    velocity *= _Chapter13MaxVelocity / speed;`
    },
    {
      badge: 'STEP 4 / 4 · 逐行读采样代码',
      title: '怎么沿速度采样，且不采到 RTHandle 黑边？',
      lead: '这段没有复杂矩阵推导，就是 11 行普通 HLSL：先算单步步距 stepUV，循环前先采起点，再用 for 循环迈步并用 clamp 拦在 _BlitScaleBias.xy 内框里，最后 sum / count 求平均。',
      premise: '<b>先认识 <code>_BlitScaleBias</code>：</b><code>Blit.hlsl</code> 预声明的 <code>float4(scaleX, scaleY, biasX, biasY)</code>，无需自己声明或赋值。调用 <code>Blitter.BlitCameraTexture</code> 时，URP 自动把有效画面占整张 <code>_BlitTexture</code>（当前清晰源图）的比例写入 <code>.xy</code>（未缩放时为 <code>(1, 1)</code>），<code>.zw</code> 补 <code>(0, 0)</code>。因 <code>RTHandle</code>（URP 复用的显存贴图）只扩不缩，缩窗或开动态分辨率时外侧留白，顶点函数 <code>Vert()</code> 已先算出 <code>input.texcoord = uv * .xy + .zw</code>。',
      mechTitle: '_BlitTexture 显存黑边 vs 有效内框 · sampleUV 迈步与 clamp 弹回',
      mechHeight: 316,
      codeTitle: '',
      code: ''
    }
  ];

  // State
  const state = {
    step: 0,
    targetKey: 'near',
    hitWS: new THREE.Vector3(0.28, 1.32, 2.35),
    camDx: 1.2,
    blurSize: 0.5,
    sampleCount: 3,
    maxVelocity: 0.12,
    blitScale: 0.78,
    showBadD: true,
    velClampEnabled: true,
    clampEnabled: true,
    focusIter: -1,
    playing: false,
    playPhase: 0.72,
    camView: 'iso'
  };

  const TARGET_PRESETS = {
    near: { label: '近处方块', point: new THREE.Vector3(0.28, 1.32, 2.35) },
    mid:  { label: '中景方块', point: new THREE.Vector3(-1.35, 1.32, -0.05) },
    far:  { label: '远处墙面', point: new THREE.Vector3(0.35, 1.45, -4.95) }
  };

  // DOM refs
  const stageCanvas = document.getElementById('stage3d');
  const labelsOverlay = document.getElementById('labelsOverlay');
  const uvCanvas = document.getElementById('cUvInspector');
  const blurCanvas = document.getElementById('cLiveBlur');
  const mechCanvas = document.getElementById('mechCanvas');
  const ctxUv = uvCanvas.getContext('2d');
  const ctxBlur = blurCanvas.getContext('2d');
  const ctxMech = mechCanvas.getContext('2d');

  const slCamDx = document.getElementById('slCamDx');
  const slBlur = document.getElementById('slBlur');
  const slSamples = document.getElementById('slSamples');
  const slMaxVel = document.getElementById('slMaxVel');
  const outCamDx = document.getElementById('outCamDx');
  const outBlur = document.getElementById('outBlur');
  const outSamples = document.getElementById('outSamples');
  const outMaxVel = document.getElementById('outMaxVel');

  const stepBtns = Array.from(document.querySelectorAll('.steps button'));
  const targetBtns = Array.from(document.querySelectorAll('[data-target]'));
  const viewBtns = Array.from(document.querySelectorAll('[data-camview]'));
  const btnPlay = document.getElementById('btnPlay');
  const btnPrev = document.getElementById('btnPrev');
  const btnNext = document.getElementById('btnNext');
  const btnJumpStage = document.getElementById('btnJumpStage');
  const stepsDock = document.getElementById('stepsDock');
  const theaterTop = document.getElementById('theaterTop');

  const stepBadge = document.getElementById('stepBadge');
  const stepTitle = document.getElementById('stepTitle');
  const stepLead = document.getElementById('stepLead');
  const coordPremise = document.getElementById('coordPremise');
  const mechTitle = document.getElementById('mechTitle');
  const mechStatus = document.getElementById('mechStatus');
  const mechControls = document.getElementById('mechControls');
  const focusCodeTitle = document.getElementById('focusCodeTitle');
  const focusCodeBody = document.getElementById('focusCodeBody');
  const derivSteps = document.getElementById('derivSteps');
  const matDetails = document.getElementById('matDetails');
  const matSummary = document.getElementById('matSummary');
  const matBody = document.getElementById('matBody');
  const traceTargetTag = document.getElementById('traceTargetTag');
  const stepCounter = document.getElementById('stepCounter');
  const previewTag = document.getElementById('previewTag');
  const paramsBar = document.getElementById('paramsBar');

  function syncSlidersFromState() {
    slCamDx.value = state.camDx.toFixed(2);
    outCamDx.textContent = (state.camDx >= 0 ? '+' : '') + state.camDx.toFixed(2) + ' m';
    slBlur.value = state.blurSize.toFixed(2);
    outBlur.textContent = state.blurSize.toFixed(2);
    slSamples.value = String(state.sampleCount);
    outSamples.textContent = state.sampleCount + ' 次';
    slMaxVel.value = state.maxVelocity.toFixed(2);
    outMaxVel.textContent = state.maxVelocity.toFixed(2);
    targetBtns.forEach(b => b.classList.toggle('active', b.dataset.target === state.targetKey));
  }

  // ---------------------------------------------------------------------------
  // Procedural textures & cached offscreen buffers
  // ---------------------------------------------------------------------------
  function makeStripeTexture(bg, stripe) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = stripe;
    for (let i = 0; i < 4; i++) g.fillRect(i * 32 + 6, 0, 14, 128);
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(0, 0, 128, 10);
    g.fillRect(0, 118, 128, 10);
    return new THREE.CanvasTexture(c);
  }

  function makeCheckerWallTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#1c222d';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#2f3746';
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 8; x++) {
        if ((x + y) % 2 === 0) g.fillRect(x * 32, y * 32, 32, 32);
      }
    }
    g.fillStyle = '#6da3b5';
    g.fillRect(46, 18, 8, 92);
    g.fillRect(124, 18, 8, 92);
    g.fillRect(202, 18, 8, 92);
    return new THREE.CanvasTexture(c);
  }

  const hatchTile = document.createElement('canvas');
  hatchTile.width = 12; hatchTile.height = 12;
  const hctx = hatchTile.getContext('2d');
  hctx.fillStyle = '#0c0e12';
  hctx.fillRect(0, 0, 12, 12);
  hctx.strokeStyle = '#202631';
  hctx.lineWidth = 2;
  hctx.beginPath();
  hctx.moveTo(-2, 12); hctx.lineTo(12, -2);
  hctx.moveTo(4, 14); hctx.lineTo(14, 4);
  hctx.stroke();

  const blurTmpCanvas = document.createElement('canvas');
  blurTmpCanvas.width = RT_W;
  blurTmpCanvas.height = RT_H;
  const blurTmpCtx = blurTmpCanvas.getContext('2d');
  const blurOutImg = blurTmpCtx.createImageData(RT_W, RT_H);

  // ---------------------------------------------------------------------------
  // Three.js Setup (Top Full-Width 3D Dual-Frustum Stage)
  // ---------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas: stageCanvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const mainScene = new THREE.Scene();
  const virtualScene = new THREE.Scene();
  virtualScene.background = new THREE.Color(0x090b0e);

  function addLights(sc) {
    sc.add(new THREE.AmbientLight(0xe2e8f0, 0.74));
    const dir = new THREE.DirectionalLight(0xfff5e4, 0.95);
    dir.position.set(4, 9, 6);
    sc.add(dir);
    const fill = new THREE.DirectionalLight(0x6bd4ff, 0.35);
    fill.position.set(-6, 4, 2);
    sc.add(fill);
  }
  addLights(mainScene);
  addLights(virtualScene);

  const nearMat = new THREE.MeshStandardMaterial({ map: makeStripeTexture('#e8643c', '#fff2df'), roughness: 0.42 });
  const midMat = new THREE.MeshStandardMaterial({ map: makeStripeTexture('#2487b8', '#d7f3ff'), roughness: 0.45 });
  const wallMat = new THREE.MeshStandardMaterial({ map: makeCheckerWallTexture(), roughness: 0.7 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x151921, roughness: 0.85 });

  const pickables = [];
  function populateWorld(sc, recordPickables) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 16), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -0.5);
    sc.add(floor);

    if (recordPickables) {
      const grid = new THREE.GridHelper(16, 16, 0x2e3645, 0x1b2029);
      grid.position.set(0, 0.01, -0.5);
      sc.add(grid);
    }

    const nearMesh = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.9, 0.9), nearMat);
    nearMesh.position.set(0.35, 0.95, 1.9);
    nearMesh.userData.pickKey = 'near';
    sc.add(nearMesh);

    const midMesh = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 1.1), midMat);
    midMesh.position.set(-1.35, 1.075, -0.6);
    midMesh.userData.pickKey = 'mid';
    sc.add(midMesh);

    const farWall = new THREE.Mesh(new THREE.BoxGeometry(11.5, 4.4, 0.3), wallMat);
    farWall.position.set(0, 2.2, -5.1);
    farWall.userData.pickKey = 'far';
    sc.add(farWall);

    if (recordPickables) pickables.push(nearMesh, midMesh, farWall);
  }
  populateWorld(mainScene, true);
  populateWorld(virtualScene, false);

  const rtColor = new THREE.WebGLRenderTarget(RT_W, RT_H, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const rtDepth = new THREE.WebGLRenderTarget(RT_W, RT_H, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });

  const depthPackMat = new THREE.ShaderMaterial({
    vertexShader: `
      varying float vClipZ;
      varying float vClipW;
      void main() {
        vec4 cs = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vClipZ = cs.z;
        vClipW = cs.w;
        gl_Position = cs;
      }
    `,
    fragmentShader: `
      varying float vClipZ;
      varying float vClipW;
      void main() {
        float d = clamp((vClipZ / vClipW) * 0.5 + 0.5, 0.0, 1.0);
        float hi = floor(d * 255.0) / 255.0;
        float lo = fract(d * 255.0);
        gl_FragColor = vec4(hi, lo, 0.0, 1.0);
      }
    `
  });

  const colorPixels = new Uint8Array(RT_W * RT_H * 4);
  const depthPixels = new Uint8Array(RT_W * RT_H * 4);

  const nearPlaneCanvas = document.createElement('canvas');
  nearPlaneCanvas.width = RT_W;
  nearPlaneCanvas.height = RT_H;
  const nearPlaneCtx = nearPlaneCanvas.getContext('2d');
  const nearPlaneTex = new THREE.CanvasTexture(nearPlaneCanvas);

  const currVirtCam = new THREE.PerspectiveCamera(CAM_FOV, CAM_ASPECT, CAM_NEAR, CAM_FAR);
  const prevVirtCam = new THREE.PerspectiveCamera(CAM_FOV, CAM_ASPECT, CAM_NEAR, CAM_FAR);

  function createCameraRig(colorHex, withScreenTex) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.22, 0.42),
      new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex, emissiveIntensity: 0.25, roughness: 0.35 })
    );
    group.add(body);

    const halfH = Math.tan(THREE.MathUtils.degToRad(CAM_FOV * 0.5)) * CAM_NEAR;
    const halfW = halfH * CAM_ASPECT;
    const zN = -CAM_NEAR;

    const pts = [
      0, 0, 0, -halfW, -halfH, zN,
      0, 0, 0,  halfW, -halfH, zN,
      0, 0, 0,  halfW,  halfH, zN,
      0, 0, 0, -halfW,  halfH, zN,
      -halfW, -halfH, zN,  halfW, -halfH, zN,
       halfW, -halfH, zN,  halfW,  halfH, zN,
       halfW,  halfH, zN, -halfW,  halfH, zN,
      -halfW,  halfH, zN, -halfW, -halfH, zN
    ];
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    group.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 })));

    const screenGeo = new THREE.PlaneGeometry(halfW * 2, halfH * 2);
    const screenMat = withScreenTex
      ? new THREE.MeshBasicMaterial({ map: nearPlaneTex, transparent: true, opacity: 0.88, side: THREE.DoubleSide })
      : new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false });
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.set(0, 0, zN);
    group.add(screen);

    group.userData = { halfW, halfH, zN };
    mainScene.add(group);
    return group;
  }

  const currRig = createCameraRig(0x38bdf8, true);
  const prevRig = createCameraRig(0xf59e0b, false);

  function makeLine(colorHex, dashed) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3));
    const mat = dashed
      ? new THREE.LineDashedMaterial({ color: colorHex, dashSize: 0.18, gapSize: 0.12 })
      : new THREE.LineBasicMaterial({ color: colorHex });
    const line = new THREE.Line(geo, mat);
    mainScene.add(line);
    return line;
  }
  function setLinePts(line, a, b) {
    const attr = line.geometry.attributes.position;
    attr.setXYZ(0, a.x, a.y, a.z);
    attr.setXYZ(1, b.x, b.y, b.z);
    attr.needsUpdate = true;
    if (line.material.isLineDashedMaterial) line.computeLineDistances();
  }

  const currRayLine = makeLine(0x38bdf8, false);
  const prevRayLine = makeLine(0xf59e0b, false);
  const camMoveLine = makeLine(0xffffff, false);
  const velOnPlaneLine = makeLine(0xf87171, false);
  const badDLinkLine = makeLine(0xf87171, true);

  function makeMarker(radius, colorHex) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 18, 14),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    mainScene.add(m);
    return m;
  }

  const nailMarker = makeMarker(0.11, 0xfbbf24);
  const badDMarker = makeMarker(0.10, 0xf87171);
  const currUvMarker = makeMarker(0.048, 0x38bdf8);
  const prevUvMarker = makeMarker(0.048, 0xf59e0b);
  const prevOnCurrMarker = makeMarker(0.042, 0xf59e0b);

  const sampleMarkers = [];
  for (let i = 0; i < 9; i++) {
    const m = makeMarker(0.036, i === 0 ? 0x38bdf8 : 0xf87171);
    m.visible = false;
    sampleMarkers.push(m);
  }

  function createTag(text, color) {
    const el = document.createElement('div');
    el.className = 'tag3d';
    el.style.color = color;
    el.textContent = text;
    labelsOverlay.appendChild(el);
    return el;
  }
  const tagCurrCam = createTag('当前相机', '#38bdf8');
  const tagPrevCam = createTag('上一帧相机', '#f59e0b');
  const tagWorldPos = createTag('worldPos (W)', '#fbbf24');
  const tagBadD = createTag('未除 D.w 的错位点 D', '#ef4444');
  const tagCurrUV = createTag('viewportUV', '#38bdf8');
  const tagPrevUV = createTag('prevUV', '#f59e0b');

  const obsCam = new THREE.PerspectiveCamera(40, 2.0, 0.1, 80);
  const orbit = {
    yaw: 0.58,
    pitch: 0.34,
    dist: 10.6,
    target: new THREE.Vector3(0.2, 1.25, 1.35),
    dragging: false,
    moved: false,
    lastX: 0,
    lastY: 0
  };

  function updateObsCamera() {
    const cp = Math.cos(orbit.pitch);
    obsCam.position.set(
      orbit.target.x + orbit.dist * cp * Math.sin(orbit.yaw),
      orbit.target.y + orbit.dist * Math.sin(orbit.pitch),
      orbit.target.z + orbit.dist * cp * Math.cos(orbit.yaw)
    );
    obsCam.lookAt(orbit.target);
  }

  function setCameraViewPreset(view) {
    state.camView = view;
    if (view === 'iso') {
      orbit.yaw = 0.58; orbit.pitch = 0.34; orbit.dist = 10.6;
      orbit.target.set(0.2, 1.25, 1.35);
    } else if (view === 'top') {
      orbit.yaw = 0.0; orbit.pitch = 1.46; orbit.dist = 14.2;
      orbit.target.set(0.0, 1.0, 0.4);
    } else if (view === 'back') {
      orbit.yaw = 0.16; orbit.pitch = 0.22; orbit.dist = 7.4;
      orbit.target.set(state.camDx * 0.5, 1.3, 2.3);
    }
    viewBtns.forEach(b => b.classList.toggle('active', b.dataset.camview === view));
    updateObsCamera();
  }

  const raycaster = new THREE.Raycaster();
  stageCanvas.addEventListener('pointerdown', e => {
    orbit.dragging = true;
    orbit.moved = false;
    orbit.lastX = e.clientX;
    orbit.lastY = e.clientY;
    stageCanvas.setPointerCapture(e.pointerId);
  });
  stageCanvas.addEventListener('pointermove', e => {
    if (!orbit.dragging) return;
    const dx = e.clientX - orbit.lastX;
    const dy = e.clientY - orbit.lastY;
    if (Math.hypot(dx, dy) > 3) orbit.moved = true;
    orbit.lastX = e.clientX;
    orbit.lastY = e.clientY;
    orbit.yaw -= dx * 0.007;
    orbit.pitch = Math.max(0.08, Math.min(1.52, orbit.pitch + dy * 0.007));
    updateObsCamera();
  });
  stageCanvas.addEventListener('pointerup', e => {
    if (!orbit.dragging) return;
    orbit.dragging = false;
    if (!orbit.moved) {
      const rect = stageCanvas.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera({ x: ndcX, y: ndcY }, obsCam);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const key = hits[0].object.userData.pickKey || 'near';
        const testNdc = pt.clone().project(currVirtCam);
        if (Math.abs(testNdc.x) <= 0.96 && Math.abs(testNdc.y) <= 0.96) {
          state.hitWS.copy(pt);
          state.targetKey = key;
          targetBtns.forEach(b => b.classList.toggle('active', b.dataset.target === key));
          recomputeAndDraw();
        }
      }
    }
  });
  stageCanvas.addEventListener('wheel', e => {
    e.preventDefault();
    orbit.dist = Math.max(5.5, Math.min(22, orbit.dist + e.deltaY * 0.01));
    updateObsCamera();
  }, { passive: false });

  // ---------------------------------------------------------------------------
  // Virtual Screen & Motion Blur Rendering
  // ---------------------------------------------------------------------------
  function uvToNearPlaneWorld(rig, u, v) {
    const { halfW, halfH, zN } = rig.userData;
    return new THREE.Vector3((u * 2 - 1) * halfW, (v * 2 - 1) * halfH, zN).applyMatrix4(rig.matrixWorld);
  }

  function sampleVirtualRGB(u, v) {
    const x = Math.max(0, Math.min(RT_W - 1, Math.round(u * (RT_W - 1))));
    const y = Math.max(0, Math.min(RT_H - 1, Math.round(v * (RT_H - 1))));
    const idx = (y * RT_W + x) * 4;
    return [colorPixels[idx], colorPixels[idx + 1], colorPixels[idx + 2]];
  }

  function renderVirtualTargetsAndBlur(currVPInv, prevVP) {
    renderer.setRenderTarget(rtColor);
    renderer.render(virtualScene, currVirtCam);
    renderer.readRenderTargetPixels(rtColor, 0, 0, RT_W, RT_H, colorPixels);

    virtualScene.overrideMaterial = depthPackMat;
    renderer.setRenderTarget(rtDepth);
    renderer.render(virtualScene, currVirtCam);
    renderer.readRenderTargetPixels(rtDepth, 0, 0, RT_W, RT_H, depthPixels);
    virtualScene.overrideMaterial = null;
    renderer.setRenderTarget(null);

    const npImg = nearPlaneCtx.createImageData(RT_W, RT_H);
    const dst = npImg.data;
    for (let y = 0; y < RT_H; y++) {
      const srcY = RT_H - 1 - y;
      for (let x = 0; x < RT_W; x++) {
        const si = (srcY * RT_W + x) * 4;
        const di = (y * RT_W + x) * 4;
        dst[di] = colorPixels[si];
        dst[di + 1] = colorPixels[si + 1];
        dst[di + 2] = colorPixels[si + 2];
        dst[di + 3] = 255;
      }
    }
    nearPlaneCtx.putImageData(npImg, 0, 0);
    nearPlaneTex.needsUpdate = true;

    const outW = blurCanvas.width;
    const outH = blurCanvas.height;
    const od = blurOutImg.data;

    const invE = currVPInv.elements;
    const prevE = prevVP.elements;
    const N = state.sampleCount;
    const blurSize = state.blurSize;
    const maxV = state.maxVelocity;
    const scale = state.blitScale;
    const useVelClamp = state.velClampEnabled;
    const useUvClamp = state.clampEnabled;

    for (let y = 0; y < RT_H; y++) {
      const v = (y + 0.5) / RT_H;
      const ndcY = v * 2 - 1;
      const canvasRow = (RT_H - 1 - y) * RT_W;

      for (let x = 0; x < RT_W; x++) {
        const u = (x + 0.5) / RT_W;
        const ndcX = u * 2 - 1;
        const pIdx = (y * RT_W + x) * 4;

        const d01 = (depthPixels[pIdx] + depthPixels[pIdx + 1] / 255.0) / 255.0;
        const ndcZ = d01 * 2 - 1;

        const dx = invE[0] * ndcX + invE[4] * ndcY + invE[8] * ndcZ + invE[12];
        const dy = invE[1] * ndcX + invE[5] * ndcY + invE[9] * ndcZ + invE[13];
        const dz = invE[2] * ndcX + invE[6] * ndcY + invE[10] * ndcZ + invE[14];
        const dw = invE[3] * ndcX + invE[7] * ndcY + invE[11] * ndcZ + invE[15];
        const invW = 1.0 / dw;
        const wx = dx * invW, wy = dy * invW, wz = dz * invW;

        const px = prevE[0] * wx + prevE[4] * wy + prevE[8] * wz + prevE[12];
        const py = prevE[1] * wx + prevE[5] * wy + prevE[9] * wz + prevE[13];
        const pw = prevE[3] * wx + prevE[7] * wy + prevE[11] * wz + prevE[15];
        const prevU = (px / pw) * 0.5 + 0.5;
        const prevV = (py / pw) * 0.5 + 0.5;

        let vx = u - prevU;
        let vy = v - prevV;
        const spd = Math.hypot(vx, vy);
        if (useVelClamp && spd > maxV) {
          const s = maxV / spd;
          vx *= s; vy *= s;
        }

        const stepTexU = (2.0 * vx * scale * blurSize) / (N - 1);
        const stepTexV = (2.0 * vy * scale * blurSize) / (N - 1);

        let sr = 0, sg = 0, sb = 0;
        let su = u * scale, sv = v * scale;
        for (let k = 0; k < N; k++) {
          let readU = su, readV = sv;
          if (useUvClamp) {
            readU = Math.max(0, Math.min(scale, readU));
            readV = Math.max(0, Math.min(scale, readV));
            const sx = Math.max(0, Math.min(RT_W - 1, Math.floor((readU / scale) * RT_W)));
            const sy = Math.max(0, Math.min(RT_H - 1, Math.floor((readV / scale) * RT_H)));
            const so = (sy * RT_W + sx) * 4;
            sr += colorPixels[so]; sg += colorPixels[so + 1]; sb += colorPixels[so + 2];
          } else {
            readU = Math.max(0, Math.min(1, readU));
            readV = Math.max(0, Math.min(1, readV));
            if (readU <= scale && readV <= scale) {
              const sx = Math.max(0, Math.min(RT_W - 1, Math.floor((readU / scale) * RT_W)));
              const sy = Math.max(0, Math.min(RT_H - 1, Math.floor((readV / scale) * RT_H)));
              const so = (sy * RT_W + sx) * 4;
              sr += colorPixels[so]; sg += colorPixels[so + 1]; sb += colorPixels[so + 2];
            }
          }
          su += stepTexU;
          sv += stepTexV;
        }

        const di = (canvasRow + x) * 4;
        od[di] = Math.round(sr / N);
        od[di + 1] = Math.round(sg / N);
        od[di + 2] = Math.round(sb / N);
        od[di + 3] = 255;
      }
    }
    blurTmpCtx.putImageData(blurOutImg, 0, 0);
    ctxBlur.clearRect(0, 0, outW, outH);
    ctxBlur.drawImage(blurTmpCanvas, 0, 0, outW, outH);
  }

  function drawUvInspector(trace) {
    const w = uvCanvas.width, h = uvCanvas.height;
    ctxUv.clearRect(0, 0, w, h);
    ctxUv.drawImage(nearPlaneCanvas, 0, 0, w, h);
    ctxUv.fillStyle = 'rgba(7, 22, 25, 0.28)';
    ctxUv.fillRect(0, 0, w, h);

    const toPx = (u, v) => [u * w, (1 - v) * h];
    const [cx, cy] = toPx(trace.uv.x, trace.uv.y);
    const [px, py] = toPx(trace.prevUV.x, trace.prevUV.y);

    if (state.step >= 1) {
      ctxUv.strokeStyle = 'rgba(255, 173, 66, 0.85)';
      ctxUv.setLineDash([4, 3]);
      ctxUv.lineWidth = 1.6;
      ctxUv.beginPath(); ctxUv.moveTo(px, py); ctxUv.lineTo(cx, cy); ctxUv.stroke();
      ctxUv.setLineDash([]);

      ctxUv.fillStyle = '#f59e0b';
      ctxUv.beginPath(); ctxUv.arc(px, py, 5, 0, Math.PI * 2); ctxUv.fill();
      ctxUv.strokeStyle = '#090b0e'; ctxUv.lineWidth = 1.5; ctxUv.stroke();
    }

    if (state.step >= 2) {
      ctxUv.strokeStyle = trace.overSpeed ? '#f87171' : 'rgba(248, 113, 113, 0.55)';
      ctxUv.setLineDash([4, 4]);
      ctxUv.lineWidth = 1.5;
      ctxUv.beginPath();
      ctxUv.ellipse(cx, cy, state.maxVelocity * w, state.maxVelocity * h, 0, 0, Math.PI * 2);
      ctxUv.stroke();
      ctxUv.setLineDash([]);

      if (trace.overSpeed && state.velClampEnabled) {
        const [rxEnd, ryEnd] = toPx(trace.uv.x + trace.rawVel.x, trace.uv.y + trace.rawVel.y);
        ctxUv.strokeStyle = 'rgba(248, 113, 113, 0.45)';
        ctxUv.setLineDash([3, 3]);
        ctxUv.lineWidth = 1.6;
        ctxUv.beginPath(); ctxUv.moveTo(cx, cy); ctxUv.lineTo(rxEnd, ryEnd); ctxUv.stroke();
        ctxUv.setLineDash([]);
      }

      const [vxEnd, vyEnd] = toPx(trace.uv.x + trace.vel.x, trace.uv.y + trace.vel.y);
      ctxUv.strokeStyle = '#f87171';
      ctxUv.lineWidth = 2.4;
      ctxUv.beginPath(); ctxUv.moveTo(cx, cy); ctxUv.lineTo(vxEnd, vyEnd); ctxUv.stroke();
    }

    if (state.step >= 3) {
      ctxUv.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctxUv.lineWidth = 2;
      ctxUv.beginPath();
      trace.samples.forEach((s, i) => {
        const [sx, sy] = toPx(s.vpU, s.vpV);
        if (i === 0) ctxUv.moveTo(sx, sy); else ctxUv.lineTo(sx, sy);
      });
      ctxUv.stroke();

      trace.samples.forEach((s, i) => {
        const [sx, sy] = toPx(s.vpU, s.vpV);
        ctxUv.fillStyle = i === 0 ? '#38bdf8' : (s.inBlackPad ? '#ef4444' : '#fbbf24');
        ctxUv.beginPath(); ctxUv.arc(sx, sy, i === 0 ? 5.5 : 4.2, 0, Math.PI * 2); ctxUv.fill();
        ctxUv.strokeStyle = '#090b0e'; ctxUv.lineWidth = 1.3; ctxUv.stroke();
      });
    }

    ctxUv.fillStyle = '#38bdf8';
    ctxUv.beginPath(); ctxUv.arc(cx, cy, 5.5, 0, Math.PI * 2); ctxUv.fill();
    ctxUv.strokeStyle = '#090b0e'; ctxUv.lineWidth = 1.6; ctxUv.stroke();

    ctxUv.font = 'bold 11.5px "Cascadia Mono", Consolas, monospace';
    ctxUv.fillStyle = '#38bdf8';
    ctxUv.fillText(`curr (${trace.uv.x.toFixed(2)}, ${trace.uv.y.toFixed(2)})`, 9, 17);
    if (state.step >= 1) {
      ctxUv.fillStyle = '#f59e0b';
      ctxUv.fillText(`prev (${trace.prevUV.x.toFixed(2)}, ${trace.prevUV.y.toFixed(2)})`, 9, 33);
    }
    if (state.step >= 2) {
      ctxUv.fillStyle = '#f87171';
      ctxUv.fillText(`vel  (${trace.vel.x >= 0 ? '+' : ''}${trace.vel.x.toFixed(3)}, ${trace.vel.y >= 0 ? '+' : ''}${trace.vel.y.toFixed(3)})`, 9, 49);
    }
  }

  // ---------------------------------------------------------------------------
  // Dedicated Per-Step Visual Mechanism Canvas (920px wide HiDPI!)
  // ---------------------------------------------------------------------------
  function setupMechCanvas(h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(MECH_W * dpr);
    const th = Math.round(h * dpr);
    if (mechCanvas.width !== tw || mechCanvas.height !== th) {
      mechCanvas.width = tw;
      mechCanvas.height = th;
    }
    mechCanvas.style.aspectRatio = `${MECH_W} / ${h}`;
    ctxMech.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctxMech.fillStyle = '#090b0e';
    ctxMech.fillRect(0, 0, MECH_W, h);
    return ctxMech;
  }

  function drawPill(ctx, cx, cy, text, bg, fg, border, maxW, maxH) {
    ctx.save();
    ctx.font = 'bold 11.5px "Microsoft YaHei UI", "Cascadia Mono", sans-serif';
    const w = ctx.measureText(text).width + 16;
    const h = 22;
    const x = Math.max(8, Math.min((maxW || MECH_W) - w - 8, cx - w / 2));
    const y = Math.max(8, Math.min((maxH || 320) - h - 8, cy - h / 2));
    ctx.fillStyle = bg;
    ctx.strokeStyle = border || 'transparent';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.fill();
    if (border) ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
    ctx.restore();
  }

  function drawArrowHead(g, tx, ty, angle, color, size) {
    const s = size || 8;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(tx - s * Math.cos(angle - 0.42), ty - s * Math.sin(angle - 0.42));
    g.lineTo(tx - s * Math.cos(angle + 0.42), ty - s * Math.sin(angle + 0.42));
    g.closePath();
    g.fill();
  }

  // Step 1 Visual: Homogeneous Scale Ruler (W -> D = W/w_c -> W = D/D.w)
  function drawStep1Mechanism(trace) {
    const H = STEPS[0].mechHeight;
    const g = setupMechCanvas(H);

    const wc = trace.hitClip.w;
    const dw = trace.D.w;
    const ratio = Math.max(0.06, Math.min(0.86, 1.0 / wc));
    const errDist = trace.worldPos.distanceTo(trace.badDPos);

    // Left panel: Origin-to-W radial scale bar showing shrinkage D = W / w_c
    const lx = 24, ly = 20, lw = 456, lh = H - 40;
    g.fillStyle = 'rgba(255,255,255,0.03)';
    g.strokeStyle = '#252b36';
    g.lineWidth = 1.1;
    g.beginPath(); g.roundRect(lx, ly, lw, lh, 10); g.fill(); g.stroke();

    g.fillStyle = '#eceff4';
    g.font = 'bold 13px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('空间位置对比：原点 O → 错位点 D → 真实点 W', lx + 16, ly + 26);

    const axisY = ly + 128;
    const ox = lx + 46;
    const wx = lx + lw - 52;
    const span = wx - ox;
    const dx = ox + span * ratio;

    // Axis track
    g.strokeStyle = '#333d4e';
    g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(ox, axisY); g.lineTo(wx, axisY); g.stroke();

    // Ticks
    g.fillStyle = '#828d9e';
    g.beginPath(); g.arc(ox, axisY, 5, 0, Math.PI * 2); g.fill();
    g.font = 'bold 11.5px "Cascadia Mono", monospace';
    g.textAlign = 'center';
    g.fillText('O (0,0,0)', ox, axisY + 24);

    // Highlighted shrunk segment O -> D
    g.strokeStyle = state.showBadD ? '#f87171' : '#38bdf8';
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(ox, axisY); g.lineTo(dx, axisY); g.stroke();

    // Dashed missing distance D -> W
    g.strokeStyle = state.showBadD ? 'rgba(248, 113, 113, 0.72)' : 'rgba(56, 189, 248, 0.55)';
    g.setLineDash([6, 4]);
    g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(dx, axisY); g.lineTo(wx, axisY); g.stroke();
    g.setLineDash([]);

    // Restoration arc D -> W (÷ D.w)
    const arcMidX = (dx + wx) * 0.5;
    const arcTopY = axisY - 56;
    g.strokeStyle = '#38bdf8';
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(dx, axisY - 10);
    g.quadraticCurveTo(arcMidX, arcTopY, wx - 6, axisY - 11);
    g.stroke();
    const angR = Math.atan2((axisY - 11) - arcTopY, (wx - 6) - arcMidX);
    drawArrowHead(g, wx - 6, axisY - 11, angR, '#38bdf8', 8);

    drawPill(g, arcMidX, arcTopY - 4, `÷ D.w (${dw.toFixed(3)}) = ×${wc.toFixed(2)} 弹回真位`, '#111824', '#38bdf8', '#38bdf8', MECH_W, H);

    // Point D (red hollow/solid)
    g.fillStyle = state.showBadD ? '#f87171' : '#090b0e';
    g.strokeStyle = '#f87171';
    g.lineWidth = 2.2;
    g.beginPath(); g.arc(dx, axisY, 7, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#fca5a5';
    g.font = 'bold 11.5px "Cascadia Mono", monospace';
    g.textAlign = 'center';
    g.fillText(`D (缩为 1/${wc.toFixed(2)})`, Math.max(ox + 48, dx), axisY + 24);

    // Point W (gold solid)
    g.fillStyle = '#fbbf24';
    g.strokeStyle = '#090b0e';
    g.lineWidth = 2;
    g.beginPath(); g.arc(wx, axisY, 8.5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#fbbf24';
    g.fillText('真实点 W', wx, axisY + 24);

    // Bottom comparison callout inside left panel
    const by = ly + lh - 58;
    g.fillStyle = state.showBadD ? 'rgba(248, 113, 113, 0.14)' : 'rgba(56, 189, 248, 0.10)';
    g.strokeStyle = state.showBadD ? 'rgba(248, 113, 113, 0.5)' : 'rgba(56, 189, 248, 0.35)';
    g.lineWidth = 1.1;
    g.beginPath(); g.roundRect(lx + 14, by, lw - 28, 44, 8); g.fill(); g.stroke();

    g.textAlign = 'left';
    g.font = 'bold 12px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = state.showBadD ? '#fca5a5' : '#38bdf8';
    g.fillText(
      state.showBadD
        ? `若忘除 D.w：点被压扁向原点，偏差高达 ${errDist.toFixed(2)} m！`
        : `已除 D.w：缩扁坐标精准复原至 W = (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)})`,
      lx + 26, by + 20
    );
    g.font = '11px "Cascadia Mono", monospace';
    g.fillStyle = '#c2cad6';
    g.fillText(
      `D.xyz = (${s3(trace.D.x)}, ${s3(trace.D.y)}, ${s3(trace.D.z)})   →   W = (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)})`,
      lx + 26, by + 36
    );

    // Right panel: 4-slot homogeneous tracker showing the 4th component (w)
    const rx = 500, ry = 20, rw = 396, rh = H - 40;
    g.fillStyle = 'rgba(255,255,255,0.03)';
    g.strokeStyle = '#252b36';
    g.lineWidth = 1.1;
    g.beginPath(); g.roundRect(rx, ry, rw, rh, 10); g.fill(); g.stroke();

    g.fillStyle = '#eceff4';
    g.font = 'bold 13px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('盯住第 4 格（齐次分量 w）的变化轨迹', rx + 16, ry + 26);

    const rows = [
      { tag: 'C = M_VP·W', vals: [s2(trace.hitClip.x), s2(trace.hitClip.y), s2(trace.hitClip.z)], wVal: wc.toFixed(2), wNote: 'w_c', hi: '#f59e0b' },
      { tag: 'H = C ÷ w_c', vals: [s2(trace.H.x), s2(trace.H.y), s2(trace.H.z)], wVal: '1.000', wNote: '归一', hi: '#828d9e' },
      { tag: 'D = InvVP·H', vals: [s2(trace.D.x), s2(trace.D.y), s2(trace.D.z)], wVal: dw.toFixed(3), wNote: '1/w_c!', hi: '#f87171' },
      { tag: 'W = D ÷ D.w', vals: [s2(trace.worldPos.x), s2(trace.worldPos.y), s2(trace.worldPos.z)], wVal: '1.000', wNote: '复原', hi: '#38bdf8' }
    ];

    rows.forEach((r, idx) => {
      const y = ry + 48 + idx * 46;
      g.fillStyle = '#c2cad6';
      g.font = 'bold 11.5px "Cascadia Mono", monospace';
      g.textAlign = 'left';
      g.fillText(r.tag, rx + 16, y + 20);

      // 3 xyz cells
      const startX = rx + 114;
      const cellW = 58, cellH = 30, gap = 5;
      r.vals.forEach((v, c) => {
        const cx = startX + c * (cellW + gap);
        g.fillStyle = 'rgba(255,255,255,0.05)';
        g.strokeStyle = '#2a313e';
        g.lineWidth = 1;
        g.beginPath(); g.roundRect(cx, y + 2, cellW, cellH, 5); g.fill(); g.stroke();
        g.fillStyle = '#d7dde6';
        g.font = '11.5px "Cascadia Mono", monospace';
        g.textAlign = 'center';
        g.fillText(v, cx + cellW / 2, y + 21);
      });

      // Highlighted 4th slot (w)
      const wxCell = startX + 3 * (cellW + gap) + 4;
      const wCellW = 84;
      g.fillStyle = idx === 2 ? 'rgba(248, 113, 113, 0.22)' : (idx === 3 ? 'rgba(56, 189, 248, 0.20)' : 'rgba(255, 173, 66, 0.14)');
      g.strokeStyle = r.hi;
      g.lineWidth = idx >= 2 ? 1.8 : 1.1;
      g.beginPath(); g.roundRect(wxCell, y + 2, wCellW, cellH, 5); g.fill(); g.stroke();

      g.fillStyle = r.hi;
      g.font = 'bold 12px "Cascadia Mono", monospace';
      g.textAlign = 'center';
      g.fillText(r.wVal, wxCell + wCellW / 2, y + 16);
      g.font = '10px "Microsoft YaHei UI", sans-serif';
      g.fillText(r.wNote, wxCell + wCellW / 2, y + 28);
    });
  }

  // Step 2 Visual: Top-Down XZ Dual-Camera Parallax Diagram (Near vs Far comparison!)
  function drawStep2Mechanism(trace) {
    const H = STEPS[1].mechHeight;
    const g = setupMechCanvas(H);

    // Reference contrast point: compare near vs far!
    const refKey = state.targetKey === 'far' ? 'near' : 'far';
    const refPt = TARGET_PRESETS[refKey].point;
    const refCurrClip = new THREE.Vector4(refPt.x, refPt.y, refPt.z, 1).applyMatrix4(trace.currVP);
    const refPrevClip = new THREE.Vector4(refPt.x, refPt.y, refPt.z, 1).applyMatrix4(trace.prevVP);
    const refCurrU = (refCurrClip.x / refCurrClip.w) * 0.5 + 0.5;
    const refPrevU = (refPrevClip.x / refPrevClip.w) * 0.5 + 0.5;
    const refDu = Math.abs(refCurrU - refPrevU);
    const curDu = Math.abs(trace.uv.x - trace.prevUV.x);

    // Left panel: Top-down XZ diagram
    const lx = 24, ly = 18, lw = 532, lh = H - 36;
    g.fillStyle = 'rgba(255,255,255,0.03)';
    g.strokeStyle = '#252b36';
    g.lineWidth = 1.1;
    g.beginPath(); g.roundRect(lx, ly, lw, lh, 10); g.fill(); g.stroke();

    // Map world X in [-3.4, 3.4] -> [lx+26, lx+lw-26], Z in [-5.8, 6.0] -> [ly+26, ly+lh-24]
    const mapX = x => lx + lw * 0.5 + (x / 3.5) * (lw * 0.43);
    const mapZ = z => ly + 30 + ((z - (-5.8)) / (6.0 - (-5.8))) * (lh - 56);

    // Subtle depth grid lines
    g.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    g.lineWidth = 1;
    [-4, -1, 2, 5.2].forEach(z => {
      const py = mapZ(z);
      g.beginPath(); g.moveTo(lx + 14, py); g.lineTo(lx + lw - 14, py); g.stroke();
    });

    g.fillStyle = '#eceff4';
    g.font = 'bold 12.5px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('俯视 XZ 平面：双相机看同一个静止世界点 W', lx + 14, ly + 22);

    const prevCamX = mapX(0), prevCamY = mapZ(CAM_Z);
    const currCamX = mapX(state.camDx), currCamY = mapZ(CAM_Z);
    const nearPlaneY = mapZ(CAM_Z - CAM_NEAR);

    // Frustum near-plane bars
    const halfSpanPx = (Math.tan(THREE.MathUtils.degToRad(CAM_FOV * 0.5)) * CAM_NEAR * CAM_ASPECT / 3.5) * (lw * 0.43);

    // Previous camera frustum
    g.strokeStyle = 'rgba(255, 173, 66, 0.35)';
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(prevCamX, prevCamY); g.lineTo(prevCamX - halfSpanPx, nearPlaneY);
    g.moveTo(prevCamX, prevCamY); g.lineTo(prevCamX + halfSpanPx, nearPlaneY);
    g.stroke();
    g.strokeStyle = '#f59e0b';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(prevCamX - halfSpanPx, nearPlaneY); g.lineTo(prevCamX + halfSpanPx, nearPlaneY); g.stroke();

    // Current camera frustum
    g.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(currCamX, currCamY); g.lineTo(currCamX - halfSpanPx, nearPlaneY);
    g.moveTo(currCamX, currCamY); g.lineTo(currCamX + halfSpanPx, nearPlaneY);
    g.stroke();
    g.strokeStyle = '#38bdf8';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(currCamX - halfSpanPx, nearPlaneY); g.lineTo(currCamX + halfSpanPx, nearPlaneY); g.stroke();

    // Ghost reference object rays (subtle dashed)
    const rxPx = mapX(refPt.x), rzPx = mapZ(refPt.z);
    g.strokeStyle = 'rgba(180, 210, 215, 0.25)';
    g.setLineDash([4, 4]);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(prevCamX, prevCamY); g.lineTo(rxPx, rzPx);
    g.moveTo(currCamX, currCamY); g.lineTo(rxPx, rzPx);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(180, 210, 215, 0.45)';
    g.beginPath(); g.arc(rxPx, rzPx, 5, 0, Math.PI * 2); g.fill();
    g.font = '10.5px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = '#828d9e';
    g.textAlign = 'left';
    g.fillText(`对照：${TARGET_PRESETS[refKey].label}`, rxPx + 9, rzPx + 4);

    // Active target W rays
    const wxPx = mapX(trace.worldPos.x), wzPx = mapZ(trace.worldPos.z);
    g.strokeStyle = '#f59e0b';
    g.lineWidth = 2.1;
    g.beginPath(); g.moveTo(prevCamX, prevCamY); g.lineTo(wxPx, wzPx); g.stroke();

    g.strokeStyle = '#38bdf8';
    g.lineWidth = 2.1;
    g.beginPath(); g.moveTo(currCamX, currCamY); g.lineTo(wxPx, wzPx); g.stroke();

    // Camera move arrow ΔX
    if (Math.abs(state.camDx) > 0.05) {
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(prevCamX, prevCamY); g.lineTo(currCamX, currCamY); g.stroke();
      const ang = Math.atan2(0, currCamX - prevCamX);
      drawArrowHead(g, currCamX - Math.sign(currCamX - prevCamX) * 7, currCamY, ang, '#ffffff', 7);
    }

    // Camera dots & labels
    g.fillStyle = '#f59e0b';
    g.beginPath(); g.arc(prevCamX, prevCamY, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#38bdf8';
    g.beginPath(); g.arc(currCamX, currCamY, 6, 0, Math.PI * 2); g.fill();

    g.font = 'bold 11px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'center';
    g.fillStyle = '#f59e0b';
    g.fillText('上一帧相机', prevCamX - (state.camDx >= 0 ? 28 : -28), prevCamY + 18);
    g.fillStyle = '#38bdf8';
    g.fillText('当前相机', currCamX + (state.camDx >= 0 ? 28 : -28), currCamY + 18);

    // Active worldPos W marker
    g.fillStyle = '#fbbf24';
    g.strokeStyle = '#090b0e';
    g.lineWidth = 2;
    g.beginPath(); g.arc(wxPx, wzPx, 7.5, 0, Math.PI * 2); g.fill(); g.stroke();
    drawPill(g, wxPx, wzPx - 20, `W (w_p=${trace.prevCS.w.toFixed(2)}m)`, 'rgba(7,22,25,0.92)', '#fbbf24', '#fbbf24', lx + lw, H);

    // Right panel: Near vs Far Δu comparison bars
    const rx = 576, ry = 18, rw = 320, rh = H - 36;
    g.fillStyle = 'rgba(255,255,255,0.03)';
    g.strokeStyle = '#252b36';
    g.lineWidth = 1.1;
    g.beginPath(); g.roundRect(rx, ry, rw, rh, 10); g.fill(); g.stroke();

    g.fillStyle = '#eceff4';
    g.font = 'bold 13px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('透视除法 ÷ P_prev.w 的近远视差对比', rx + 16, ry + 26);

    const maxBar = Math.max(0.28, curDu, refDu);
    const barW = rw - 36;
    const tName = TARGET_PRESETS[state.targetKey]?.label || '当前点';
    const cmpItems = [
      {
        title: `当前点 · ${tName}`,
        wp: trace.prevCS.w,
        du: curDu,
        color: '#fbbf24',
        sub: `curr ${trace.uv.x.toFixed(3)} → prev ${trace.prevUV.x.toFixed(3)}`
      },
      {
        title: `对照点 · ${TARGET_PRESETS[refKey].label}`,
        wp: refPrevClip.w,
        du: refDu,
        color: '#828d9e',
        sub: `curr ${refCurrU.toFixed(3)} → prev ${refPrevU.toFixed(3)}`
      }
    ];

    cmpItems.forEach((it, idx) => {
      const y = ry + 48 + idx * 82;
      g.fillStyle = it.color;
      g.font = 'bold 12px "Microsoft YaHei UI", sans-serif';
      g.fillText(it.title, rx + 18, y + 12);

      g.textAlign = 'right';
      g.font = 'bold 11.5px "Cascadia Mono", monospace';
      g.fillText(`w_p = ${it.wp.toFixed(2)}m`, rx + rw - 18, y + 12);

      // Bar background
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.beginPath(); g.roundRect(rx + 18, y + 20, barW, 20, 5); g.fill();

      const fillW = Math.max(4, Math.min(barW, (it.du / maxBar) * barW));
      g.fillStyle = it.color;
      g.beginPath(); g.roundRect(rx + 18, y + 20, fillW, 20, 5); g.fill();

      g.textAlign = 'left';
      g.fillStyle = '#c2cad6';
      g.font = '10.5px "Cascadia Mono", monospace';
      g.fillText(`|Δu| = ${it.du.toFixed(3)} · ${it.sub}`, rx + 18, y + 56);
    });

    const ratioTxt = refDu > 0.0005 && curDu > 0.0005
      ? (curDu >= refDu
          ? `当前点屏幕位移是对照点的 ${(curDu / refDu).toFixed(1)} 倍`
          : `对照点屏幕位移是当前点的 ${(refDu / curDu).toFixed(1)} 倍`)
      : '相机静止 (ΔX ≈ 0)，近远位移均为 0';

    g.fillStyle = 'rgba(56, 189, 248, 0.12)';
    g.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    g.beginPath(); g.roundRect(rx + 16, ry + rh - 44, rw - 32, 32, 7); g.fill(); g.stroke();
    g.fillStyle = '#38bdf8';
    g.font = 'bold 11.5px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'center';
    g.fillText(ratioTxt, rx + rw / 2, ry + rh - 24);
  }

  // Step 3 Visual: Local UV Velocity Vector & MaxVelocity Clamp Circle
  function drawStep3Mechanism(trace) {
    const H = STEPS[2].mechHeight;
    const g = setupMechCanvas(H);

    // Left panel: Polar UV velocity zoom centered on viewportUV
    const lx = 24, ly = 18, lw = 456, lh = H - 36;
    g.fillStyle = 'rgba(255,255,255,0.03)';
    g.strokeStyle = '#252b36';
    g.lineWidth = 1.1;
    g.beginPath(); g.roundRect(lx, ly, lw, lh, 10); g.fill(); g.stroke();

    g.fillStyle = '#eceff4';
    g.font = 'bold 12.5px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('局部 UV 空间（以当前点 viewportUV 为圆心）', lx + 14, ly + 24);

    const cx = lx + lw * 0.52;
    const cy = ly + lh * 0.56;
    const maxSpan = Math.max(state.maxVelocity * 1.25, trace.rawSpeed * 1.12, 0.16);
    const pxPerUv = Math.min(lw * 0.44, lh * 0.40) / maxSpan;

    // Crosshairs
    g.strokeStyle = 'rgba(255,255,255,0.1)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(lx + 24, cy); g.lineTo(lx + lw - 24, cy);
    g.moveTo(cx, ly + 42); g.lineTo(cx, ly + lh - 18);
    g.stroke();

    // MaxVelocity dashed circle
    const radPx = state.maxVelocity * pxPerUv;
    g.fillStyle = trace.overSpeed ? 'rgba(248, 113, 113, 0.08)' : 'rgba(56, 189, 248, 0.06)';
    g.strokeStyle = trace.overSpeed ? '#f87171' : 'rgba(248, 113, 113, 0.65)';
    g.setLineDash([6, 4]);
    g.lineWidth = 1.8;
    g.beginPath(); g.arc(cx, cy, radPx, 0, Math.PI * 2); g.fill(); g.stroke();
    g.setLineDash([]);

    g.fillStyle = '#fca5a5';
    g.font = '11px "Cascadia Mono", monospace';
    g.textAlign = 'left';
    g.fillText(`限速圆 R = ${state.maxVelocity.toFixed(2)}`, cx + radPx * 0.68 + 6, cy - radPx * 0.88 - 4);

    // prevUV marker (at -rawVel relative to curr)
    const prevX = cx - trace.rawVel.x * pxPerUv;
    const prevY = cy + trace.rawVel.y * pxPerUv;
    g.strokeStyle = 'rgba(255, 173, 66, 0.65)';
    g.setLineDash([4, 3]);
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(prevX, prevY); g.lineTo(cx, cy); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#f59e0b';
    g.beginPath(); g.arc(prevX, prevY, 5.5, 0, Math.PI * 2); g.fill();
    g.font = 'bold 11px "Cascadia Mono", monospace';
    g.textAlign = 'center';
    g.fillText('prevUV', prevX, prevY + 18);

    // Raw velocity vector (dashed if clamped)
    const rawEndX = cx + trace.rawVel.x * pxPerUv;
    const rawEndY = cy - trace.rawVel.y * pxPerUv;
    const velEndX = cx + trace.vel.x * pxPerUv;
    const velEndY = cy - trace.vel.y * pxPerUv;

    if (trace.overSpeed && state.velClampEnabled) {
      g.strokeStyle = 'rgba(248, 113, 113, 0.45)';
      g.setLineDash([5, 4]);
      g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(rawEndX, rawEndY); g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#090b0e';
      g.strokeStyle = '#f87171';
      g.lineWidth = 1.8;
      g.beginPath(); g.arc(rawEndX, rawEndY, 5, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#fca5a5';
      g.font = '10.5px "Cascadia Mono", monospace';
      g.textAlign = 'center';
      g.fillText(`v_raw (${trace.rawSpeed.toFixed(3)})`, rawEndX, rawEndY - 12);
    }

    // Final output velocity arrow
    if (trace.vel.length() > 0.001) {
      const col = (!state.velClampEnabled && trace.overSpeed) ? '#ef4444' : '#38bdf8';
      g.strokeStyle = col;
      g.lineWidth = 3.2;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(velEndX, velEndY); g.stroke();
      const ang = Math.atan2(velEndY - cy, velEndX - cx);
      drawArrowHead(g, velEndX, velEndY, ang, col, 9);
      drawPill(
        g,
        (cx + velEndX) * 0.5,
        cy + 26,
        `输出 v (${trace.vel.length().toFixed(3)})`,
        'rgba(7,22,25,0.9)',
        col,
        col,
        lx + lw,
        H
      );
    }

    // Center curr UV dot
    g.fillStyle = '#38bdf8';
    g.strokeStyle = '#090b0e';
    g.lineWidth = 1.8;
    g.beginPath(); g.arc(cx, cy, 6.5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#38bdf8';
    g.font = 'bold 11px "Cascadia Mono", monospace';
    g.textAlign = 'center';
    g.fillText('curr', cx, cy - 12);

    // Right panel: Speed gauge & clamp ratio + 1D blur-span comparison
    const rx = 500, ry = 18, rw = 396, rh = H - 36;
    g.fillStyle = 'rgba(255,255,255,0.03)';
    g.strokeStyle = '#252b36';
    g.lineWidth = 1.1;
    g.beginPath(); g.roundRect(rx, ry, rw, rh, 10); g.fill(); g.stroke();

    g.fillStyle = '#eceff4';
    g.font = 'bold 13px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('超速判定与缩放倍率', rx + 16, ry + 26);

    const meterW = rw - 36;
    const meterMax = Math.max(0.28, trace.rawSpeed * 1.15, state.maxVelocity * 1.4);
    const limitX = rx + 18 + (state.maxVelocity / meterMax) * meterW;

    // Bar 1: Raw speed
    g.fillStyle = '#c2cad6';
    g.font = '11.5px "Cascadia Mono", monospace';
    g.fillText(`原始模长 speed = ${trace.rawSpeed.toFixed(4)}`, rx + 18, ry + 54);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.roundRect(rx + 18, ry + 62, meterW, 20, 5); g.fill();
    g.fillStyle = trace.overSpeed ? '#f87171' : '#38bdf8';
    g.beginPath(); g.roundRect(rx + 18, ry + 62, Math.max(3, (trace.rawSpeed / meterMax) * meterW), 20, 5); g.fill();

    // Bar 2: Clamped speed
    const outSpd = trace.vel.length();
    g.fillStyle = '#c2cad6';
    g.fillText(`最终输出 |v|   = ${outSpd.toFixed(4)}`, rx + 18, ry + 108);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.roundRect(rx + 18, ry + 116, meterW, 20, 5); g.fill();
    g.fillStyle = (!state.velClampEnabled && trace.overSpeed) ? '#dc2626' : '#38bdf8';
    g.beginPath(); g.roundRect(rx + 18, ry + 116, Math.max(3, (outSpd / meterMax) * meterW), 20, 5); g.fill();

    // Vertical threshold marker segmented on each bar (never crosses label text!)
    g.strokeStyle = '#fbbf24';
    g.setLineDash([4, 3]);
    g.lineWidth = 1.9;
    g.beginPath();
    g.moveTo(limitX, ry + 59); g.lineTo(limitX, ry + 86);
    g.moveTo(limitX, ry + 113); g.lineTo(limitX, ry + 143);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#fbbf24';
    g.font = 'bold 11px "Cascadia Mono", monospace';
    g.textAlign = 'center';
    g.fillText(`▲ 上限 ${state.maxVelocity.toFixed(2)}`, Math.max(rx + 60, Math.min(rx + rw - 54, limitX)), ry + 157);

    // Status box
    const isDanger = !state.velClampEnabled && trace.overSpeed;
    const isClamped = state.velClampEnabled && trace.overSpeed;
    g.fillStyle = isDanger ? 'rgba(220, 38, 38, 0.22)' : (isClamped ? 'rgba(251, 191, 36, 0.14)' : 'rgba(56, 189, 248, 0.12)');
    g.strokeStyle = isDanger ? '#f87171' : (isClamped ? '#fbbf24' : '#38bdf8');
    g.lineWidth = 1.2;
    g.beginPath(); g.roundRect(rx + 16, ry + rh - 68, rw - 32, 52, 8); g.fill(); g.stroke();

    g.textAlign = 'left';
    g.font = 'bold 12px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = isDanger ? '#fca5a5' : (isClamped ? '#fbbf24' : '#38bdf8');
    const ratio = trace.rawSpeed > 0.0001 ? (state.maxVelocity / trace.rawSpeed) : 1;
    g.fillText(
      isDanger
        ? '反例生效：限速已关闭，超速向量直接放出！'
        : (isClamped
            ? `已触发限速：向量等比乘 ${ratio.toFixed(3)} 缩回圆周`
            : '当前未超速：方向与长度原样保留'),
      rx + 28, ry + rh - 46
    );
    g.font = '11px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = '#d7dde6';
    g.fillText(
      isDanger
        ? '抬头看上方「整屏实时模糊」，甩头已撕裂拖影'
        : (isClamped
            ? '只缩长度、不改角度，杜绝高速甩头跨屏撕裂'
            : '点下方「一键甩头超速」立看限速圆截断效果'),
      rx + 28, ry + rh - 26
    );
  }

  // Step 4 Visual: Upgraded Wide _BlitScaleBias.xy Black Padding vs Inner Frame & clamp
  function drawStep4Mechanism(trace) {
    const H = STEPS[3].mechHeight;
    const g = setupMechCanvas(H);

    const scale = state.blitScale;
    const boxX = 28, boxY = 26, boxW = 468, boxH = 262;
    const toX = tu => boxX + tu * boxW;
    const toY = tv => boxY + (1 - tv) * boxH;

    // 1. Hatched unused black padding across [0,1]^2
    const pat = g.createPattern(hatchTile, 'repeat');
    g.fillStyle = pat || '#0c0e12';
    g.fillRect(boxX, boxY, boxW, boxH);

    g.strokeStyle = '#586274';
    g.setLineDash([5, 4]);
    g.lineWidth = 1.5;
    g.strokeRect(boxX, boxY, boxW, boxH);
    g.setLineDash([]);

    // 2. Valid inner viewport [0, scale] x [0, scale]
    const innerW = boxW * scale;
    const innerH = boxH * scale;
    const innerX = boxX;
    const innerY = boxY + (boxH - innerH);

    g.save();
    g.beginPath();
    g.rect(innerX, innerY, innerW, innerH);
    g.clip();
    g.drawImage(nearPlaneCanvas, innerX, innerY, innerW, innerH);
    g.fillStyle = 'rgba(9, 11, 14, 0.25)';
    g.fillRect(innerX, innerY, innerW, innerH);
    g.restore();

    g.strokeStyle = '#38bdf8';
    g.lineWidth = 2.4;
    g.strokeRect(innerX, innerY, innerW, innerH);

    g.font = 'bold 11px "Cascadia Mono", "Microsoft YaHei UI", monospace';
    g.fillStyle = '#828d9e';
    g.textAlign = 'left';
    g.fillText('(0, 0)', boxX, boxY + boxH + 17);
    g.textAlign = 'right';
    g.fillText('(1, 1) _BlitTexture 显存外框', boxX + boxW, boxY - 8);

    if (scale <= 0.94) {
      const padMidY = boxY + (boxH - innerH) / 2;
      drawPill(g, boxX + boxW * 0.58, padMidY, '未使用黑边留白 (RGB = 0,0,0)', 'rgba(15, 18, 23, 0.94)', '#fca5a5', 'rgba(248, 113, 113, 0.5)', boxX + boxW, H);
    }

    const cornerX = toX(scale);
    const cornerY = toY(scale);
    g.fillStyle = '#38bdf8';
    g.beginPath(); g.arc(cornerX, cornerY, 4.8, 0, Math.PI * 2); g.fill();
    g.font = 'bold 11px "Cascadia Mono", monospace';
    g.fillStyle = '#38bdf8';
    g.textAlign = 'right';
    g.fillText(`_BlitScaleBias (${scale.toFixed(2)}, ${scale.toFixed(2)})`, cornerX - 10, cornerY + 17);

    // 3. Stepping trajectory & bounce-back arcs
    const samples = trace.samples;
    const clampVisX = tu => Math.max(boxX - 12, Math.min(boxX + boxW + 12, toX(tu)));
    const clampVisY = tv => Math.max(boxY - 12, Math.min(boxY + boxH + 12, toY(tv)));

    g.strokeStyle = 'rgba(251, 191, 36, 0.72)';
    g.setLineDash([4, 3]);
    g.lineWidth = 1.8;
    g.beginPath();
    samples.forEach((s, i) => {
      const rx = clampVisX(s.rawTexU), ry = clampVisY(s.rawTexV);
      if (i === 0) g.moveTo(rx, ry); else g.lineTo(rx, ry);
    });
    g.stroke();
    g.setLineDash([]);

    let hitCount = 0, blackCount = 0;
    samples.forEach((s, k) => {
      if (s.hitWall) hitCount++;
      if (s.inBlackPad) blackCount++;

      const focused = state.focusIter === -1 || state.focusIter === k;
      g.save();
      g.globalAlpha = focused ? 1.0 : 0.25;

      const rx = clampVisX(s.rawTexU), ry = clampVisY(s.rawTexV);
      const cx = clampVisX(s.clampedTexU), cy = clampVisY(s.clampedTexV);
      const ux = clampVisX(s.usedTexU), uy = clampVisY(s.usedTexV);

      if (k === 0) {
        g.fillStyle = '#38bdf8';
        g.beginPath(); g.arc(rx, ry, 6.5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#090b0e'; g.lineWidth = 2; g.stroke();
      } else if (!s.hitWall) {
        g.fillStyle = '#fbbf24';
        g.beginPath(); g.arc(rx, ry, 5.5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#090b0e'; g.lineWidth = 1.5; g.stroke();
      } else if (state.clampEnabled) {
        g.fillStyle = '#090b0e';
        g.strokeStyle = '#f87171';
        g.lineWidth = 2.2;
        g.beginPath(); g.arc(rx, ry, 5.2, 0, Math.PI * 2); g.fill(); g.stroke();

        const dist = Math.hypot(cx - rx, cy - ry);
        const arcLift = Math.min(48, 16 + k * 7);
        const midX = (rx + cx) * 0.5;
        const midY = (ry + cy) * 0.5 - arcLift;
        const ax = cx + (rx > cx ? 3 : -3), ay = cy - 3;
        g.strokeStyle = '#fbbf24';
        g.lineWidth = 1.9;
        g.beginPath();
        g.moveTo(rx, ry - 4);
        g.quadraticCurveTo(midX, midY, ax, ay);
        g.stroke();

        if (dist > 4) {
          const ang = Math.atan2(ay - midY, ax - midX);
          drawArrowHead(g, ax, ay, ang, '#fbbf24', 7.5);
        }

        g.fillStyle = '#fbbf24';
        g.beginPath(); g.arc(cx, cy, 5.6, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#090b0e'; g.lineWidth = 1.6; g.stroke();
      } else {
        g.fillStyle = '#dc2626';
        g.beginPath(); g.arc(ux, uy, 6.5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(ux - 3.2, uy - 3.2); g.lineTo(ux + 3.2, uy + 3.2);
        g.moveTo(ux + 3.2, uy - 3.2); g.lineTo(ux - 3.2, uy + 3.2);
        g.stroke();
      }

      if (state.focusIter === k) {
        const tx = s.hitWall && state.clampEnabled ? cx : ux;
        const ty = s.hitWall && state.clampEnabled ? cy : uy;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2.2;
        g.beginPath(); g.arc(tx, ty, 10.5, 0, Math.PI * 2); g.stroke();
        const prefix = k === 0 ? '起点' : `it=${k}`;
        const tag = s.hitWall
          ? (state.clampEnabled ? `${prefix}: 弹回(${s.clampedTexU.toFixed(2)},${s.clampedTexV.toFixed(2)})` : `${prefix}: 采黑边(0,0,0)!`)
          : `${prefix}: (${s.usedTexU.toFixed(2)},${s.usedTexV.toFixed(2)})`;
        drawPill(g, tx, ty - 20, tag, '#090b0e', s.inBlackPad ? '#fca5a5' : '#fbbf24', '#38bdf8', boxX + boxW, H);
      } else if (k === 0 || k === samples.length - 1) {
        g.fillStyle = '#ffffff';
        g.font = 'bold 10.5px "Cascadia Mono", "Microsoft YaHei UI", monospace';
        g.textAlign = 'center';
        g.fillText(k === 0 ? '起' : `${k}`, rx, ry + 16);
      }
      g.restore();
    });

    // 4. Right side panel: Legend + Per-sample RGB swatch strip + Firewall status
    const sx = 520, sw = 374;
    g.fillStyle = 'rgba(255, 255, 255, 0.035)';
    g.strokeStyle = '#252b36';
    g.lineWidth = 1.1;
    g.beginPath(); g.roundRect(sx, boxY, sw, boxH, 10); g.fill(); g.stroke();

    g.fillStyle = '#eceff4';
    g.font = 'bold 13px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('图例 · 采样色带 · 防火墙状态', sx + 16, boxY + 25);

    const legend = [
      { type: 'cyan', text: '起点 sampleUV (循环前)' },
      { type: 'gold', text: '有效采样 / 弹回点' },
      { type: state.clampEnabled ? 'hollow' : 'badx', text: state.clampEnabled ? '越界点 → 弹回内框' : '越界采黑边 (0,0,0)' },
      { type: 'hatch', text: 'RTHandle 黑边留白' }
    ];
    legend.forEach((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const lx = sx + 22 + col * 176;
      const ly = boxY + 49 + row * 24;
      if (item.type === 'cyan') {
        g.fillStyle = '#38bdf8'; g.beginPath(); g.arc(lx, ly, 4.8, 0, Math.PI * 2); g.fill();
      } else if (item.type === 'gold') {
        g.fillStyle = '#fbbf24'; g.beginPath(); g.arc(lx, ly, 4.8, 0, Math.PI * 2); g.fill();
      } else if (item.type === 'hollow') {
        g.fillStyle = '#090b0e'; g.strokeStyle = '#f87171'; g.lineWidth = 1.8;
        g.beginPath(); g.arc(lx, ly, 4.8, 0, Math.PI * 2); g.fill(); g.stroke();
      } else if (item.type === 'badx') {
        g.fillStyle = '#dc2626'; g.beginPath(); g.arc(lx, ly, 5.2, 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = pat || '#111'; g.strokeStyle = '#586274'; g.lineWidth = 1;
        g.fillRect(lx - 5, ly - 5, 10, 10); g.strokeRect(lx - 5, ly - 5, 10, 10);
      }
      g.fillStyle = '#c2cad6';
      g.font = '11.5px "Microsoft YaHei UI", sans-serif';
      g.textAlign = 'left';
      g.fillText(item.text, lx + 12, ly + 4);
    });

    // Live per-iteration RGB swatch bar -> average color box
    const swY = boxY + 102;
    g.fillStyle = '#828d9e';
    g.font = '11px "Microsoft YaHei UI", sans-serif';
    g.fillText(`本次 ${samples.length} 次采得颜色 → 求平均:`, sx + 16, swY);

    const availW = sw - 118;
    const eachW = Math.max(18, Math.min(40, Math.floor((availW - (samples.length - 1) * 4) / samples.length)));
    samples.forEach((s, k) => {
      const bx = sx + 16 + k * (eachW + 4);
      const by = swY + 10;
      g.fillStyle = `rgb(${s.rgb[0]},${s.rgb[1]},${s.rgb[2]})`;
      g.strokeStyle = s.inBlackPad ? '#ef4444' : (state.focusIter === k ? '#ffffff' : 'rgba(255,255,255,0.28)');
      g.lineWidth = state.focusIter === k || s.inBlackPad ? 2 : 1;
      g.beginPath(); g.roundRect(bx, by, eachW, 34, 5); g.fill(); g.stroke();

      g.fillStyle = '#d7dde6';
      g.font = '10px "Cascadia Mono", "Microsoft YaHei UI", monospace';
      g.textAlign = 'center';
      g.fillText(k === 0 ? '起' : `${k}`, bx + eachW / 2, by + 47);
    });

    // Arrow & average color preview
    const avgX = sx + sw - 74;
    const avgY = swY + 10;
    g.fillStyle = '#828d9e';
    g.font = 'bold 16px "Cascadia Mono", Consolas, monospace';
    g.textAlign = 'center';
    g.fillText('→', avgX - 16, avgY + 22);

    g.fillStyle = `rgb(${trace.avgRGB[0]},${trace.avgRGB[1]},${trace.avgRGB[2]})`;
    g.strokeStyle = blackCount > 0 ? '#f87171' : '#38bdf8';
    g.lineWidth = 2.2;
    g.beginPath(); g.roundRect(avgX, avgY, 56, 34, 6); g.fill(); g.stroke();
    g.fillStyle = blackCount > 0 ? '#fca5a5' : '#38bdf8';
    g.font = 'bold 10.5px "Cascadia Mono", monospace';
    g.fillText('均值', avgX + 28, avgY + 47);

    // Firewall verdict card
    const vy = boxY + 186;
    const isDanger = blackCount > 0;
    const isBounced = hitCount > 0 && state.clampEnabled;
    g.fillStyle = isDanger ? 'rgba(220, 38, 38, 0.24)' : (isBounced ? 'rgba(251, 191, 36, 0.14)' : 'rgba(56, 189, 248, 0.12)');
    g.strokeStyle = isDanger ? '#f87171' : (isBounced ? '#fbbf24' : '#38bdf8');
    g.lineWidth = 1.4;
    g.beginPath(); g.roundRect(sx + 14, vy, sw - 28, 60, 8); g.fill(); g.stroke();

    g.textAlign = 'center';
    g.font = 'bold 12.5px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = isDanger ? '#fca5a5' : (isBounced ? '#fbbf24' : '#38bdf8');
    g.fillText(
      isDanger ? `反例警告：${blackCount} / ${samples.length} 点采到黑边！`
        : (isBounced ? `防火墙拦截：${hitCount} / ${samples.length} 点撞墙弹回内框` : `安全：0 / ${samples.length} 点越界`),
      sx + sw / 2, vy + 24
    );
    g.font = '11.5px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = '#d7dde6';
    g.fillText(
      isDanger ? '黑边 (0,0,0) 直接把平均色拉黑染脏'
        : (isBounced ? `所有越界 UV 已被 clamp 锁在 [0, ${scale.toFixed(2)}]` : '点下方「一键演练：贴边撞黑边」查看撞墙弹回'),
      sx + sw / 2, vy + 45
    );
  }

  // ---------------------------------------------------------------------------
  // Offline CSS Math & Formula <-> Value Card Helpers
  // ---------------------------------------------------------------------------
  function s2(v) { return (v >= 0 ? '+' : '') + v.toFixed(2); }
  function s3(v) { return (v >= 0 ? '+' : '') + v.toFixed(3); }
  function frac(num, den) {
    return `<span class="frac"><span class="num">${num}</span><span class="den">${den}</span></span>`;
  }
  function arrowOp(label) {
    return `<span class="arrow-op"><small>${label}</small><span>───→</span></span>`;
  }
  function nw(s) { return `<span class="nowrap">${s}</span>`; }

  function fvCard(num, title, formulaHtml, valueHtml, noteHtml, variant) {
    return `<div class="fv-card ${variant || ''}">
      <div class="fv-head"><span class="fv-num">${num}</span><span>${title}</span></div>
      <div class="fv-row formula-row">
        <span class="fv-tag sym">公式</span>
        <div class="math-expr">${formulaHtml}</div>
      </div>
      ${valueHtml ? `<div class="fv-row value-row">
        <span class="fv-tag val">代入</span>
        <div class="val-expr">${valueHtml}</div>
      </div>` : ''}
      ${noteHtml ? `<div class="fv-note">${noteHtml}</div>` : ''}
    </div>`;
  }

  function renderMat4Table(mat4, hlRowIdx) {
    const e = mat4.elements;
    let rows = '';
    for (let r = 0; r < 4; r++) {
      const cls = r === hlRowIdx ? ' class="hl-row"' : '';
      rows += `<tr${cls}><th>第 ${r + 1} 行</th>` +
        `<td>${e[r].toFixed(3)}</td><td>${e[4 + r].toFixed(3)}</td><td>${e[8 + r].toFixed(3)}</td><td>${e[12 + r].toFixed(3)}</td></tr>`;
    }
    return `<table class="mat4"><thead><tr><th>行</th><th>列 1</th><th>列 2</th><th>列 3</th><th>列 4</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function renderMechanismAndControls(trace) {
    const info = STEPS[state.step];
    mechTitle.textContent = info.mechTitle;

    if (state.step === 0) {
      drawStep1Mechanism(trace);
      if (state.showBadD) {
        mechStatus.textContent = `反例已标出 · D.w = ${trace.D.w.toFixed(3)}`;
        mechStatus.classList.add('warn');
      } else {
        mechStatus.textContent = `已还原 W · 深度 w_c = ${trace.hitClip.w.toFixed(2)}m`;
        mechStatus.classList.remove('warn');
      }
      mechControls.innerHTML = `
        <div class="whatif-row">
          <button type="button" class="whatif-btn danger ${state.showBadD ? 'active' : ''}" id="actToggleBadD">
            ${state.showBadD ? '已高亮反例：忘除 D.w 的错位点 D（点此隐藏）' : '一键反例：标出忘除 D.w 的错位点 D'}
          </button>
          <button type="button" class="whatif-btn subtle" id="actCompareFar">
            ${state.targetKey === 'far' ? '切回近处方块 (3m · D.w≈0.35)' : '切到远处墙面 (10.2m · D.w≈0.10 缩更惨)'}
          </button>
        </div>`;
      document.getElementById('actToggleBadD').addEventListener('click', () => {
        state.showBadD = !state.showBadD;
        recomputeAndDraw();
      });
      document.getElementById('actCompareFar').addEventListener('click', () => {
        const nextKey = state.targetKey === 'far' ? 'near' : 'far';
        state.targetKey = nextKey;
        state.hitWS.copy(TARGET_PRESETS[nextKey].point);
        syncSlidersFromState();
        recomputeAndDraw();
      });
    } else if (state.step === 1) {
      drawStep2Mechanism(trace);
      mechStatus.textContent = `P_prev.w = ${trace.prevCS.w.toFixed(2)}m · |Δu| = ${Math.abs(trace.uv.x - trace.prevUV.x).toFixed(3)}`;
      mechStatus.classList.remove('warn');
      mechControls.innerHTML = `
        <div class="whatif-row">
          <button type="button" class="whatif-btn ${state.targetKey === 'far' ? '' : 'active'}" id="actStep2Switch">
            ${state.targetKey === 'far' ? '切回近处方块 (w_p 小 → 甩得远)' : '切到远处墙面 (w_p 大 → 几乎不动)'}
          </button>
          <button type="button" class="whatif-btn subtle ${state.camView === 'top' ? 'active' : ''}" id="actStep2Top">
            ${state.camView === 'top' ? '顶部 3D 已切俯视（切回斜45°）' : '顶部 3D 也切到俯视'}
          </button>
        </div>`;
      document.getElementById('actStep2Top').addEventListener('click', () => {
        setCameraViewPreset(state.camView === 'top' ? 'iso' : 'top');
        recomputeAndDraw();
      });
      document.getElementById('actStep2Switch').addEventListener('click', () => {
        const nextKey = state.targetKey === 'far' ? 'near' : 'far';
        state.targetKey = nextKey;
        state.hitWS.copy(TARGET_PRESETS[nextKey].point);
        syncSlidersFromState();
        recomputeAndDraw();
      });
    } else if (state.step === 2) {
      drawStep3Mechanism(trace);
      if (!state.velClampEnabled && trace.overSpeed) {
        mechStatus.textContent = `反例：已关限速 (${trace.rawSpeed.toFixed(3)})`;
        mechStatus.classList.add('warn');
      } else if (trace.overSpeed) {
        mechStatus.textContent = `已限速：${trace.rawSpeed.toFixed(3)} → ${state.maxVelocity.toFixed(2)}`;
        mechStatus.classList.remove('warn');
      } else {
        mechStatus.textContent = `未超速 (${trace.rawSpeed.toFixed(3)} ≤ ${state.maxVelocity.toFixed(2)})`;
        mechStatus.classList.remove('warn');
      }
      const isFastPreset = Math.abs(state.camDx - 2.1) < 0.06 && Math.abs(state.maxVelocity - 0.06) < 0.01;
      mechControls.innerHTML = `
        <div class="whatif-row">
          <button type="button" class="whatif-btn ${isFastPreset ? 'active' : ''}" id="actOverspeed">
            ${isFastPreset ? '恢复默认参数' : '一键甩头超速 (ΔX=+2.1m, 上限=0.06)'}
          </button>
          <button type="button" class="whatif-btn danger ${!state.velClampEnabled ? 'active' : ''}" id="actToggleVelClamp">
            ${state.velClampEnabled ? '一键反例：关掉限速看撕裂' : '反例已开：已关限速（点此恢复）'}
          </button>
        </div>`;
      document.getElementById('actOverspeed').addEventListener('click', () => {
        state.playing = false;
        btnPlay.textContent = '▶ 摆动相机';
        btnPlay.classList.remove('play-on');
        if (isFastPreset) {
          state.camDx = 1.2; state.maxVelocity = 0.12;
        } else {
          state.targetKey = 'near'; state.hitWS.copy(TARGET_PRESETS.near.point);
          state.camDx = 2.1; state.maxVelocity = 0.06;
        }
        syncSlidersFromState();
        recomputeAndDraw();
      });
      document.getElementById('actToggleVelClamp').addEventListener('click', () => {
        state.velClampEnabled = !state.velClampEnabled;
        if (!state.velClampEnabled && !trace.overSpeed) {
          state.targetKey = 'near'; state.hitWS.copy(TARGET_PRESETS.near.point);
          state.camDx = 2.1; state.maxVelocity = 0.06;
          syncSlidersFromState();
        }
        recomputeAndDraw();
      });
    } else {
      drawStep4Mechanism(trace);
      const hitCnt = trace.samples.filter(s => s.hitWall).length;
      const blackCnt = trace.samples.filter(s => s.inBlackPad).length;
      if (blackCnt > 0) {
        mechStatus.textContent = `反例：${blackCnt} 点采到黑边!`;
        mechStatus.classList.add('warn');
      } else if (hitCnt > 0) {
        mechStatus.textContent = `安全：${hitCnt} 点撞墙弹回 ${state.blitScale.toFixed(2)}`;
        mechStatus.classList.remove('warn');
      } else {
        mechStatus.textContent = `内框安全 (${state.blitScale.toFixed(2)}²)`;
        mechStatus.classList.remove('warn');
      }

      const anyHit = hitCnt > 0;
      const isGhostMode = state.sampleCount === 3 && state.blurSize >= 1.1;
      let iterBtns = `<button type="button" class="iter-pill ${state.focusIter === -1 ? 'active' : ''}" data-iter="-1">全部</button>`;
      for (let i = 0; i < state.sampleCount; i++) {
        const lbl = i === 0 ? '循环前' : `it=${i}`;
        iterBtns += `<button type="button" class="iter-pill ${state.focusIter === i ? 'active' : ''}" data-iter="${i}">${lbl}</button>`;
      }

      mechControls.innerHTML = `
        <div class="whatif-row">
          <button type="button" class="whatif-btn ${anyHit ? 'active' : ''}" id="actHitWall">
            ${anyHit ? '恢复居中默认' : '一键演练：贴边撞黑边'}
          </button>
          <button type="button" class="whatif-btn danger ${!state.clampEnabled ? 'active' : ''}" id="actToggleClamp">
            ${state.clampEnabled ? '一键反例：关掉 clamp（采黑边）' : '反例已开：关 clamp 采黑边（恢复）'}
          </button>
          <button type="button" class="whatif-btn subtle" id="actGhostCmp">
            ${isGhostMode ? '切 N=7 看丝滑拖尾' : '对比 N=3 重影'}
          </button>
        </div>
        <div class="whatif-row">
          <label class="inline-slider">
            <span>_BlitScaleBias.xy（有效占比）</span>
            <input id="slBlitScale" type="range" min="0.65" max="1.00" step="0.01" value="${state.blitScale.toFixed(2)}" />
            <output id="outBlitScale">${state.blitScale.toFixed(2)}</output>
          </label>
          <div class="iter-pills"><span>聚焦采样点:</span>${iterBtns}</div>
        </div>`;

      document.getElementById('actHitWall').addEventListener('click', () => {
        state.playing = false;
        btnPlay.textContent = '▶ 摆动相机';
        btnPlay.classList.remove('play-on');
        if (anyHit) {
          state.camDx = 1.2; state.blurSize = 0.5; state.sampleCount = 3; state.maxVelocity = 0.12;
          state.clampEnabled = true; state.focusIter = -1;
        } else {
          state.targetKey = 'near'; state.hitWS.copy(TARGET_PRESETS.near.point);
          state.camDx = -1.35; state.blurSize = 1.25; state.sampleCount = 5; state.maxVelocity = 0.14;
          state.blitScale = 0.78; state.focusIter = -1;
        }
        syncSlidersFromState();
        recomputeAndDraw();
      });
      document.getElementById('actToggleClamp').addEventListener('click', () => {
        state.clampEnabled = !state.clampEnabled;
        if (!state.clampEnabled && !trace.samples.some(s => s.hitWall)) {
          state.targetKey = 'near'; state.hitWS.copy(TARGET_PRESETS.near.point);
          state.camDx = -1.35; state.blurSize = 1.25; state.sampleCount = 5; state.maxVelocity = 0.14;
          state.blitScale = Math.min(state.blitScale, 0.80);
          syncSlidersFromState();
        }
        recomputeAndDraw();
      });
      document.getElementById('actGhostCmp').addEventListener('click', () => {
        if (isGhostMode) { state.sampleCount = 7; state.blurSize = 1.25; }
        else { state.targetKey = 'near'; state.hitWS.copy(TARGET_PRESETS.near.point); state.sampleCount = 3; state.blurSize = 1.25; }
        state.focusIter = -1;
        syncSlidersFromState();
        recomputeAndDraw();
      });
      document.getElementById('slBlitScale').addEventListener('input', e => {
        state.blitScale = parseFloat(e.target.value);
        recomputeAndDraw();
      });
      mechControls.querySelectorAll('.iter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          state.focusIter = parseInt(btn.dataset.iter, 10);
          recomputeAndDraw();
        });
      });
    }
  }

  function updateLessonCard(trace) {
    const info = STEPS[state.step];
    stepBadge.textContent = info.badge;
    stepTitle.textContent = info.title;
    stepLead.textContent = info.lead;
    if (info.premise) {
      coordPremise.hidden = false;
      coordPremise.innerHTML = info.premise;
    } else {
      coordPremise.hidden = true;
    }
    const focusCodeBox = focusCodeBody.closest('.focus-code');
    if (info.code) {
      focusCodeBox.hidden = false;
      focusCodeTitle.textContent = info.codeTitle;
      focusCodeBody.textContent = info.code;
    } else {
      focusCodeBox.hidden = true;
    }

    // Clean, single-line current-state premise bar (zero orphan numbers!)
    const wcStr = trace.hitClip.w.toFixed(3);
    paramsBar.innerHTML =
      `<span><b>当前点：</b>W = (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)}, 1)</span>` +
      `<span><b>当前 UV：</b>(${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)})</span>` +
      `<span><b>距镜头深度：</b>w_c = ${wcStr} m</span>` +
      `<span><b>横移：</b>ΔX = ${s2(state.camDx)} m</span>` +
      `<span><b>参数：</b>_SampleCount=${state.sampleCount} · _BlurSize=${state.blurSize.toFixed(2)} · _MaxVelocity=${state.maxVelocity.toFixed(2)} · _BlitScaleBias.xy=${state.blitScale.toFixed(2)}</span>` +
      `<span style="color:var(--faint)">（内部按完整浮点计算，展示四舍五入，末位可能差 0.001）</span>`;

    stepCounter.textContent = `${state.step + 1} / 4`;
    btnPrev.disabled = state.step === 0;
    btnNext.disabled = state.step === 3;

    stepBtns.forEach(b => {
      if (parseInt(b.dataset.step, 10) === state.step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });

    const tName = TARGET_PRESETS[state.targetKey]?.label || '自定义表面点';
    traceTargetTag.textContent = `${tName} · 距镜头 ${trace.distZ.toFixed(2)}m`;

    renderMechanismAndControls(trace);

    // Spacious, crystal-clear Formula <-> Live-Value cards (3-decimal precision for hand-calc consistency!)
    let html = '';

    if (state.step === 0) {
      const dwStr = trace.D.w.toFixed(3);
      const wx = s2(trace.worldPos.x), wy = s2(trace.worldPos.y), wz = s2(trace.worldPos.z);

      html += fvCard(
        1,
        '正向渲染：世界点 W 经过两步才变成屏幕点 H',
        `${nw('<i>C</i> = <i>M</i><sub>VP</sub>·<i>W</i> = (<i>x<sub>c</sub></i>, <i>y<sub>c</sub></i>, <i>z<sub>c</sub></i>, <i>w<sub>c</sub></i>)')} ${arrowOp('÷ w_c')} ${nw(`<i>H</i> = ${frac('1', '<i>w<sub>c</sub></i>')}<i>C</i> = (${frac('<i>x<sub>c</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('<i>y<sub>c</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('<i>z<sub>c</sub></i>', '<i>w<sub>c</sub></i>')}, 1)`)}`,
        `${nw(`<i>C</i> = (${s3(trace.hitClip.x)}, ${s3(trace.hitClip.y)}, ${s3(trace.hitClip.z)}, <span class="em-warn">${wcStr}</span>)`)} ${arrowOp('÷ ' + wcStr)} ${nw(`<i>H</i> = (<span class="em">${s3(trace.H.x)}</span>, <span class="em">${s3(trace.H.y)}</span>, <span class="em">${s3(trace.H.z)}</span>, 1)`)}`,
        `反推时手里只有屏幕点 <code>H</code>（对应 <code>viewportUV = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)})</code>），并不知道当初除以的 <code>w_c</code> 是多少。`
      );

      html += fvCard(
        2,
        '乘逆矩阵 M_VP⁻¹：数乘结合律把 1/w_c 透给了第 4 格',
        `${nw('<i>D</i> = <i>M</i><sub>VP</sub><sup>−1</sup>·<i>H</i>')} = ${nw(`<i>M</i><sub>VP</sub><sup>−1</sup>(${frac('1', '<i>w<sub>c</sub></i>')}<i>C</i>)`)} = ${nw(`${frac('1', '<i>w<sub>c</sub></i>')}<i>W</i>`)} = ${nw(`(${frac('<i>W<sub>x</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('<i>W<sub>y</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('<i>W<sub>z</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('1', '<i>w<sub>c</sub></i>')})`)}`,
        `${nw(`<i>D</i> = ${frac('1', `<span class="em-warn">${wcStr}</span>`)}(${wx}, ${wy}, ${wz}, 1)`)} = ${nw(`(${s3(trace.D.x)}, ${s3(trace.D.y)}, ${s3(trace.D.z)}, <span class="em-warn">${dwStr}</span>)`)}`,
        `妙处在第 4 格：原本固定为 <code>1</code> 的齐次分量变成了 <strong><code>D.w = 1 ÷ ${wcStr} = ${dwStr}</code></strong>，自动暴露出未知的缩放因子。`,
        'warn'
      );

      html += fvCard(
        3,
        '整体除以自己的第 4 格 D.w：缩放因子精准抵消，复原 W',
        `${nw(`<i>W</i> = ${frac('<i>D</i>', '<i>D.w</i>')}`)} = ${nw(`(${frac('<i>D<sub>x</sub></i>', '<i>D.w</i>')}, ${frac('<i>D<sub>y</sub></i>', '<i>D.w</i>')}, ${frac('<i>D<sub>z</sub></i>', '<i>D.w</i>')}, 1)`)} = ${nw('(<i>W<sub>x</sub></i>, <i>W<sub>y</sub></i>, <i>W<sub>z</sub></i>, 1)')}`,
        `${nw(`<i>W</i> = ${frac(`(${s3(trace.D.x)}, ${s3(trace.D.y)}, ${s3(trace.D.z)}, ${dwStr})`, `<span class="em-warn">${dwStr}</span>`)}`)} = ${nw(`(<span class="em">${wx}</span>, <span class="em">${wy}</span>, <span class="em">${wz}</span>, 1)`)}`,
        `忘除 <code>D.w</code> 会停在缩扁的红点 <code>(${s3(trace.D.x)}, ${s3(trace.D.y)}, ${s3(trace.D.z)})</code>（对照上方弹簧尺与 3D 视口）。`,
        'hl'
      );

      matDetails.hidden = false;
      const fy = 1.0 / Math.tan(THREE.MathUtils.degToRad(CAM_FOV * 0.5));
      const fx = fy / CAM_ASPECT;
      matSummary.textContent = `按需查看：当前帧完整 4×4 逆矩阵 M_VP⁻¹（FOV=${CAM_FOV}°, fx=${fx.toFixed(3)}, fy=${fy.toFixed(3)}, near=${CAM_NEAR}, far=${CAM_FAR}）`;
      matBody.innerHTML = renderMat4Table(trace.currVPInv, 3);
    } else if (state.step === 1) {
      const pndcX = trace.prevCS.x / trace.prevCS.w;
      const pndcY = trace.prevCS.y / trace.prevCS.w;
      const pwStr = trace.prevCS.w.toFixed(3);
      const wx = s2(trace.worldPos.x), wy = s2(trace.worldPos.y), wz = s2(trace.worldPos.z);

      html += fvCard(
        1,
        '乘上一帧矩阵 M_VP,prev：把静止的世界点 W 送进上一帧裁剪空间',
        `<i>P</i><sub>prev</sub> = <i>M</i><sub>VP,prev</sub> · <i>W</i> = (<i>x<sub>p</sub></i>, <i>y<sub>p</sub></i>, <i>z<sub>p</sub></i>, <i>w<sub>p</sub></i>)`,
        `<i>W</i> = (${wx}, ${wy}, ${wz}, 1) ${arrowOp('× M_VP,prev')} <i>P</i><sub>prev</sub> = (${s3(trace.prevCS.x)}, ${s3(trace.prevCS.y)}, ${s3(trace.prevCS.z)}, <span class="em-warn">${pwStr}</span>)`,
        `其中第 4 格 <code>P_prev.w = ${pwStr} m</code> 是该点距上一帧相机的深度（展开下方 4×4 矩阵可逐行核对乘积）。`
      );

      html += fvCard(
        2,
        '透视除法 ÷ P_prev.w：近大远小在这里生效，得到上一帧 NDC',
        `<i>H</i><sub>prev</sub> = ${frac('<i>P</i><sub>prev</sub>.<i>xy</i>', '<i>P</i><sub>prev</sub>.<i>w</i>')} ∈ [−1, 1]²`,
        `<i>H</i><sub>prev</sub> = ${frac(`(${s3(trace.prevCS.x)}, ${s3(trace.prevCS.y)})`, `<span class="em-warn">${pwStr}</span>`)} = (<span class="em">${s3(pndcX)}</span>, <span class="em">${s3(pndcY)}</span>)`,
        `物体越近，分母 <code>w_p</code> 越小，横向偏移被放得越大；对照上方俯视图的近远柱状条。`,
        'warn'
      );

      html += fvCard(
        3,
        '尺子换算：把 [-1, 1] 映射到 [0, 1] 视口 UV',
        `prevUV = <i>H</i><sub>prev</sub> × 0.5 + 0.5`,
        `prevUV = (${s3(pndcX)}, ${s3(pndcY)}) × 0.5 + 0.5 = (<span class="em">${trace.prevUV.x.toFixed(3)}</span>, <span class="em">${trace.prevUV.y.toFixed(3)}</span>)`,
        `换算到和 <code>viewportUV</code> 相同的 <code>[0, 1]</code> 尺子，下一步就能直接相减。`,
        'hl'
      );

      matDetails.hidden = false;
      matSummary.textContent = `按需查看：上一帧完整 4×4 矩阵 M_VP,prev`;
      matBody.innerHTML = renderMat4Table(trace.prevVP, -1);
    } else if (state.step === 2) {
      matDetails.hidden = true;

      html += fvCard(
        1,
        '两帧 [0, 1] 视口 UV 直接相减：得原始屏幕速度',
        `<i>v</i><sub>raw</sub> = viewportUV − prevUV`,
        `<i>v</i><sub>raw</sub> = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)}) − (${trace.prevUV.x.toFixed(3)}, ${trace.prevUV.y.toFixed(3)}) = (<span class="em">${s3(trace.rawVel.x)}</span>, <span class="em">${s3(trace.rawVel.y)}</span>)`,
        `两帧都在 <code>[0, 1]</code> 尺子上，直接相减即屏幕偏移比例（不再需要旧书里从 <code>[-1, 1]</code> 换算的 <code>÷ 2.0</code>）。`
      );

      html += fvCard(
        2,
        '计算速度模长 speed，与上限 _MaxVelocity 比较',
        `speed = √(<i>v<sub>x</sub></i>² + <i>v<sub>y</sub></i>²)`,
        `speed = √((${s3(trace.rawVel.x)})² + (${s3(trace.rawVel.y)})²) = <span class="${trace.overSpeed ? 'em-warn' : 'em'}">${trace.rawSpeed.toFixed(4)}</span> &nbsp; ${trace.overSpeed ? '&gt; ' + state.maxVelocity.toFixed(2) + '（超速）' : '≤ ' + state.maxVelocity.toFixed(2) + '（安全）'}`,
        '',
        trace.overSpeed ? 'warn' : ''
      );

      const isUnclampedDanger = !state.velClampEnabled && trace.overSpeed;
      html += fvCard(
        3,
        isUnclampedDanger ? '已关限速（反例）：超速向量原样输出' : (trace.overSpeed ? '超速按比例缩回限速圆边（方向不变）' : '未超速：原样输出 velocity'),
        `<i>v</i> = <i>v</i><sub>raw</sub> × ${frac('MaxVel', 'speed')} &nbsp; (当 speed &gt; MaxVel)`,
        isUnclampedDanger
          ? `<i>v</i> = (<span class="em-bad">${s3(trace.vel.x)}</span>, <span class="em-bad">${s3(trace.vel.y)}</span>)（未截断！）`
          : (trace.overSpeed
            ? `<i>v</i> = (${s3(trace.rawVel.x)}, ${s3(trace.rawVel.y)}) × ${frac(state.maxVelocity.toFixed(2), trace.rawSpeed.toFixed(4))} = (<span class="em">${s3(trace.vel.x)}</span>, <span class="em">${s3(trace.vel.y)}</span>)`
            : `<i>v</i> = (<span class="em">${s3(trace.vel.x)}</span>, <span class="em">${s3(trace.vel.y)}</span>)`),
        isUnclampedDanger
          ? `<strong>对比顶部实时模糊监视器：</strong>关限速后采样点甩出过远，画面出现撕裂断层。`
          : `超速红虚线向量被等比压回限速圆周，滑动方向纹丝不动。`,
        isUnclampedDanger ? 'danger' : 'hl'
      );
    } else {
      matDetails.hidden = true;
      const N = state.sampleCount;
      const sc = state.blitScale;
      const scStr = sc.toFixed(2);
      const blackCnt = trace.samples.filter(s => s.inBlackPad).length;
      const firstSpecial = trace.samples.findIndex((s, i) => i >= 1 && (s.inBlackPad || s.hitWall));
      const isLockedIter = state.focusIter >= 1 && state.focusIter < N;
      const curIt = isLockedIter ? state.focusIter : (firstSpecial !== -1 ? firstSpecial : 1);
      const s0 = trace.samples[0];
      const sPrev = trace.samples[curIt - 1];
      const sCur = trace.samples[curIt];
      const sLast = trace.samples[N - 1];
      const sw = rgb => `<i class="mini-sw" style="background:rgb(${rgb[0]},${rgb[1]},${rgb[2]})"></i>(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
      const cwRow = (ln, codeHtml, liveHtml, whyHtml, cls) => `
        <div class="cw-row ${cls || ''}">
          <div class="cw-code"><span class="cw-ln">${ln}</span><code>${codeHtml}</code></div>
          <div class="cw-val">
            <div class="cw-live">${liveHtml}</div>
            ${whyHtml ? `<div class="cw-why">${whyHtml}</div>` : ''}
          </div>
        </div>`;

      const clampRowCls = !state.clampEnabled
        ? (sCur.inBlackPad ? 'is-indented is-skipped is-bad' : 'is-indented is-skipped')
        : (sCur.hitWall ? 'is-indented is-hit' : 'is-indented');
      const clampLive = !state.clampEnabled
        ? `（已关 clamp 反例）直接使用 <span class="${sCur.inBlackPad ? 'em-bad' : 'em-warn'}">(${sCur.usedTexU.toFixed(3)}, ${sCur.usedTexV.toFixed(3)})</span>`
        : (sCur.hitWall
          ? `clampedUV = <span class="em-warn">(${sCur.clampedTexU.toFixed(3)}, ${sCur.clampedTexV.toFixed(3)})</span>（被按回边界）`
          : `clampedUV = <span class="em">(${sCur.clampedTexU.toFixed(3)}, ${sCur.clampedTexV.toFixed(3)})</span>（未越界）`);
      const clampWhy = !state.clampEnabled
        ? (sCur.inBlackPad ? '越过 <code>' + scStr + '</code> 后 <code>sampler_LinearClamp</code> 拦不住，直接踩进黑边留白 <code>(0, 0, 0)</code>！' : '当前这轮还没越界；点上方「一键演练：贴边撞黑边」就能看到踩黑边。')
        : '<code>sampler_LinearClamp</code> 只拦到 <code>1.0</code>，必须手动 <code>clamp</code> 在 <code>[0, ' + scStr + ']</code> 内框里防踩黑边。';

      const rows = trace.samples.map((s, k) => {
        const cls = [
          'click-row',
          k === 0 ? 'init-row' : '',
          s.inBlackPad ? 'bad-row' : (s.hitWall ? 'hit-row' : ''),
          state.focusIter === k ? 'focus-row' : ''
        ].filter(Boolean).join(' ');
        const roundLbl = k === 0 ? '循环前' : `it = ${k}`;
        const stateTxt = k === 0 ? '起点 (L68)' : (s.inBlackPad ? '采黑边!' : (s.hitWall ? '撞墙弹回' : '内框安全'));
        const usedStr = state.clampEnabled
          ? `(${s.clampedTexU.toFixed(3)}, ${s.clampedTexV.toFixed(3)})`
          : `(${s.usedTexU.toFixed(3)}, ${s.usedTexV.toFixed(3)})`;
        const sumTxt = `(${s.sumRGB[0]}, ${s.sumRGB[1]}, ${s.sumRGB[2]})`;
        return `<tr class="${cls}" data-trace-iter="${k}">
          <td><b>${roundLbl}</b></td>
          <td>(${s.rawTexU.toFixed(3)}, ${s.rawTexV.toFixed(3)})</td>
          <td class="${s.hitWall && state.clampEnabled ? 'res-col' : ''}">${k === 0 ? '—（同左）' : usedStr}</td>
          <td>${stateTxt}</td>
          <td>${sw(s.rgb)} → <b>${sumTxt}</b></td>
        </tr>`;
      }).join('');

      const outCls = blackCnt > 0 ? 'is-bad' : 'is-out';
      html = `<div class="code-walk">
        <div class="cw-head">
          <b>Chapter13-MotionBlurWithDepthTexture.shader · L63–L77</b>
          <span>左：真实代码 · 右：实时值与白话（RGB 按 0–255 便于心算）</span>
        </div>

        <div class="cw-sec"><span>① 准备步长（循环前）</span></div>
        ${cwRow(63,
          `<span class="k">int</span> <span class="v">count</span> = <span class="fn">max</span>(_Chapter13SampleCount, 2);`,
          `count = max(${N}, 2) = <span class="em">${N}</span>`,
          '至少采 2 次，防止下一行分母 <code>count - 1</code> 变成 0。')}
        ${cwRow(64,
          `<span class="k">float2</span> <span class="v">texVelocity</span> = velocity * _BlitScaleBias.xy;`,
          `(${s3(trace.vel.x)}, ${s3(trace.vel.y)}) * ${scStr} = <span class="em">(${s3(trace.texVel.x)}, ${s3(trace.texVel.y)})</span>`,
          '<code>velocity</code> 还在 <code>[0, 1]</code> 视口尺子上，乘 <code>.xy</code> 换算进 <code>[0, ' + scStr + ']</code> 贴图内框（速度是偏移量，只缩放不加 <code>.zw</code>）。')}
        ${cwRow(65,
          `<span class="k">float2</span> <span class="v">stepUV</span> = (2.0 * texVelocity * _Chapter13BlurSize) / (count - 1);`,
          `(2 * (${s3(trace.texVel.x)}, ${s3(trace.texVel.y)}) * ${state.blurSize.toFixed(2)}) / ${N - 1} = <span class="em">(${s3(trace.stepUV.x)}, ${s3(trace.stepUV.y)})</span>`,
          '总跨度锁死为 <code>2 * texVelocity * BlurSize</code>，均分成 <code>count - 1</code> 步——<strong>调大 count 只插密、不拉长拖尾</strong>。')}

        <div class="cw-sec"><span>② 采第 1 个点（循环前初始化）</span></div>
        ${cwRow(67,
          `<span class="k">float2</span> <span class="v">sampleUV</span> = input.texcoord;`,
          `sampleUV = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)}) * ${scStr} = <span class="em">(${s0.rawTexU.toFixed(3)}, ${s0.rawTexV.toFixed(3)})</span>`,
          '当前像素在贴图里的起点；<code>Vert()</code> 已先用 <code>viewportUV * .xy + .zw</code> 算好。')}
        ${cwRow(68,
          `<span class="k">half3</span> <span class="v">sum</span> = <span class="fn">SAMPLE_TEXTURE2D_X</span>(_BlitTexture, sampler_LinearClamp, sampleUV).rgb;`,
          `sum = ${sw(s0.rgb)}`,
          '从当前帧清晰画面的起点 UV 实际采样 RGB，放进累加器 <code>sum</code>，所以下面 <code>for</code> 从 <code>it = 1</code> 开始（不是 0）。')}

        <div class="cw-sec">
          <span>③ for 循环：沿 stepUV 再采 ${N - 1} 次</span>
          <span class="cw-sec-tag ${isLockedIter ? 'locked' : ''}">${isLockedIter ? `当前锁定 it = ${curIt}` : `下 3 行以 it = ${curIt} 为例 · 点下表切换`}</span>
        </div>
        ${cwRow(69,
          `<span class="k">for</span> (<span class="k">int</span> <span class="v">it</span> = 1; it &lt; count; it++) {`,
          `it 依次取 ${Array.from({ length: N - 1 }, (_, i) => i + 1).join(', ')}（共跑 ${N - 1} 轮）`,
          '加上循环前的起点，总共采样正好 <code>' + N + '</code> 次。')}
        ${cwRow(71,
          `sampleUV += stepUV;`,
          `(${sPrev.rawTexU.toFixed(3)}, ${sPrev.rawTexV.toFixed(3)}) + (${s3(trace.stepUV.x)}, ${s3(trace.stepUV.y)}) = <span class="em">(${sCur.rawTexU.toFixed(3)}, ${sCur.rawTexV.toFixed(3)})</span>`,
          `第 <code>it = ${curIt}</code> 轮：顺着拖尾方向往前迈一步（注意是累加未钳制的 <code>sampleUV</code>，每步间距均匀）。`,
          'is-indented')}
        ${cwRow(73,
          `<span class="k">float2</span> <span class="v">clampedUV</span> = <span class="fn">clamp</span>(sampleUV, <span class="k">float2</span>(0.0, 0.0), _BlitScaleBias.xy);`,
          clampLive,
          clampWhy,
          clampRowCls)}
        ${cwRow(74,
          `sum += <span class="fn">SAMPLE_TEXTURE2D_X</span>(_BlitTexture, sampler_LinearClamp, clampedUV).rgb;`,
          `(${sPrev.sumRGB.join(', ')}) + ${sw(sCur.rgb)} = <span class="${sCur.inBlackPad ? 'em-bad' : 'em'}">(${sCur.sumRGB.join(', ')})</span>`,
          sCur.inBlackPad ? '<strong>这一轮踩到黑边 (0, 0, 0)</strong>，累加后把平均色直接拉暗！' : '把本轮采到的颜色累进 <code>sum</code>。',
          sCur.inBlackPad ? 'is-indented is-bad' : 'is-indented')}
        ${cwRow(75, `}`, `循环结束：sum = (${sLast.sumRGB.join(', ')})`, '')}

        <div class="cw-trace">
          <div class="cw-trace-cap">
            <span><b>完整执行记录</b>（点击任意一行可高亮上方画布落点，并把上 3 行代码切到该轮数值）</span>
            <span>${state.focusIter === -1 ? '当前：显示全部' : (state.focusIter === 0 ? '已选中：循环前起点（再点取消）' : `已选中：it = ${state.focusIter}（再点取消）`)}</span>
          </div>
          <table class="comp-tbl">
            <thead>
              <tr><th>执行阶段</th><th>sampleUV（钳制前）</th><th>clampedUV（实际采样）</th><th>状态</th><th>本轮采样 → 累加 sum</th></tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>

        <div class="cw-sec"><span>④ 求平均输出</span></div>
        ${cwRow(77,
          `<span class="k">return half4</span>(sum / count, 1.0);`,
          `(${sLast.sumRGB.join(', ')}) / ${N} = <span class="${blackCnt > 0 ? 'em-bad' : 'em'}">${sw(trace.avgRGB)}</span>`,
          blackCnt > 0
            ? `含 <strong>${blackCnt} 次黑边 (0, 0, 0)</strong>，输出明显变暗；点上方恢复 <code>clamp</code> 对比。`
            : `除以总次数 <code>${N}</code>：静止时 ${N} 次全采原地、原色不变；运动时自动融成拖尾。`,
          outCls)}
      </div>`;
    }

    derivSteps.innerHTML = html;

    if (state.step === 3) {
      derivSteps.querySelectorAll('tr[data-trace-iter]').forEach(tr => {
        tr.addEventListener('click', () => {
          const k = parseInt(tr.dataset.traceIter, 10);
          state.focusIter = state.focusIter === k ? -1 : k;
          recomputeAndDraw();
        });
      });
    }

    if (!state.clampEnabled) {
      previewTag.textContent = '已关 clamp · 右缘渗黑边!';
    } else if (!state.velClampEnabled && trace.overSpeed) {
      previewTag.textContent = '已关限速 · 极速撕裂!';
    } else if (state.blurSize === 0 || Math.abs(state.camDx) < 0.01) {
      previewTag.textContent = '无模糊（清晰原图）';
    } else {
      previewTag.textContent = `N=${state.sampleCount} · 近景糊 / 远墙清`;
    }
  }

  let latestTrace = null;

  function recomputeAndDraw() {
    prevVirtCam.position.set(0, CAM_Y, CAM_Z);
    prevVirtCam.lookAt(0, CAM_Y, -5);
    prevVirtCam.updateMatrixWorld();
    prevVirtCam.updateProjectionMatrix();

    currVirtCam.position.set(state.camDx, CAM_Y, CAM_Z);
    currVirtCam.lookAt(state.camDx, CAM_Y, -5);
    currVirtCam.updateMatrixWorld();
    currVirtCam.updateProjectionMatrix();

    currRig.position.copy(currVirtCam.position);
    currRig.quaternion.copy(currVirtCam.quaternion);
    currRig.updateMatrixWorld();

    prevRig.position.copy(prevVirtCam.position);
    prevRig.quaternion.copy(prevVirtCam.quaternion);
    prevRig.updateMatrixWorld();

    const currVP = new THREE.Matrix4().multiplyMatrices(currVirtCam.projectionMatrix, currVirtCam.matrixWorldInverse);
    const currVPInv = currVP.clone().invert();
    const prevVP = new THREE.Matrix4().multiplyMatrices(prevVirtCam.projectionMatrix, prevVirtCam.matrixWorldInverse);

    renderVirtualTargetsAndBlur(currVPInv, prevVP);

    // Step 1
    const hitClip = new THREE.Vector4(state.hitWS.x, state.hitWS.y, state.hitWS.z, 1.0).applyMatrix4(currVP);
    const ndcX = hitClip.x / hitClip.w;
    const ndcY = hitClip.y / hitClip.w;
    const ndcZ = hitClip.z / hitClip.w;
    const uv = new THREE.Vector2(ndcX * 0.5 + 0.5, ndcY * 0.5 + 0.5);

    const H = new THREE.Vector4(uv.x * 2 - 1, uv.y * 2 - 1, ndcZ, 1.0);
    const D = H.clone().applyMatrix4(currVPInv);
    const badDPos = new THREE.Vector3(D.x, D.y, D.z);
    const worldPos = new THREE.Vector3(D.x / D.w, D.y / D.w, D.z / D.w);

    // Step 2
    const prevCS = new THREE.Vector4(worldPos.x, worldPos.y, worldPos.z, 1.0).applyMatrix4(prevVP);
    const prevUV = new THREE.Vector2((prevCS.x / prevCS.w) * 0.5 + 0.5, (prevCS.y / prevCS.w) * 0.5 + 0.5);

    // Step 3
    const rawVel = new THREE.Vector2(uv.x - prevUV.x, uv.y - prevUV.y);
    const rawSpeed = rawVel.length();
    const overSpeed = rawSpeed > state.maxVelocity;
    const clamped = overSpeed && state.velClampEnabled;
    const vel = rawVel.clone();
    if (clamped) vel.multiplyScalar(state.maxVelocity / rawSpeed);

    // Step 4
    const N = state.sampleCount;
    const sc = state.blitScale;
    if (state.focusIter >= N) state.focusIter = -1;

    const texStart = new THREE.Vector2(uv.x * sc, uv.y * sc);
    const texVel = new THREE.Vector2(vel.x * sc, vel.y * sc);
    const totalSpan = texVel.clone().multiplyScalar(2.0 * state.blurSize);
    const stepUV = totalSpan.clone().divideScalar(N - 1);

    const samples = [];
    let sr = 0, sg = 0, sb = 0;
    for (let k = 0; k < N; k++) {
      const rawTexU = texStart.x + stepUV.x * k;
      const rawTexV = texStart.y + stepUV.y * k;
      const clampedTexU = Math.max(0, Math.min(sc, rawTexU));
      const clampedTexV = Math.max(0, Math.min(sc, rawTexV));
      const hitWall = k > 0 && (rawTexU < 0 || rawTexU > sc || rawTexV < 0 || rawTexV > sc);

      let usedTexU, usedTexV, inBlackPad, rgb;
      if (state.clampEnabled) {
        usedTexU = clampedTexU; usedTexV = clampedTexV;
        inBlackPad = false;
        rgb = sampleVirtualRGB(usedTexU / sc, usedTexV / sc);
      } else {
        usedTexU = Math.max(0, Math.min(1, rawTexU));
        usedTexV = Math.max(0, Math.min(1, rawTexV));
        inBlackPad = usedTexU > sc || usedTexV > sc;
        rgb = inBlackPad ? [0, 0, 0] : sampleVirtualRGB(usedTexU / sc, usedTexV / sc);
      }
      sr += rgb[0]; sg += rgb[1]; sb += rgb[2];
      samples.push({
        rawTexU, rawTexV, clampedTexU, clampedTexV, usedTexU, usedTexV,
        vpU: Math.max(0, Math.min(1, usedTexU / sc)),
        vpV: Math.max(0, Math.min(1, usedTexV / sc)),
        hitWall, inBlackPad, rgb, sumRGB: [sr, sg, sb]
      });
    }
    const avgRGB = [Math.round(sr / N), Math.round(sg / N), Math.round(sb / N)];

    // Update 3D markers
    const currPlanePt = uvToNearPlaneWorld(currRig, uv.x, uv.y);
    const prevPlanePt = uvToNearPlaneWorld(prevRig, prevUV.x, prevUV.y);
    const prevProjectedOnCurr = uvToNearPlaneWorld(currRig, prevUV.x, prevUV.y);

    nailMarker.position.copy(worldPos);
    currUvMarker.position.copy(currPlanePt);
    setLinePts(currRayLine, currVirtCam.position, worldPos);

    const showBadD = state.step === 0 && state.showBadD;
    badDMarker.visible = showBadD;
    badDLinkLine.visible = showBadD;
    badDMarker.position.copy(badDPos);
    setLinePts(badDLinkLine, badDPos, worldPos);

    const showPrev = state.step >= 1;
    prevRig.visible = showPrev;
    prevRayLine.visible = showPrev;
    prevUvMarker.visible = showPrev;
    camMoveLine.visible = showPrev && Math.abs(state.camDx) > 0.02;

    prevUvMarker.position.copy(prevPlanePt);
    setLinePts(prevRayLine, prevVirtCam.position, worldPos);
    setLinePts(camMoveLine, prevVirtCam.position, currVirtCam.position);

    const showVel = state.step >= 2;
    velOnPlaneLine.visible = showVel;
    prevOnCurrMarker.visible = state.step === 2;
    prevOnCurrMarker.position.copy(prevProjectedOnCurr);
    const velEndPlanePt = uvToNearPlaneWorld(currRig, Math.max(0, Math.min(1, uv.x + vel.x)), Math.max(0, Math.min(1, uv.y + vel.y)));
    setLinePts(velOnPlaneLine, currPlanePt, velEndPlanePt);

    sampleMarkers.forEach((m, i) => {
      if (state.step === 3 && i < N) {
        m.visible = true;
        m.position.copy(uvToNearPlaneWorld(currRig, samples[i].vpU, samples[i].vpV));
      } else {
        m.visible = false;
      }
    });

    latestTrace = {
      hitClip, H, uv, D, currVP, currVPInv, prevVP, badDPos, worldPos,
      prevCS, prevUV, rawVel, rawSpeed, overSpeed, clamped, vel,
      texStart, texVel, totalSpan, stepUV, samples, avgRGB,
      distZ: Math.abs(currVirtCam.position.z - worldPos.z),
      currPlanePt, prevPlanePt
    };

    drawUvInspector(latestTrace);
    updateLessonCard(latestTrace);
  }

  // Anti-overlap 3D projected label placement
  function placeTagsAntiOverlap(items) {
    const w = stageCanvas.clientWidth;
    const h = stageCanvas.clientHeight;
    const visible = [];

    for (const it of items) {
      if (!it.visible) { it.el.style.display = 'none'; continue; }
      const p = it.pos.clone().project(obsCam);
      if (p.z > 1) { it.el.style.display = 'none'; continue; }
      const x = Math.max(58, Math.min(w - 58, (p.x * 0.5 + 0.5) * w));
      const y = Math.max(30, Math.min(h - 36, (-p.y * 0.5 + 0.5) * h));
      visible.push({ el: it.el, x, y });
    }

    visible.sort((a, b) => a.y - b.y);
    for (let i = 1; i < visible.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(visible[i].x - visible[j].x) < 116 && Math.abs(visible[i].y - visible[j].y) < 26) {
          visible[i].y = Math.min(h - 32, visible[j].y + 27);
        }
      }
    }

    for (const v of visible) {
      v.el.style.display = 'block';
      v.el.style.left = v.x + 'px';
      v.el.style.top = v.y + 'px';
    }
  }

  function resizeIfNeeded() {
    const w = stageCanvas.clientWidth;
    const h = stageCanvas.clientHeight;
    if (w === 0 || h === 0) return;
    if (stageCanvas.width !== Math.round(w * renderer.getPixelRatio()) ||
        stageCanvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      obsCam.aspect = w / h;
      obsCam.updateProjectionMatrix();
    }
  }

  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (state.playing) {
      state.playPhase += dt * 1.35;
      state.camDx = Math.sin(state.playPhase) * 1.75;
      slCamDx.value = state.camDx.toFixed(2);
      outCamDx.textContent = (state.camDx >= 0 ? '+' : '') + state.camDx.toFixed(2) + ' m';
      recomputeAndDraw();
    }

    resizeIfNeeded();
    renderer.render(mainScene, obsCam);

    if (latestTrace) {
      placeTagsAntiOverlap([
        { el: tagCurrCam, pos: currVirtCam.position.clone().add(new THREE.Vector3(0.32, -0.44, 0.25)), visible: true },
        { el: tagPrevCam, pos: prevVirtCam.position.clone().add(new THREE.Vector3(-0.34, -0.44, 0.25)), visible: state.step >= 1 },
        { el: tagWorldPos, pos: latestTrace.worldPos.clone().add(new THREE.Vector3(0, 0.34, 0)), visible: true },
        { el: tagBadD, pos: latestTrace.badDPos.clone().add(new THREE.Vector3(0, -0.34, 0)), visible: state.step === 0 && state.showBadD },
        { el: tagCurrUV, pos: latestTrace.currPlanePt.clone().add(new THREE.Vector3(0, 0.42, 0)), visible: state.step === 0 },
        { el: tagPrevUV, pos: latestTrace.prevPlanePt.clone().add(new THREE.Vector3(0, 0.42, 0)), visible: state.step === 1 }
      ]);
    }
  }

  // Wiring
  function setStep(idx, scrollToSteps) {
    state.step = Math.max(0, Math.min(3, idx));
    recomputeAndDraw();
    if (scrollToSteps && stepsDock) {
      const top = stepsDock.getBoundingClientRect().top + window.scrollY - 12;
      if (window.scrollY > top + 80) window.scrollTo({ top, behavior: 'smooth' });
    }
  }
  stepBtns.forEach(b => b.addEventListener('click', () => setStep(parseInt(b.dataset.step, 10), false)));
  btnPrev.addEventListener('click', () => setStep(state.step - 1, true));
  btnNext.addEventListener('click', () => setStep(state.step + 1, true));
  btnJumpStage.addEventListener('click', () => {
    if (theaterTop) theaterTop.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  targetBtns.forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.target;
    state.targetKey = key;
    state.hitWS.copy(TARGET_PRESETS[key].point);
    targetBtns.forEach(x => x.classList.toggle('active', x === b));
    recomputeAndDraw();
  }));

  viewBtns.forEach(b => b.addEventListener('click', () => setCameraViewPreset(b.dataset.camview)));

  btnPlay.addEventListener('click', () => {
    state.playing = !state.playing;
    btnPlay.textContent = state.playing ? '⏸ 暂停摆动' : '▶ 摆动相机';
    btnPlay.classList.toggle('play-on', state.playing);
  });

  slCamDx.addEventListener('input', () => {
    state.playing = false;
    btnPlay.textContent = '▶ 摆动相机';
    btnPlay.classList.remove('play-on');
    state.camDx = parseFloat(slCamDx.value);
    outCamDx.textContent = (state.camDx >= 0 ? '+' : '') + state.camDx.toFixed(2) + ' m';
    recomputeAndDraw();
  });
  slBlur.addEventListener('input', () => {
    state.blurSize = parseFloat(slBlur.value);
    outBlur.textContent = state.blurSize.toFixed(2);
    recomputeAndDraw();
  });
  slSamples.addEventListener('input', () => {
    state.sampleCount = parseInt(slSamples.value, 10);
    outSamples.textContent = state.sampleCount + ' 次';
    recomputeAndDraw();
  });
  slMaxVel.addEventListener('input', () => {
    state.maxVelocity = parseFloat(slMaxVel.value);
    outMaxVel.textContent = state.maxVelocity.toFixed(2);
    recomputeAndDraw();
  });

  setCameraViewPreset('iso');
  resizeIfNeeded();
  recomputeAndDraw();
  requestAnimationFrame(animate);
})();

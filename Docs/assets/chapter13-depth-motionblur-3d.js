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

  const S4_W = 520;
  const S4_H = 260;

  const STEPS = [
    {
      badge: 'STEP 1 / 4 · 反推 worldPos',
      title: '为什么乘完当前 VP 逆矩阵后，必须再除以 D.w？',
      lead: '正向渲染把坐标除以了深度 w_c；反推乘逆矩阵时，数乘结合律把 1/w_c 透给了第 4 格（原本的 1 变成 1/w_c），所以整体除以 D.w 恰好抵消缩放、复原世界点 W。',
      premise: '坐标约定：屏幕 <code>uv ∈ [0,1]²</code>；NDC 齐次点 <code>H = (2u−1, 2v−1, 2d−1, 1)</code>；世界点 <code>W = (W_x, W_y, W_z, 1)</code>。',
      codeTitle: '本步核心代码（ComputeWorldSpacePosition 展开）',
      code:
`float depth = SampleSceneDepth(viewportUV);
float4 D = mul(_Chapter13CurrentVPInverse, H);
float3 worldPos = D.xyz / D.w; // 抵消 1/w_c，还原真实世界点 W`
    },
    {
      badge: 'STEP 2 / 4 · 重投回上一帧相机',
      title: '把同一个世界点 W 投回上一帧，怎么得到上一帧 UV？',
      lead: '假定世界点 W 本身没动，乘上一帧矩阵 M_VP,prev 后再做一次透视除法（÷ P_prev.w）产生“近大远小”，最后把 [-1, 1] 换算到 [0, 1]。',
      premise: '已知上一帧相机在 <code>(0, 1.35, 5.20)</code>，将 Step 1 还原出的同一世界点 <code>W</code> 重投进上一帧画面。',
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
      premise: '对照左下角「屏幕放大镜」观察青点 <code>viewportUV</code>、橙点 <code>prevUV</code> 与红色虚线限速圆。',
      codeTitle: '本步核心代码（算速度 + 模长钳制）',
      code:
`float2 velocity = viewportUV - prevViewportUV;
float speed = length(velocity);
if (speed > _Chapter13MaxVelocity)
    velocity *= _Chapter13MaxVelocity / speed;`
    },
    {
      badge: 'STEP 4 / 4 · _BlitScaleBias & clamp 采样',
      title: '为什么要乘 _BlitScaleBias.xy，且每次循环都 clamp？',
      lead: 'URP 的 _BlitTexture 右上角常有黑边留白：速度先乘 _BlitScaleBias.xy 缩进有效内框，再按 N−1 等分迈步并用 clamp 把越界点按在边界上，绝不采黑边。',
      premise: '',
      codeTitle: '本步核心代码（折算贴图步距 + for 循环 + clamp 防黑边）',
      code:
`float2 texVelocity = velocity * _BlitScaleBias.xy;
float2 stepUV = (2.0 * texVelocity * _Chapter13BlurSize) / (count - 1);
for (int it = 1; it < count; it++) {
    sampleUV += stepUV;
    float2 clampedUV = clamp(sampleUV, 0.0, _BlitScaleBias.xy);
    sum += SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, clampedUV).rgb;
}`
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
  const step4Canvas = document.getElementById('step4Canvas');
  const ctxUv = uvCanvas.getContext('2d');
  const ctxBlur = blurCanvas.getContext('2d');
  const ctxS4 = step4Canvas.getContext('2d');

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

  const stepBadge = document.getElementById('stepBadge');
  const stepTitle = document.getElementById('stepTitle');
  const stepLead = document.getElementById('stepLead');
  const coordPremise = document.getElementById('coordPremise');
  const actionStrip = document.getElementById('actionStrip');
  const step4Panel = document.getElementById('step4Panel');
  const step4Status = document.getElementById('step4Status');
  const step4Controls = document.getElementById('step4Controls');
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
  // Procedural textures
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
    g.fillStyle = '#203642';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#2c4a58';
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
  hctx.fillStyle = '#090d10';
  hctx.fillRect(0, 0, 12, 12);
  hctx.strokeStyle = '#243138';
  hctx.lineWidth = 2;
  hctx.beginPath();
  hctx.moveTo(-2, 12); hctx.lineTo(12, -2);
  hctx.moveTo(4, 14); hctx.lineTo(14, 4);
  hctx.stroke();

  // ---------------------------------------------------------------------------
  // Three.js Setup (Left 3D Dual-Frustum Stage)
  // ---------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas: stageCanvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const mainScene = new THREE.Scene();
  const virtualScene = new THREE.Scene();
  virtualScene.background = new THREE.Color(0x0c1921);

  function addLights(sc) {
    sc.add(new THREE.AmbientLight(0xdceff2, 0.74));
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
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x152b31, roughness: 0.85 });

  const pickables = [];
  function populateWorld(sc, recordPickables) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 16), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -0.5);
    sc.add(floor);

    if (recordPickables) {
      const grid = new THREE.GridHelper(16, 16, 0x2e646e, 0x1b3d44);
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

  const currRig = createCameraRig(0x4ee6b8, true);
  const prevRig = createCameraRig(0xffad42, false);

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

  const currRayLine = makeLine(0x4ee6b8, false);
  const prevRayLine = makeLine(0xffad42, false);
  const camMoveLine = makeLine(0xffffff, false);
  const velOnPlaneLine = makeLine(0xff6b6b, false);
  const badDLinkLine = makeLine(0xff6b6b, true);

  function makeMarker(radius, colorHex) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 18, 14),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    mainScene.add(m);
    return m;
  }

  const nailMarker = makeMarker(0.11, 0xffe169);
  const badDMarker = makeMarker(0.10, 0xff5a5a);
  const currUvMarker = makeMarker(0.048, 0x4ee6b8);
  const prevUvMarker = makeMarker(0.048, 0xffad42);
  const prevOnCurrMarker = makeMarker(0.042, 0xffad42);

  const sampleMarkers = [];
  for (let i = 0; i < 9; i++) {
    const m = makeMarker(0.036, i === 0 ? 0x4ee6b8 : 0xff6b6b);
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
  const tagCurrCam = createTag('当前相机', '#4ee6b8');
  const tagPrevCam = createTag('上一帧相机', '#ffad42');
  const tagWorldPos = createTag('worldPos (W)', '#ffe169');
  const tagBadD = createTag('未除 D.w 的错位点 D', '#ff7575');
  const tagCurrUV = createTag('viewportUV', '#4ee6b8');
  const tagPrevUV = createTag('prevUV', '#ffad42');

  const obsCam = new THREE.PerspectiveCamera(42, 1.5, 0.1, 80);
  const orbit = {
    yaw: 0.64,
    pitch: 0.36,
    dist: 10.4,
    target: new THREE.Vector3(0.15, 1.2, 1.45),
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
      orbit.yaw = 0.64; orbit.pitch = 0.36; orbit.dist = 10.4;
      orbit.target.set(0.15, 1.2, 1.45);
    } else if (view === 'top') {
      orbit.yaw = 0.0; orbit.pitch = 1.46; orbit.dist = 14.4;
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
    const tmpC = document.createElement('canvas');
    tmpC.width = RT_W; tmpC.height = RT_H;
    const tmpG = tmpC.getContext('2d');
    const outImg = tmpG.createImageData(RT_W, RT_H);
    const od = outImg.data;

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
    tmpG.putImageData(outImg, 0, 0);
    ctxBlur.clearRect(0, 0, outW, outH);
    ctxBlur.drawImage(tmpC, 0, 0, outW, outH);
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

      ctxUv.fillStyle = '#ffad42';
      ctxUv.beginPath(); ctxUv.arc(px, py, 5, 0, Math.PI * 2); ctxUv.fill();
      ctxUv.strokeStyle = '#071619'; ctxUv.lineWidth = 1.5; ctxUv.stroke();
    }

    if (state.step >= 2) {
      ctxUv.strokeStyle = trace.overSpeed ? '#ff6b6b' : 'rgba(255, 107, 107, 0.55)';
      ctxUv.setLineDash([4, 4]);
      ctxUv.lineWidth = 1.5;
      ctxUv.beginPath();
      ctxUv.ellipse(cx, cy, state.maxVelocity * w, state.maxVelocity * h, 0, 0, Math.PI * 2);
      ctxUv.stroke();
      ctxUv.setLineDash([]);

      if (trace.overSpeed && state.velClampEnabled) {
        const [rxEnd, ryEnd] = toPx(trace.uv.x + trace.rawVel.x, trace.uv.y + trace.rawVel.y);
        ctxUv.strokeStyle = 'rgba(255, 107, 107, 0.45)';
        ctxUv.setLineDash([3, 3]);
        ctxUv.lineWidth = 1.6;
        ctxUv.beginPath(); ctxUv.moveTo(cx, cy); ctxUv.lineTo(rxEnd, ryEnd); ctxUv.stroke();
        ctxUv.setLineDash([]);
      }

      const [vxEnd, vyEnd] = toPx(trace.uv.x + trace.vel.x, trace.uv.y + trace.vel.y);
      ctxUv.strokeStyle = '#ff6b6b';
      ctxUv.lineWidth = 2.4;
      ctxUv.beginPath(); ctxUv.moveTo(cx, cy); ctxUv.lineTo(vxEnd, vyEnd); ctxUv.stroke();
    }

    if (state.step >= 3) {
      ctxUv.strokeStyle = 'rgba(255, 225, 105, 0.85)';
      ctxUv.lineWidth = 2;
      ctxUv.beginPath();
      trace.samples.forEach((s, i) => {
        const [sx, sy] = toPx(s.vpU, s.vpV);
        if (i === 0) ctxUv.moveTo(sx, sy); else ctxUv.lineTo(sx, sy);
      });
      ctxUv.stroke();

      trace.samples.forEach((s, i) => {
        const [sx, sy] = toPx(s.vpU, s.vpV);
        ctxUv.fillStyle = i === 0 ? '#4ee6b8' : (s.inBlackPad ? '#ff4d4d' : '#ffe169');
        ctxUv.beginPath(); ctxUv.arc(sx, sy, i === 0 ? 5.5 : 4.2, 0, Math.PI * 2); ctxUv.fill();
        ctxUv.strokeStyle = '#071619'; ctxUv.lineWidth = 1.3; ctxUv.stroke();
      });
    }

    ctxUv.fillStyle = '#4ee6b8';
    ctxUv.beginPath(); ctxUv.arc(cx, cy, 5.5, 0, Math.PI * 2); ctxUv.fill();
    ctxUv.strokeStyle = '#071619'; ctxUv.lineWidth = 1.6; ctxUv.stroke();

    ctxUv.font = 'bold 11px "Cascadia Mono", Consolas, monospace';
    ctxUv.fillStyle = '#4ee6b8';
    ctxUv.fillText(`curr (${trace.uv.x.toFixed(2)}, ${trace.uv.y.toFixed(2)})`, 8, 16);
    if (state.step >= 1) {
      ctxUv.fillStyle = '#ffad42';
      ctxUv.fillText(`prev (${trace.prevUV.x.toFixed(2)}, ${trace.prevUV.y.toFixed(2)})`, 8, 31);
    }
    if (state.step >= 2) {
      ctxUv.fillStyle = '#ff6b6b';
      ctxUv.fillText(`vel  (${trace.vel.x >= 0 ? '+' : ''}${trace.vel.x.toFixed(3)}, ${trace.vel.y >= 0 ? '+' : ''}${trace.vel.y.toFixed(3)})`, 8, 46);
    }
  }

  // ---------------------------------------------------------------------------
  // Step 4 Dedicated Canvas: _BlitScaleBias.xy Black Padding vs Inner Frame & clamp
  // ---------------------------------------------------------------------------
  function drawPill(ctx, cx, cy, text, bg, fg, border) {
    ctx.save();
    ctx.font = 'bold 11px "Microsoft YaHei UI", "Cascadia Mono", sans-serif';
    const w = ctx.measureText(text).width + 14;
    const h = 20;
    const x = Math.max(6, Math.min(S4_W - w - 6, cx - w / 2));
    const y = Math.max(6, Math.min(S4_H - h - 6, cy - h / 2));
    ctx.fillStyle = bg;
    ctx.strokeStyle = border || 'transparent';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 5);
    ctx.fill();
    if (border) ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
    ctx.restore();
  }

  function drawStep4Diagram(trace) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(S4_W * dpr);
    const th = Math.round(S4_H * dpr);
    if (step4Canvas.width !== tw || step4Canvas.height !== th) {
      step4Canvas.width = tw;
      step4Canvas.height = th;
    }
    const g = ctxS4;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#08171b';
    g.fillRect(0, 0, S4_W, S4_H);

    const scale = state.blitScale;
    const boxX = 24, boxY = 22, boxW = 315, boxH = 210;
    const toX = tu => boxX + tu * boxW;
    const toY = tv => boxY + (1 - tv) * boxH;

    // 1. Hatched unused black padding across [0,1]^2
    const pat = g.createPattern(hatchTile, 'repeat');
    g.fillStyle = pat || '#0b0f12';
    g.fillRect(boxX, boxY, boxW, boxH);

    g.strokeStyle = '#5c7278';
    g.setLineDash([5, 4]);
    g.lineWidth = 1.4;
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
    g.fillStyle = 'rgba(6, 18, 22, 0.28)';
    g.fillRect(innerX, innerY, innerW, innerH);
    g.restore();

    g.strokeStyle = '#4ee6b8';
    g.lineWidth = 2.2;
    g.strokeRect(innerX, innerY, innerW, innerH);

    g.font = 'bold 10.5px "Cascadia Mono", "Microsoft YaHei UI", monospace';
    g.fillStyle = '#8fa9ab';
    g.textAlign = 'left';
    g.fillText('(0,0)', boxX, boxY + boxH + 15);
    g.textAlign = 'right';
    g.fillText('(1,1) 显存外框', boxX + boxW, boxY - 6);

    if (scale <= 0.93) {
      const padMidY = boxY + (boxH - innerH) / 2;
      drawPill(g, boxX + boxW * 0.56, padMidY, '未使用黑边留白 (RGB=0,0,0)', 'rgba(15, 22, 26, 0.92)', '#ff9c9c', 'rgba(255, 107, 107, 0.45)');
    }

    const cornerX = toX(scale);
    const cornerY = toY(scale);
    g.fillStyle = '#4ee6b8';
    g.beginPath(); g.arc(cornerX, cornerY, 4.2, 0, Math.PI * 2); g.fill();
    g.font = 'bold 10.5px "Cascadia Mono", monospace';
    g.fillStyle = '#4ee6b8';
    g.textAlign = 'right';
    g.fillText(`_BlitScaleBias (${scale.toFixed(2)}, ${scale.toFixed(2)})`, cornerX - 8, cornerY + 15);

    // 3. Stepping trajectory & bounce-back arcs
    const samples = trace.samples;
    const clampVisX = tu => Math.max(boxX - 10, Math.min(boxX + boxW + 10, toX(tu)));
    const clampVisY = tv => Math.max(boxY - 10, Math.min(boxY + boxH + 10, toY(tv)));

    g.strokeStyle = 'rgba(255, 225, 105, 0.65)';
    g.setLineDash([4, 3]);
    g.lineWidth = 1.6;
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
      g.globalAlpha = focused ? 1.0 : 0.28;

      const rx = clampVisX(s.rawTexU), ry = clampVisY(s.rawTexV);
      const cx = clampVisX(s.clampedTexU), cy = clampVisY(s.clampedTexV);
      const ux = clampVisX(s.usedTexU), uy = clampVisY(s.usedTexV);

      if (k === 0) {
        g.fillStyle = '#4ee6b8';
        g.beginPath(); g.arc(rx, ry, 6, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#071619'; g.lineWidth = 1.8; g.stroke();
      } else if (!s.hitWall) {
        g.fillStyle = '#ffe169';
        g.beginPath(); g.arc(rx, ry, 5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#071619'; g.lineWidth = 1.4; g.stroke();
      } else if (state.clampEnabled) {
        g.fillStyle = '#08171b';
        g.strokeStyle = '#ff6b6b';
        g.lineWidth = 2;
        g.beginPath(); g.arc(rx, ry, 4.8, 0, Math.PI * 2); g.fill(); g.stroke();

        const dist = Math.hypot(cx - rx, cy - ry);
        const arcLift = Math.min(44, 14 + k * 7);
        const midX = (rx + cx) * 0.5;
        const midY = (ry + cy) * 0.5 - arcLift;
        const ax = cx + (rx > cx ? 3 : -3), ay = cy - 3;
        g.strokeStyle = '#ffe169';
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(rx, ry - 4);
        g.quadraticCurveTo(midX, midY, ax, ay);
        g.stroke();

        if (dist > 4) {
          const ang = Math.atan2(ay - midY, ax - midX);
          g.fillStyle = '#ffe169';
          g.beginPath();
          g.moveTo(ax, ay);
          g.lineTo(ax - 7 * Math.cos(ang - 0.45), ay - 7 * Math.sin(ang - 0.45));
          g.lineTo(ax - 7 * Math.cos(ang + 0.45), ay - 7 * Math.sin(ang + 0.45));
          g.closePath();
          g.fill();
        }

        g.fillStyle = '#ffe169';
        g.beginPath(); g.arc(cx, cy, 5.2, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#071619'; g.lineWidth = 1.5; g.stroke();
      } else {
        g.fillStyle = '#dc2626';
        g.beginPath(); g.arc(ux, uy, 6, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(ux - 3, uy - 3); g.lineTo(ux + 3, uy + 3);
        g.moveTo(ux + 3, uy - 3); g.lineTo(ux - 3, uy + 3);
        g.stroke();
      }

      if (state.focusIter === k) {
        const tx = s.hitWall && state.clampEnabled ? cx : ux;
        const ty = s.hitWall && state.clampEnabled ? cy : uy;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2;
        g.beginPath(); g.arc(tx, ty, 9.5, 0, Math.PI * 2); g.stroke();
        const tag = s.hitWall
          ? (state.clampEnabled ? `it=${k}: 弹回(${s.clampedTexU.toFixed(2)},${s.clampedTexV.toFixed(2)})` : `it=${k}: 采黑边(0,0,0)!`)
          : `it=${k}: (${s.usedTexU.toFixed(2)},${s.usedTexV.toFixed(2)})`;
        drawPill(g, tx, ty - 18, tag, '#071619', s.inBlackPad ? '#ff8a8a' : '#ffe169', '#4ee6b8');
      } else if (k === 0 || k === samples.length - 1) {
        g.fillStyle = '#ffffff';
        g.font = 'bold 10px "Cascadia Mono", monospace';
        g.textAlign = 'center';
        g.fillText(`${k}`, rx, ry + 15);
      }
      g.restore();
    });

    // 4. Right sidebar inside canvas
    const sx = 352, sw = 154;
    g.fillStyle = 'rgba(255, 255, 255, 0.04)';
    g.strokeStyle = '#21444a';
    g.lineWidth = 1;
    g.beginPath(); g.roundRect(sx, boxY, sw, boxH, 9); g.fill(); g.stroke();

    g.fillStyle = '#eaf5ee';
    g.font = 'bold 12px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('图例与防火墙状态', sx + 12, boxY + 22);

    const legend = [
      { type: 'cyan', text: 'it=0 起点 texcoord' },
      { type: 'gold', text: '有效采样 / 弹回点' },
      { type: state.clampEnabled ? 'hollow' : 'badx', text: state.clampEnabled ? '越界点 → 弹回内框' : '越界采黑边 (0,0,0)' },
      { type: 'hatch', text: 'RTHandle 黑边留白' }
    ];
    legend.forEach((item, idx) => {
      const ly = boxY + 46 + idx * 24;
      const lx = sx + 18;
      if (item.type === 'cyan') {
        g.fillStyle = '#4ee6b8'; g.beginPath(); g.arc(lx, ly, 4.5, 0, Math.PI * 2); g.fill();
      } else if (item.type === 'gold') {
        g.fillStyle = '#ffe169'; g.beginPath(); g.arc(lx, ly, 4.5, 0, Math.PI * 2); g.fill();
      } else if (item.type === 'hollow') {
        g.fillStyle = '#08171b'; g.strokeStyle = '#ff6b6b'; g.lineWidth = 1.8;
        g.beginPath(); g.arc(lx, ly, 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
      } else if (item.type === 'badx') {
        g.fillStyle = '#dc2626'; g.beginPath(); g.arc(lx, ly, 5, 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = pat || '#111'; g.strokeStyle = '#5c7278'; g.lineWidth = 1;
        g.fillRect(lx - 5, ly - 5, 10, 10); g.strokeRect(lx - 5, ly - 5, 10, 10);
      }
      g.fillStyle = '#cfe7e3';
      g.font = '11px "Microsoft YaHei UI", sans-serif';
      g.textAlign = 'left';
      g.fillText(item.text, lx + 12, ly + 4);
    });

    const vy = boxY + 146;
    const isDanger = blackCount > 0;
    const isBounced = hitCount > 0 && state.clampEnabled;
    g.fillStyle = isDanger ? 'rgba(220, 38, 38, 0.25)' : (isBounced ? 'rgba(255, 225, 105, 0.14)' : 'rgba(78, 230, 184, 0.12)');
    g.strokeStyle = isDanger ? '#ff6b6b' : (isBounced ? '#ffe169' : '#4ee6b8');
    g.lineWidth = 1.3;
    g.beginPath(); g.roundRect(sx + 10, vy, sw - 20, 52, 7); g.fill(); g.stroke();

    g.textAlign = 'center';
    g.font = 'bold 11.5px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = isDanger ? '#ff9c9c' : (isBounced ? '#ffe169' : '#4ee6b8');
    g.fillText(
      isDanger ? `${blackCount} / ${samples.length} 点采到黑边!`
        : (isBounced ? `${hitCount} / ${samples.length} 点撞墙弹回` : `0 / ${samples.length} 点越界`),
      sx + sw / 2, vy + 21
    );
    g.font = '10.5px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = '#dbeee8';
    g.fillText(
      isDanger ? '黑边 (0,0,0) 拉黑均色'
        : (isBounced ? `全被 clamp 拦在 ${scale.toFixed(2)}` : '点下方「贴边撞黑边」'),
      sx + sw / 2, vy + 40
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

  function renderControlsAndDiagrams(trace) {
    if (state.step === 0) {
      step4Panel.hidden = true;
      actionStrip.hidden = false;
      actionStrip.innerHTML = `
        <button type="button" class="whatif-btn danger ${state.showBadD ? 'active' : ''}" id="actToggleBadD">
          ${state.showBadD ? '左侧 3D 已标出：忘除 D.w 的错位点 D（点此隐藏）' : '在左侧 3D 标出：忘除 D.w 的错位点 D'}
        </button>
        <button type="button" class="whatif-btn subtle" id="actCompareFar">
          ${state.targetKey === 'far' ? '切回近处方块 (3m)' : '切到远处墙面 (10.2m) 对比'}
        </button>`;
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
      step4Panel.hidden = true;
      actionStrip.hidden = false;
      actionStrip.innerHTML = `
        <button type="button" class="whatif-btn ${state.camView === 'top' ? 'active' : ''}" id="actStep2Top">
          ${state.camView === 'top' ? '已切俯视（切回斜45°）' : '左侧 3D 切到俯视：对比近远偏角'}
        </button>
        <button type="button" class="whatif-btn subtle" id="actStep2Switch">
          ${state.targetKey === 'far' ? '切回近处方块 (w小→甩得远)' : '切到远处墙面 (w大→几乎不动)'}
        </button>`;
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
      step4Panel.hidden = true;
      actionStrip.hidden = false;
      const isFastPreset = Math.abs(state.camDx - 2.1) < 0.06 && Math.abs(state.maxVelocity - 0.06) < 0.01;
      actionStrip.innerHTML = `
        <button type="button" class="whatif-btn ${isFastPreset ? 'active' : ''}" id="actOverspeed">
          ${isFastPreset ? '恢复默认参数' : '一键甩头超速 (ΔX=+2.1m, 上限=0.06)'}
        </button>
        <button type="button" class="whatif-btn danger ${!state.velClampEnabled ? 'active' : ''}" id="actToggleVelClamp">
          ${state.velClampEnabled ? '一键反例：关掉限速看撕裂' : '反例已开：已关限速（点此恢复）'}
        </button>`;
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
        recomputeAndDraw();
      });
    } else {
      actionStrip.hidden = true;
      step4Panel.hidden = false;

      const hitCnt = trace.samples.filter(s => s.hitWall).length;
      const blackCnt = trace.samples.filter(s => s.inBlackPad).length;
      if (blackCnt > 0) { step4Status.textContent = `反例：${blackCnt} 点采到黑边!`; step4Status.classList.add('warn'); }
      else if (hitCnt > 0) { step4Status.textContent = `安全：${hitCnt} 点撞墙弹回 ${state.blitScale.toFixed(2)}`; step4Status.classList.remove('warn'); }
      else { step4Status.textContent = `内框安全 (${state.blitScale.toFixed(2)}²)`; step4Status.classList.remove('warn'); }

      const anyHit = hitCnt > 0;
      const isGhostMode = state.sampleCount === 3 && state.blurSize >= 1.1;
      let iterBtns = `<button type="button" class="iter-pill ${state.focusIter === -1 ? 'active' : ''}" data-iter="-1">全部</button>`;
      for (let i = 0; i < state.sampleCount; i++) {
        iterBtns += `<button type="button" class="iter-pill ${state.focusIter === i ? 'active' : ''}" data-iter="${i}">it=${i}</button>`;
      }

      step4Controls.innerHTML = `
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
            <span>_BlitScaleBias.xy</span>
            <input id="slBlitScale" type="range" min="0.65" max="1.00" step="0.01" value="${state.blitScale.toFixed(2)}" />
            <output id="outBlitScale">${state.blitScale.toFixed(2)}</output>
          </label>
          <div class="iter-pills"><span>聚焦:</span>${iterBtns}</div>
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
      step4Controls.querySelectorAll('.iter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          state.focusIter = parseInt(btn.dataset.iter, 10);
          recomputeAndDraw();
        });
      });

      drawStep4Diagram(trace);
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
    focusCodeTitle.textContent = info.codeTitle;
    focusCodeBody.textContent = info.code;

    // Clean, single-line current-state bar (zero visual clutter!)
    const wcStr = trace.hitClip.w.toFixed(2);
    paramsBar.innerHTML =
      `<span><b>当前观察点：</b>W = (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)}, 1)</span>` +
      `<span><b>距镜头深度：</b>w_c = ${wcStr} m</span>` +
      `<span><b>相机横移：</b>ΔX = ${s2(state.camDx)} m</span>` +
      `<span><b>参数：</b>N=${state.sampleCount} · _BlurSize=${state.blurSize.toFixed(2)} · _MaxVel=${state.maxVelocity.toFixed(2)} · _BlitScaleBias=${state.blitScale.toFixed(2)}</span>`;

    stepCounter.textContent = `${state.step + 1} / 4`;
    btnPrev.disabled = state.step === 0;
    btnNext.disabled = state.step === 3;

    stepBtns.forEach(b => {
      if (parseInt(b.dataset.step, 10) === state.step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });

    const tName = TARGET_PRESETS[state.targetKey]?.label || '自定义表面点';
    traceTargetTag.textContent = `${tName} · 距镜头 ${trace.distZ.toFixed(2)}m`;

    renderControlsAndDiagrams(trace);

    // Build spacious, crystal-clear Formula <-> Live-Value cards!
    let html = '';

    if (state.step === 0) {
      const dwStr = trace.D.w.toFixed(3);
      const wx = s2(trace.worldPos.x), wy = s2(trace.worldPos.y), wz = s2(trace.worldPos.z);

      html += fvCard(
        1,
        '正向渲染：世界点 W 经过两步才变成屏幕点 H',
        `${nw('<i>C</i> = <i>M</i><sub>VP</sub>·<i>W</i> = (<i>x<sub>c</sub></i>, <i>y<sub>c</sub></i>, <i>z<sub>c</sub></i>, <i>w<sub>c</sub></i>)')} ${arrowOp('÷ w_c')} ${nw(`<i>H</i> = ${frac('1', '<i>w<sub>c</sub></i>')}<i>C</i> = (${frac('<i>x<sub>c</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('<i>y<sub>c</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('<i>z<sub>c</sub></i>', '<i>w<sub>c</sub></i>')}, 1)`)}`,
        `${nw(`<i>C</i> = (${s2(trace.hitClip.x)}, ${s2(trace.hitClip.y)}, ${s2(trace.hitClip.z)}, <span class="em-warn">${wcStr}</span>)`)} ${arrowOp('÷ ' + wcStr)} ${nw(`<i>H</i> = (<span class="em">${s3(trace.H.x)}</span>, <span class="em">${s3(trace.H.y)}</span>, <span class="em">${s3(trace.H.z)}</span>, 1)`)}`,
        `反推时我们手里只有屏幕点 <code>H</code>（对应 <code>viewportUV = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)})</code>），并不知道当初除以的深度 <code>w_c</code> 是多少。`
      );

      html += fvCard(
        2,
        '乘逆矩阵 M_VP⁻¹：数乘结合律把 1/w_c 透给了第 4 格',
        `${nw('<i>D</i> = <i>M</i><sub>VP</sub><sup>−1</sup>·<i>H</i>')} = ${nw(`<i>M</i><sub>VP</sub><sup>−1</sup>(${frac('1', '<i>w<sub>c</sub></i>')}<i>C</i>)`)} = ${nw(`${frac('1', '<i>w<sub>c</sub></i>')}<i>W</i>`)} = ${nw(`(${frac('<i>W<sub>x</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('<i>W<sub>y</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('<i>W<sub>z</sub></i>', '<i>w<sub>c</sub></i>')}, ${frac('1', '<i>w<sub>c</sub></i>')})`)}`,
        `${nw(`<i>D</i> = ${frac('1', `<span class="em-warn">${wcStr}</span>`)}(${wx}, ${wy}, ${wz}, 1)`)} = ${nw(`(${s2(trace.D.x)}, ${s2(trace.D.y)}, ${s2(trace.D.z)}, <span class="em-warn">${dwStr}</span>)`)}`,
        `妙处就在第 4 格：原本固定为 <code>1</code> 的齐次分量变成了 <strong><code>D.w = 1 ÷ ${wcStr} = ${dwStr}</code></strong>，自动暴露了未知的缩放因子！`,
        'warn'
      );

      html += fvCard(
        3,
        '整体除以自己的第 4 格 D.w：缩放因子精准抵消，复原 W',
        `${nw(`<i>W</i> = ${frac('<i>D</i>', '<i>D.w</i>')}`)} = ${nw(`(${frac('<i>D<sub>x</sub></i>', '<i>D.w</i>')}, ${frac('<i>D<sub>y</sub></i>', '<i>D.w</i>')}, ${frac('<i>D<sub>z</sub></i>', '<i>D.w</i>')}, 1)`)} = ${nw('(<i>W<sub>x</sub></i>, <i>W<sub>y</sub></i>, <i>W<sub>z</sub></i>, 1)')}`,
        `${nw(`<i>W</i> = ${frac(`(${s2(trace.D.x)}, ${s2(trace.D.y)}, ${s2(trace.D.z)}, ${dwStr})`, `<span class="em-warn">${dwStr}</span>`)}`)} = ${nw(`(<span class="em">${wx}</span>, <span class="em">${wy}</span>, <span class="em">${wz}</span>, 1)`)}`,
        `若忘除 <code>D.w</code>，点会停在缩扁的红点 <code>(${s2(trace.D.x)}, ${s2(trace.D.y)}, ${s2(trace.D.z)})</code>（看左侧 3D 视口红点 vs 金色钉子）。`,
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
      const pwStr = trace.prevCS.w.toFixed(2);
      const wx = s2(trace.worldPos.x), wy = s2(trace.worldPos.y), wz = s2(trace.worldPos.z);

      html += fvCard(
        1,
        '乘上一帧矩阵 M_VP,prev：把静止的世界点 W 送进上一帧裁剪空间',
        `<i>P</i><sub>prev</sub> = <i>M</i><sub>VP,prev</sub> · <i>W</i> = (<i>x<sub>p</sub></i>, <i>y<sub>p</sub></i>, <i>z<sub>p</sub></i>, <i>w<sub>p</sub></i>)`,
        `<i>W</i> = (${wx}, ${wy}, ${wz}, 1) ${arrowOp('× M_VP,prev')} <i>P</i><sub>prev</sub> = (${s2(trace.prevCS.x)}, ${s2(trace.prevCS.y)}, ${s2(trace.prevCS.z)}, <span class="em-warn">${pwStr}</span>)`,
        `其中第 4 格 <code>P_prev.w = ${pwStr} m</code> 正是该点距上一帧相机的深度。`
      );

      html += fvCard(
        2,
        '透视除法 ÷ P_prev.w：近大远小在这里生效，得到上一帧 NDC',
        `<i>H</i><sub>prev</sub> = ${frac('<i>P</i><sub>prev</sub>.<i>xy</i>', '<i>P</i><sub>prev</sub>.<i>w</i>')} ∈ [−1, 1]²`,
        `<i>H</i><sub>prev</sub> = ${frac(`(${s2(trace.prevCS.x)}, ${s2(trace.prevCS.y)})`, `<span class="em-warn">${pwStr}</span>`)} = (<span class="em">${s3(pndcX)}</span>, <span class="em">${s3(pndcY)}</span>)`,
        `物体越近，分母 <code>w_p</code> 越小，横向偏移被放得越大；切到远处墙面（<code>w_p ≈ 10.2m</code>），落点几乎不偏。`,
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
        `因为两帧均已在 <code>[0, 1]</code> 尺子上，直接相减即屏幕偏移比例（不再需要旧书里从 <code>[-1, 1]</code> 换算的 <code>÷ 2.0</code>）。`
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
          ? `<strong>观察右下实时模糊：</strong>关掉限速后，高速横移会把采样点甩出过远，画面出现撕裂感。`
          : `看左下角屏幕放大镜：超速红虚线箭头被精准压回红色虚线圆边，角度纹丝不动。`,
        isUnclampedDanger ? 'danger' : 'hl'
      );
    } else {
      matDetails.hidden = true;
      const N = state.sampleCount;
      const sc = state.blitScale;
      const rExpr = trace.samples.map(s => s.rgb[0]).join('+');
      const gExpr = trace.samples.map(s => s.rgb[1]).join('+');
      const bExpr = trace.samples.map(s => s.rgb[2]).join('+');
      const blackCnt = trace.samples.filter(s => s.inBlackPad).length;

      html += fvCard(
        1,
        '折算进有效内框，并按 (N − 1) 等分单步步距',
        `<i>v</i><sub>tex</sub> = <i>v</i> · <i>S</i><sub>bias</sub> , &nbsp; Δuv = ${frac('2 · <i>v</i><sub>tex</sub> · BlurSize', '<i>N</i> − 1')}`,
        `起点 uv<sub>0</sub> = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)}) × ${sc.toFixed(2)} = (${trace.texStart.x.toFixed(3)}, ${trace.texStart.y.toFixed(3)})<br>` +
        `<i>v</i><sub>tex</sub> = (${s3(trace.vel.x)}, ${s3(trace.vel.y)}) × ${sc.toFixed(2)} = (${s3(trace.texVel.x)}, ${s3(trace.texVel.y)})<br>` +
        `Δuv = ${frac(`2 × (${s3(trace.texVel.x)}, ${s3(trace.texVel.y)}) × ${state.blurSize.toFixed(2)}`, `${N} − 1`)} = (<span class="em">${s3(trace.stepUV.x)}</span>, <span class="em">${s3(trace.stepUV.y)}</span>)`,
        `总跨度锁定为 <code>2·v_tex·BlurSize</code>：调高 <code>N</code> 只会把步距 <code>Δuv</code> 变小、点排更密，不会把尾巴拉长。`
      );

      const rows = trace.samples.map((s, k) => {
        const cls = [
          s.inBlackPad ? 'bad-row' : (s.hitWall ? 'hit-row' : ''),
          state.focusIter === k ? 'focus-row' : ''
        ].filter(Boolean).join(' ');
        const stateTxt = k === 0 ? '起点' : (s.inBlackPad ? '采黑边!' : (s.hitWall ? '撞墙弹回' : '内框'));
        const usedStr = state.clampEnabled
          ? `(${s.clampedTexU.toFixed(3)}, ${s.clampedTexV.toFixed(3)})`
          : `(${s.usedTexU.toFixed(3)}, ${s.usedTexV.toFixed(3)})`;
        const sw = `<i class="mini-sw" style="background:rgb(${s.rgb[0]},${s.rgb[1]},${s.rgb[2]})"></i>${s.rgb[0]},${s.rgb[1]},${s.rgb[2]}`;
        return `<tr class="${cls}">
          <td>${k}</td>
          <td>(${s.rawTexU.toFixed(3)}, ${s.rawTexV.toFixed(3)})</td>
          <td class="${s.hitWall && state.clampEnabled ? 'res-col' : ''}">${usedStr}</td>
          <td>${stateTxt}</td>
          <td>${sw}</td>
        </tr>`;
      }).join('');

      html += `<div class="fv-card ${blackCnt > 0 ? 'danger' : ''}">
        <div class="fv-head"><span class="fv-num">2</span><span>for (it = 0..${N - 1}) 逐次迈步与 clamp 防火墙</span></div>
        <div class="fv-row formula-row">
          <span class="fv-tag sym">公式</span>
          <div class="math-expr">uv<sub><i>k</i></sub> = uv<sub>0</sub> + <i>k</i> · Δuv , &nbsp; uv<sub><i>k</i></sub><sup>safe</sup> = clamp(uv<sub><i>k</i></sub>, (0, 0), <i>S</i><sub>bias</sub>)</div>
        </div>
        <div class="tbl-wrap">
          <table class="comp-tbl">
            <thead>
              <tr><th>it</th><th>未钳制 uv<sub>k</sub></th><th>实际采样 UV</th><th>状态</th><th>采得 RGB</th></tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;

      html += `<div class="fv-card ${blackCnt > 0 ? 'danger' : 'hl'}">
        <div class="fv-head"><span class="fv-num">3</span><span>${N} 个采样颜色求平均 → 输出最终像素</span></div>
        <div class="fv-row formula-row">
          <span class="fv-tag sym">公式</span>
          <div class="math-expr"><i>C</i><sub>out</sub> = ${frac('1', '<i>N</i>')} ∑ Tex(uv<sub><i>k</i></sub><sup>safe</sup>)</div>
        </div>
        <div class="fv-row value-row">
          <span class="fv-tag val">代入</span>
          <div class="val-expr">R = ${frac(rExpr, N)} = <span class="${blackCnt > 0 ? 'em-bad' : 'em'}">${trace.avgRGB[0]}</span> , &nbsp; G = ${frac(gExpr, N)} = <span class="${blackCnt > 0 ? 'em-bad' : 'em'}">${trace.avgRGB[1]}</span> , &nbsp; B = ${frac(bExpr, N)} = <span class="${blackCnt > 0 ? 'em-bad' : 'em'}">${trace.avgRGB[2]}</span></div>
        </div>
        <div class="avg-bar">
          <div class="avg-box" style="background:rgb(${trace.avgRGB[0]},${trace.avgRGB[1]},${trace.avgRGB[2]})"></div>
          <span>最终输出 RGB (${trace.avgRGB[0]}, ${trace.avgRGB[1]}, ${trace.avgRGB[2]})</span>
          ${blackCnt > 0 ? `<span style="color:#dc2626;">← 含 ${blackCnt} 次黑边 (0,0,0)，明显被染暗！</span>` : ''}
        </div>
      </div>`;
    }

    derivSteps.innerHTML = html;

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
        hitWall, inBlackPad, rgb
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
      hitClip, H, uv, D, currVPInv, prevVP, badDPos, worldPos,
      prevCS, prevUV, rawVel, rawSpeed, overSpeed, clamped, vel,
      texStart, texVel, totalSpan, stepUV, samples, avgRGB,
      distZ: Math.abs(currVirtCam.position.z - worldPos.z),
      currPlanePt, prevPlanePt
    };

    drawUvInspector(latestTrace);
    updateLessonCard(latestTrace);
  }

  function placeTag(el, worldVec, visible) {
    if (!visible) { el.style.display = 'none'; return; }
    const p = worldVec.clone().project(obsCam);
    if (p.z > 1) { el.style.display = 'none'; return; }
    const w = stageCanvas.clientWidth;
    const h = stageCanvas.clientHeight;
    el.style.display = 'block';
    el.style.left = ((p.x * 0.5 + 0.5) * w) + 'px';
    el.style.top = ((-p.y * 0.5 + 0.5) * h) + 'px';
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
      placeTag(tagCurrCam, currVirtCam.position.clone().add(new THREE.Vector3(0.32, -0.44, 0.25)), true);
      placeTag(tagPrevCam, prevVirtCam.position.clone().add(new THREE.Vector3(-0.34, -0.44, 0.25)), state.step >= 1);
      placeTag(tagWorldPos, latestTrace.worldPos.clone().add(new THREE.Vector3(0, 0.34, 0)), true);
      placeTag(tagBadD, latestTrace.badDPos.clone().add(new THREE.Vector3(0, -0.34, 0)), state.step === 0 && state.showBadD);
      placeTag(tagCurrUV, latestTrace.currPlanePt.clone().add(new THREE.Vector3(0, 0.42, 0)), state.step === 0);
      placeTag(tagPrevUV, latestTrace.prevPlanePt.clone().add(new THREE.Vector3(0, 0.42, 0)), state.step === 1);
    }
  }

  // Wiring
  function setStep(idx) {
    state.step = Math.max(0, Math.min(3, idx));
    recomputeAndDraw();
  }
  stepBtns.forEach(b => b.addEventListener('click', () => setStep(parseInt(b.dataset.step, 10))));
  btnPrev.addEventListener('click', () => setStep(state.step - 1));
  btnNext.addEventListener('click', () => setStep(state.step + 1));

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

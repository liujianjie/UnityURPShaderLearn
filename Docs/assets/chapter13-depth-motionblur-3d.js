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

  const STEPS = [
    {
      badge: 'STEP 1 / 4 · 反推 3D 位置与 D.w 的身世',
      title: '为什么乘完逆矩阵还要除以 D.w，才能还原 worldPos？',
      lead: '核心原因一句话：正向画到屏幕时，GPU 为了“近大远小”曾把整个坐标除以了距镜头深度 w_c；你手里拿到的屏幕点 H 已经被缩小了 w_c 倍。直接乘逆矩阵只会得到“缩小了 w_c 倍的假世界坐标 D”，必须再除以 D.w（正好等于 1 / w_c）才能把缩放还回去。',
      codeTitle: '本步核心代码（ComputeWorldSpacePosition 内部就是乘逆矩阵 + 除 D.w）',
      code:
`float depth = SampleSceneDepth(viewportUV);
float3 worldPos = ComputeWorldSpacePosition(viewportUV, depth, _Chapter13CurrentVPInverse);
// ↑ 展开后等价于：
// float4 D = mul(_Chapter13CurrentVPInverse, H);
// float3 worldPos = D.xyz / D.w;`,
      derivHeading: '三步推演：D.w 到底从哪冒出来的？（跟着当前数字复算）',
      tryHtml: '<b>动手验证：</b>切换上方的「近处方块 (3m)」和「远处墙面 (10.2m)」——观察左侧 3D 场景里的<strong>红色错位点 D</strong>：物体越远，当初被除以的 <code>w_c</code> 越大，没除 <code>D.w</code> 的点就越往原点缩扁，只有除以 <code>D.w</code> 才精准跳回金色钉子 <code>worldPos</code>！'
    },
    {
      badge: 'STEP 2 / 4 · 相机倒带重投影',
      title: '同一个 3D 钉子，为什么投回上一帧也要除以 prevCS.w？',
      lead: '假定这个 3D 钉子本身没动，把它乘以上一帧相机的矩阵 PreviousVP，就相当于从橙色“上一帧相机”重新拍它。乘完矩阵后坐标还在裁剪空间，必须像普通渲染一样再做一次“透视除法（÷ prevCS.w）”产生近大远小，再把 [-1, 1] 换算成 [0, 1] 贴图坐标。',
      codeTitle: '本步核心代码（ComputeNormalizedDeviceCoordinates 内部展开）',
      code:
`float2 prevViewportUV = ComputeNormalizedDeviceCoordinates(worldPos, _Chapter13PreviousVP);
// ↑ 展开后等价于：
// float4 prevCS = mul(_Chapter13PreviousVP, float4(worldPos, 1.0));
// float2 prevNDC = prevCS.xy / prevCS.w;        // 透视除法 -> [-1, 1]
// float2 prevViewportUV = prevNDC * 0.5 + 0.5;  // 尺子换算 -> [0, 1]`,
      derivHeading: '三步推演：3D 钉子怎样落到上一帧屏幕上？',
      tryHtml: '<b>动手验证：</b>点上方「俯视」视角，拖动「相机横移 ΔX」再对比「近处方块」和「远处墙面」：同样移动相机，近处 <code>prevCS.w</code> 小（除以一个小数，偏角被放大），所以上一帧落点甩出老远；远处 <code>prevCS.w</code> 大，落点几乎不动！'
    },
    {
      badge: 'STEP 3 / 4 · 两帧 UV 相减 & 限速',
      title: '两帧落点直接相减就是速度，为什么还要多一道限速？',
      lead: '因为 viewportUV 和 prevViewportUV 都已经换算到了 [0, 1] 贴图空间（不像旧书还在 [-1, 1] 还要再除以 2），直接相减就是像素一帧内滑过的 UV 偏移量。但一旦相机瞬移或甩头太猛，速度过大就会跨过半个屏幕，必须用 _MaxVelocity 把它按比例截短。',
      codeTitle: '本步核心代码（算速度 + 模长钳制）',
      code:
`float2 velocity = viewportUV - prevViewportUV;
float speed = length(velocity);
if (speed > _Chapter13MaxVelocity)
    velocity *= _Chapter13MaxVelocity / speed;`,
      derivHeading: '三步推演：速度向量与限速截断怎么算？',
      tryHtml: '<b>动手验证：</b>把「相机横移 ΔX」拉到 <code>+2.0m</code>，再把「限速阈值 _MaxVelocity」往左拖到 <code>0.05</code>——盯着左下角屏幕放大镜，红色虚线圆一缩小，原本冲出去的长箭头立刻被按比例截回圆边！'
    },
    {
      badge: 'STEP 4 / 4 · 沿速度线抓 N 点求平均',
      title: '为什么总跨度除以 (N - 1)，加采样数不会把尾巴拉长？',
      lead: '旧书固定只采 3 次（0、+1 步、+2 步），总跨度是 2 × velocity × _BlurSize。这里把同一段总跨度按 (N - 1) 等分：N = 3 时与原书完全一致；把 N 调高到 7 时，起点终点丝毫不变，只是中间多插了几个采样点，从而把离散重影融成丝滑拖尾。',
      codeTitle: '本步核心代码（等距多点采样求平均）',
      code:
`float2 stepUV = (2.0 * texVelocity * _Chapter13BlurSize) / (count - 1);
for (int it = 1; it < count; it++) {
    sampleUV += stepUV;
    sum += SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, clampedUV).rgb;
}
return half4(sum / count, 1.0);`,
      derivHeading: '三步推演：N 个采样点分别落在哪、抓了什么颜色？',
      tryHtml: '<b>动手验证：</b>选「近处方块」、把 <code>_BlurSize</code> 拉到 <code>1.30</code>，看 <code>N = 3</code> 时下面 3 个色块跳着抓、右下整屏出现重影；再把 <code>N</code> 拖到 <code>7</code>，看总跨度数字纹丝不动，采样点变密、重影瞬间消失！'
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
    showBadD: true,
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
  const ctxUv = uvCanvas.getContext('2d');
  const ctxBlur = blurCanvas.getContext('2d');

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
  const btnShowBadD = document.getElementById('btnShowBadD');
  const dwCompareBar = document.getElementById('dwCompareBar');

  const stepBadge = document.getElementById('stepBadge');
  const stepTitle = document.getElementById('stepTitle');
  const stepLead = document.getElementById('stepLead');
  const focusCodeTitle = document.getElementById('focusCodeTitle');
  const focusCodeBody = document.getElementById('focusCodeBody');
  const derivHeading = document.getElementById('derivHeading');
  const derivSteps = document.getElementById('derivSteps');
  const traceTargetTag = document.getElementById('traceTargetTag');
  const stepTry = document.getElementById('stepTry');
  const swatchRow = document.getElementById('swatchRow');
  const stepCounter = document.getElementById('stepCounter');
  const previewTag = document.getElementById('previewTag');
  const paramsBar = document.getElementById('paramsBar');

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

  // ---------------------------------------------------------------------------
  // Three.js Setup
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
  const badDLinkLine = makeLine(0xff6b6b, true); // Connects un-divided D to real worldPos

  function makeMarker(radius, colorHex) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 18, 14),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    mainScene.add(m);
    return m;
  }

  const nailMarker = makeMarker(0.11, 0xffe169);
  const badDMarker = makeMarker(0.10, 0xff5a5a); // Un-divided D = InvVP * H (wrong scale!)
  const currUvMarker = makeMarker(0.048, 0x4ee6b8);
  const prevUvMarker = makeMarker(0.048, 0xffad42);
  const prevOnCurrMarker = makeMarker(0.042, 0xffad42);

  const sampleMarkers = [];
  for (let i = 0; i < 9; i++) {
    const m = makeMarker(0.036, i === 0 ? 0x4ee6b8 : 0xff6b6b);
    m.visible = false;
    sampleMarkers.push(m);
  }

  // Floating 3D HTML tags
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
  const tagWorldPos = createTag('worldPos (除 D.w 后)', '#ffe169');
  const tagBadD = createTag('未除 D.w 的错位点 D', '#ff7575');
  const tagCurrUV = createTag('viewportUV', '#4ee6b8');
  const tagPrevUV = createTag('prevViewportUV', '#ffad42');

  // Observer camera + orbit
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
  // Frag() Math + Rendering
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
        if (spd > maxV) {
          const s = maxV / spd;
          vx *= s; vy *= s;
        }

        const stepU = (2.0 * vx * blurSize) / (N - 1);
        const stepV = (2.0 * vy * blurSize) / (N - 1);

        let sr = 0, sg = 0, sb = 0;
        let su = u, sv = v;
        for (let k = 0; k < N; k++) {
          const sx = Math.max(0, Math.min(RT_W - 1, Math.floor(su * RT_W)));
          const sy = Math.max(0, Math.min(RT_H - 1, Math.floor(sv * RT_H)));
          const so = (sy * RT_W + sx) * 4;
          sr += colorPixels[so];
          sg += colorPixels[so + 1];
          sb += colorPixels[so + 2];
          su += stepU;
          sv += stepV;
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
      ctxUv.strokeStyle = trace.clamped ? '#ff6b6b' : 'rgba(255, 107, 107, 0.55)';
      ctxUv.setLineDash([4, 4]);
      ctxUv.lineWidth = 1.5;
      ctxUv.beginPath();
      ctxUv.ellipse(cx, cy, state.maxVelocity * w, state.maxVelocity * h, 0, 0, Math.PI * 2);
      ctxUv.stroke();
      ctxUv.setLineDash([]);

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
        const [sx, sy] = toPx(s.u, s.v);
        if (i === 0) ctxUv.moveTo(sx, sy); else ctxUv.lineTo(sx, sy);
      });
      ctxUv.stroke();

      trace.samples.forEach((s, i) => {
        const [sx, sy] = toPx(s.u, s.v);
        ctxUv.fillStyle = i === 0 ? '#4ee6b8' : '#ffe169';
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

  function s2(v) { return (v >= 0 ? '+' : '') + v.toFixed(2); }
  function s3(v) { return (v >= 0 ? '+' : '') + v.toFixed(3); }

  function cardStep(num, title, whyHtml, eqHtml, variant) {
    return `<div class="dstep ${variant || ''}">
      <div class="dstep-title"><span class="dstep-num">${num}</span><span>${title}</span></div>
      <div class="dstep-why">${whyHtml}</div>
      <div class="dstep-eq">${eqHtml}</div>
    </div>`;
  }

  function renderMat4Table(mat4, hlRowIdx) {
    const e = mat4.elements; // column-major
    let rows = '';
    for (let r = 0; r < 4; r++) {
      const cls = r === hlRowIdx ? ' class="hl-row"' : '';
      rows += `<tr${cls}><th>第 ${r + 1} 行</th>` +
        `<td>${e[r].toFixed(3)}</td><td>${e[4 + r].toFixed(3)}</td><td>${e[8 + r].toFixed(3)}</td><td>${e[12 + r].toFixed(3)}</td></tr>`;
    }
    return `<table class="mat4"><thead><tr><th>行</th><th>列 1</th><th>列 2</th><th>列 3</th><th>列 4</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function updateLessonCard(trace) {
    const info = STEPS[state.step];
    stepBadge.textContent = info.badge;
    stepTitle.textContent = info.title;
    stepLead.textContent = info.lead;
    focusCodeTitle.textContent = info.codeTitle;
    focusCodeBody.textContent = info.code;
    derivHeading.textContent = info.derivHeading;
    stepTry.innerHTML = info.tryHtml;

    const fy = 1.0 / Math.tan(THREE.MathUtils.degToRad(CAM_FOV * 0.5));
    const fx = fy / CAM_ASPECT;
    paramsBar.innerHTML =
      `<span><b>已知场景参数：</b></span>` +
      `<span>当前相机 (${s2(state.camDx)}, ${CAM_Y.toFixed(2)}, ${CAM_Z.toFixed(2)})</span>` +
      `<span>上一帧相机 (0.00, ${CAM_Y.toFixed(2)}, ${CAM_Z.toFixed(2)})</span>` +
      `<span>FOV=${CAM_FOV}° · 宽高比=${CAM_ASPECT.toFixed(2)} (投影缩放 fx=${fx.toFixed(3)}, fy=${fy.toFixed(3)})</span>` +
      `<span>近/远面 near=${CAM_NEAR} / far=${CAM_FAR}</span>`;

    stepCounter.textContent = `${state.step + 1} / 4`;
    btnPrev.disabled = state.step === 0;
    btnNext.disabled = state.step === 3;
    dwCompareBar.hidden = state.step !== 0;

    btnShowBadD.classList.toggle('on', state.showBadD);
    btnShowBadD.textContent = state.showBadD ? '已显示错位点 D（点此隐藏）' : '在 3D 图中标出错位点 D';

    stepBtns.forEach(b => {
      if (parseInt(b.dataset.step, 10) === state.step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });

    const tName = TARGET_PRESETS[state.targetKey]?.label || '自定义表面点';
    traceTargetTag.textContent = `${tName} · 距镜头 ${trace.distZ.toFixed(2)}m`;

    const wc = trace.hitClip.w;
    let html = '';

    if (state.step === 0) {
      const dwStr = trace.D.w.toFixed(3);
      const wcStr = wc.toFixed(2);
      const row3 = trace.invRow3;
      const dotCheck = row3[0] * trace.H.x + row3[1] * trace.H.y + row3[2] * trace.H.z + row3[3] * 1.0;
      const pA = (CAM_FAR + CAM_NEAR) / (CAM_FAR - CAM_NEAR);
      const pB = (2.0 * CAM_FAR * CAM_NEAR) / (CAM_FAR - CAM_NEAR);
      const relCurrX = trace.worldPos.x - state.camDx;
      const relCurrY = trace.worldPos.y - CAM_Y;

      html += cardStep(
        1,
        '把当前像素的 C 和 H 从顶部已知参数一步步按出来（零黑盒）',
        `由顶部已知参数：当前相机在 <code>(${s2(state.camDx)}, ${CAM_Y.toFixed(2)}, ${CAM_Z.toFixed(2)})</code>，观察点在 <code>worldPos = (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)})</code>（齐次第 4 格固定 <strong><code>1</code></strong>）。<br>` +
        `先算相对当前相机的坐标：<code>Δx = ${s2(trace.worldPos.x)} − (${s2(state.camDx)}) = ${s2(relCurrX)}</code>，<code>Δy = ${s2(trace.worldPos.y)} − ${CAM_Y.toFixed(2)} = ${s2(relCurrY)}</code>，距镜头 <strong><code>w_c = ${CAM_Z.toFixed(2)} − (${s2(trace.worldPos.z)}) = ${wcStr}m</code></strong>。<br>` +
        `由顶部 <code>near=${CAM_NEAR}, far=${CAM_FAR}</code> 算出深度常数：<code>c1 = (far+near)/(far−near) = ${pA.toFixed(3)}</code>，<code>c2 = 2·far·near/(far−near) = ${pB.toFixed(3)}</code>。再乘顶部 <code>fx=${fx.toFixed(3)}, fy=${fy.toFixed(3)}</code> 得裁剪坐标 <code>C</code>，整体除以 <code>${wcStr}</code> 得你手里的屏幕点 <strong><code>H</code></strong>：`,
        `C.x = (${s2(relCurrX)})×${fx.toFixed(3)} = ${s2(trace.hitClip.x)}，C.y = (${s2(relCurrY)})×${fy.toFixed(3)} = ${s2(trace.hitClip.y)}，C.z = ${pA.toFixed(3)}×${wcStr} − ${pB.toFixed(3)} = ${s2(trace.hitClip.z)}，C.w = <span class="em-warn">${wcStr}</span><br>` +
        `H = C ÷ ${wcStr} = (<span class="em">${s2(trace.H.x)}</span>, <span class="em">${s2(trace.H.y)}</span>, <span class="em">${s2(trace.H.z)}</span>, 1.00)  ← 对应 viewportUV (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)})×2−1`
      );

      const matFold = `<details class="mat-fold" open>
        <summary>完整 4×4 逆矩阵 VP⁻¹（已默认展开并高亮第 4 行，点击可折叠）</summary>
        <div style="margin-top:6px;color:var(--muted);line-height:1.6;">
          上面已由 <code>near=${CAM_NEAR}, far=${CAM_FAR}</code> 算出 <code>c1 = ${pA.toFixed(3)}</code>、<code>c2 = ${pB.toFixed(3)}</code>（即 <code>H.z = ${pA.toFixed(3)} − ${pB.toFixed(3)} ÷ z</code>）。<br>
          倒解 <code>1/z</code> 直接得到第 4 行后两格：<strong><code>−1 ÷ ${pB.toFixed(3)} = ${row3[2].toFixed(3)}</code></strong>，<strong><code>${pA.toFixed(3)} ÷ ${pB.toFixed(3)} = +${row3[3].toFixed(3)}</code></strong>；前两格为 <code>0</code> 因深度与屏幕左右/上下无关。
        </div>
        ${renderMat4Table(trace.currVPInv, 3)}
      </details>`;

      html += `<div class="dstep warn">
        <div class="dstep-title"><span class="dstep-num">2</span><span>关键一步：把 ÷ ${wcStr} 提到矩阵外面，第 4 格的 1 跟着一起被除！</span></div>
        <div class="dstep-why">就像 <code>5 × (10 ÷ 2) = (5 × 10) ÷ 2</code>，矩阵乘法可提公因数：喂完整 <code>C</code> 给 <code>VP⁻¹</code> 会还原出第 4 格为 <strong><code>1</code></strong> 的 <code>worldPos</code>；实际喂进去的是缩小了 <code>${wcStr}</code> 倍的 <code>H = C ÷ ${wcStr}</code>，所以输出 <code>D</code> 的 <strong>4 格全部除以 ${wcStr}</strong>，第 4 格自然从 <code>1</code> 变成 <strong><code>1 ÷ ${wcStr} = ${dwStr}</code></strong>。</div>
        <div class="dstep-eq">
          D = VP⁻¹ × (C ÷ ${wcStr}) = (VP⁻¹ × C) ÷ ${wcStr} = (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)}, <span class="em">1</span>) ÷ <span class="em-warn">${wcStr}</span><br>
          <span style="color:var(--muted);font-weight:400;">用下方 VP⁻¹ 高亮第 4 行点乘上面第 ① 步算出的 H 实算验算：</span><br>
          D.w = [${row3[0].toFixed(2)}, ${row3[1].toFixed(2)}, ${row3[2].toFixed(2)}, ${row3[3].toFixed(2)}] · (${s2(trace.H.x)}, ${s2(trace.H.y)}, ${s2(trace.H.z)}, 1) = (${row3[2].toFixed(2)})×(${s2(trace.H.z)}) + (${row3[3].toFixed(2)})×1 = <span class="em-warn">${dotCheck.toFixed(3)}</span>
        </div>
        ${matFold}
      </div>`;

      const tbl = `<table class="comp-tbl">
        <thead>
          <tr><th>分量</th><th>原 worldPos</th><th>D = worldPos ÷ ${wcStr}（4格同缩）</th><th>D ÷ D.w(${dwStr})（4格还原）</th></tr>
        </thead>
        <tbody>
          <tr><td>x</td><td>${s2(trace.worldPos.x)}</td><td>${s2(trace.worldPos.x)} ÷ ${wcStr} = ${s2(trace.D.x)}</td><td class="res-col">${s2(trace.D.x)} ÷ ${dwStr} = ${s2(trace.worldPos.x)}</td></tr>
          <tr><td>y</td><td>${s2(trace.worldPos.y)}</td><td>${s2(trace.worldPos.y)} ÷ ${wcStr} = ${s2(trace.D.y)}</td><td class="res-col">${s2(trace.D.y)} ÷ ${dwStr} = ${s2(trace.worldPos.y)}</td></tr>
          <tr><td>z</td><td>${s2(trace.worldPos.z)}</td><td>${s2(trace.worldPos.z)} ÷ ${wcStr} = ${s2(trace.D.z)}</td><td class="res-col">${s2(trace.D.z)} ÷ ${dwStr} = ${s2(trace.worldPos.z)}</td></tr>
          <tr class="w-row"><td>w (尺子)</td><td>1.00</td><td>1.00 ÷ ${wcStr} = ${dwStr} ← 吐出缩放比</td><td>${dwStr} ÷ ${dwStr} = 1.00</td></tr>
        </tbody>
      </table>`;

      html += `<div class="dstep highlight">
        <div class="dstep-title"><span class="dstep-num">3</span><span>逐格对照：看“1 米尺子”怎么帮你把 4 格全部还回去</span></div>
        <div class="dstep-why">你事先并不知道 <code>${wcStr}</code> 是多少，但看见原本 <code>1.00</code> 的第 4 格变成了 <strong><code>${dwStr}</code></strong>，就立刻知道整条向量被乘了 <code>${dwStr}</code>。把 4 格一起除以 <code>D.w</code>，第 4 格回到 <code>1.00</code>，前 3 格就精准复原成 <code>worldPos</code>！</div>
        ${tbl}
      </div>`;
    } else if (state.step === 1) {
      const pndcX = trace.prevCS.x / trace.prevCS.w;
      const pndcY = trace.prevCS.y / trace.prevCS.w;
      const relX = trace.worldPos.x - 0.0;
      const relY = trace.worldPos.y - CAM_Y;
      const relDist = CAM_Z - trace.worldPos.z;
      const prevMatFold = `<details class="mat-fold" open>
        <summary>完整 4×4 矩阵 PreviousVP（已默认展开，点击可折叠）</summary>
        ${renderMat4Table(trace.prevVP, -1)}
      </details>`;

      html += `<div class="dstep">
        <div class="dstep-title"><span class="dstep-num">1</span><span>乘上一帧矩阵 PreviousVP：把钉子送进上一帧裁剪空间</span></div>
        <div class="dstep-why">由上方已知：上一帧相机在 <code>(0.00, ${CAM_Y.toFixed(2)}, ${CAM_Z.toFixed(2)})</code>，所以钉子 <code>worldPos</code> 相对上一帧相机的偏移为 <code>Δx = ${s2(relX)}</code>、<code>Δy = ${s2(relY)}</code>、距镜头 <strong><code>z = ${relDist.toFixed(2)}m</code></strong>。乘以上方已知的投影缩放 <code>fx = ${fx.toFixed(3)}</code>、<code>fy = ${fy.toFixed(3)}</code>，直接得到 <code>prevCS</code>：</div>
        <div class="dstep-eq">
          prevCS.x = (${s2(relX)}) × ${fx.toFixed(3)} = <span class="em">${s2(trace.prevCS.x)}</span>，prevCS.y = (${s2(relY)}) × ${fy.toFixed(3)} = <span class="em">${s2(trace.prevCS.y)}</span>，<span class="em-warn">prevCS.w = ${trace.prevCS.w.toFixed(2)}</span>
        </div>
        ${prevMatFold}
      </div>`;
      html += cardStep(
        2,
        '除以 prevCS.w（透视除法）：近大远小在这里生效！',
        `把 <code>prevCS.xy</code> 除以 <code>prevCS.w (${trace.prevCS.w.toFixed(2)})</code> 才落到 <code>[-1, 1]</code> 的上一帧屏幕里。<strong>距离越近，分母越小，横向偏移被放得越大</strong>；距离越远，分母越大，屏幕落点几乎不偏。`,
        `prevNDC = (${s2(trace.prevCS.x)}, ${s2(trace.prevCS.y)}) ÷ <span class="em-warn">${trace.prevCS.w.toFixed(2)}</span> = (${s3(pndcX)}, ${s3(pndcY)})`,
        'warn'
      );
      html += cardStep(
        3,
        '尺子换算（× 0.5 + 0.5）：从 [-1, 1] 换到 [0, 1] 贴图坐标',
        `为了能直接跟当前帧的 <code>viewportUV</code> 相减，把宽 <code>2</code> 的 <code>[-1, 1]</code> 缩半加半，得到上一帧的 <code>[0, 1]</code> 视口坐标。`,
        `prevViewportUV = (${s3(pndcX)}, ${s3(pndcY)}) × 0.5 + 0.5 = <span class="em">(${trace.prevUV.x.toFixed(3)}, ${trace.prevUV.y.toFixed(3)})</span>`,
        'highlight'
      );
    } else if (state.step === 2) {
      html += cardStep(
        1,
        '两帧落点直接相减：得到 [0, 1] 空间的原始滑动速度',
        `当前帧和上一帧都已经换算到同一套 <code>[0, 1]</code> 视口尺子，所以直接相减就是本像素这一帧在屏幕上滑过的比例（不再需要旧书里从 [-1,1] 换算的 <code>÷ 2.0</code>）。`,
        `rawVel = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)}) − (${trace.prevUV.x.toFixed(3)}, ${trace.prevUV.y.toFixed(3)}) = <span class="em">(${s3(trace.rawVel.x)}, ${s3(trace.rawVel.y)})</span>`
      );
      html += cardStep(
        2,
        '测箭头长度 length(velocity)：判断是否超速',
        `用勾股定理算出这根箭头有多长（占屏幕宽度的比例），和面板上限 <code>_MaxVelocity = ${state.maxVelocity.toFixed(2)}</code> 比较。`,
        `speed = √(${trace.rawVel.x.toFixed(3)}² + ${trace.rawVel.y.toFixed(3)}²) = <span class="${trace.clamped ? 'em-warn' : 'em'}">${trace.rawSpeed.toFixed(4)}</span>  ${trace.clamped ? '&gt; 上限 ' + state.maxVelocity.toFixed(2) + '（超速！）' : '≤ 上限 ' + state.maxVelocity.toFixed(2) + '（安全）'}`,
        trace.clamped ? 'warn' : ''
      );
      html += cardStep(
        3,
        trace.clamped ? '按比例缩回圆边：方向不变，长度压回 _MaxVelocity' : '未超上限：原样保留速度向量',
        trace.clamped
          ? `把速度乘以缩放比 <code>${state.maxVelocity.toFixed(2)} ÷ ${trace.rawSpeed.toFixed(4)} = ${(state.maxVelocity / trace.rawSpeed).toFixed(3)}</code>，方向保持完全一致，但长度精准压回红圈边缘，防止瞬移撕裂。`
          : `当前箭头还在红圈内部，直接进入下一步采样。试着调小上方 <code>_MaxVelocity</code> 观察触发截断。`,
        `velocity = <span class="em">(${s3(trace.vel.x)}, ${s3(trace.vel.y)})</span>`,
        'highlight'
      );
    } else {
      const N = state.sampleCount;
      const rExpr = trace.samples.map(s => s.rgb[0]).join('+');
      const gExpr = trace.samples.map(s => s.rgb[1]).join('+');
      const bExpr = trace.samples.map(s => s.rgb[2]).join('+');
      html += cardStep(
        1,
        '先定“总拖尾长度”：固定为 2 × velocity × _BlurSize',
        `之所以乘 <code>2</code>，是为了让 <code>N = 3</code> 时每步正好是 <code>1 × velocity × _BlurSize</code>（与《入门精要》完全一致）。后续无论把 <code>N</code> 调多高，总长度都锁定不变。`,
        `totalSpan = 2 × (${s3(trace.vel.x)}, ${s3(trace.vel.y)}) × ${state.blurSize.toFixed(2)} = <span class="em">(${s3(trace.totalSpan.x)}, ${s3(trace.totalSpan.y)})</span>`
      );
      html += cardStep(
        2,
        `把总长度按 (N - 1) = ${N - 1} 段等分：算出每步步距 stepUV`,
        `<code>${N}</code> 个点之间有 <code>${N - 1}</code> 段间隔。调大 <code>N</code> 会把单步 <code>stepUV</code> 变小、点排得更密，所以离散重影会自然消失。`,
        `stepUV = (${s3(trace.totalSpan.x)}, ${s3(trace.totalSpan.y)}) ÷ ${N - 1} = <span class="em">(${s3(trace.stepUV.x)}, ${s3(trace.stepUV.y)})</span>`
      );
      html += cardStep(
        3,
        `循环抓 ${N} 个颜色相加再除以 ${N}：输出最终模糊像素`,
        `从当前像素出发，每循环一次把 <code>sampleUV</code> 挪一小步抓当前清晰图颜色（不需上一帧画面），下方每个色块都标出了具体 RGB，可直接逐通道相加除以 <code>${N}</code> 复算：`,
        `R=(${rExpr})÷${N}=<span class="em">${trace.avgRGB[0]}</span>，G=(${gExpr})÷${N}=<span class="em">${trace.avgRGB[1]}</span>，B=(${bExpr})÷${N}=<span class="em">${trace.avgRGB[2]}</span>`,
        'highlight'
      );
    }

    derivSteps.innerHTML = html;

    if (state.step === 3) {
      swatchRow.hidden = false;
      swatchRow.innerHTML = trace.samples.map((s, idx) =>
        `<div class="swatch"><div class="swatch-box" style="background:rgb(${s.rgb[0]},${s.rgb[1]},${s.rgb[2]})"></div><span>点${idx}</span><span style="font-size:10.5px;">${s.rgb[0]},${s.rgb[1]},${s.rgb[2]}</span></div>`
      ).join('') +
      `<span class="mono" style="font-weight:700;color:var(--accent);padding:0 4px;">=</span>` +
      `<div class="swatch avg"><div class="swatch-box" style="background:rgb(${trace.avgRGB[0]},${trace.avgRGB[1]},${trace.avgRGB[2]})"></div><span>平均</span><span style="font-size:10.5px;">${trace.avgRGB[0]},${trace.avgRGB[1]},${trace.avgRGB[2]}</span></div>`;
    } else {
      swatchRow.hidden = true;
    }

    previewTag.textContent = state.blurSize === 0 || Math.abs(state.camDx) < 0.01
      ? '无模糊（清晰原图）'
      : `N=${state.sampleCount} · 近景糊 / 远墙清`;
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

    // Step 1 forward & inverse verification
    const hitClip = new THREE.Vector4(state.hitWS.x, state.hitWS.y, state.hitWS.z, 1.0).applyMatrix4(currVP);
    const ndcX = hitClip.x / hitClip.w;
    const ndcY = hitClip.y / hitClip.w;
    const ndcZ = hitClip.z / hitClip.w;
    const uv = new THREE.Vector2(ndcX * 0.5 + 0.5, ndcY * 0.5 + 0.5);

    const H = new THREE.Vector4(uv.x * 2 - 1, uv.y * 2 - 1, ndcZ, 1.0);
    const D = H.clone().applyMatrix4(currVPInv);
    const badDPos = new THREE.Vector3(D.x, D.y, D.z);
    const worldPos = new THREE.Vector3(D.x / D.w, D.y / D.w, D.z / D.w);

    // Step 2 reprojection
    const prevCS = new THREE.Vector4(worldPos.x, worldPos.y, worldPos.z, 1.0).applyMatrix4(prevVP);
    const prevUV = new THREE.Vector2((prevCS.x / prevCS.w) * 0.5 + 0.5, (prevCS.y / prevCS.w) * 0.5 + 0.5);

    // Step 3 velocity & clamp
    const rawVel = new THREE.Vector2(uv.x - prevUV.x, uv.y - prevUV.y);
    const rawSpeed = rawVel.length();
    const clamped = rawSpeed > state.maxVelocity;
    const vel = rawVel.clone();
    if (clamped) vel.multiplyScalar(state.maxVelocity / rawSpeed);

    // Step 4 N samples
    const N = state.sampleCount;
    const totalSpan = vel.clone().multiplyScalar(2.0 * state.blurSize);
    const stepUV = totalSpan.clone().divideScalar(N - 1);
    const samples = [];
    let sr = 0, sg = 0, sb = 0;
    for (let k = 0; k < N; k++) {
      const su = Math.max(0, Math.min(1, uv.x + stepUV.x * k));
      const sv = Math.max(0, Math.min(1, uv.y + stepUV.y * k));
      const rgb = sampleVirtualRGB(su, sv);
      sr += rgb[0]; sg += rgb[1]; sb += rgb[2];
      samples.push({ u: su, v: sv, rgb });
    }
    const avgRGB = [Math.round(sr / N), Math.round(sg / N), Math.round(sb / N)];

    // Update 3D markers
    const currPlanePt = uvToNearPlaneWorld(currRig, uv.x, uv.y);
    const prevPlanePt = uvToNearPlaneWorld(prevRig, prevUV.x, prevUV.y);
    const prevProjectedOnCurr = uvToNearPlaneWorld(currRig, prevUV.x, prevUV.y);

    nailMarker.position.copy(worldPos);
    currUvMarker.position.copy(currPlanePt);
    setLinePts(currRayLine, currVirtCam.position, worldPos);

    // Step 1 wrong un-divided point D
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
        m.position.copy(uvToNearPlaneWorld(currRig, samples[i].u, samples[i].v));
      } else {
        m.visible = false;
      }
    });

    const invE = currVPInv.elements;
    // Matrix4.elements is column-major, so row 3 is indices [3, 7, 11, 15]
    const invRow3 = [invE[3], invE[7], invE[11], invE[15]];

    latestTrace = {
      hitClip, H, uv, D, invRow3, currVPInv, prevVP, badDPos, worldPos,
      prevCS, prevUV, rawVel, rawSpeed, clamped, vel,
      totalSpan, stepUV, samples, avgRGB,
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

  btnShowBadD.addEventListener('click', () => {
    state.showBadD = !state.showBadD;
    recomputeAndDraw();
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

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

  const DIAG_W = 520;
  const DIAG_H = 265;

  const STEPS = [
    {
      badge: 'STEP 1 / 4 · 反推 worldPos 与 D.w',
      title: '为什么乘完逆矩阵还要除以 D.w？',
      lead: '正向渲染把坐标除以了深度 w_c，逆矩阵输出 D 的 4 格全缩了 w_c 倍——除以第 4 格 D.w（即 1/w_c）就能精准复原。',
      diagramTitle: '齐次缩放标尺图：4 格缩扁 → 除 D.w 拉回',
      codeTitle: '本步核心代码（ComputeWorldSpacePosition 展开）',
      code:
`float depth = SampleSceneDepth(viewportUV);
float4 D = mul(_Chapter13CurrentVPInverse, H);
float3 worldPos = D.xyz / D.w; // 把缩成 1/w_c 的第 4 格拉回 1`,
      tryHtml: '<b>动手试：</b>切换上方「近处方块 (3m)」与「远处墙面 (10.2m)」——物体越远 <code>w_c</code> 越大，没除 <code>D.w</code> 的红点 <code>D</code> 缩得越靠近原点。'
    },
    {
      badge: 'STEP 2 / 4 · 重投回上一帧相机',
      title: '同一个 3D 点投回上一帧，为什么也要除 prevCS.w？',
      lead: '乘 PreviousVP 后仍在线性裁剪空间，只有除以距上一帧深度 prevCS.w 才会产生近大远小，把近景落点甩开。',
      diagramTitle: '俯视透视除法图：同横移下，近景分母小 → 落点甩更远',
      codeTitle: '本步核心代码（ComputeNormalizedDeviceCoordinates 展开）',
      code:
`float4 prevCS = mul(_Chapter13PreviousVP, float4(worldPos, 1.0));
float2 prevNDC = prevCS.xy / prevCS.w;        // 透视除法 -> [-1, 1]
float2 prevViewportUV = prevNDC * 0.5 + 0.5;  // 换算到 [0, 1]`,
      tryHtml: '<b>动手试：</b>点上方「一键反例：不除 prevCS.w」看坐标如何直接飞出 <code>[-1, 1]</code> 视口；再切换近处方块 vs 远处墙面看分母变化。'
    },
    {
      badge: 'STEP 3 / 4 · 两帧相减 & 限速圆',
      title: '两帧 UV 相减就是速度，为什么还要套限速圆？',
      lead: '两帧都在 [0,1] 视口尺子上直接相减得 velocity；超速时按上限等比缩回红圈，方向不变、防止甩头跨屏撕裂。',
      diagramTitle: '2D 速度向量与 _MaxVelocity 限速圆',
      codeTitle: '本步核心代码（算速度 + 模长钳制）',
      code:
`float2 velocity = viewportUV - prevViewportUV;
float speed = length(velocity);
if (speed > _Chapter13MaxVelocity)
    velocity *= _Chapter13MaxVelocity / speed;`,
      tryHtml: '<b>动手试：</b>点「一键甩头超速」看红箭头冲出虚线圆并被压回圆边，再点「反例：关掉限速」对比右下整屏模糊的撕裂感。'
    },
    {
      badge: 'STEP 4 / 4 · _BlitScaleBias & clamp 采样',
      title: '为什么要乘 _BlitScaleBias.xy，且每步 clamp 弹回？',
      lead: 'URP 的 _BlitTexture 右上角常有黑边留白：速度先缩进有效内框，按 N−1 等分迈步并用 clamp 挡住越界点，绝不采黑边。',
      diagramTitle: '_BlitTexture 大显存黑边 vs 有效内框 · for 迈步与 clamp 弹回',
      codeTitle: '本步核心代码（折算贴图步距 + for 循环 + clamp 防黑边）',
      code:
`float2 texVelocity = velocity * _BlitScaleBias.xy;
float2 stepUV = (2.0 * texVelocity * _Chapter13BlurSize) / (count - 1);
for (int it = 1; it < count; it++) {
    sampleUV += stepUV;
    float2 clampedUV = clamp(sampleUV, 0.0, _BlitScaleBias.xy);
    sum += SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, clampedUV).rgb;
}`,
      tryHtml: '<b>动手试：</b>点「贴边撞黑边」看 <code>it=1..4</code> 冲过青色内框；再切换「关掉 clamp」看黑边 <code>(0,0,0)</code> 如何直接把平均色与右下画面染黑！'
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
    skipPrevDivW: false,
    velClampEnabled: true,
    clampEnabled: true,
    focusIter: -1, // -1 = all iterations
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
  const stepDiagram = document.getElementById('stepDiagram');
  const ctxUv = uvCanvas.getContext('2d');
  const ctxBlur = blurCanvas.getContext('2d');
  const ctxDiag = stepDiagram.getContext('2d');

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
  const diagramTitle = document.getElementById('diagramTitle');
  const diagramStatus = document.getElementById('diagramStatus');
  const whatifBar = document.getElementById('whatifBar');
  const focusCodeTitle = document.getElementById('focusCodeTitle');
  const focusCodeBody = document.getElementById('focusCodeBody');
  const derivSteps = document.getElementById('derivSteps');
  const traceTargetTag = document.getElementById('traceTargetTag');
  const stepTry = document.getElementById('stepTry');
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

  // Hatch pattern helper for Step 4 black padding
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
  const tagWorldPos = createTag('worldPos (除 D.w 后)', '#ffe169');
  const tagBadD = createTag('未除 D.w 的错位点 D', '#ff7575');
  const tagCurrUV = createTag('viewportUV', '#4ee6b8');
  const tagPrevUV = createTag('prevViewportUV', '#ffad42');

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
  // Frag() Math + Virtual Screen Rendering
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
          let readU = su;
          let readV = sv;
          if (useUvClamp) {
            readU = Math.max(0, Math.min(scale, readU));
            readV = Math.max(0, Math.min(scale, readV));
            const sx = Math.max(0, Math.min(RT_W - 1, Math.floor((readU / scale) * RT_W)));
            const sy = Math.max(0, Math.min(RT_H - 1, Math.floor((readV / scale) * RT_H)));
            const so = (sy * RT_W + sx) * 4;
            sr += colorPixels[so];
            sg += colorPixels[so + 1];
            sb += colorPixels[so + 2];
          } else {
            // Hardware sampler_LinearClamp stops at [0, 1], NOT at _BlitScaleBias.xy!
            readU = Math.max(0, Math.min(1, readU));
            readV = Math.max(0, Math.min(1, readV));
            if (readU <= scale && readV <= scale) {
              const sx = Math.max(0, Math.min(RT_W - 1, Math.floor((readU / scale) * RT_W)));
              const sy = Math.max(0, Math.min(RT_H - 1, Math.floor((readV / scale) * RT_H)));
              const so = (sy * RT_W + sx) * 4;
              sr += colorPixels[so];
              sg += colorPixels[so + 1];
              sb += colorPixels[so + 2];
            }
            // else in unused black RTHandle padding -> adds (0, 0, 0)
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
  // Right-Side Dedicated 2D Mechanism Diagrams (1 per Step, HiDPI Crisp)
  // ---------------------------------------------------------------------------
  function prepDiagramCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(DIAG_W * dpr);
    const th = Math.round(DIAG_H * dpr);
    if (stepDiagram.width !== tw || stepDiagram.height !== th) {
      stepDiagram.width = tw;
      stepDiagram.height = th;
    }
    ctxDiag.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctxDiag.clearRect(0, 0, DIAG_W, DIAG_H);
    ctxDiag.fillStyle = '#08171b';
    ctxDiag.fillRect(0, 0, DIAG_W, DIAG_H);
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, width, dashed) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width || 2;
    if (dashed) ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    const head = Math.min(9, Math.max(5, len * 0.35));
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(ang - 0.42), y2 - head * Math.sin(ang - 0.42));
    ctx.lineTo(x2 - head * Math.cos(ang + 0.42), y2 - head * Math.sin(ang + 0.42));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawPill(ctx, cx, cy, text, bg, fg, border) {
    ctx.save();
    ctx.font = 'bold 11px "Microsoft YaHei UI", "Cascadia Mono", sans-serif';
    const w = ctx.measureText(text).width + 14;
    const h = 20;
    const x = Math.max(6, Math.min(DIAG_W - w - 6, cx - w / 2));
    const y = Math.max(6, Math.min(DIAG_H - h - 6, cy - h / 2));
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

  function drawDiagramStep1(trace) {
    const g = ctxDiag;
    const wc = trace.hitClip.w;
    const dw = trace.D.w;
    const errDist = trace.badDPos.distanceTo(trace.worldPos);

    const cols = [
      { x: 18, w: 138, title: '① 真实 worldPos', sub: '齐次第 4 格 = 1', color: '#ffe169', scale: 1.0, val: 'w = 1.000', xyz: `(${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)})`, hollow: false },
      { x: 191, w: 138, title: '② 乘 VP⁻¹ 得 D', sub: `4 格全缩 ${wc.toFixed(2)} 倍`, color: '#ff6b6b', scale: Math.max(0.16, Math.min(0.82, dw)), val: `D.w = ${dw.toFixed(3)}`, xyz: `(${s2(trace.D.x)}, ${s2(trace.D.y)}, ${s2(trace.D.z)})`, hollow: true },
      { x: 364, w: 138, title: '③ D ÷ D.w 复原', sub: '尺子拉回 1.00', color: '#4ee6b8', scale: 1.0, val: 'w = 1.000', xyz: `(${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)})`, hollow: false }
    ];

    cols.forEach((c, idx) => {
      g.fillStyle = idx === 1 && state.showBadD ? 'rgba(255, 107, 107, 0.10)' : 'rgba(255, 255, 255, 0.04)';
      g.strokeStyle = idx === 1 && state.showBadD ? 'rgba(255, 107, 107, 0.55)' : '#21444a';
      g.lineWidth = idx === 1 && state.showBadD ? 1.6 : 1;
      g.beginPath(); g.roundRect(c.x, 16, c.w, 198, 9); g.fill(); g.stroke();

      g.fillStyle = c.color;
      g.font = 'bold 12px "Microsoft YaHei UI", sans-serif';
      g.textAlign = 'center';
      g.fillText(c.title, c.x + c.w / 2, 36);

      g.fillStyle = '#9bc0bc';
      g.font = '11px "Microsoft YaHei UI", sans-serif';
      g.fillText(c.sub, c.x + c.w / 2, 53);

      // Visual 1m ruler bar + coordinate marker
      const baseY = 164;
      const fullH = 90;
      const barH = fullH * c.scale;
      const bx = c.x + c.w / 2 - 14;

      // Full-height reference ghost outline
      g.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      g.setLineDash([3, 3]);
      g.strokeRect(bx, baseY - fullH, 28, fullH);
      g.setLineDash([]);

      // Actual ruler bar
      g.fillStyle = idx === 1 ? 'rgba(255, 107, 107, 0.42)' : (idx === 0 ? 'rgba(255, 225, 105, 0.45)' : 'rgba(78, 230, 184, 0.45)');
      g.strokeStyle = c.color;
      g.lineWidth = 1.6;
      g.fillRect(bx, baseY - barH, 28, barH);
      g.strokeRect(bx, baseY - barH, 28, barH);

      // Dot at top of bar
      g.beginPath();
      g.arc(c.x + c.w / 2, baseY - barH, 6, 0, Math.PI * 2);
      if (c.hollow) {
        g.fillStyle = '#08171b'; g.fill();
        g.strokeStyle = c.color; g.lineWidth = 2.2; g.stroke();
      } else {
        g.fillStyle = c.color; g.fill();
      }

      // Labels below bar
      g.fillStyle = '#ffffff';
      g.font = 'bold 11.5px "Cascadia Mono", monospace';
      g.fillText(c.val, c.x + c.w / 2, 183);

      g.fillStyle = '#a7cbc7';
      g.font = '10.5px "Cascadia Mono", monospace';
      g.fillText(c.xyz, c.x + c.w / 2, 200);
    });

    // Flow arrows between columns
    drawArrow(g, 158, 114, 188, 114, '#ffad42', 2.2, true);
    g.fillStyle = '#ffad42';
    g.font = 'bold 10.5px "Cascadia Mono", monospace';
    g.textAlign = 'center';
    g.fillText(`÷${wc.toFixed(2)}`, 173, 102);

    drawArrow(g, 331, 114, 361, 114, '#4ee6b8', 2.4, false);
    g.fillStyle = '#4ee6b8';
    g.fillText(`÷${dw.toFixed(3)}`, 346, 102);

    // Bottom footer summary inside diagram
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillRect(18, 226, DIAG_W - 36, 26);
    g.font = 'bold 11.5px "Cascadia Mono", "Microsoft YaHei UI", monospace';
    g.textAlign = 'center';
    g.fillStyle = state.showBadD ? '#ff9c9c' : '#8fd8c5';
    const foot = state.showBadD
      ? `反例对比：忘除 D.w 时点 D 偏离真实表面 ${errDist.toFixed(2)} m（3D 图中红点已标出）`
      : `公式直觉：D.w = 1 ÷ ${wc.toFixed(2)} = ${dw.toFixed(3)}，全除 D.w 恰好乘回 ${wc.toFixed(2)}`;
    g.fillText(foot, DIAG_W / 2, 243);
  }

  function drawDiagramStep2(trace) {
    const g = ctxDiag;
    // Top-down XZ projection into Previous Camera (0, CAM_Z=5.2)
    // X range: [-4.5, +4.5], Z range: [-5.6, 5.8] (top = far z=-5.6, bottom = cam z=5.2)
    const mapX = x => 260 + x * 46;
    const mapZ = z => 24 + ((z - (-5.5)) / (5.8 - (-5.5))) * 212;

    const camX = mapX(0);
    const camZ = mapZ(CAM_Z);
    const nearZ = mapZ(CAM_Z - CAM_NEAR);
    const halfW = Math.tan(THREE.MathUtils.degToRad(CAM_FOV * 0.5)) * CAM_NEAR * CAM_ASPECT;
    const screenL = mapX(-halfW * 2.1); // scaled slightly horizontally for readable ruler
    const screenR = mapX(halfW * 2.1);
    const ndcToScreenX = ndc => 260 + ndc * (screenR - 260);

    // Subtle frustum fill
    g.fillStyle = 'rgba(255, 173, 66, 0.08)';
    g.beginPath();
    g.moveTo(camX, camZ);
    g.lineTo(ndcToScreenX(-1) - 90, 20);
    g.lineTo(ndcToScreenX(1) + 90, 20);
    g.closePath();
    g.fill();

    // Frustum edges
    g.strokeStyle = 'rgba(255, 173, 66, 0.35)';
    g.setLineDash([4, 4]);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(camX, camZ); g.lineTo(ndcToScreenX(-1) - 90, 20);
    g.moveTo(camX, camZ); g.lineTo(ndcToScreenX(1) + 90, 20);
    g.stroke();
    g.setLineDash([]);

    // Reference comparison point (far if near selected, near if far selected)
    const refKey = state.targetKey === 'far' ? 'near' : 'far';
    const refPt = TARGET_PRESETS[refKey].point;
    const refCS = new THREE.Vector4(refPt.x, refPt.y, refPt.z, 1.0).applyMatrix4(trace.prevVP);
    const refNdcX = refCS.x / refCS.w;
    const refSx = ndcToScreenX(Math.max(-1.2, Math.min(1.2, refNdcX)));
    g.strokeStyle = 'rgba(155, 192, 188, 0.38)';
    g.setLineDash([3, 3]);
    g.beginPath(); g.moveTo(camX, camZ); g.lineTo(mapX(refPt.x), mapZ(refPt.z)); g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(155, 192, 188, 0.65)';
    g.beginPath(); g.arc(mapX(refPt.x), mapZ(refPt.z), 4.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(refSx, nearZ, 3.5, 0, Math.PI * 2); g.fill();
    g.font = '10.5px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'left';
    g.fillText(`对比:${TARGET_PRESETS[refKey].label} (w=${refCS.w.toFixed(1)}m)`, Math.min(DIAG_W - 145, mapX(refPt.x) + 8), mapZ(refPt.z) + 4);

    // Near screen ruler bar [-1, +1]
    g.strokeStyle = '#ffad42';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(screenL, nearZ); g.lineTo(screenR, nearZ); g.stroke();

    // Ticks -1, 0, +1
    g.font = '10.5px "Cascadia Mono", monospace';
    g.fillStyle = '#c8dedb';
    g.textAlign = 'center';
    [[-1, '-1 (UV 0)'], [0, '0 (0.5)'], [1, '+1 (UV 1)']].forEach(([n, lbl]) => {
      const tx = ndcToScreenX(n);
      g.strokeStyle = '#ffad42';
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(tx, nearZ - 5); g.lineTo(tx, nearZ + 5); g.stroke();
      g.fillText(lbl, tx, nearZ + 18);
    });

    // Active worldPos & ray
    const wx = mapX(trace.worldPos.x);
    const wz = mapZ(trace.worldPos.z);
    const pndcX = trace.prevCS.x / trace.prevCS.w;
    const hitX = ndcToScreenX(Math.max(-1.45, Math.min(1.45, pndcX)));

    g.strokeStyle = '#ffad42';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(camX, camZ); g.lineTo(wx, wz); g.stroke();

    // Depth dimension bracket on left
    const dimX = 46;
    g.strokeStyle = '#6fb0a5';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(dimX, camZ); g.lineTo(dimX, wz);
    g.moveTo(dimX - 5, camZ); g.lineTo(dimX + 5, camZ);
    g.moveTo(dimX - 5, wz); g.lineTo(dimX + 5, wz);
    g.stroke();
    drawPill(g, dimX + 26, (camZ + wz) / 2, `prevCS.w = ${trace.prevCS.w.toFixed(2)}m`, 'rgba(13,34,38,0.92)', '#ffe169', '#3c6e69');

    // Golden worldPos dot
    g.fillStyle = '#ffe169';
    g.beginPath(); g.arc(wx, wz, 6.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#08171b'; g.lineWidth = 1.6; g.stroke();
    drawPill(g, wx, wz - 17, `worldPos (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.z)})`, 'rgba(7,22,25,0.9)', '#ffe169', 'rgba(255,225,105,0.45)');

    // Correct prevViewportUV dot on near plane (pill placed cleanly to the left with leader line -> zero overlap)
    g.fillStyle = '#ffad42';
    g.beginPath(); g.arc(hitX, nearZ, 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#08171b'; g.lineWidth = 1.6; g.stroke();
    g.strokeStyle = 'rgba(255,173,66,0.55)';
    g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(hitX, nearZ - 6); g.lineTo(106, nearZ - 34); g.stroke();
    drawPill(g, 92, nearZ - 42, `除 w 后: UV.x=${trace.prevUV.x.toFixed(3)}`, 'rgba(7,22,25,0.94)', '#ffad42', 'rgba(255,173,66,0.6)');

    // What-if: skip dividing by prevCS.w (pill placed cleanly to the right with leader line -> never hits camera label!)
    if (state.skipPrevDivW) {
      const rawX = trace.prevCS.x;
      const clampedRawVis = Math.max(-1.6, Math.min(1.6, rawX));
      const badX = ndcToScreenX(clampedRawVis);
      drawArrow(g, hitX, nearZ, badX, nearZ, '#ff5252', 2.5, true);
      g.fillStyle = '#ff5252';
      g.beginPath(); g.arc(badX, nearZ, 6, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,82,82,0.7)';
      g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(badX, nearZ - 6); g.lineTo(418, nearZ - 34); g.stroke();
      const outMsg = Math.abs(rawX) > 1 ? `未除 w: ${s2(rawX)} (飞出!)` : `未除 w: ${s2(rawX)} (错位!)`;
      drawPill(g, 424, nearZ - 42, outMsg, '#7f1d1d', '#fff', '#ff6b6b');
    }

    // Prev camera icon
    g.fillStyle = '#ffad42';
    g.fillRect(camX - 10, camZ - 6, 20, 12);
    g.fillStyle = '#d7ece9';
    g.font = 'bold 11px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'center';
    g.fillText('上一帧相机 (0, 5.20)', camX, camZ + 20);
  }

  function drawDiagramStep3(trace) {
    const g = ctxDiag;
    // Left: zoomed vector & limit circle around viewportUV; Right: speed vs _MaxVelocity bar meter
    const cx = 185, cy = 136;
    const maxRef = Math.max(state.maxVelocity * 1.45, trace.rawSpeed * 1.18, 0.14);
    const pxPerUv = 96 / maxRef;

    // Background grid
    g.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    g.lineWidth = 1;
    for (let x = 25; x <= 345; x += 32) {
      g.beginPath(); g.moveTo(x, 16); g.lineTo(x, 250); g.stroke();
    }
    for (let y = 16; y <= 250; y += 32) {
      g.beginPath(); g.moveTo(25, y); g.lineTo(345, y); g.stroke();
    }

    // Crosshair at currUV
    g.strokeStyle = 'rgba(78, 230, 184, 0.28)';
    g.beginPath();
    g.moveTo(25, cy); g.lineTo(345, cy);
    g.moveTo(cx, 16); g.lineTo(cx, 250);
    g.stroke();

    // Limit circle (_MaxVelocity)
    const rLimit = state.maxVelocity * pxPerUv;
    g.fillStyle = state.velClampEnabled ? 'rgba(255, 107, 107, 0.08)' : 'rgba(255, 107, 107, 0.03)';
    g.strokeStyle = state.velClampEnabled ? '#ff6b6b' : 'rgba(255, 107, 107, 0.35)';
    g.lineWidth = 1.8;
    g.setLineDash([6, 4]);
    g.beginPath(); g.arc(cx, cy, rLimit, 0, Math.PI * 2); g.fill(); g.stroke();
    g.setLineDash([]);

    g.fillStyle = '#ff9c9c';
    g.font = 'bold 11px "Cascadia Mono", monospace';
    g.textAlign = 'center';
    g.fillText(`限速圆 r = ${state.maxVelocity.toFixed(2)}`, cx, Math.max(26, cy - rLimit - 8));

    // prevUV (hollow orange circle) -> currUV (cyan solid)
    const prevPx = cx - trace.rawVel.x * pxPerUv;
    const prevPy = cy + trace.rawVel.y * pxPerUv;
    const pClx = Math.max(30, Math.min(340, prevPx));
    const pCly = Math.max(24, Math.min(244, prevPy));
    g.strokeStyle = 'rgba(255, 173, 66, 0.55)';
    g.setLineDash([4, 3]);
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(pClx, pCly); g.lineTo(cx, cy); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#08171b';
    g.strokeStyle = '#ffad42';
    g.lineWidth = 2.2;
    g.beginPath(); g.arc(pClx, pCly, 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#ffad42';
    g.font = 'bold 10.5px "Cascadia Mono", monospace';
    g.fillText('prevUV', pClx, pCly + 16);

    // Raw velocity vector (starting from currUV)
    const rawEx = Math.max(30, Math.min(340, cx + trace.rawVel.x * pxPerUv));
    const rawEy = Math.max(24, Math.min(244, cy - trace.rawVel.y * pxPerUv));
    const finalEx = Math.max(30, Math.min(340, cx + trace.vel.x * pxPerUv));
    const finalEy = Math.max(24, Math.min(244, cy - trace.vel.y * pxPerUv));

    if (trace.rawSpeed > 0.0005) {
      if (trace.overSpeed) {
        drawArrow(g, cx, cy, rawEx, rawEy, '#ff5c5c', state.velClampEnabled ? 2 : 3.2, state.velClampEnabled);
        drawPill(g, rawEx, rawEy - 15, state.velClampEnabled ? `原始 rawVel (${trace.rawSpeed.toFixed(3)})` : `未限速失控 (${trace.rawSpeed.toFixed(3)})`, '#7f1d1d', '#fff', '#ff6b6b');
      }
      if (state.velClampEnabled || !trace.overSpeed) {
        drawArrow(g, cx, cy, finalEx, finalEy, '#4ee6b8', 3.2, false);
        drawPill(g, finalEx, finalEy + 18, trace.overSpeed ? `截回圆边 (${state.maxVelocity.toFixed(2)})` : `velocity (${trace.rawSpeed.toFixed(3)})`, '#0d3b32', '#4ee6b8', '#4ee6b8');
      }
    }

    // Center currUV dot
    g.fillStyle = '#4ee6b8';
    g.beginPath(); g.arc(cx, cy, 5.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#08171b'; g.lineWidth = 1.6; g.stroke();
    g.fillStyle = '#4ee6b8';
    g.textAlign = 'center';
    g.fillText('currUV', cx, cy - 11);

    // Right side vertical Speed Meter
    const mx = 368, mw = 136;
    g.fillStyle = 'rgba(255, 255, 255, 0.04)';
    g.strokeStyle = '#21444a';
    g.lineWidth = 1;
    g.beginPath(); g.roundRect(mx, 18, mw, 228, 9); g.fill(); g.stroke();

    g.fillStyle = '#eaf5ee';
    g.font = 'bold 12px "Microsoft YaHei UI", sans-serif';
    g.textAlign = 'center';
    g.fillText('速度模长对比', mx + mw / 2, 36);
    g.fillStyle = '#ff9c9c';
    g.font = 'bold 10.5px "Cascadia Mono", monospace';
    g.fillText(`--- 红虚线 = 上限 ${state.maxVelocity.toFixed(2)}`, mx + mw / 2, 53);

    const barBaseY = 198, barMaxH = 118;
    const meterTop = Math.max(0.28, trace.rawSpeed * 1.15, state.maxVelocity * 1.3);
    const rawH = Math.min(barMaxH, (trace.rawSpeed / meterTop) * barMaxH);
    const finH = Math.min(barMaxH, (trace.vel.length() / meterTop) * barMaxH);
    const limY = barBaseY - (state.maxVelocity / meterTop) * barMaxH;

    // Raw bar
    g.fillStyle = trace.overSpeed ? 'rgba(255, 107, 107, 0.55)' : 'rgba(78, 230, 184, 0.35)';
    g.fillRect(mx + 22, barBaseY - rawH, 34, rawH);
    g.fillStyle = '#cfe7e3';
    g.font = '10.5px "Cascadia Mono", monospace';
    g.fillText(trace.rawSpeed.toFixed(3), mx + 39, barBaseY - rawH - 6);
    g.fillText('原始', mx + 39, barBaseY + 15);

    // Final bar
    g.fillStyle = (!state.velClampEnabled && trace.overSpeed) ? '#dc2626' : '#4ee6b8';
    g.fillRect(mx + 80, barBaseY - finH, 34, finH);
    g.fillStyle = '#fff';
    g.fillText(trace.vel.length().toFixed(3), mx + 97, barBaseY - finH - 6);
    g.fillText('实际', mx + 97, barBaseY + 15);

    // Threshold line (label moved cleanly to meter header above -> never collides with bar numbers!)
    g.strokeStyle = '#ff6b6b';
    g.setLineDash([4, 3]);
    g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(mx + 12, limY); g.lineTo(mx + mw - 12, limY); g.stroke();
    g.setLineDash([]);

    g.textAlign = 'center';
    g.font = 'bold 11px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = !state.velClampEnabled && trace.overSpeed ? '#ff8a8a' : (trace.overSpeed ? '#ffe169' : '#4ee6b8');
    const verdict = !state.velClampEnabled && trace.overSpeed
      ? '限速已关：超速未压回！'
      : (trace.overSpeed ? `缩放 ×${(state.maxVelocity / trace.rawSpeed).toFixed(2)} 压回` : '未超速 · 原样通过');
    g.fillText(verdict, mx + mw / 2, 234);
  }

  function drawDiagramStep4(trace) {
    const g = ctxDiag;
    const scale = state.blitScale;

    // Outer _BlitTexture [0,1]x[0,1] frame (exact 3:2 aspect)
    const boxX = 24, boxY = 24, boxW = 315, boxH = 210;
    const toX = tu => boxX + tu * boxW;
    const toY = tv => boxY + (1 - tv) * boxH;

    // 1. Hatched unused RTHandle black padding fill across [0,1]^2
    const pat = g.createPattern(hatchTile, 'repeat');
    g.fillStyle = pat || '#0b0f12';
    g.fillRect(boxX, boxY, boxW, boxH);

    // Outer border (hardware LinearClamp limit)
    g.strokeStyle = '#5c7278';
    g.setLineDash([5, 4]);
    g.lineWidth = 1.4;
    g.strokeRect(boxX, boxY, boxW, boxH);
    g.setLineDash([]);

    // 2. Valid viewport inner rectangle [0, scale] x [0, scale]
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

    // Inner cyan firewall border (clamp limit)
    g.strokeStyle = '#4ee6b8';
    g.lineWidth = 2.2;
    g.strokeRect(innerX, innerY, innerW, innerH);

    // Labels for outer [0,1] and inner [0, scale]
    g.font = 'bold 10.5px "Cascadia Mono", "Microsoft YaHei UI", monospace';
    g.fillStyle = '#8fa9ab';
    g.textAlign = 'left';
    g.fillText('(0,0)', boxX, boxY + boxH + 15);
    g.textAlign = 'right';
    g.fillText('(1,1) 显存外框', boxX + boxW, boxY - 7);

    // Hatched black-padding label when scale leaves visible margin
    if (scale <= 0.93) {
      const padMidY = boxY + (boxH - innerH) / 2;
      drawPill(g, boxX + boxW * 0.56, padMidY, '未使用黑边留白 (RGB=0,0,0)', 'rgba(15, 22, 26, 0.92)', '#ff9c9c', 'rgba(255, 107, 107, 0.45)');
    }

    // Inner corner marker _BlitScaleBias.xy (placed cleanly inside inner box so dot never overlaps text)
    const cornerX = toX(scale);
    const cornerY = toY(scale);
    g.fillStyle = '#4ee6b8';
    g.beginPath(); g.arc(cornerX, cornerY, 4.2, 0, Math.PI * 2); g.fill();
    g.font = 'bold 10.5px "Cascadia Mono", monospace';
    g.fillStyle = '#4ee6b8';
    g.textAlign = 'right';
    g.fillText(`_BlitScaleBias (${scale.toFixed(2)}, ${scale.toFixed(2)})`, cornerX - 8, cornerY + 15);

    // 3. Draw for-loop trajectory & bounce-back arrows
    const samples = trace.samples;
    const clampVisX = tu => Math.max(boxX - 10, Math.min(boxX + boxW + 10, toX(tu)));
    const clampVisY = tv => Math.max(boxY - 10, Math.min(boxY + boxH + 10, toY(tv)));

    // Dashed stepping polyline through raw points
    g.strokeStyle = 'rgba(255, 225, 105, 0.65)';
    g.setLineDash([4, 3]);
    g.lineWidth = 1.6;
    g.beginPath();
    samples.forEach((s, i) => {
      const rx = clampVisX(s.rawTexU);
      const ry = clampVisY(s.rawTexV);
      if (i === 0) g.moveTo(rx, ry); else g.lineTo(rx, ry);
    });
    g.stroke();
    g.setLineDash([]);

    // Draw each iteration point
    let hitCount = 0;
    let blackCount = 0;
    samples.forEach((s, k) => {
      if (s.hitWall) hitCount++;
      if (s.inBlackPad) blackCount++;

      const focused = state.focusIter === -1 || state.focusIter === k;
      g.save();
      g.globalAlpha = focused ? 1.0 : 0.28;

      const rx = clampVisX(s.rawTexU);
      const ry = clampVisY(s.rawTexV);
      const cx = clampVisX(s.clampedTexU);
      const cy = clampVisY(s.clampedTexV);
      const ux = clampVisX(s.usedTexU);
      const uy = clampVisY(s.usedTexV);

      if (k === 0) {
        // Start point: input.texcoord
        g.fillStyle = '#4ee6b8';
        g.beginPath(); g.arc(rx, ry, 6, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#071619'; g.lineWidth = 1.8; g.stroke();
      } else if (!s.hitWall) {
        // Safe interior point
        g.fillStyle = '#ffe169';
        g.beginPath(); g.arc(rx, ry, 5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#071619'; g.lineWidth = 1.4; g.stroke();
      } else if (state.clampEnabled) {
        // Hit wall + clamp ON: hollow red raw dot -> curved gold bounce-back arc -> gold wall dot
        g.fillStyle = '#08171b';
        g.strokeStyle = '#ff6b6b';
        g.lineWidth = 2;
        g.beginPath(); g.arc(rx, ry, 4.8, 0, Math.PI * 2); g.fill(); g.stroke();

        // Draw curved bounce-back arc above the line so multiple wall hits visibly arc back onto the cyan wall
        const dist = Math.hypot(cx - rx, cy - ry);
        const arcLift = Math.min(44, 14 + k * 7);
        const midX = (rx + cx) * 0.5;
        const midY = (ry + cy) * 0.5 - arcLift;
        g.strokeStyle = '#ffe169';
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(rx, ry - 4);
        g.quadraticCurveTo(midX, midY, cx + (rx > cx ? 3 : -3), cy - 3);
        g.stroke();

        // Arrowhead arriving at wall point
        if (dist > 4) {
          const ang = Math.atan2((cy - 3) - midY, (cx + (rx > cx ? 3 : -3)) - midX);
          const ax = cx + (rx > cx ? 3 : -3), ay = cy - 3;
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
        // Hit wall + clamp OFF: solid red dot with X inside black padding!
        g.fillStyle = '#dc2626';
        g.beginPath(); g.arc(ux, uy, 6, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(ux - 3, uy - 3); g.lineTo(ux + 3, uy + 3);
        g.moveTo(ux + 3, uy - 3); g.lineTo(ux - 3, uy + 3);
        g.stroke();
      }

      // Focus ring + index tag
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
        // Show compact index number for first and last point to prevent crowding
        g.fillStyle = '#ffffff';
        g.font = 'bold 10px "Cascadia Mono", monospace';
        g.textAlign = 'center';
        g.fillText(`${k}`, rx, ry + 15);
      }
      g.restore();
    });

    // 4. Right sidebar inside canvas: Legend & Firewall Status Card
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

    // Status verdict box at bottom of sidebar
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
    const line1 = isDanger
      ? `${blackCount} / ${samples.length} 点采到黑边!`
      : (isBounced ? `${hitCount} / ${samples.length} 点撞墙弹回` : `0 / ${samples.length} 点越界`);
    g.fillText(line1, sx + sw / 2, vy + 21);

    g.font = '10.5px "Microsoft YaHei UI", sans-serif';
    g.fillStyle = '#dbeee8';
    const line2 = isDanger
      ? '黑边 (0,0,0) 拉黑均色'
      : (isBounced ? `全被 clamp 拦在 ${scale.toFixed(2)}` : '点下方「贴边撞黑边」');
    g.fillText(line2, sx + sw / 2, vy + 40);
  }

  function drawStepDiagram(trace) {
    prepDiagramCanvas();
    if (state.step === 0) drawDiagramStep1(trace);
    else if (state.step === 1) drawDiagramStep2(trace);
    else if (state.step === 2) drawDiagramStep3(trace);
    else drawDiagramStep4(trace);
  }

  // ---------------------------------------------------------------------------
  // Formatting & Compact Zero-Orphan Lesson Cards
  // ---------------------------------------------------------------------------
  function s2(v) { return (v >= 0 ? '+' : '') + v.toFixed(2); }
  function s3(v) { return (v >= 0 ? '+' : '') + v.toFixed(3); }

  function cardStep(num, title, whyHtml, eqHtml, variant) {
    return `<div class="dstep ${variant || ''}">
      <div class="dstep-title"><span class="dstep-num">${num}</span><span>${title}</span></div>
      ${whyHtml ? `<div class="dstep-why">${whyHtml}</div>` : ''}
      ${eqHtml ? `<div class="dstep-eq">${eqHtml}</div>` : ''}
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

  function renderWhatifControls(trace) {
    if (state.step === 0) {
      whatifBar.innerHTML = `<div class="whatif-row">
        <button type="button" class="whatif-btn danger ${state.showBadD ? 'active' : ''}" id="actToggleBadD">
          ${state.showBadD ? '反例已开：显示未除 D.w 的错位点 D' : '一键反例：显示忘除 D.w 的错位点 D'}
        </button>
        <button type="button" class="whatif-btn subtle" id="actCompareFar">
          ${state.targetKey === 'far' ? '切回近处方块 (3m)' : '切到远处墙面 (10.2m) 对比'}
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
      whatifBar.innerHTML = `<div class="whatif-row">
        <button type="button" class="whatif-btn danger ${state.skipPrevDivW ? 'active' : ''}" id="actSkipPrevW">
          ${state.skipPrevDivW ? '反例已开：不除 prevCS.w（坐标错位）' : '一键反例：不除 prevCS.w 会怎样？'}
        </button>
        <button type="button" class="whatif-btn subtle" id="actStep2Top">3D 切到俯视对比近远</button>
      </div>`;
      document.getElementById('actSkipPrevW').addEventListener('click', () => {
        state.skipPrevDivW = !state.skipPrevDivW;
        recomputeAndDraw();
      });
      document.getElementById('actStep2Top').addEventListener('click', () => {
        setCameraViewPreset(state.camView === 'top' ? 'iso' : 'top');
      });
    } else if (state.step === 2) {
      const isFastPreset = Math.abs(state.camDx - 2.1) < 0.06 && Math.abs(state.maxVelocity - 0.06) < 0.01;
      whatifBar.innerHTML = `<div class="whatif-row">
        <button type="button" class="whatif-btn ${isFastPreset ? 'active' : ''}" id="actOverspeed">
          ${isFastPreset ? '恢复默认参数' : '一键甩头超速 (ΔX=+2.1m, 上限=0.06)'}
        </button>
        <button type="button" class="whatif-btn danger ${!state.velClampEnabled ? 'active' : ''}" id="actToggleVelClamp">
          ${state.velClampEnabled ? '一键反例：关掉 _MaxVelocity 限速' : '反例已开：已关限速（点此恢复）'}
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
        recomputeAndDraw();
      });
    } else {
      const anyHit = trace.samples.some(s => s.hitWall);
      const isGhostMode = state.sampleCount === 3 && state.blurSize >= 1.1;
      let iterBtns = `<button type="button" class="iter-pill ${state.focusIter === -1 ? 'active' : ''}" data-iter="-1">全部</button>`;
      for (let i = 0; i < state.sampleCount; i++) {
        iterBtns += `<button type="button" class="iter-pill ${state.focusIter === i ? 'active' : ''}" data-iter="${i}">it=${i}</button>`;
      }

      whatifBar.innerHTML = `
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
        // If user turns clamp OFF while not near wall, nudge into wall scenario so effect is immediately unmistakable!
        if (!state.clampEnabled && !trace.samples.some(s => s.hitWall)) {
          state.targetKey = 'near'; state.hitWS.copy(TARGET_PRESETS.near.point);
          state.camDx = -1.35; state.blurSize = 1.25; state.sampleCount = 5; state.maxVelocity = 0.14;
          state.blitScale = Math.min(state.blitScale, 0.80);
          syncSlidersFromState();
        }
        recomputeAndDraw();
      });
      document.getElementById('actGhostCmp').addEventListener('click', () => {
        if (isGhostMode) {
          state.sampleCount = 7; state.blurSize = 1.25;
        } else {
          state.targetKey = 'near'; state.hitWS.copy(TARGET_PRESETS.near.point);
          state.sampleCount = 3; state.blurSize = 1.25;
        }
        state.focusIter = -1;
        syncSlidersFromState();
        recomputeAndDraw();
      });
      const slScale = document.getElementById('slBlitScale');
      slScale.addEventListener('input', () => {
        state.blitScale = parseFloat(slScale.value);
        recomputeAndDraw();
      });
      whatifBar.querySelectorAll('.iter-pill').forEach(btn => {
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
    diagramTitle.textContent = info.diagramTitle;
    focusCodeTitle.textContent = info.codeTitle;
    focusCodeBody.textContent = info.code;
    stepTry.innerHTML = info.tryHtml;

    const fy = 1.0 / Math.tan(THREE.MathUtils.degToRad(CAM_FOV * 0.5));
    const fx = fy / CAM_ASPECT;
    paramsBar.innerHTML =
      `<span><b>已知前提：</b></span>` +
      `<span>当前相机 (${s2(state.camDx)}, ${CAM_Y.toFixed(2)}, ${CAM_Z.toFixed(2)})</span>` +
      `<span>上一帧相机 (0.00, ${CAM_Y.toFixed(2)}, ${CAM_Z.toFixed(2)})</span>` +
      `<span>观察点 worldPos (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)})</span>` +
      `<span>FOV=${CAM_FOV}° · 宽高比=${CAM_ASPECT.toFixed(2)} (fx=${fx.toFixed(3)}, fy=${fy.toFixed(3)})</span>` +
      `<span>near=${CAM_NEAR} / far=${CAM_FAR}</span>` +
      `<span>N=${state.sampleCount} · _BlurSize=${state.blurSize.toFixed(2)} · _MaxVel=${state.maxVelocity.toFixed(2)} · _BlitScaleBias=(${state.blitScale.toFixed(2)}, ${state.blitScale.toFixed(2)})</span>`;

    // Diagram status pill
    let statusText = '正常';
    let statusWarn = false;
    if (state.step === 0) {
      statusText = state.showBadD ? `D.w=${trace.D.w.toFixed(3)} · 反例对比中` : `D.w=${trace.D.w.toFixed(3)}`;
      statusWarn = state.showBadD;
    } else if (state.step === 1) {
      statusText = state.skipPrevDivW ? '反例：未除 prevCS.w!' : `prevCS.w=${trace.prevCS.w.toFixed(2)}m`;
      statusWarn = state.skipPrevDivW;
    } else if (state.step === 2) {
      if (!state.velClampEnabled && trace.overSpeed) { statusText = '反例：已关限速失控!'; statusWarn = true; }
      else if (trace.overSpeed) { statusText = `已截断至 ${state.maxVelocity.toFixed(2)}`; statusWarn = true; }
      else { statusText = `安全 ${trace.rawSpeed.toFixed(3)} ≤ ${state.maxVelocity.toFixed(2)}`; }
    } else {
      const hitCnt = trace.samples.filter(s => s.hitWall).length;
      const blackCnt = trace.samples.filter(s => s.inBlackPad).length;
      if (blackCnt > 0) { statusText = `反例：${blackCnt} 点采到黑边!`; statusWarn = true; }
      else if (hitCnt > 0) { statusText = `安全：${hitCnt} 点撞墙弹回 ${state.blitScale.toFixed(2)}`; }
      else { statusText = `内框安全 (${state.blitScale.toFixed(2)}²)`; }
    }
    diagramStatus.textContent = statusText;
    diagramStatus.classList.toggle('warn', statusWarn);

    stepCounter.textContent = `${state.step + 1} / 4`;
    btnPrev.disabled = state.step === 0;
    btnNext.disabled = state.step === 3;

    stepBtns.forEach(b => {
      if (parseInt(b.dataset.step, 10) === state.step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });

    const tName = TARGET_PRESETS[state.targetKey]?.label || '自定义表面点';
    traceTargetTag.textContent = `${tName} · 距镜头 ${trace.distZ.toFixed(2)}m`;

    renderWhatifControls(trace);
    drawStepDiagram(trace);

    // Compact, Zero-Orphan Derivation Cards (1 short sentence + real numbers!)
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
        '由顶部已知参数算屏幕点 H = C ÷ w_c',
        `相对当前相机：<code>Δx=${s2(relCurrX)}</code>，<code>Δy=${s2(relCurrY)}</code>，深度 <code>w_c=${CAM_Z.toFixed(2)}−(${s2(trace.worldPos.z)})=${wcStr}m</code>；深度常数 <code>c1=(far+near)/(far−near)=${pA.toFixed(3)}</code>，<code>c2=2·far·near/(far−near)=${pB.toFixed(3)}</code>。`,
        `C = (${s2(relCurrX)}×${fx.toFixed(3)}, ${s2(relCurrY)}×${fy.toFixed(3)}, ${pA.toFixed(3)}×${wcStr}−${pB.toFixed(3)}, ${wcStr}) = (${s2(trace.hitClip.x)}, ${s2(trace.hitClip.y)}, ${s2(trace.hitClip.z)}, <span class="em-warn">${wcStr}</span>)<br>` +
        `H = C ÷ ${wcStr} = (<span class="em">${s3(trace.H.x)}</span>, <span class="em">${s3(trace.H.y)}</span>, <span class="em">${s3(trace.H.z)}</span>, 1.00)  ⇒ viewportUV = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)})`
      );

      const matFold = `<details class="mat-fold" open>
        <summary>VP⁻¹ 4×4 矩阵（默认展开；第 4 行由 −1÷c2=${row3[2].toFixed(3)} 与 c1÷c2=+${row3[3].toFixed(3)} 决定）</summary>
        ${renderMat4Table(trace.currVPInv, 3)}
      </details>`;

      html += `<div class="dstep warn">
        <div class="dstep-title"><span class="dstep-num">2</span><span>乘 VP⁻¹：提公因数后 4 格全除以 ${wcStr}，第 4 格吐出 D.w</span></div>
        <div class="dstep-eq">
          D = VP⁻¹×(C ÷ ${wcStr}) = (${s2(trace.worldPos.x)}, ${s2(trace.worldPos.y)}, ${s2(trace.worldPos.z)}, <span class="em">1</span>) ÷ <span class="em-warn">${wcStr}</span><br>
          第 4 行点乘 H：D.w = (${row3[2].toFixed(3)})×(${s3(trace.H.z)}) + (${row3[3].toFixed(3)})×1 = <span class="em-warn">${dotCheck.toFixed(3)}</span> (= 1 ÷ ${wcStr})
        </div>
        ${matFold}
      </div>`;

      const tbl = `<table class="comp-tbl">
        <thead>
          <tr><th>分量</th><th>原 worldPos</th><th>D = 原 ÷ ${wcStr}</th><th>D ÷ D.w (${dwStr})</th></tr>
        </thead>
        <tbody>
          <tr><td>x</td><td>${s2(trace.worldPos.x)}</td><td>${s2(trace.D.x)}</td><td class="res-col">${s2(trace.worldPos.x)}</td></tr>
          <tr><td>y</td><td>${s2(trace.worldPos.y)}</td><td>${s2(trace.D.y)}</td><td class="res-col">${s2(trace.worldPos.y)}</td></tr>
          <tr><td>z</td><td>${s2(trace.worldPos.z)}</td><td>${s2(trace.D.z)}</td><td class="res-col">${s2(trace.worldPos.z)}</td></tr>
          <tr class="w-row"><td>w (尺子)</td><td>1.00</td><td>${dwStr}</td><td>1.00</td></tr>
        </tbody>
      </table>`;

      html += `<div class="dstep highlight">
        <div class="dstep-title"><span class="dstep-num">3</span><span>4 格同除 D.w (${dwStr})：精准复原 worldPos</span></div>
        ${tbl}
      </div>`;
    } else if (state.step === 1) {
      const pndcX = trace.prevCS.x / trace.prevCS.w;
      const pndcY = trace.prevCS.y / trace.prevCS.w;
      const relX = trace.worldPos.x;
      const relY = trace.worldPos.y - CAM_Y;
      const relDist = CAM_Z - trace.worldPos.z;
      const prevMatFold = `<details class="mat-fold" open>
        <summary>PreviousVP 4×4 矩阵（默认展开，点击可折叠）</summary>
        ${renderMat4Table(trace.prevVP, -1)}
      </details>`;

      html += `<div class="dstep">
        <div class="dstep-title"><span class="dstep-num">1</span><span>乘 PreviousVP：相对上一帧相机 (0, ${CAM_Y.toFixed(2)}, ${CAM_Z.toFixed(2)}) 算裁剪坐标</span></div>
        <div class="dstep-why">相对偏移 <code>Δx=${s2(relX)}</code>，<code>Δy=${s2(relY)}</code>，距镜头 <code>z=${relDist.toFixed(2)}m</code>，乘顶部 <code>fx=${fx.toFixed(3)}, fy=${fy.toFixed(3)}</code>。</div>
        <div class="dstep-eq">
          prevCS = (${s2(relX)}×${fx.toFixed(3)}, ${s2(relY)}×${fy.toFixed(3)}, ..., ${relDist.toFixed(2)}) = (<span class="em">${s2(trace.prevCS.x)}</span>, <span class="em">${s2(trace.prevCS.y)}</span>, ..., <span class="em-warn">${trace.prevCS.w.toFixed(2)}</span>)
        </div>
        ${prevMatFold}
      </div>`;
      html += cardStep(
        2,
        '透视除法 ÷ prevCS.w → [-1, 1]（近大远小发生处）',
        state.skipPrevDivW ? '<strong>当前已开反例：</strong>跳过此步直接拿 <code>prevCS.xy</code> 会导致落点飞出或严重偏位！' : '越近分母 <code>prevCS.w</code> 越小，横向偏移被放得越大。',
        `prevNDC = (${s2(trace.prevCS.x)}, ${s2(trace.prevCS.y)}) ÷ <span class="em-warn">${trace.prevCS.w.toFixed(2)}</span> = (${s3(pndcX)}, ${s3(pndcY)})`,
        state.skipPrevDivW ? 'danger' : 'warn'
      );
      html += cardStep(
        3,
        '尺子换算 × 0.5 + 0.5 → [0, 1] 视口 UV',
        '',
        `prevViewportUV = (${s3(pndcX)}, ${s3(pndcY)}) × 0.5 + 0.5 = <span class="em">(${trace.prevUV.x.toFixed(3)}, ${trace.prevUV.y.toFixed(3)})</span>`,
        'highlight'
      );
    } else if (state.step === 2) {
      html += cardStep(
        1,
        '两帧 [0, 1] UV 直接相减得 rawVel',
        `沿用 Step 1 的 <code>viewportUV</code> 与 Step 2 的 <code>prevViewportUV</code>（均已换算到 [0,1]，不再除以 2）。`,
        `rawVel = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)}) − (${trace.prevUV.x.toFixed(3)}, ${trace.prevUV.y.toFixed(3)}) = <span class="em">(${s3(trace.rawVel.x)}, ${s3(trace.rawVel.y)})</span>`
      );
      html += cardStep(
        2,
        '求长度 speed 与限速阈值 _MaxVelocity 比较',
        '',
        `speed = √(${trace.rawVel.x.toFixed(3)}² + ${trace.rawVel.y.toFixed(3)}²) = <span class="${trace.overSpeed ? 'em-warn' : 'em'}">${trace.rawSpeed.toFixed(4)}</span>  ${trace.overSpeed ? '&gt; ' + state.maxVelocity.toFixed(2) + '（超速）' : '≤ ' + state.maxVelocity.toFixed(2) + '（安全）'}`,
        trace.overSpeed ? 'warn' : ''
      );
      const step3Variant = !state.velClampEnabled && trace.overSpeed ? 'danger' : 'highlight';
      const step3Why = !state.velClampEnabled && trace.overSpeed
        ? '<strong>当前已关限速：</strong>超速向量原样传入采样，画面易跨屏撕裂。'
        : (trace.overSpeed ? `等比乘 <code>${state.maxVelocity.toFixed(2)} ÷ ${trace.rawSpeed.toFixed(4)} = ${(state.maxVelocity / trace.rawSpeed).toFixed(3)}</code>，方向不变、压回圆边。` : '未超速，原样保留进入 Step 4。');
      html += cardStep(
        3,
        !state.velClampEnabled && trace.overSpeed ? '未限速输出（反例模式）' : (trace.overSpeed ? '等比压回限速圆边' : '原样输出 velocity'),
        step3Why,
        `velocity = <span class="${!state.velClampEnabled && trace.overSpeed ? 'em-bad' : 'em'}">(${s3(trace.vel.x)}, ${s3(trace.vel.y)})</span>`,
        step3Variant
      );
    } else {
      const N = state.sampleCount;
      const sc = state.blitScale;
      const rExpr = trace.samples.map(s => s.rgb[0]).join('+');
      const gExpr = trace.samples.map(s => s.rgb[1]).join('+');
      const bExpr = trace.samples.map(s => s.rgb[2]).join('+');
      const blackCnt = trace.samples.filter(s => s.inBlackPad).length;

      html += cardStep(
        1,
        '折算进 _BlitScaleBias 内框，并按 (N − 1) 等分步距',
        `起点与速度同乘顶部 <code>_BlitScaleBias=${sc.toFixed(2)}</code>；总跨度锁定 <code>2×texVel×_BlurSize</code>，加 <code>N</code> 只插密不拉长。`,
        `input.texcoord = (${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)}) × ${sc.toFixed(2)} = <span class="em">(${trace.texStart.x.toFixed(3)}, ${trace.texStart.y.toFixed(3)})</span><br>` +
        `texVel = (${s3(trace.vel.x)}, ${s3(trace.vel.y)}) × ${sc.toFixed(2)} = (${s3(trace.texVel.x)}, ${s3(trace.texVel.y)})<br>` +
        `stepUV = 2 × (${s3(trace.texVel.x)}, ${s3(trace.texVel.y)}) × ${state.blurSize.toFixed(2)} ÷ (${N} − 1) = <span class="em">(${s3(trace.stepUV.x)}, ${s3(trace.stepUV.y)})</span>`
      );

      // Step-by-step for-loop & clamp table with live color swatches (zero orphan RGBs!)
      const rows = trace.samples.map((s, k) => {
        const cls = [
          s.inBlackPad ? 'bad-row' : (s.hitWall ? 'hit-row' : ''),
          state.focusIter === k ? 'focus-row' : ''
        ].filter(Boolean).join(' ');
        const stateTxt = k === 0
          ? '起点'
          : (s.inBlackPad ? '采黑边!' : (s.hitWall ? '撞墙弹回' : '内框'));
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

      html += `<div class="dstep ${blackCnt > 0 ? 'danger' : ''}">
        <div class="dstep-title"><span class="dstep-num">2</span><span>for (it = 0..${N - 1}) 逐次迈步与 clamp(0, ${sc.toFixed(2)}) 实测</span></div>
        <table class="comp-tbl">
          <thead>
            <tr><th>it</th><th>未钳制 sampleUV</th><th>实际采样 UV</th><th>状态</th><th>采得 RGB</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;

      html += `<div class="dstep ${blackCnt > 0 ? 'danger' : 'highlight'}">
        <div class="dstep-title"><span class="dstep-num">3</span><span>${N} 个颜色相加除以 ${N} → 最终像素</span></div>
        <div class="dstep-eq">
          R=(${rExpr})÷${N}=<span class="${blackCnt > 0 ? 'em-bad' : 'em'}">${trace.avgRGB[0]}</span>，G=(${gExpr})÷${N}=<span class="${blackCnt > 0 ? 'em-bad' : 'em'}">${trace.avgRGB[1]}</span>，B=(${bExpr})÷${N}=<span class="${blackCnt > 0 ? 'em-bad' : 'em'}">${trace.avgRGB[2]}</span>
        </div>
        <div class="avg-bar">
          <div class="avg-box" style="background:rgb(${trace.avgRGB[0]},${trace.avgRGB[1]},${trace.avgRGB[2]})"></div>
          <span>输出 RGB (${trace.avgRGB[0]}, ${trace.avgRGB[1]}, ${trace.avgRGB[2]})</span>
          ${blackCnt > 0 ? `<span style="color:#dc2626;">← 含 ${blackCnt} 次黑边 (0,0,0)，像素被明显染暗！</span>` : ''}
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

    // Step 3 velocity & speed clamp
    const rawVel = new THREE.Vector2(uv.x - prevUV.x, uv.y - prevUV.y);
    const rawSpeed = rawVel.length();
    const overSpeed = rawSpeed > state.maxVelocity;
    const clamped = overSpeed && state.velClampEnabled;
    const vel = rawVel.clone();
    if (clamped) vel.multiplyScalar(state.maxVelocity / rawSpeed);

    // Step 4 _BlitScaleBias.xy + for-loop + clamp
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
        usedTexU = clampedTexU;
        usedTexV = clampedTexV;
        inBlackPad = false;
        rgb = sampleVirtualRGB(usedTexU / sc, usedTexV / sc);
      } else {
        // Hardware sampler_LinearClamp only clamps to [0, 1]
        usedTexU = Math.max(0, Math.min(1, rawTexU));
        usedTexV = Math.max(0, Math.min(1, rawTexV));
        inBlackPad = usedTexU > sc || usedTexV > sc;
        rgb = inBlackPad ? [0, 0, 0] : sampleVirtualRGB(usedTexU / sc, usedTexV / sc);
      }

      sr += rgb[0]; sg += rgb[1]; sb += rgb[2];
      samples.push({
        rawTexU, rawTexV,
        clampedTexU, clampedTexV,
        usedTexU, usedTexV,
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

    const invE = currVPInv.elements;
    const invRow3 = [invE[3], invE[7], invE[11], invE[15]];

    latestTrace = {
      hitClip, H, uv, D, invRow3, currVPInv, prevVP, badDPos, worldPos,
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

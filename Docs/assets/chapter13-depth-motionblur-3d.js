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

  // Real Frag() source lines grouped by step (0..3)
  const FRAG_LINES = [
    { ln: 25, step: 0, text: 'float2 viewportUV = input.positionCS.xy / _ScaledScreenParams.xy;' },
    { ln: 27, step: 0, text: 'float depth = SampleSceneDepth(viewportUV);' },
    { ln: 36, step: 0, text: 'float3 worldPos = ComputeWorldSpacePosition(viewportUV, depth, _Chapter13CurrentVPInverse);' },
    { ln: 37, step: 1, text: 'float2 prevViewportUV = ComputeNormalizedDeviceCoordinates(worldPos, _Chapter13PreviousVP);' },
    { ln: 40, step: 2, text: 'float2 velocity = viewportUV - prevViewportUV;' },
    { ln: 43, step: 2, text: 'float speed = length(velocity);' },
    { ln: 44, step: 2, text: 'if (speed > _Chapter13MaxVelocity) velocity *= _Chapter13MaxVelocity / speed;' },
    { ln: 53, step: 3, text: 'int count = max(_Chapter13SampleCount, 2);' },
    { ln: 55, step: 3, text: 'float2 stepUV = (2.0 * texVelocity * _Chapter13BlurSize) / (count - 1);' },
    { ln: 59, step: 3, text: 'for (int it = 1; it < count; it++) { sampleUV += stepUV; sum += Sample(_BlitTexture, sampleUV); }' },
    { ln: 66, step: 3, text: 'return half4(sum / count, 1.0);' }
  ];

  const STEPS = [
    {
      badge: 'STEP 1 / 4 · 反推 3D 位置',
      title: '凭当前像素坐标和深度，把 2D 屏幕点“射”回 3D 世界',
      lead: '后处理拿到的只是一张扁平屏幕图。Frag() 先读取这个像素的视口坐标 viewportUV 和深度 depth，再用当前相机的逆矩阵 CurrentVPInverse 乘回去并除以 D.w，就能找回这个像素实际钉在 3D 场景里的世界坐标 worldPos（金色圆钉）。',
      tryHtml: '<b>动手试一试：</b>在上方切换「近处方块 / 中景方块 / 远处墙面」（或直接点击 3D 里的任意方块表面），看青色射线如何顺着深度扎在不同距离的物体上，并观察下方 <code>D.w</code> 为什么不等于 1、除以 <code>D.w</code> 后才恢复真实世界坐标。',
      codeTag: '第 1 段：读深度 & 重建 worldPos'
    },
    {
      badge: 'STEP 2 / 4 · 相机倒带重投影',
      title: '假定 3D 钉子没动，让上一帧相机重新看它一眼',
      lead: '现在世界坐标 worldPos 已经钉死在 3D 空间里。Frag() 把它乘以上一帧相机矩阵 PreviousVP 再做透视除法，等价于从橙色“上一帧相机”向同一个金色钉子连一条射线——看射线扎在上一帧画布的哪个位置 prevViewportUV。',
      tryHtml: '<b>动手试一试：</b>切到「俯视几何」视角，来回拖动「相机一帧横移 ΔX」再对比「近处方块」和「远处墙面」：同样移动相机，近处钉子让两台相机的视线张角很大，远处墙面的两条视线几乎贴在一起！',
      codeTag: '第 2 段：重投影得 prevViewportUV'
    },
    {
      badge: 'STEP 3 / 4 · 算速度与限速截断',
      title: '把两帧落点叠到同一张屏幕上相减，得到像素速度箭头',
      lead: '把当前青点 viewportUV 减去上一帧橙点 prevViewportUV，就得到这个像素在 [0,1] 屏幕里这一帧滑过的方向和距离 velocity。如果镜头甩得太快，箭头冲出红色虚线圆（_MaxVelocity），就按比例截回圆边防止满屏撕裂。',
      tryHtml: '<b>动手试一试：</b>把「相机横移 ΔX」拉到 <code>+2.0m</code>，再慢慢调小「限速阈值 _MaxVelocity」到 <code>0.05</code>，看左下角放大镜里红色虚线圆如何把过长箭头截断！',
      codeTag: '第 3 段：UV 相减 & 限速钳制'
    },
    {
      badge: 'STEP 4 / 4 · 沿速度线抓 N 点求平均',
      title: '不用旧画面，直接在当前图上沿箭头连续踩 N 个点求平均',
      lead: '最后一段循环把总跨度 2 × velocity × _BlurSize 等分成 N-1 步，从当前像素出发连续抓取 N 个颜色求平均。总长由 _BlurSize 决定，采样密度由 N 决定——所以调高 N 只会抹平重影，不会把尾巴越拉越长。',
      tryHtml: '<b>动手试一试：</b>先选「近处方块」、把 <code>_BlurSize</code> 拉到 <code>1.30</code>，看 <code>N=3</code> 时 3 个采样点跨过方块边缘露出离散重影；再把 <code>N</code> 拖到 <code>7</code>，看总箭头长度不变但采样点变密、右下整屏模糊瞬间丝滑！',
      codeTag: '第 4 段：for 循环多点平均'
    }
  ];

  // State
  const state = {
    step: 0,
    targetKey: 'near',
    hitWS: new THREE.Vector3(0.28, 1.32, 2.35), // front face of near cube
    camDx: 1.2,
    blurSize: 0.5,
    sampleCount: 3,
    maxVelocity: 0.12,
    playing: false,
    playPhase: 0.72,
    camView: 'iso'
  };

  // Preset 3D surface points (on the front faces of our 3 objects)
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

  const stepBadge = document.getElementById('stepBadge');
  const stepTitle = document.getElementById('stepTitle');
  const stepLead = document.getElementById('stepLead');
  const stepTry = document.getElementById('stepTry');
  const codeStageTag = document.getElementById('codeStageTag');
  const codeLinesEl = document.getElementById('codeLines');
  const traceHeading = document.getElementById('traceHeading');
  const traceTargetTag = document.getElementById('traceTargetTag');
  const traceList = document.getElementById('traceList');
  const swatchRow = document.getElementById('swatchRow');
  const stepCounter = document.getElementById('stepCounter');
  const previewTag = document.getElementById('previewTag');

  // Build Frag code lines once
  const codeLineEls = FRAG_LINES.map(item => {
    const div = document.createElement('div');
    div.className = 'cline';
    div.dataset.step = String(item.step);
    const s1 = document.createElement('span');
    s1.textContent = String(item.ln);
    const c = document.createElement('code');
    c.textContent = item.text;
    div.appendChild(s1);
    div.appendChild(c);
    codeLinesEl.appendChild(div);
    return div;
  });

  // ---------------------------------------------------------------------------
  // Procedural crisp textures for the 3D scene objects (gives strong blur contrast!)
  // ---------------------------------------------------------------------------
  function makeStripeTexture(bg, stripe, repeatX, repeatY) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = stripe;
    for (let i = 0; i < 4; i++) {
      g.fillRect(i * 32 + 6, 0, 14, 128);
    }
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(0, 0, 128, 10);
    g.fillRect(0, 118, 128, 10);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    return tex;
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
    // High-contrast vertical reference pillars on far wall so sharpness vs blur is unmistakable
    g.fillStyle = '#6da3b5';
    g.fillRect(46, 18, 8, 92);
    g.fillRect(124, 18, 8, 92);
    g.fillRect(202, 18, 8, 92);
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  // ---------------------------------------------------------------------------
  // Three.js Setup: Main Observer Scene + Offscreen Virtual Camera Scene
  // ---------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas: stageCanvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const mainScene = new THREE.Scene();
  const virtualScene = new THREE.Scene();
  virtualScene.background = new THREE.Color(0x0c1921);

  // Lights for both scenes
  function addLights(sc) {
    sc.add(new THREE.AmbientLight(0xdceff2, 0.72));
    const dir = new THREE.DirectionalLight(0xfff5e4, 0.95);
    dir.position.set(4, 9, 6);
    sc.add(dir);
    const fill = new THREE.DirectionalLight(0x6bd4ff, 0.35);
    fill.position.set(-6, 4, 2);
    sc.add(fill);
  }
  addLights(mainScene);
  addLights(virtualScene);

  // Shared 3D geometry specs (identical in mainScene and virtualScene)
  const nearMat = new THREE.MeshStandardMaterial({
    map: makeStripeTexture('#e8643c', '#fff2df', 1, 1),
    roughness: 0.42
  });
  const midMat = new THREE.MeshStandardMaterial({
    map: makeStripeTexture('#2487b8', '#d7f3ff', 1, 1),
    roughness: 0.45
  });
  const wallMat = new THREE.MeshStandardMaterial({
    map: makeCheckerWallTexture(),
    roughness: 0.7
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x152b31,
    roughness: 0.85
  });

  const pickables = [];

  function populateWorld(sc, recordPickables) {
    // Ground
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 16), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -0.5);
    sc.add(floor);

    if (recordPickables) {
      const grid = new THREE.GridHelper(16, 16, 0x2e646e, 0x1b3d44);
      grid.position.set(0, 0.01, -0.5);
      sc.add(grid);
    }

    // 1. Near Cube (z center = 1.9, front face at z = 2.35, dist ~ 2.85m from cam at z=5.2)
    const nearMesh = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.9, 0.9), nearMat);
    nearMesh.position.set(0.35, 0.95, 1.9);
    nearMesh.userData.pickKey = 'near';
    sc.add(nearMesh);

    // 2. Mid Cube (z center = -0.6, front face at z = -0.05, dist ~ 5.25m)
    const midMesh = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 1.1), midMat);
    midMesh.position.set(-1.35, 1.075, -0.6);
    midMesh.userData.pickKey = 'mid';
    sc.add(midMesh);

    // 3. Far Wall (front face at z = -4.95, dist ~ 10.15m)
    const farWall = new THREE.Mesh(new THREE.BoxGeometry(11.5, 4.4, 0.3), wallMat);
    farWall.position.set(0, 2.2, -5.1);
    farWall.userData.pickKey = 'far';
    sc.add(farWall);

    if (recordPickables) {
      pickables.push(nearMesh, midMesh, farWall);
    }
  }
  populateWorld(mainScene, true);
  populateWorld(virtualScene, false);

  // Offscreen render targets for exact color + 16-bit depth of virtualScene from currCam
  const rtColor = new THREE.WebGLRenderTarget(RT_W, RT_H, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter
  });
  const rtDepth = new THREE.WebGLRenderTarget(RT_W, RT_H, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter
  });

  // Custom 16-bit NDC-Z packing material for virtualScene depth pass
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
        // ndcZ in [-1, 1] -> [0, 1] packed into 16-bit RG
        float d = clamp((vClipZ / vClipW) * 0.5 + 0.5, 0.0, 1.0);
        float hi = floor(d * 255.0) / 255.0;
        float lo = fract(d * 255.0);
        gl_FragColor = vec4(hi, lo, 0.0, 1.0);
      }
    `
  });

  const colorPixels = new Uint8Array(RT_W * RT_H * 4);
  const depthPixels = new Uint8Array(RT_W * RT_H * 4);

  // Canvas used as live texture on the 3D Current Camera Near Plane
  const nearPlaneCanvas = document.createElement('canvas');
  nearPlaneCanvas.width = RT_W;
  nearPlaneCanvas.height = RT_H;
  const nearPlaneCtx = nearPlaneCanvas.getContext('2d');
  const nearPlaneTex = new THREE.CanvasTexture(nearPlaneCanvas);

  // Virtual Current & Previous Cameras
  const currVirtCam = new THREE.PerspectiveCamera(CAM_FOV, CAM_ASPECT, CAM_NEAR, CAM_FAR);
  const prevVirtCam = new THREE.PerspectiveCamera(CAM_FOV, CAM_ASPECT, CAM_NEAR, CAM_FAR);

  // ---------------------------------------------------------------------------
  // 3D Visualization Helpers: Camera Frustums, Rays, World Nail, Sample Dots
  // ---------------------------------------------------------------------------
  function createCameraRig(colorHex, withScreenTex) {
    const group = new THREE.Group();

    // Camera body icon
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.22, 0.42),
      new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex, emissiveIntensity: 0.25, roughness: 0.35 })
    );
    group.add(body);

    // Near plane size at z = -CAM_NEAR
    const halfH = Math.tan(THREE.MathUtils.degToRad(CAM_FOV * 0.5)) * CAM_NEAR;
    const halfW = halfH * CAM_ASPECT;
    const zN = -CAM_NEAR;

    // Frustum wireframe (eye -> 4 near corners + near rectangle)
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
    const wire = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 }));
    group.add(wire);

    // Screen plane at z = -CAM_NEAR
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

  // Rays (updated per frame via position buffer)
  function makeLine(colorHex) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: colorHex, linewidth: 2 }));
    mainScene.add(line);
    return line;
  }
  function setLinePts(line, a, b) {
    const attr = line.geometry.attributes.position;
    attr.setXYZ(0, a.x, a.y, a.z);
    attr.setXYZ(1, b.x, b.y, b.z);
    attr.needsUpdate = true;
  }

  const currRayLine = makeLine(0x4ee6b8);
  const prevRayLine = makeLine(0xffad42);
  const camMoveLine = makeLine(0xffffff);
  const velOnPlaneLine = makeLine(0xff6b6b);

  // Marker spheres
  function makeMarker(radius, colorHex) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 18, 14),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    mainScene.add(m);
    return m;
  }

  const nailMarker = makeMarker(0.11, 0xffe169);      // worldPos 3D nail
  const currUvMarker = makeMarker(0.048, 0x4ee6b8);   // viewportUV on curr near plane
  const prevUvMarker = makeMarker(0.048, 0xffad42);   // prevViewportUV on prev near plane
  const prevOnCurrMarker = makeMarker(0.042, 0xffad42); // prevViewportUV projected onto curr near plane for Step 3

  // Pool of up to 9 sample dot markers on curr near plane (Step 4)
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
  const tagWorldPos = createTag('worldPos (3D钉子)', '#ffe169');
  const tagCurrUV = createTag('viewportUV', '#4ee6b8');
  const tagPrevUV = createTag('prevViewportUV', '#ffad42');

  // Observer camera + lightweight orbit controls
  const obsCam = new THREE.PerspectiveCamera(42, 1.5, 0.1, 80);
  const orbit = {
    yaw: 0.64,
    pitch: 0.36,
    dist: 10.2,
    target: new THREE.Vector3(0.15, 1.25, 1.5),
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
      orbit.yaw = 0.64; orbit.pitch = 0.36; orbit.dist = 10.2;
      orbit.target.set(0.15, 1.25, 1.5);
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

  // Pointer drag orbit + click raycast to pick 3D surface point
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
      // Pick 3D surface point
      const rect = stageCanvas.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera({ x: ndcX, y: ndcY }, obsCam);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const key = hits[0].object.userData.pickKey || 'near';
        // Only accept points visible inside currVirtCam viewport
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
  // Core Frag() Matrix Math + Offscreen Full-Frame Depth Blur
  // ---------------------------------------------------------------------------
  function uvToNearPlaneWorld(rig, u, v) {
    const { halfW, halfH, zN } = rig.userData;
    const local = new THREE.Vector3((u * 2 - 1) * halfW, (v * 2 - 1) * halfH, zN);
    return local.applyMatrix4(rig.matrixWorld);
  }

  function sampleVirtualRGB(u, v) {
    const x = Math.max(0, Math.min(RT_W - 1, Math.round(u * (RT_W - 1))));
    const y = Math.max(0, Math.min(RT_H - 1, Math.round(v * (RT_H - 1))));
    const idx = (y * RT_W + x) * 4;
    return [colorPixels[idx], colorPixels[idx + 1], colorPixels[idx + 2]];
  }

  function renderVirtualTargetsAndBlur(currVPInv, prevVP) {
    // 1. Render current frame color into rtColor
    renderer.setRenderTarget(rtColor);
    renderer.render(virtualScene, currVirtCam);
    renderer.readRenderTargetPixels(rtColor, 0, 0, RT_W, RT_H, colorPixels);

    // 2. Render current frame 16-bit depth into rtDepth
    virtualScene.overrideMaterial = depthPackMat;
    renderer.setRenderTarget(rtDepth);
    renderer.render(virtualScene, currVirtCam);
    renderer.readRenderTargetPixels(rtDepth, 0, 0, RT_W, RT_H, depthPixels);
    virtualScene.overrideMaterial = null;
    renderer.setRenderTarget(null);

    // 3. Copy colorPixels (WebGL bottom-up) onto nearPlaneCanvas (Canvas top-down)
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

    // 4. Run real per-pixel Frag() algorithm to render cLiveBlur!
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
      const v = (y + 0.5) / RT_H; // bottom-up [0, 1]
      const ndcY = v * 2 - 1;
      const canvasRow = (RT_H - 1 - y) * RT_W;

      for (let x = 0; x < RT_W; x++) {
        const u = (x + 0.5) / RT_W;
        const ndcX = u * 2 - 1;
        const pIdx = (y * RT_W + x) * 4;

        // Decode 16-bit ndcZ in [-1, 1]
        const d01 = (depthPixels[pIdx] + depthPixels[pIdx + 1] / 255.0) / 255.0;
        const ndcZ = d01 * 2 - 1;

        // D = currVPInv * (ndcX, ndcY, ndcZ, 1)
        const dx = invE[0] * ndcX + invE[4] * ndcY + invE[8] * ndcZ + invE[12];
        const dy = invE[1] * ndcX + invE[5] * ndcY + invE[9] * ndcZ + invE[13];
        const dz = invE[2] * ndcX + invE[6] * ndcY + invE[10] * ndcZ + invE[14];
        const dw = invE[3] * ndcX + invE[7] * ndcY + invE[11] * ndcZ + invE[15];
        const invW = 1.0 / dw;
        const wx = dx * invW, wy = dy * invW, wz = dz * invW;

        // prevCS = prevVP * (wx, wy, wz, 1)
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

    // Subtle dark veil so markers pop clearly
    ctxUv.fillStyle = 'rgba(7, 22, 25, 0.28)';
    ctxUv.fillRect(0, 0, w, h);

    const toPx = (u, v) => [u * w, (1 - v) * h];
    const [cx, cy] = toPx(trace.uv.x, trace.uv.y);
    const [px, py] = toPx(trace.prevUV.x, trace.prevUV.y);

    // Step 2+: draw previous UV dot & raw arrow
    if (state.step >= 1) {
      ctxUv.strokeStyle = 'rgba(255, 173, 66, 0.85)';
      ctxUv.setLineDash([4, 3]);
      ctxUv.lineWidth = 1.6;
      ctxUv.beginPath();
      ctxUv.moveTo(px, py);
      ctxUv.lineTo(cx, cy);
      ctxUv.stroke();
      ctxUv.setLineDash([]);

      ctxUv.fillStyle = '#ffad42';
      ctxUv.beginPath(); ctxUv.arc(px, py, 5, 0, Math.PI * 2); ctxUv.fill();
      ctxUv.strokeStyle = '#071619'; ctxUv.lineWidth = 1.5; ctxUv.stroke();
    }

    // Step 3+: draw maxVelocity circle & clamped velocity arrow
    if (state.step >= 2) {
      const rx = state.maxVelocity * w;
      const ry = state.maxVelocity * h;
      ctxUv.strokeStyle = trace.clamped ? '#ff6b6b' : 'rgba(255, 107, 107, 0.55)';
      ctxUv.setLineDash([4, 4]);
      ctxUv.lineWidth = 1.5;
      ctxUv.beginPath();
      ctxUv.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctxUv.stroke();
      ctxUv.setLineDash([]);

      // Velocity arrow starting at current point
      const [vxEnd, vyEnd] = toPx(trace.uv.x + trace.vel.x, trace.uv.y + trace.vel.y);
      ctxUv.strokeStyle = '#ff6b6b';
      ctxUv.lineWidth = 2.4;
      ctxUv.beginPath();
      ctxUv.moveTo(cx, cy);
      ctxUv.lineTo(vxEnd, vyEnd);
      ctxUv.stroke();
    }

    // Step 4: draw N sample points along stepUV
    if (state.step >= 3) {
      ctxUv.strokeStyle = 'rgba(255, 225, 105, 0.85)';
      ctxUv.lineWidth = 2;
      ctxUv.beginPath();
      trace.samples.forEach((s, i) => {
        const [sx, sy] = toPx(s.u, s.v);
        if (i === 0) ctxUv.moveTo(sx, sy);
        else ctxUv.lineTo(sx, sy);
      });
      ctxUv.stroke();

      trace.samples.forEach((s, i) => {
        const [sx, sy] = toPx(s.u, s.v);
        ctxUv.fillStyle = i === 0 ? '#4ee6b8' : '#ffe169';
        ctxUv.beginPath(); ctxUv.arc(sx, sy, i === 0 ? 5.5 : 4.2, 0, Math.PI * 2); ctxUv.fill();
        ctxUv.strokeStyle = '#071619'; ctxUv.lineWidth = 1.3; ctxUv.stroke();
      });
    }

    // Current UV dot (always visible)
    ctxUv.fillStyle = '#4ee6b8';
    ctxUv.beginPath(); ctxUv.arc(cx, cy, 5.5, 0, Math.PI * 2); ctxUv.fill();
    ctxUv.strokeStyle = '#071619'; ctxUv.lineWidth = 1.6; ctxUv.stroke();

    // Corner legend inside canvas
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

  // Update right-hand lesson card & live numerical trace
  function fmt2(v) { return (v >= 0 ? '+' : '') + v.toFixed(3); }
  function fmt3(v) { return (v >= 0 ? '+' : '') + v.toFixed(2); }

  function updateCardAndTrace(trace) {
    const info = STEPS[state.step];
    stepBadge.textContent = info.badge;
    stepTitle.textContent = info.title;
    stepLead.textContent = info.lead;
    stepTry.innerHTML = info.tryHtml;
    codeStageTag.textContent = info.codeTag;
    stepCounter.textContent = `${state.step + 1} / 4`;
    btnPrev.disabled = state.step === 0;
    btnNext.disabled = state.step === 3;

    codeLineEls.forEach(el => {
      el.classList.toggle('active', parseInt(el.dataset.step, 10) === state.step);
    });
    stepBtns.forEach(b => {
      const on = parseInt(b.dataset.step, 10) === state.step;
      if (on) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });

    const tName = TARGET_PRESETS[state.targetKey]?.label || '自定义表面点';
    traceTargetTag.textContent = `${tName} · 距镜头 ${trace.distZ.toFixed(2)}m`;

    const rows = [];
    if (state.step === 0) {
      traceHeading.textContent = 'Step 1 实时算值：UV + 深度 → 3D 世界坐标';
      rows.push(['当前像素 viewportUV', `(${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)})`, 'hi']);
      rows.push(['深度 depth (DX Reversed-Z)', `${trace.revDepth.toFixed(4)}  (NDC Z = ${trace.ndcZ.toFixed(3)})`, '']);
      rows.push(['乘逆矩阵后 D (未除 w)', `(${fmt3(trace.D.x)}, ${fmt3(trace.D.y)}, ${fmt3(trace.D.z)}, w=${trace.D.w.toFixed(3)})`, 'warn']);
      rows.push(['除 D.w 得 worldPos', `(${fmt3(trace.worldPos.x)}, ${fmt3(trace.worldPos.y)}, ${fmt3(trace.worldPos.z)})`, 'hi']);
    } else if (state.step === 1) {
      traceHeading.textContent = 'Step 2 实时算值：同一钉子投回上一帧相机';
      rows.push(['钉死的 worldPos', `(${fmt3(trace.worldPos.x)}, ${fmt3(trace.worldPos.y)}, ${fmt3(trace.worldPos.z)})`, '']);
      rows.push(['上一帧裁剪坐标 prevCS', `(${fmt3(trace.prevCS.x)}, ${fmt3(trace.prevCS.y)}, w=${trace.prevCS.w.toFixed(2)})`, '']);
      rows.push(['上一帧落点 prevViewportUV', `(${trace.prevUV.x.toFixed(3)}, ${trace.prevUV.y.toFixed(3)})`, 'warn']);
      rows.push(['对照：当前落点 viewportUV', `(${trace.uv.x.toFixed(3)}, ${trace.uv.y.toFixed(3)})`, 'hi']);
    } else if (state.step === 2) {
      traceHeading.textContent = 'Step 3 实时算值：两帧 UV 相减 & 限速';
      rows.push(['原始速度 curr - prev', `(${fmt2(trace.rawVel.x)}, ${fmt2(trace.rawVel.y)})`, '']);
      rows.push(['速度模长 length(velocity)', `${trace.rawSpeed.toFixed(4)}  (上限 ${state.maxVelocity.toFixed(2)})`, trace.clamped ? 'warn' : '']);
      rows.push(['限速状态', trace.clamped ? '已触发截断！箭头按比例缩回圆边' : '未超上限，保持原速度', trace.clamped ? 'warn' : 'hi']);
      rows.push(['最终 velocity', `(${fmt2(trace.vel.x)}, ${fmt2(trace.vel.y)})`, 'hi']);
    } else {
      traceHeading.textContent = `Step 4 实时算值：沿速度线采 ${state.sampleCount} 点平均`;
      rows.push(['总模糊跨度 2*vel*blurSize', `(${fmt2(trace.totalSpan.x)}, ${fmt2(trace.totalSpan.y)})`, '']);
      rows.push(['每步偏移 stepUV (÷ ' + (state.sampleCount - 1) + ')', `(${fmt2(trace.stepUV.x)}, ${fmt2(trace.stepUV.y)})`, 'hi']);
      rows.push(['最终平均色 sum / ' + state.sampleCount, `RGB(${trace.avgRGB[0]}, ${trace.avgRGB[1]}, ${trace.avgRGB[2]})`, 'hi']);
    }

    traceList.innerHTML = rows.map(([k, v, cls]) =>
      `<div class="kv"><span class="kv-k">${k}</span><span class="kv-v ${cls}">${v}</span></div>`
    ).join('');

    // Swatches for Step 4
    if (state.step === 3) {
      swatchRow.hidden = false;
      swatchRow.innerHTML = trace.samples.map((s, idx) =>
        `<div class="swatch"><div class="swatch-box" style="background:rgb(${s.rgb[0]},${s.rgb[1]},${s.rgb[2]})"></div><span>点${idx}</span></div>`
      ).join('') +
      `<span class="mono" style="font-weight:700;color:var(--accent);padding:0 4px;">=</span>` +
      `<div class="swatch avg"><div class="swatch-box" style="background:rgb(${trace.avgRGB[0]},${trace.avgRGB[1]},${trace.avgRGB[2]})"></div><span>平均</span></div>`;
    } else {
      swatchRow.hidden = true;
    }

    previewTag.textContent = state.blurSize === 0 || Math.abs(state.camDx) < 0.01
      ? '无模糊（清晰原图）'
      : `N=${state.sampleCount} · 近景糊 / 远墙清`;
  }

  let latestTrace = null;

  function recomputeAndDraw() {
    // 1. Position Virtual Cameras (pure horizontal pan matching clean parallax intuition)
    prevVirtCam.position.set(0, CAM_Y, CAM_Z);
    prevVirtCam.lookAt(0, CAM_Y, -5);
    prevVirtCam.updateMatrixWorld();
    prevVirtCam.updateProjectionMatrix();

    currVirtCam.position.set(state.camDx, CAM_Y, CAM_Z);
    currVirtCam.lookAt(state.camDx, CAM_Y, -5);
    currVirtCam.updateMatrixWorld();
    currVirtCam.updateProjectionMatrix();

    // Sync 3D visual rigs
    currRig.position.copy(currVirtCam.position);
    currRig.quaternion.copy(currVirtCam.quaternion);
    currRig.updateMatrixWorld();

    prevRig.position.copy(prevVirtCam.position);
    prevRig.quaternion.copy(prevVirtCam.quaternion);
    prevRig.updateMatrixWorld();

    // Exact VP matrices
    const currVP = new THREE.Matrix4().multiplyMatrices(currVirtCam.projectionMatrix, currVirtCam.matrixWorldInverse);
    const currVPInv = currVP.clone().invert();
    const prevVP = new THREE.Matrix4().multiplyMatrices(prevVirtCam.projectionMatrix, prevVirtCam.matrixWorldInverse);

    // Render virtual scene color + depth + live full-frame blur
    renderVirtualTargetsAndBlur(currVPInv, prevVP);

    // 2. Run Frag() step-by-step on the selected 3D surface point hitWS
    const hitClip = new THREE.Vector4(state.hitWS.x, state.hitWS.y, state.hitWS.z, 1.0).applyMatrix4(currVP);
    const ndcX = hitClip.x / hitClip.w;
    const ndcY = hitClip.y / hitClip.w;
    const ndcZ = hitClip.z / hitClip.w;
    const uv = new THREE.Vector2(ndcX * 0.5 + 0.5, ndcY * 0.5 + 0.5);
    const revDepth = 1.0 - (ndcZ * 0.5 + 0.5); // DX11 Reversed-Z value (1 near, 0 far)

    // Step 1: Inverse matrix reconstruction (explicitly keeping D before / D.w)
    const H = new THREE.Vector4(uv.x * 2 - 1, uv.y * 2 - 1, ndcZ, 1.0);
    const D = H.clone().applyMatrix4(currVPInv);
    const worldPos = new THREE.Vector3(D.x / D.w, D.y / D.w, D.z / D.w);

    // Step 2: Reproject worldPos into previous frame camera
    const prevCS = new THREE.Vector4(worldPos.x, worldPos.y, worldPos.z, 1.0).applyMatrix4(prevVP);
    const prevUV = new THREE.Vector2((prevCS.x / prevCS.w) * 0.5 + 0.5, (prevCS.y / prevCS.w) * 0.5 + 0.5);

    // Step 3: UV difference & maxVelocity clamp
    const rawVel = new THREE.Vector2(uv.x - prevUV.x, uv.y - prevUV.y);
    const rawSpeed = rawVel.length();
    const clamped = rawSpeed > state.maxVelocity;
    const vel = rawVel.clone();
    if (clamped) vel.multiplyScalar(state.maxVelocity / rawSpeed);

    // Step 4: N samples along velocity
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

    // 3. Update 3D markers & visibility by step
    const currPlanePt = uvToNearPlaneWorld(currRig, uv.x, uv.y);
    const prevPlanePt = uvToNearPlaneWorld(prevRig, prevUV.x, prevUV.y);
    const prevProjectedOnCurr = uvToNearPlaneWorld(currRig, prevUV.x, prevUV.y);

    nailMarker.position.copy(worldPos);
    currUvMarker.position.copy(currPlanePt);
    setLinePts(currRayLine, currVirtCam.position, worldPos);

    const showPrev = state.step >= 1;
    prevRig.visible = showPrev;
    prevRayLine.visible = showPrev;
    prevUvMarker.visible = showPrev;
    camMoveLine.visible = showPrev && Math.abs(state.camDx) > 0.02;

    prevUvMarker.position.copy(prevPlanePt);
    setLinePts(prevRayLine, prevVirtCam.position, worldPos);
    setLinePts(camMoveLine, prevVirtCam.position, currVirtCam.position);

    // Step 3: show velocity segment on current screen plane
    const showVel = state.step >= 2;
    velOnPlaneLine.visible = showVel;
    prevOnCurrMarker.visible = state.step === 2;
    prevOnCurrMarker.position.copy(prevProjectedOnCurr);
    const velEndPlanePt = uvToNearPlaneWorld(currRig, Math.max(0, Math.min(1, uv.x + vel.x)), Math.max(0, Math.min(1, uv.y + vel.y)));
    setLinePts(velOnPlaneLine, currPlanePt, velEndPlanePt);

    // Step 4: show N sample dots on current screen plane
    sampleMarkers.forEach((m, i) => {
      if (state.step === 3 && i < N) {
        m.visible = true;
        m.position.copy(uvToNearPlaneWorld(currRig, samples[i].u, samples[i].v));
      } else {
        m.visible = false;
      }
    });

    latestTrace = {
      uv, revDepth, ndcZ, D, worldPos,
      prevCS, prevUV, rawVel, rawSpeed, clamped, vel,
      totalSpan, stepUV, samples, avgRGB,
      distZ: Math.abs(currVirtCam.position.z - worldPos.z),
      currPlanePt, prevPlanePt
    };

    drawUvInspector(latestTrace);
    updateCardAndTrace(latestTrace);
  }

  // Project 3D world point to 2D overlay tag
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
      placeTag(tagCurrCam, currVirtCam.position.clone().add(new THREE.Vector3(0.28, -0.42, 0.25)), true);
      placeTag(tagPrevCam, prevVirtCam.position.clone().add(new THREE.Vector3(-0.32, -0.42, 0.25)), state.step >= 1);
      placeTag(tagWorldPos, latestTrace.worldPos.clone().add(new THREE.Vector3(0, 0.32, 0)), true);
      placeTag(tagCurrUV, latestTrace.currPlanePt.clone().add(new THREE.Vector3(0, 0.38, 0)), state.step === 0);
      placeTag(tagPrevUV, latestTrace.prevPlanePt.clone().add(new THREE.Vector3(0, 0.38, 0)), state.step === 1);
    }
  }

  // ---------------------------------------------------------------------------
  // Event Wiring
  // ---------------------------------------------------------------------------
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

  // Init
  setCameraViewPreset('iso');
  resizeIfNeeded();
  recomputeAndDraw();
  requestAnimationFrame(animate);
})();

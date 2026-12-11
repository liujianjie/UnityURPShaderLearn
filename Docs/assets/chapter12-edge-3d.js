/* Chapter 12.3 Sobel Edge Detection 3D Interactive Lab (Three.js) */
(() => {
  'use strict';

  const GRID_N = 12; // 12 x 12 pixels: small enough to see every voxel, large enough for shapes
  const CELL_SPACING = 1.04;
  const HALF_OFFSET = (GRID_N - 1) * 0.5;
  const OUTPUT_Y_BASE = 4.25; // Floating height with clear gap above bottom terrain & 3x3 frame

  // Kernel definitions ordered as Shader uv[0..8]:
  // row -1 (bottom): 0,1,2 | row 0 (mid): 3,4,5 | row +1 (top): 6,7,8
  const OFFSETS = [
    [-1, -1], [0, -1], [1, -1],
    [-1,  0], [0,  0], [1,  0],
    [-1,  1], [0,  1], [1,  1]
  ];
  const SOBEL_GX = [-1, 0, 1,  -2, 0, 2,  -1, 0, 1];
  const SOBEL_GY = [-1, -2, -1,  0, 0, 0,  1, 2, 1];
  const SIMPLE_GX = [0, 0, 0,  -1, 0, 1,  0, 0, 0];
  const SIMPLE_GY = [0, -1, 0,  0, 0, 0,  0, 1, 0];

  // Visual row order for 3x3 UI display (top row y+1 first, bottom row y-1 last)
  const DISPLAY_ORDER = [6, 7, 8, 3, 4, 5, 0, 1, 2];

  // 4 teaching image scenes (returns { lum, color } per (x, y), y=0 is bottom, y=11 is top)
  const SCENES = {
    cliff: {
      name: '竖直悬崖',
      jumps: { flat: [2, 6], vedge: [5, 6], hedge: [5, 6], corner: [6, 6] },
      build() {
        const lum = new Float32Array(GRID_N * GRID_N);
        const rgb = [];
        for (let y = 0; y < GRID_N; y++) {
          for (let x = 0; x < GRID_N; x++) {
            const bright = x >= 6;
            const L = bright ? 0.85 : 0.15;
            lum[y * GRID_N + x] = L;
            rgb.push(bright ? [0.92, 0.88, 0.78] : [0.16, 0.22, 0.28]);
          }
        }
        return { lum, rgb };
      }
    },
    square: {
      name: '闭合方块',
      jumps: { flat: [5, 5], vedge: [3, 6], hedge: [6, 8], corner: [3, 8] },
      build() {
        const lum = new Float32Array(GRID_N * GRID_N);
        const rgb = [];
        for (let y = 0; y < GRID_N; y++) {
          for (let x = 0; x < GRID_N; x++) {
            const inside = x >= 3 && x <= 8 && y >= 3 && y <= 8;
            const L = inside ? 0.16 : 0.86;
            lum[y * GRID_N + x] = L;
            rgb.push(inside ? [0.18, 0.24, 0.34] : [0.93, 0.89, 0.80]);
          }
        }
        return { lum, rgb };
      }
    },
    noise: {
      name: '孤立噪点',
      jumps: { flat: [1, 6], vedge: [5, 6], hedge: [6, 6], corner: [6, 6] },
      build() {
        const lum = new Float32Array(GRID_N * GRID_N);
        const rgb = [];
        for (let y = 0; y < GRID_N; y++) {
          for (let x = 0; x < GRID_N; x++) {
            let L = 0.84;
            let c = [0.91, 0.88, 0.80];
            if (x === 6 && y === 6) {
              L = 0.10;
              c = [0.12, 0.12, 0.16];
            } else if (x <= 2) {
              L = 0.20;
              c = [0.20, 0.28, 0.34];
            }
            lum[y * GRID_N + x] = L;
            rgb.push(c);
          }
        }
        return { lum, rgb };
      }
    },
    limit: {
      name: '花纹与灰猫',
      jumps: { flat: [9, 6], vedge: [2, 6], hedge: [8, 8], corner: [7, 8] },
      build() {
        const lum = new Float32Array(GRID_N * GRID_N);
        const rgb = [];
        for (let y = 0; y < GRID_N; y++) {
          for (let x = 0; x < GRID_N; x++) {
            let L = 0.55;
            let c = [0.55, 0.57, 0.56]; // gray wall
            // Left side: high-contrast black/white stripes (texture pattern, NOT object contour!)
            if (x >= 1 && x <= 4 && y >= 2 && y <= 9) {
              const stripe = (x % 2 === 0);
              L = stripe ? 0.90 : 0.12;
              c = stripe ? [0.95, 0.92, 0.85] : [0.14, 0.15, 0.18];
            }
            // Right side: a distinct green-ish "cat" block with nearly SAME luminance as the gray wall!
            else if (x >= 7 && x <= 10 && y >= 3 && y <= 8) {
              L = 0.52;
              c = [0.42, 0.58, 0.44]; // different hue, almost identical luminance!
            }
            lum[y * GRID_N + x] = L;
            rgb.push(c);
          }
        }
        return { lum, rgb };
      }
    }
  };

  const STEPS = [
    {
      kicker: 'STEP 01 / 04 · 海拔视角',
      title: '亮度即海拔：轮廓其实就是地形里的“悬崖”',
      desc: '把 2D 像素明暗直接拉成 3D 高度：纯色块内部是一大片平地（坡度 = 0），只有明暗交界线是陡峭的“悬崖”。拖动下方滑块把画面拉平或拉高，再切「低角看悬崖」一眼看透本质。',
      defaultScene: 'cliff',
      defaultDir: 'gx',
      defaultKernel: 'sobel',
      showOutputLayer: false
    },
    {
      kicker: 'STEP 02 / 04 · 权重抵消',
      title: '卷积滑动：权重和为 0，怎样抹平“面”、留下“线”？',
      desc: '3×3 卷积框左边是负权重（蓝）、右边是正权重（橙），9 个数之和恒为 0。滑过平地时正负抵消必为 0；刚跨上悬崖的一瞬间抵消不掉，上方轮廓墙立刻拔地而起！切到「孤立噪点」可对比单行尺子与 Sobel 1:2:1 抗噪。',
      defaultScene: 'cliff',
      defaultDir: 'gx',
      defaultKernel: 'sobel',
      showOutputLayer: true
    },
    {
      kicker: 'STEP 03 / 04 · 方向盲区',
      title: '方向盲区：为什么必须 Gx 和 Gy 两张表联手？',
      desc: '看中间的暗色方块：只开 Gx 时上下两条横边完全消失——因为横边上“左邻居和右邻居一样高”，右减左等于 0！点下面三个开关，亲眼看 Gx 抓竖边、Gy 抓横边，合体才闭合出完整一圈轮廓。',
      defaultScene: 'square',
      defaultDir: 'gx',
      defaultKernel: 'sobel',
      showOutputLayer: true
    },
    {
      kicker: 'STEP 04 / 04 · 映射成图',
      title: '回到屏幕：从坡度值到 _EdgeOnly 最终成图',
      desc: '算出总坡度 |Gx|+|Gy| 后，Shader 用 edge = saturate(1 - |Gx| - |Gy|) 把悬崖变成 0、平地变成 1，再喂给 3 行 lerp。拖动 _EdgeOnly，看上方成品层如何把原图平地擦成纯白纸，只留下清晰黑边。',
      defaultScene: 'square',
      defaultDir: 'both',
      defaultKernel: 'sobel',
      showOutputLayer: true
    }
  ];

  // Global App State
  const state = {
    step: 0,
    sceneKey: 'cliff',
    sceneData: null,
    heightScale: 2.6,
    kernelMode: 'sobel', // 'sobel' | 'simple'
    dirMode: 'gx',       // 'gx' | 'gy' | 'both'
    edgeOnly: 0.70,
    scanIndex: 77,       // y * 12 + x => (5, 6)
    scannedCount: 144,   // how many cells are revealed in output layer
    playing: false,
    playAccum: 0
  };

  // DOM References
  const host = document.getElementById('three-host');
  const fallbackEl = document.getElementById('webgl-fallback');
  const hudBadge = document.getElementById('hud-badge');
  const stepButtons = Array.from(document.querySelectorAll('.steps button'));
  const sceneButtons = Array.from(document.querySelectorAll('[data-scene]'));
  const camButtons = Array.from(document.querySelectorAll('[data-cam]'));
  const jumpButtons = Array.from(document.querySelectorAll('[data-jump]'));
  const kernelButtons = Array.from(document.querySelectorAll('[data-kernel]'));
  const dirButtons = Array.from(document.querySelectorAll('[data-dir]'));

  const btnPlay = document.getElementById('btn-play');
  const scanSlider = document.getElementById('scan-slider');
  const scanOut = document.getElementById('scan-out');
  const heightSlider = document.getElementById('height-slider');
  const heightOut = document.getElementById('height-out');
  const edgeOnlySlider = document.getElementById('edgeonly-slider');
  const edgeOnlyOut = document.getElementById('edgeonly-out');

  const ctrlElevation = document.getElementById('ctrl-elevation');
  const ctrlKernel = document.getElementById('ctrl-kernel');
  const ctrlDir = document.getElementById('ctrl-dir');
  const ctrlEdgeOnly = document.getElementById('ctrl-edgeonly');

  const stepKicker = document.getElementById('step-kicker');
  const stepTitle = document.getElementById('step-title');
  const stepDesc = document.getElementById('step-desc');
  const statusBanner = document.getElementById('status-banner');
  const coordMeta = document.getElementById('coord-meta');
  const gridLumEl = document.getElementById('grid-lum');
  const gridWeightEl = document.getElementById('grid-weight');
  const gridKernelTitle = document.getElementById('grid-kernel-title');
  const calcLinesEl = document.getElementById('calc-lines');
  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');
  const stepCounter = document.getElementById('step-counter');

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function sampleLum(x, y) {
    const cx = clamp(x, 0, GRID_N - 1);
    const cy = clamp(y, 0, GRID_N - 1);
    return state.sceneData.lum[cy * GRID_N + cx];
  }

  function getActiveKernels() {
    const isSobel = state.kernelMode === 'sobel';
    return {
      kx: isSobel ? SOBEL_GX : SIMPLE_GX,
      ky: isSobel ? SOBEL_GY : SIMPLE_GY,
      // Normalize single-row simple diff only for visual comparison? No, show true raw math!
      // For Sobel, max single-axis diff is 4 * 0.7 = 2.8; for Simple, max is 1 * 0.7 = 0.7.
      // Keep true Shader values so reader can hand-verify every single number!
      label: isSobel ? 'Sobel' : '单行差'
    };
  }

  function computePixel(cx, cy) {
    const { kx, ky } = getActiveKernels();
    const lums = new Array(9);
    let gx = 0;
    let gy = 0;
    for (let i = 0; i < 9; i++) {
      const L = sampleLum(cx + OFFSETS[i][0], cy + OFFSETS[i][1]);
      lums[i] = L;
      gx += L * kx[i];
      gy += L * ky[i];
    }

    let grad = 0;
    if (state.dirMode === 'gx') grad = Math.abs(gx);
    else if (state.dirMode === 'gy') grad = Math.abs(gy);
    else grad = Math.abs(gx) + Math.abs(gy);

    const edge = clamp(1.0 - grad, 0.0, 1.0);
    return { lums, gx, gy, grad, edge };
  }

  // =========================================================================
  // Three.js Scene Setup
  // =========================================================================
  let threeReady = false;
  let THREE, OrbitControls;
  let renderer, scene, camera, controls;
  let baseMeshes = [];      // 144 bottom terrain pillars (luminance elevation)
  let outMeshes = [];       // 144 top floating output layer blocks
  let outputLayerGroup;
  let kernelGroup;
  let kernelFrames = [];    // 9 frame meshes for the 3x3 window
  let centerBeacon;         // vertical glowing beam connecting center input pillar to output pillar
  let gridFloor;
  let raycaster, pointer;
  let camTargetPos = null;
  let camTargetLook = null;

  function gridToWorld(x, y) {
    // x: 0..11 left->right (+X); y: 0..11 bottom->top (-Z so top-down view matches 2D image)
    return {
      wx: (x - HALF_OFFSET) * CELL_SPACING,
      wz: (HALF_OFFSET - y) * CELL_SPACING
    };
  }

  function initThree() {
    if (!window.ShadowLabThree) {
      fallbackEl.hidden = false;
      return;
    }
    ({ THREE, OrbitControls } = window.ShadowLabThree);

    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (e) {
      fallbackEl.hidden = false;
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
    camera.position.set(12.6, 13.6, 15.8);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 2.1, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 8;
    controls.maxDistance = 34;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    // Lighting for crisp 3D elevation depth
    scene.add(new THREE.AmbientLight(0xdff5ec, 0.75));
    const dirLight = new THREE.DirectionalLight(0xfff7e6, 1.1);
    dirLight.position.set(10, 20, 12);
    scene.add(dirLight);
    const rimLight = new THREE.DirectionalLight(0x64d9c0, 0.45);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    // Subtle floor reference grid
    gridFloor = new THREE.GridHelper(GRID_N * CELL_SPACING + 1.2, GRID_N, 0x35695f, 0x1d423b);
    gridFloor.position.y = -0.02;
    scene.add(gridFloor);

    // Build 12x12 base luminance elevation pillars
    const pillarGeo = new THREE.BoxGeometry(0.90, 1.0, 0.90);
    const baseGroup = new THREE.Group();
    for (let y = 0; y < GRID_N; y++) {
      for (let x = 0; x < GRID_N; x++) {
        const mat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.45,
          metalness: 0.05
        });
        const mesh = new THREE.Mesh(pillarGeo, mat);
        const { wx, wz } = gridToWorld(x, y);
        mesh.position.set(wx, 0.5, wz);
        mesh.userData = { gx: x, gy: y };
        baseGroup.add(mesh);
        baseMeshes.push(mesh);
      }
    }
    scene.add(baseGroup);

    // Build floating output layer (convolution response / final image)
    outputLayerGroup = new THREE.Group();
    const outGeo = new THREE.BoxGeometry(0.78, 1.0, 0.78);
    // Thin translucent glass tray under output layer
    const trayGeo = new THREE.PlaneGeometry(GRID_N * CELL_SPACING + 0.4, GRID_N * CELL_SPACING + 0.4);
    const trayMat = new THREE.MeshBasicMaterial({
      color: 0x15413a,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const tray = new THREE.Mesh(trayGeo, trayMat);
    tray.rotation.x = -Math.PI / 2;
    tray.position.y = OUTPUT_Y_BASE - 0.04;
    outputLayerGroup.add(tray);

    for (let y = 0; y < GRID_N; y++) {
      for (let x = 0; x < GRID_N; x++) {
        const mat = new THREE.MeshStandardMaterial({
          color: 0x5de8b5,
          emissive: 0x114534,
          roughness: 0.35,
          metalness: 0.1,
          transparent: true,
          opacity: 0.94
        });
        const mesh = new THREE.Mesh(outGeo, mat);
        const { wx, wz } = gridToWorld(x, y);
        mesh.position.set(wx, OUTPUT_Y_BASE + 0.05, wz);
        mesh.userData = { gx: x, gy: y };
        outputLayerGroup.add(mesh);
        outMeshes.push(mesh);
      }
    }
    scene.add(outputLayerGroup);

    // Build 3x3 floating kernel highlight boxes
    kernelGroup = new THREE.Group();
    const boxEdgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.24, 0.98));
    const fillGeo = new THREE.BoxGeometry(0.94, 0.18, 0.94);
    for (let i = 0; i < 9; i++) {
      const slot = new THREE.Group();
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x59c6ff,
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      });
      const fill = new THREE.Mesh(fillGeo, fillMat);
      const wireMat = new THREE.LineBasicMaterial({ color: 0xffffff });
      const wire = new THREE.LineSegments(boxEdgeGeo, wireMat);
      slot.add(fill);
      slot.add(wire);
      slot.userData = { fillMat, wireMat };
      kernelGroup.add(slot);
      kernelFrames.push(slot);
    }
    scene.add(kernelGroup);

    // Vertical glowing beacon linking current pixel to output pixel
    const beamGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.0, 12);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffd07a,
      transparent: true,
      opacity: 0.85
    });
    centerBeacon = new THREE.Mesh(beamGeo, beamMat);
    scene.add(centerBeacon);

    // Click picking on pillars (distinguish click vs orbit drag)
    raycaster = new THREE.Raycaster();
    pointer = new THREE.Vector2();
    let downX = 0, downY = 0;
    renderer.domElement.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
      camTargetPos = null; // user grabbed camera
    });
    renderer.domElement.addEventListener('pointerup', (e) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const targets = outputLayerGroup.visible ? baseMeshes.concat(outMeshes) : baseMeshes;
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const { gx, gy } = hits[0].object.userData;
        selectCell(gx, gy, true);
      }
    });

    const resize = () => {
      const w = host.clientWidth || 640;
      const h = host.clientHeight || 380;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    new ResizeObserver(resize).observe(host);
    resize();

    threeReady = true;
    requestAnimationFrame(animate);
  }

  function setCameraPreset(preset) {
    if (!threeReady) return;
    if (preset === 'iso') {
      camTargetPos = new THREE.Vector3(12.6, 13.6, 15.8);
      camTargetLook = new THREE.Vector3(0, outputLayerGroup.visible ? 2.2 : 1.1, 0);
    } else if (preset === 'top') {
      camTargetPos = new THREE.Vector3(0.01, 23.0, 0.01);
      camTargetLook = new THREE.Vector3(0, 1.5, 0);
    } else if (preset === 'side') {
      camTargetPos = new THREE.Vector3(0.4, 3.8, 18.8);
      camTargetLook = new THREE.Vector3(0, outputLayerGroup.visible ? 2.1 : 1.1, 0);
    }
  }

  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    // Smooth camera preset transition
    if (camTargetPos && camTargetLook) {
      camera.position.lerp(camTargetPos, 0.12);
      controls.target.lerp(camTargetLook, 0.12);
      if (camera.position.distanceTo(camTargetPos) < 0.05) {
        camera.position.copy(camTargetPos);
        controls.target.copy(camTargetLook);
        camTargetPos = null;
      }
    }

    // Auto-scan animation
    if (state.playing) {
      state.playAccum += dt * 10.5; // ~10.5 pixels per second so user can clearly watch cliff spikes
      if (state.playAccum >= 1) {
        const adv = Math.floor(state.playAccum);
        state.playAccum -= adv;
        let next = state.scanIndex + adv;
        if (next >= GRID_N * GRID_N) {
          next = 0;
          state.scannedCount = 1;
        } else {
          state.scannedCount = Math.max(state.scannedCount, next + 1);
        }
        state.scanIndex = next;
        updateAll();
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }

  // =========================================================================
  // Sync 3D Scene Geometry & Materials
  // =========================================================================
  function updateThreeMeshes() {
    if (!threeReady) return;
    const cx = state.scanIndex % GRID_N;
    const cy = Math.floor(state.scanIndex / GRID_N);
    const showOut = STEPS[state.step].showOutputLayer;
    outputLayerGroup.visible = showOut;

    const { kx, ky } = getActiveKernels();
    const isFinalStep = state.step === 3;

    // 1. Update bottom terrain pillars
    for (let y = 0; y < GRID_N; y++) {
      for (let x = 0; x < GRID_N; x++) {
        const idx = y * GRID_N + x;
        const L = state.sceneData.lum[idx];
        const rgb = state.sceneData.rgb[idx];
        const h = Math.max(0.10, L * state.heightScale + 0.12);
        const mesh = baseMeshes[idx];
        mesh.scale.y = h;
        mesh.position.y = h * 0.5;

        // In step 1/2/3 color bottom pillars by grayscale/scene tint so height == brightness is unmistakable
        if (state.sceneKey === 'limit' || isFinalStep) {
          mesh.material.color.setRGB(rgb[0], rgb[1], rgb[2]);
        } else {
          const g = 0.12 + L * 0.86;
          mesh.material.color.setRGB(g * 0.96, g * 0.99, g * 0.94);
        }

        // Subtle highlight on current center base pillar
        if (x === cx && y === cy) {
          mesh.material.emissive.setHex(0x4a3510);
        } else {
          mesh.material.emissive.setHex(0x000000);
        }

        // 2. Update floating output layer
        const outMesh = outMeshes[idx];
        const scanned = idx < state.scannedCount;
        if (!showOut || !scanned) {
          outMesh.visible = false;
          continue;
        }
        outMesh.visible = true;
        const res = computePixel(x, y);

        if (isFinalStep) {
          // Show actual Shader output color (mix of withEdgeColor and onlyEdgeColor via _EdgeOnly)
          const edge = res.edge;
          const withR = rgb[0] * edge;
          const withG = rgb[1] * edge;
          const withB = rgb[2] * edge;
          const onlyR = 1.0 * edge;
          const onlyG = 1.0 * edge;
          const onlyB = 1.0 * edge;
          const t = state.edgeOnly;
          const finR = withR + (onlyR - withR) * t;
          const finG = withG + (onlyG - withG) * t;
          const finB = withB + (onlyB - withB) * t;

          // Flat tile with slight raise at edges so user sees final 2D screen image
          const oh = 0.16 + (1.0 - edge) * 0.55;
          outMesh.scale.y = oh;
          outMesh.position.y = OUTPUT_Y_BASE + oh * 0.5;
          outMesh.material.color.setRGB(finR, finG, finB);
          outMesh.material.emissive.setRGB(finR * 0.18, finG * 0.18, finB * 0.18);
          outMesh.material.opacity = 0.98;
        } else {
          // Convolution magnitude mode: flat ground collapses near 0, cliffs shoot up as glowing walls!
          const strength = clamp(res.grad / 1.8, 0, 1);
          const oh = 0.05 + strength * 2.15;
          outMesh.scale.y = oh;
          outMesh.position.y = OUTPUT_Y_BASE + oh * 0.5;

          if (strength < 0.04) {
            outMesh.material.color.setHex(0x14352f);
            outMesh.material.emissive.setHex(0x030e0c);
            outMesh.material.opacity = 0.24;
          } else {
            // Crisp emerald-mint cliff wall with readable 3D shading (no blown-out white)
            outMesh.material.color.setRGB(
              0.12 + strength * 0.16,
              0.68 + strength * 0.24,
              0.52 + strength * 0.20
            );
            outMesh.material.emissive.setRGB(
              0.02 + strength * 0.08,
              0.14 + strength * 0.16,
              0.10 + strength * 0.12
            );
            outMesh.material.opacity = 0.94;
          }
        }
      }
    }

    // 3. Position 3x3 floating kernel frames over the 9 neighbors of (cx, cy)
    const showKernel = state.step >= 1;
    kernelGroup.visible = showKernel;
    const activeWeights = state.dirMode === 'gy' ? ky : kx;

    for (let i = 0; i < 9; i++) {
      const nx = clamp(cx + OFFSETS[i][0], 0, GRID_N - 1);
      const ny = clamp(cy + OFFSETS[i][1], 0, GRID_N - 1);
      const { wx, wz } = gridToWorld(nx, ny);
      const nL = sampleLum(nx, ny);
      const topY = Math.max(0.10, nL * state.heightScale + 0.12) + 0.14;
      const slot = kernelFrames[i];
      slot.position.set(wx, topY, wz);

      const { fillMat, wireMat } = slot.userData;
      if (i === 4) {
        // Center pixel highlight
        fillMat.color.setHex(0xffd07a);
        fillMat.opacity = 0.45;
        wireMat.color.setHex(0xffd07a);
      } else if (state.dirMode === 'both') {
        // Both Gx and Gy active: highlight perimeter neighbors warmly
        const wMag = Math.abs(kx[i]) + Math.abs(ky[i]);
        fillMat.color.setHex(wMag > 0 ? 0x5de8b5 : 0x7c9890);
        fillMat.opacity = wMag > 0 ? 0.34 : 0.15;
        wireMat.color.setHex(0x88f2cb);
      } else {
        const w = activeWeights[i];
        if (w < 0) {
          fillMat.color.setHex(0x59c6ff);
          fillMat.opacity = Math.abs(w) >= 2 ? 0.56 : 0.34;
          wireMat.color.setHex(0x8be0ff);
        } else if (w > 0) {
          fillMat.color.setHex(0xff7b54);
          fillMat.opacity = Math.abs(w) >= 2 ? 0.56 : 0.34;
          wireMat.color.setHex(0xffa485);
        } else {
          fillMat.color.setHex(0x7d9890);
          fillMat.opacity = 0.12;
          wireMat.color.setHex(0x6c8880);
        }
      }
    }

    // 4. Vertical beacon connecting center base pillar to floating output pillar
    const { wx: cwx, wz: cwz } = gridToWorld(cx, cy);
    const cL = sampleLum(cx, cy);
    const cTopY = Math.max(0.10, cL * state.heightScale + 0.12);
    if (showOut) {
      centerBeacon.visible = true;
      const span = Math.max(0.2, OUTPUT_Y_BASE - cTopY);
      centerBeacon.scale.y = span;
      centerBeacon.position.set(cwx, cTopY + span * 0.5, cwz);
    } else {
      centerBeacon.visible = true;
      centerBeacon.scale.y = 0.85;
      centerBeacon.position.set(cwx, cTopY + 0.45, cwz);
    }
  }

  // =========================================================================
  // Sync UI Card, 3x3 Inspector & Real-time Formulas
  // =========================================================================
  function fmt(v) {
    return (v >= 0 ? '' : '-') + Math.abs(v).toFixed(2);
  }
  function fmtSigned(v) {
    return (v >= 0 ? '+' : '-') + Math.abs(v).toFixed(2);
  }

  function updateUI() {
    const stepCfg = STEPS[state.step];
    const cx = state.scanIndex % GRID_N;
    const cy = Math.floor(state.scanIndex / GRID_N);
    const res = computePixel(cx, cy);
    const { kx, ky, label } = getActiveKernels();

    // Header & nav
    stepKicker.textContent = stepCfg.kicker;
    stepTitle.textContent = stepCfg.title;
    stepDesc.textContent = stepCfg.desc;
    stepCounter.textContent = `${state.step + 1} / ${STEPS.length}`;
    btnPrev.disabled = state.step === 0;
    btnNext.disabled = state.step === STEPS.length - 1;

    stepButtons.forEach((b, i) => b.setAttribute('aria-current', i === state.step ? 'step' : 'false'));
    sceneButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scene === state.sceneKey)));
    kernelButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kernel === state.kernelMode)));
    dirButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.dir === state.dirMode)));

    // Step-specific control visibility
    ctrlElevation.hidden = state.step !== 0;
    ctrlKernel.hidden = state.step !== 1;
    ctrlDir.hidden = state.step !== 2;
    ctrlEdgeOnly.hidden = state.step !== 3;

    // Sliders & HUD
    scanSlider.value = String(state.scanIndex);
    scanOut.textContent = `#${state.scanIndex} (${cx}, ${cy})`;
    hudBadge.textContent = `像素 (${cx}, ${cy}) · L=${res.lums[4].toFixed(2)} · 坡度=${res.grad.toFixed(2)}`;
    heightOut.textContent = `${state.heightScale.toFixed(1)}x`;
    edgeOnlyOut.textContent = state.edgeOnly.toFixed(2);
    coordMeta.textContent = `中心 (${cx}, ${cy}) · 场景「${SCENES[state.sceneKey].name}」`;

    // Status feedback line (plain Chinese diagnosis of what is happening right here)
    let diag = '';
    if (state.step === 0) {
      diag = res.grad > 0.25
        ? `当前像素 (${cx}, ${cy}) 站在<strong>陡峭悬崖边</strong>：周围高低落差明显，这就是肉眼看到的轮廓位置。`
        : `当前像素 (${cx}, ${cy}) 站在<strong>平地内部</strong>：周围 8 个邻居海拔一样（L=${res.lums[4].toFixed(2)}），没有落差。`;
    } else if (state.step === 2 && state.dirMode === 'gx' && Math.abs(res.gx) < 0.05 && Math.abs(res.gy) > 0.25) {
      diag = `命中 <strong>Gx 盲区！</strong>像素 (${cx}, ${cy}) 明明在水平悬崖上（|Gy|=${Math.abs(res.gy).toFixed(2)}），但左右邻居一样高，Gx 算出 <strong>0.00</strong>，整条横边消失了！`;
    } else if (state.step === 2 && state.dirMode === 'gy' && Math.abs(res.gy) < 0.05 && Math.abs(res.gx) > 0.25) {
      diag = `命中 <strong>Gy 盲区！</strong>像素 (${cx}, ${cy}) 明明在竖直悬崖上（|Gx|=${Math.abs(res.gx).toFixed(2)}），但上下邻居一样高，Gy 算出 <strong>0.00</strong>，整条竖边消失了！`;
    } else if (state.sceneKey === 'limit' && cx >= 7 && cx <= 10 && cy >= 3 && cy <= 8) {
      diag = `注意右侧绿色方块（灰猫）：虽然颜色和灰墙不同，但亮度 L≈0.52 与墙 0.55 几乎一样，<strong>坡度极小（${res.grad.toFixed(2)}）</strong>，亮度边缘检测几乎看不见它！`;
    } else if (state.step === 3) {
      diag = res.edge < 0.5
        ? `当前像素在悬崖上（<strong>edge = ${res.edge.toFixed(2)}</strong>）：无论 _EdgeOnly 拖到几，它都会涂成纯黑描边；试试把滑块从 0 拖到 1 看周围平地怎样变白！`
        : `当前像素在平地里（<strong>edge = ${res.edge.toFixed(2)}</strong>）：_EdgeOnly=${state.edgeOnly.toFixed(2)} 正在把它从原图颜色往纯白纸混合，用来反衬黑色边界。`;
    } else if (res.grad < 0.05) {
      diag = `<strong>平地归零：</strong>正负权重乘上相同亮度互相抵消，结果 = <strong>0.00</strong> → 输出层塌平消失（不是轮廓）。`;
    } else {
      diag = `<strong>跨过悬崖！</strong>正负权重抵消不掉，算得坡度 = <strong>${res.grad.toFixed(2)}</strong> → 上方轮廓层立起发光边界！`;
    }
    statusBanner.innerHTML = diag;

    // Populate 3x3 luminance grid
    gridLumEl.innerHTML = '';
    for (const idx of DISPLAY_ORDER) {
      const div = document.createElement('div');
      div.className = 'cell' + (idx === 4 ? ' center' : '');
      const L = res.lums[idx];
      div.textContent = L.toFixed(2);
      // Tint cell background by luminance so high/low is visible at a glance
      const bg = Math.round(45 + L * 205);
      div.style.background = `rgb(${bg}, ${bg}, ${bg})`;
      div.style.color = L < 0.45 ? '#f5f8f6' : '#18342d';
      gridLumEl.appendChild(div);
    }

    // Populate 3x3 weight grid
    const showGy = state.dirMode === 'gy';
    const wArr = showGy ? ky : kx;
    gridKernelTitle.textContent = state.dirMode === 'both'
      ? `${label} Gx（同时叠加 Gy）`
      : `${label} ${showGy ? 'Gy' : 'Gx'} 权重表（和 = 0）`;

    gridWeightEl.innerHTML = '';
    for (const idx of DISPLAY_ORDER) {
      const div = document.createElement('div');
      const w = wArr[idx];
      let cls = 'cell ';
      if (w < 0) cls += 'w-neg';
      else if (w > 0) cls += 'w-pos';
      else cls += 'w-zero';
      if (idx === 4) cls += ' center';
      div.className = cls;
      div.textContent = w > 0 ? `+${w}` : `${w}`;
      gridWeightEl.appendChild(div);
    }

    // Build live step-by-step arithmetic lines
    let leftSum = 0, rightSum = 0;
    for (let i = 0; i < 9; i++) {
      if (kx[i] < 0) leftSum += res.lums[i] * Math.abs(kx[i]);
      if (kx[i] > 0) rightSum += res.lums[i] * kx[i];
    }
    let botSum = 0, topSum = 0;
    for (let i = 0; i < 9; i++) {
      if (ky[i] < 0) botSum += res.lums[i] * Math.abs(ky[i]);
      if (ky[i] > 0) topSum += res.lums[i] * ky[i];
    }

    const lines = [];
    if (state.dirMode === 'gx' || state.dirMode === 'both') {
      lines.push(
        `Gx = <span class="hl-pos">右加权(${rightSum.toFixed(2)})</span> − <span class="hl-neg">左加权(${leftSum.toFixed(2)})</span> = <span class="hl-amber">${fmtSigned(res.gx)}</span>`
      );
    }
    if (state.dirMode === 'gy' || state.dirMode === 'both') {
      lines.push(
        `Gy = <span class="hl-pos">上加权(${topSum.toFixed(2)})</span> − <span class="hl-neg">下加权(${botSum.toFixed(2)})</span> = <span class="hl-amber">${fmtSigned(res.gy)}</span>`
      );
    }

    const gradExpr = state.dirMode === 'gx'
      ? `|Gx| = ${res.grad.toFixed(2)}`
      : state.dirMode === 'gy'
        ? `|Gy| = ${res.grad.toFixed(2)}`
        : `|Gx| + |Gy| = ${Math.abs(res.gx).toFixed(2)} + ${Math.abs(res.gy).toFixed(2)} = ${res.grad.toFixed(2)}`;

    lines.push(`当前坡度强度 = <span class="hl-mint">${gradExpr}</span>`);

    if (state.step === 3) {
      lines.push(
        `edge = saturate(1 − ${res.grad.toFixed(2)}) = <span class="hl-amber">${res.edge.toFixed(2)}</span> <span class="dim">(0=黑边, 1=平地)</span>`
      );
      lines.push(
        `最终输出 = lerp(原图描边, 纯白线稿, _EdgeOnly=${state.edgeOnly.toFixed(2)})`
      );
    }
    calcLinesEl.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  }

  function updateAll() {
    updateThreeMeshes();
    updateUI();
  }

  function loadScene(key) {
    state.sceneKey = key;
    state.sceneData = SCENES[key].build();
    state.scannedCount = GRID_N * GRID_N;
    const [jx, jy] = SCENES[key].jumps.vedge;
    state.scanIndex = jy * GRID_N + jx;
    updateAll();
  }

  function selectCell(x, y, stopPlay) {
    if (stopPlay) setPlaying(false);
    const idx = clamp(y, 0, GRID_N - 1) * GRID_N + clamp(x, 0, GRID_N - 1);
    state.scanIndex = idx;
    state.scannedCount = Math.max(state.scannedCount, idx + 1);
    updateAll();
  }

  function setPlaying(flag) {
    state.playing = flag;
    btnPlay.textContent = flag ? '⏸ 暂停扫描' : '▶ 播放扫描';
    if (flag && state.scannedCount >= GRID_N * GRID_N && state.scanIndex >= GRID_N * GRID_N - 1) {
      state.scanIndex = 0;
      state.scannedCount = 1;
    }
  }

  function goStep(idx) {
    state.step = clamp(idx, 0, STEPS.length - 1);
    const cfg = STEPS[state.step];
    state.kernelMode = cfg.defaultKernel;
    state.dirMode = cfg.defaultDir;
    setPlaying(false);

    if (state.sceneKey !== cfg.defaultScene) {
      loadScene(cfg.defaultScene);
    } else {
      state.scannedCount = GRID_N * GRID_N;
      updateAll();
    }

    // Smart jump point per step so the lesson point is immediately visible
    if (state.step === 2) {
      const [hx, hy] = SCENES[state.sceneKey].jumps.hedge;
      selectCell(hx, hy, true); // land right on horizontal edge to show Gx blind spot!
    } else {
      const [vx, vy] = SCENES[state.sceneKey].jumps.vedge;
      selectCell(vx, vy, true);
    }
  }

  // =========================================================================
  // Event Bindings
  // =========================================================================
  stepButtons.forEach((btn) => {
    btn.addEventListener('click', () => goStep(Number(btn.dataset.step)));
  });
  btnPrev.addEventListener('click', () => goStep(state.step - 1));
  btnNext.addEventListener('click', () => goStep(state.step + 1));

  sceneButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      setPlaying(false);
      loadScene(btn.dataset.scene);
    });
  });

  camButtons.forEach((btn) => {
    btn.addEventListener('click', () => setCameraPreset(btn.dataset.cam));
  });

  kernelButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.kernelMode = btn.dataset.kernel;
      updateAll();
    });
  });

  dirButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dirMode = btn.dataset.dir;
      updateAll();
    });
  });

  btnPlay.addEventListener('click', () => {
    if (!state.playing) {
      // Restart sweep cleanly so user watches the contour wall build line by line
      if (state.step === 0) goStep(1);
      state.scanIndex = 0;
      state.scannedCount = 1;
      setPlaying(true);
      updateAll();
    } else {
      setPlaying(false);
    }
  });

  scanSlider.addEventListener('input', () => {
    setPlaying(false);
    const idx = Number(scanSlider.value);
    state.scanIndex = idx;
    state.scannedCount = idx + 1;
    updateAll();
  });

  heightSlider.addEventListener('input', () => {
    state.heightScale = Number(heightSlider.value);
    updateAll();
  });

  edgeOnlySlider.addEventListener('input', () => {
    state.edgeOnly = Number(edgeOnlySlider.value);
    updateAll();
  });

  jumpButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      setPlaying(false);
      const kind = btn.dataset.jump;
      if (kind === 'scanall') {
        state.scannedCount = GRID_N * GRID_N;
        updateAll();
        return;
      }
      const [jx, jy] = SCENES[state.sceneKey].jumps[kind] || [5, 6];
      state.scannedCount = GRID_N * GRID_N;
      selectCell(jx, jy, true);
    });
  });

  // Initialize
  state.sceneData = SCENES[state.sceneKey].build();
  initThree();
  goStep(0);
})();

/* Chapter 14.2: Hatching — Real Offline Three.js Dual-Pass 3D Stage (Why -> What -> How) */
(() => {
  'use strict';

  const vp = document.getElementById('hatch3dViewport');
  const panel = document.getElementById('hatch3dPanel');
  const deepBody = document.getElementById('hatch3dDeepBody');
  const badge = document.getElementById('w3dStatusBadge');
  const ddTitle = document.getElementById('ddTitle');
  const ddSub = document.getElementById('ddSub');

  if (!vp || !panel || !deepBody || !window.ShadowLabThree) {
    if (vp) {
      vp.innerHTML = '<div style="padding:24px;color:#f87171;font-size:13px;">未能加载本地 Three.js（assets/three-shadowlab.js）。</div>';
    }
    return;
  }

  const { THREE, OrbitControls } = window.ShadowLabThree;

  // Measured mean brightness from Assets/Textures/Chapter14/hatch_0..5.jpg (0..255 / 255)
  const REPO_MEANS = [0.882, 0.735, 0.588, 0.436, 0.284, 0.132];
  const REPO_255 = ['225', '187', '150', '111', '72', '33.7'];

  // ---------------------------------------------------------------------------
  // 1. Procedural Seamless Nested Hatching Textures (TAM style)
  // ---------------------------------------------------------------------------
  const TEX_SIZE = 256;
  const hatchCanvases = [];
  const hatchTextures = [];
  const hatchGrayBuffers = [];

  function buildHatchLevel(level) {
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

    function pass(angleDeg, count, alpha, width, jitter) {
      const rad = angleDeg * Math.PI / 180;
      const dx = Math.cos(rad), dy = Math.sin(rad);
      ctx.strokeStyle = `rgba(20, 22, 28, ${alpha})`;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5) / count + (rand() - 0.5) * jitter;
        const cx = u * TEX_SIZE;
        const cy = rand() * TEX_SIZE;
        const len = TEX_SIZE * (0.36 + rand() * 0.48);
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            const bx = cx + ox * TEX_SIZE;
            const by = cy + oy * TEX_SIZE;
            ctx.beginPath();
            ctx.moveTo(bx - dx * len, by - dy * len);
            ctx.lineTo(bx + dx * len, by + dy * len);
            ctx.stroke();
          }
        }
      }
    }

    // Nested strokes matching repo darkness progression (0.88 -> 0.13)
    if (level >= 0) pass(-36, 18, 0.46, 2.0, 0.04);
    if (level >= 1) pass(-34, 24, 0.52, 2.1, 0.04);
    if (level >= 2) pass(52,  26, 0.50, 2.1, 0.04);
    if (level >= 3) pass(-37, 34, 0.62, 2.4, 0.03);
    if (level >= 4) pass(54,  38, 0.68, 2.7, 0.03);
    if (level >= 5) pass(8,   48, 0.78, 3.2, 0.03);

    const imgData = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
    const gray = new Float32Array(TEX_SIZE * TEX_SIZE);
    for (let i = 0; i < gray.length; i++) gray[i] = imgData[i * 4] / 255;

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;

    hatchCanvases.push(c);
    hatchTextures.push(tex);
    hatchGrayBuffers.push(gray);
  }

  for (let lv = 0; lv < 6; lv++) buildHatchLevel(lv);

  // ---------------------------------------------------------------------------
  // 2. Three.js Renderer, Scene, Camera, Controls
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
  renderer.setClearColor('#283142', 1);
  vp.innerHTML = '';
  vp.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.1, 60);
  camera.position.set(0.25, 0.55, 4.4);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2.2;
  controls.maxDistance = 10.5;
  controls.target.set(0, 0.02, 0);
  controls.update();

  const grid = new THREE.GridHelper(10, 20, 0x354054, 0x1b2230);
  grid.position.y = -1.55;
  scene.add(grid);

  // Light gizmo
  const lightGroup = new THREE.Group();
  const lightArrow = new THREE.ArrowHelper(
    new THREE.Vector3(-0.5, -0.5, -0.6).normalize(),
    new THREE.Vector3(1.5, 1.35, 1.45),
    0.7,
    0xfbbf24,
    0.18,
    0.1
  );
  const sunBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
  );
  lightGroup.add(lightArrow);
  lightGroup.add(sunBall);
  scene.add(lightGroup);

  const geos = {
    sphere: new THREE.SphereGeometry(1.18, 64, 48),
    knot: new THREE.TorusKnotGeometry(0.80, 0.27, 136, 26, 2, 3),
    box: new THREE.BoxGeometry(1.56, 1.56, 1.56, 2, 2, 2)
  };

  // ---------------------------------------------------------------------------
  // 3. Dual-Pass GLSL Shaders (1:1 parity with Chapter14-Hatching.shader & URP 14)
  // ---------------------------------------------------------------------------
  const outlineMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uOutline: { value: 0.032 },
      uColor: { value: new THREE.Color('#0b0d12') }
    },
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
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `
  });

  const bodyMat = new THREE.ShaderMaterial({
    side: THREE.FrontSide,
    uniforms: {
      uHatch0: { value: hatchTextures[0] },
      uHatch1: { value: hatchTextures[1] },
      uHatch2: { value: hatchTextures[2] },
      uHatch3: { value: hatchTextures[3] },
      uHatch4: { value: hatchTextures[4] },
      uHatch5: { value: hatchTextures[5] },
      uLightDirWS: { value: new THREE.Vector3(0.55, 0.45, 0.70).normalize() },
      uTileFactor: { value: 8.0 },
      uUseHatch: { value: 1 },          // 0: smooth plastic gray sphere
      uHardBand: { value: 0 },          // 1: hard step single texture
      uNoClamp: { value: 0 },           // 1: skip max(0, dot(N,L))
      uNoWhite: { value: 0 },           // 1: omit whiteColor
      uBugBand5: { value: 0 },          // 1: original book w0 = hf - 5.0
      uShadowBand: { value: 0 },        // 1: cast diagonal shadow strip
      uAttenVal: { value: 0.30 },       // shadow strip attenuation
      uShadowAtEnd: { value: 0 },       // 1: multiply atten at final color
      uVertexWeights: { value: 0 },     // 1: simulate vertex-stage weight interp
      uHideBody: { value: 0 }           // 1: simulate ForwardBase skipped by URP
    },
    vertexShader: /* glsl */ `
      uniform vec3 uLightDirWS;
      uniform float uTileFactor;
      uniform int uNoClamp;
      uniform int uBugBand5;
      uniform int uNoWhite;
      varying vec2 vUv;
      varying vec3 vNormalWS;
      varying vec3 vPosWS;
      varying vec3 vW0;
      varying vec3 vW1;
      varying float vWWhite;

      void computeWeights(float diff, out vec3 w0, out vec3 w1, out float ww) {
        w0 = vec3(0.0);
        w1 = vec3(0.0);
        float hf = diff * 7.0;
        if (hf > 6.0) {
          // Pure white band
        } else if (hf > 5.0) {
          w0.x = (uBugBand5 == 1) ? (hf - 5.0) : (6.0 - hf);
        } else if (hf > 4.0) {
          w0.x = hf - 4.0;
          w0.y = 1.0 - w0.x;
        } else if (hf > 3.0) {
          w0.y = hf - 3.0;
          w0.z = 1.0 - w0.y;
        } else if (hf > 2.0) {
          w0.z = hf - 2.0;
          w1.x = 1.0 - w0.z;
        } else if (hf > 1.0) {
          w1.x = hf - 1.0;
          w1.y = 1.0 - w1.x;
        } else {
          w1.y = hf;
          w1.z = 1.0 - w1.y;
        }
        float sum = w0.x + w0.y + w0.z + w1.x + w1.y + w1.z;
        ww = (uNoWhite == 1) ? 0.0 : (1.0 - sum);
      }

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPosWS = wp.xyz;
        vNormalWS = normalize(mat3(modelMatrix) * normal);
        vUv = uv * uTileFactor;
        float ndl = dot(vNormalWS, normalize(uLightDirWS));
        float d = (uNoClamp == 1) ? ndl : max(0.0, ndl);
        computeWeights(d, vW0, vW1, vWWhite);
        gl_Position = projectionMatrix * viewMatrix * wp;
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
      uniform int uUseHatch;
      uniform int uHardBand;
      uniform int uNoClamp;
      uniform int uNoWhite;
      uniform int uBugBand5;
      uniform int uShadowBand;
      uniform float uAttenVal;
      uniform int uShadowAtEnd;
      uniform int uVertexWeights;
      varying vec2 vUv;
      varying vec3 vNormalWS;
      varying vec3 vPosWS;
      varying vec3 vW0;
      varying vec3 vW1;
      varying float vWWhite;

      void computeWeights(float diff, out vec3 w0, out vec3 w1, out float ww) {
        w0 = vec3(0.0);
        w1 = vec3(0.0);
        float hf = diff * 7.0;
        if (uHardBand == 1) {
          if (hf > 6.0) { /* pure white */ }
          else if (hf > 5.0) { w0.x = 1.0; }
          else if (hf > 4.0) { w0.y = 1.0; }
          else if (hf > 3.0) { w0.z = 1.0; }
          else if (hf > 2.0) { w1.x = 1.0; }
          else if (hf > 1.0) { w1.y = 1.0; }
          else { w1.z = 1.0; }
        } else {
          if (hf > 6.0) {
            // Pure white band
          } else if (hf > 5.0) {
            w0.x = (uBugBand5 == 1) ? (hf - 5.0) : (6.0 - hf);
          } else if (hf > 4.0) {
            w0.x = hf - 4.0;
            w0.y = 1.0 - w0.x;
          } else if (hf > 3.0) {
            w0.y = hf - 3.0;
            w0.z = 1.0 - w0.y;
          } else if (hf > 2.0) {
            w0.z = hf - 2.0;
            w1.x = 1.0 - w0.z;
          } else if (hf > 1.0) {
            w1.x = hf - 1.0;
            w1.y = 1.0 - w1.x;
          } else {
            w1.y = hf;
            w1.z = 1.0 - w1.y;
          }
        }
        float sum = w0.x + w0.y + w0.z + w1.x + w1.y + w1.z;
        ww = (uNoWhite == 1) ? 0.0 : (1.0 - sum);
      }

      void main() {
        vec3 N = normalize(vNormalWS);
        vec3 L = normalize(uLightDirWS);
        float ndl = dot(N, L);
        float baseDiff = (uNoClamp == 1) ? ndl : max(0.0, ndl);

        // Diagonal cast shadow band for Step 4
        float atten = 1.0;
        if (uShadowBand == 1) {
          float s = vPosWS.x * 0.72 + vPosWS.y * 0.68;
          if (s > -0.18 && s < 0.42 && vPosWS.z > -0.2) {
            atten = uAttenVal;
          }
        }

        if (uUseHatch == 0) {
          float gray = clamp(0.10 + max(0.0, ndl) * 0.85, 0.0, 1.0);
          gl_FragColor = vec4(vec3(gray), 1.0);
          return;
        }

        vec3 w0, w1;
        float ww;
        if (uVertexWeights == 1) {
          w0 = vW0; w1 = vW1; ww = vWWhite;
        } else {
          float effDiff = (uShadowAtEnd == 1) ? baseDiff : (baseDiff * atten);
          computeWeights(effDiff, w0, w1, ww);
        }

        vec3 t0 = texture2D(uHatch0, vUv).rgb * w0.x;
        vec3 t1 = texture2D(uHatch1, vUv).rgb * w0.y;
        vec3 t2 = texture2D(uHatch2, vUv).rgb * w0.z;
        vec3 t3 = texture2D(uHatch3, vUv).rgb * w1.x;
        vec3 t4 = texture2D(uHatch4, vUv).rgb * w1.y;
        vec3 t5 = texture2D(uHatch5, vUv).rgb * w1.z;
        vec3 paperTint = vec3(0.96, 0.95, 0.92);
        vec3 col = (t0 + t1 + t2 + t3 + t4 + t5 + vec3(ww)) * paperTint;

        if (uShadowAtEnd == 1) {
          col *= atten;
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const bodyMesh = new THREE.Mesh(geos.sphere, bodyMat);
  const outlineMesh = new THREE.Mesh(geos.sphere, outlineMat);
  scene.add(outlineMesh);
  scene.add(bodyMesh);

  // ---------------------------------------------------------------------------
  // 4. Interactive State
  // ---------------------------------------------------------------------------
  const state = {
    step: 1,
    model: 'sphere',
    lightAz: 36,
    tile: 8,
    probeDiff: 0.78,
    // Step 1
    s1Mode: 'ok',         // 'none' | 'coarse' | 'ok'
    // Step 2
    s2Mode: 'blend',      // 'hard' | 'noclamp' | 'blend'
    // Step 3
    s3Mode: 'fix',        // 'nowhite' | 'bug' | 'fix'
    // Step 4
    s4Mode: 'urp',        // 'book' | 'urp'
    atten: 0.30,
    // Step 5
    s5Mode: 'ok',         // 'skipbody' | 'swapcull' | 'ok' | 'nooutline'
    // Step 6
    s6Mode: 'packed'      // 'six' | 'packed'
  };

  function calcWeightsJS(diff, bugBand5, noWhite) {
    const hf = diff * 7.0;
    const w = [0, 0, 0, 0, 0, 0];
    if (hf > 6.0) {
      // pure white
    } else if (hf > 5.0) {
      w[0] = bugBand5 ? (hf - 5.0) : (6.0 - hf);
    } else if (hf > 4.0) {
      w[0] = hf - 4.0;
      w[1] = 1.0 - w[0];
    } else if (hf > 3.0) {
      w[1] = hf - 3.0;
      w[2] = 1.0 - w[1];
    } else if (hf > 2.0) {
      w[2] = hf - 2.0;
      w[3] = 1.0 - w[2];
    } else if (hf > 1.0) {
      w[3] = hf - 1.0;
      w[4] = 1.0 - w[3];
    } else {
      w[4] = hf;
      w[5] = 1.0 - w[4];
    }
    const sum = w[0] + w[1] + w[2] + w[3] + w[4] + w[5];
    const white = noWhite ? 0.0 : (1.0 - sum);
    let mean = white * 1.0;
    for (let i = 0; i < 6; i++) mean += w[i] * REPO_MEANS[i];
    return { hf, w, white, sum, mean };
  }

  function applySceneState() {
    const geo = geos[state.model];
    bodyMesh.geometry = geo;
    outlineMesh.geometry = geo;

    const az = state.lightAz * Math.PI / 180;
    const lx = Math.sin(az) * 0.85, ly = 0.56, lz = Math.cos(az) * 0.85;
    const lDir = new THREE.Vector3(lx, ly, lz).normalize();
    bodyMat.uniforms.uLightDirWS.value.copy(lDir);

    sunBall.position.copy(lDir).multiplyScalar(2.4);
    lightArrow.position.copy(lDir).multiplyScalar(2.35);
    lightArrow.setDirection(lDir.clone().negate());

    // Reset baseline uniforms
    const u = bodyMat.uniforms;
    u.uTileFactor.value = state.tile;
    u.uUseHatch.value = 1;
    u.uHardBand.value = 0;
    u.uNoClamp.value = 0;
    u.uNoWhite.value = 0;
    u.uBugBand5.value = 0;
    u.uShadowBand.value = 0;
    u.uAttenVal.value = state.atten;
    u.uShadowAtEnd.value = 0;
    u.uVertexWeights.value = 0;

    outlineMat.side = THREE.BackSide;
    bodyMat.side = THREE.FrontSide;
    outlineMesh.visible = true;
    bodyMesh.visible = true;
    outlineMat.uniforms.uOutline.value = 0.032;

    // Apply per-step scenario
    let badgeText = '';
    let badgeCls = 'is-ok';

    if (state.step === 1) {
      if (state.s1Mode === 'none') {
        u.uUseHatch.value = 0;
        outlineMesh.visible = false;
        badgeText = '坏现场：无排线贴图（光滑灰球）';
        badgeCls = 'is-bad';
      } else if (state.s1Mode === 'coarse') {
        u.uTileFactor.value = 1.0;
        badgeText = '坏现场：_TileFactor = 1（线条粗大像斑马纹）';
        badgeCls = 'is-bad';
      } else {
        badgeText = `修复：6 块套娃印章 · _TileFactor = ${state.tile}`;
        badgeCls = 'is-ok';
      }
    } else if (state.step === 2) {
      if (state.s2Mode === 'hard') {
        u.uHardBand.value = 1;
        badgeText = '坏现场：硬切 1 张图（拼布断层线）';
        badgeCls = 'is-bad';
      } else if (state.s2Mode === 'noclamp') {
        u.uNoClamp.value = 1;
        badgeText = '坏现场：漏 max(0) 截断（背面负数越界炸色）';
        badgeCls = 'is-bad';
      } else {
        badgeText = '修复：7 格滑轨相邻两块印章接力交班';
        badgeCls = 'is-ok';
      }
    } else if (state.step === 3) {
      if (state.s3Mode === 'nowhite') {
        u.uNoWhite.value = 1;
        badgeText = '坏现场 3a：漏 whiteColor（最亮面变纯黑洞）';
        badgeCls = 'is-bad';
      } else if (state.s3Mode === 'bug') {
        u.uBugBand5.value = 1;
        badgeText = '坏现场 3b：原书 w0 = hf - 5.0（高光外圈白环跳变）';
        badgeCls = 'is-bad';
      } else {
        badgeText = '修复：补白纸 + w0 = 6.0 - hf（平滑递增）';
        badgeCls = 'is-ok';
      }
    } else if (state.step === 4) {
      u.uShadowBand.value = 1;
      if (state.s4Mode === 'book') {
        u.uShadowAtEnd.value = 1;
        u.uVertexWeights.value = 1;
        badgeText = `坏现场：顶点权重 + 最后乘 atten=${state.atten.toFixed(2)}（平涂灰块）`;
        badgeCls = 'is-bad';
      } else {
        badgeText = `修复：片元计算 + atten=${state.atten.toFixed(2)} 乘进 diff（自动密排线）`;
        badgeCls = 'is-ok';
      }
    } else if (state.step === 5) {
      if (state.s5Mode === 'skipbody') {
        bodyMesh.visible = false;
        badgeText = '坏现场：保留 ForwardBase（主体被 URP 跳过只剩黑壳）';
        badgeCls = 'is-bad';
      } else if (state.s5Mode === 'swapcull') {
        outlineMat.side = THREE.FrontSide;
        bodyMat.side = THREE.BackSide;
        badgeText = '坏现场：Cull 对调（外扩黑正面更近，盖死全图）';
        badgeCls = 'is-bad';
      } else if (state.s5Mode === 'nooutline') {
        outlineMesh.visible = false;
        badgeText = '对比：关描边（仅主体素描）';
        badgeCls = 'is-warn';
      } else {
        badgeText = '修复：URP 内联双 Pass（SRPDefaultUnlit + UniversalForward）';
        badgeCls = 'is-ok';
      }
    } else if (state.step === 6) {
      if (state.s6Mode === 'six') {
        badgeText = '原始：6 次独立贴图采样（带宽开销较高）';
        badgeCls = 'is-warn';
      } else {
        badgeText = '优化：2 张 RGB 通道打包 + dot()（采样 6→2，-67%）';
        badgeCls = 'is-ok';
      }
    }

    badge.textContent = badgeText;
    badge.className = `vp-badge ${badgeCls}`;
    renderOnce();
  }

  function renderOnce() {
    renderer.render(scene, camera);
  }

  // ---------------------------------------------------------------------------
  // 5. Render Right Panel (Why -> What -> How)
  // ---------------------------------------------------------------------------
  function renderRightPanel() {
    const s = state.step;
    let html = '';

    if (s === 1) {
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 坏现场</div>
          <p>没有排线图时球体只是光滑塑料灰球；只贴 1 张图却用 <code>_TileFactor = 1</code> 时，整颗球只裹了 1 张 256×256 图，线条粗得像斑马纹。</p>
          <div class="wwh-ctrl-row">
            <button class="btn btn-danger ${state.s1Mode === 'none' ? 'is-active' : ''}" data-s1="none">无排线（灰球）</button>
            <button class="btn btn-danger ${state.s1Mode === 'coarse' ? 'is-active' : ''}" data-s1="coarse">_TileFactor = 1（斑马纹）</button>
            <button class="btn btn-ok ${state.s1Mode === 'ok' ? 'is-active' : ''}" data-s1="ok">启用 6 级细密排线</button>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>在上方拖动「平铺密度」滑块 <code>1 → 16</code> → 看球面铅笔线立刻变细变密。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 直观修法</div>
          <p>准备 6 张从疏到密、<strong>下一张保留上一张笔画</strong>的无缝排线图，再把 UV 坐标乘以 <code>_TileFactor</code>（仓库实值为 <code>8</code>），配合 <code>Repeat</code> 循环平铺成细密手绘网。</p>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 压缩成 1 行代码</div>
          <pre class="mini-code">o.uv = v.texcoord.xy * _TileFactor;  // 原书 L76</pre>
          <p style="margin-top:6px;">固定点 <code>(0.28, 0.28) × ${state.tile} = (${(0.28 * state.tile).toFixed(2)}, ${(0.28 * state.tile).toFixed(2)})</code> → 取小数循环读图。</p>
        </div>`;
    } else if (s === 2) {
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 坏现场</div>
          <p>若每次只“硬切”1 张排线图，球面会出现一圈圈生硬的拼布断层线；若漏掉 <code>max(0, ...)</code> 截断，背面负值 <code>-0.50 × 7 = -3.50</code> 会掉进末尾无条件 <code>else</code> 分支推出越界权重。</p>
          <div class="wwh-ctrl-row">
            <button class="btn btn-danger ${state.s2Mode === 'hard' ? 'is-active' : ''}" data-s2="hard">硬切 1 张（拼布断层）</button>
            <button class="btn btn-danger ${state.s2Mode === 'noclamp' ? 'is-active' : ''}" data-s2="noclamp">漏 max(0)（背光越界）</button>
            <button class="btn btn-ok ${state.s2Mode === 'blend' ? 'is-active' : ''}" data-s2="blend">相邻双图互补混合</button>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>先点「硬切 1 张」看一圈圈接缝，再切回「相邻双图互补混合」看断层瞬间消失。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 直观修法</div>
          <p>“纯白纸底 + 6 张排线”共 <strong>7 档</strong>，先把亮度乘 <code>7.0</code> 拉成 <code>0~7</code> 刻度尺；落进每格时让相邻两张图按小数部分<strong>此消彼长</strong>，两权重相加恒等于 <code>1</code>。</p>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 压缩成核心代码</div>
          <pre class="mini-code">float hatchFactor = diff * 7.0;  // L88
else if (hatchFactor &gt; 3.0) {
  w1 = hatchFactor - 3.0; w2 = 1.0 - w1;
}</pre>
        </div>`;
    } else if (s === 3) {
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 双坏现场</div>
          <p><strong>3a 漏白底</strong>：最亮区 <code>hf &gt; 6</code> 时 6 权重全 <code>0</code>，输出 <code>(0,0,0)</code> 纯黑洞！<strong>3b 原书 L93-94 写反</strong>：照搬下面惯性写了 <code>w0 = hf - 5.0</code>，结果高光外圈冒出反常白环。</p>
          <div class="wwh-ctrl-row">
            <button class="btn btn-danger ${state.s3Mode === 'nowhite' ? 'is-active' : ''}" data-s3="nowhite">3a 漏 whiteColor（死黑）</button>
            <button class="btn btn-danger ${state.s3Mode === 'bug' ? 'is-active' : ''}" data-s3="bug">3b 原书 hf - 5.0（白环）</button>
            <button class="btn btn-ok ${state.s3Mode === 'fix' ? 'is-active' : ''}" data-s3="fix">修复 6.0 - hf</button>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>盯住球体右上最亮圈的外缘，来回切「3b 原书」与「修复」→ 看那圈刺眼亮环被抹平。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 直观修法</div>
          <p>① 用 <code>whiteColor = 纯白 × (1 - 6 权重和)</code> 补足白纸；② 在 <code>(5, 6]</code> 区间右侧是纯白而非 <code>hatch_0</code>，先定 <code>whiteWeight = hf - 5.0</code>，再用 <code>1</code> 减它反推 <code>w0 = 6.0 - hf</code>。</p>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 原书 vs 修复</div>
          <pre class="mini-code">// 原书 L94: w0 = hatchFactor - 5.0;  (反了!)
w0 = 6.0 - hatchFactor;               // 修复
whiteColor = (1,1,1,1) * (1 - wSum);  // L128</pre>
        </div>`;
    } else if (s === 4) {
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 坏现场</div>
          <p>原书在<strong>顶点</strong>算权重（低模三角面重心插值会把不相邻排线硬混成脏块），片元再把 <code>atten</code> 乘在最终颜色上，于是影内只是把纯白涂成 <code>${state.atten.toFixed(2)}</code> 的平涂灰块，<strong>0 根排线！</strong></p>
          <div class="wwh-ctrl-row">
            <button class="btn btn-danger ${state.s4Mode === 'book' ? 'is-active' : ''}" data-s4="book">原书：顶点+最后乘 atten</button>
            <button class="btn btn-ok ${state.s4Mode === 'urp' ? 'is-active' : ''}" data-s4="urp">URP：片元+乘进 diff</button>
          </div>
          <div class="wwh-ctrl-row">
            <label class="ctrl">阴影系数 atten <input id="slS4Atten" type="range" min="0.10" max="1.00" step="0.05" value="${state.atten.toFixed(2)}" /><output>${state.atten.toFixed(2)}</output></label>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>切「低模立方体」再切换两种模式，看斜向阴影带是灰块还是自动加密的交叉排线。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 直观修法</div>
          <p>把光照和权重计算整体搬进<strong>片元着色器</strong>，先算 <code>diff = saturate(dot(N, L)) * atten</code> 再查 7 档表——只要进影，亮度骤降就会自动切入交叉密排线。</p>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · URP 14 核心写法</div>
          <pre class="mini-code">Light ml = GetMainLight(shadowCoord);
half atten = ml.distanceAttenuation * ml.shadowAttenuation;
half diff = saturate(dot(N, L)) * atten;</pre>
        </div>`;
    } else if (s === 5) {
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 坏现场</div>
          <p>① URP 14 只执行白名单工牌（<code>SRPDefaultUnlit</code> / <code>UniversalForward</code>），原书旧工牌 <code>ForwardBase</code> 会被直接跳过只剩黑剪影；② 若把 <code>Cull Front/Back</code> 写反，外扩的黑正面离相机更近会盖死整颗球。</p>
          <div class="wwh-ctrl-row">
            <button class="btn btn-danger ${state.s5Mode === 'skipbody' ? 'is-active' : ''}" data-s5="skipbody">保留 ForwardBase（只剩黑壳）</button>
            <button class="btn btn-danger ${state.s5Mode === 'swapcull' ? 'is-active' : ''}" data-s5="swapcull">Cull 对调（黑正面盖死）</button>
            <button class="btn btn-ok ${state.s5Mode === 'ok' ? 'is-active' : ''}" data-s5="ok">URP 内联双 Pass</button>
            <button class="btn ${state.s5Mode === 'nooutline' ? 'is-active' : ''}" data-s5="nooutline">关描边</button>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>点「保留 ForwardBase」和「Cull 对调」对比两种经典黑剪影翻车现场。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 直观修法</div>
          <p>不在 URP 里跨 Shader <code>UsePass</code>（以免材质内存布局不一致退出 SRP Batcher），而是在同一份 Shader 内联双 Pass 并共享同一块 <code>UnityPerMaterial</code>。</p>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 白名单双 Pass</div>
          <pre class="mini-code">// 原书 L27 ForwardBase 在 URP 会被忽略
// Pass 1: Tags{"LightMode"="SRPDefaultUnlit"} + Cull Front
return half4(0, 0, 0, 1);  // 外扩纯黑壳
// Pass 2: Tags{"LightMode"="UniversalForward"} + Cull Back</pre>
        </div>`;
    } else if (s === 6) {
      html = `
        <div class="wwh-block is-why">
          <div class="wwh-tag">WHY · 性能痛点</div>
          <p>6 张排线全是黑白灰度图（R = G = B），单独采样 6 次意味着每个像素白白多读了 2/3 的冗余显存通道。</p>
          <div class="wwh-ctrl-row">
            <button class="btn ${state.s6Mode === 'six' ? 'is-active' : ''}" data-s6="six">原始：6 次独立采样</button>
            <button class="btn btn-ok ${state.s6Mode === 'packed' ? 'is-active' : ''}" data-s6="packed">优化：2 张 RGB 打包 + dot()</button>
          </div>
          <p class="try-hint"><strong>试试这样做：</strong>来回切换看 3D 画面<strong>肉眼零差异</strong>，再看下方展开区的实时等价算式。</p>
        </div>
        <div class="wwh-block is-what">
          <div class="wwh-tag">WHAT · 直观修法</div>
          <p>把前 3 张排线灰度分别装进 <code>hatch012</code> 的 R/G/B，后 3 张装进 <code>hatch345</code> 的 R/G/B，用代数 <code>dot()</code> 一次完成 3 路乘加，采样次数从 <strong>6 次压到 2 次（-67%）</strong>。</p>
        </div>
        <div class="wwh-block is-how">
          <div class="wwh-tag">HOW · 单亮度等价式</div>
          <pre class="mini-code">half gray = dot(hatch012.rgb, hatchWeights0)
          + dot(hatch345.rgb, hatchWeights1)
          + whiteWeight;
return half4(half3(gray, gray, gray) * _Color.rgb, 1);</pre>
        </div>`;
    }

    panel.innerHTML = html;

    // Bind dynamic buttons inside panel
    panel.querySelectorAll('[data-s1]').forEach(b => b.addEventListener('click', () => {
      state.s1Mode = b.dataset.s1;
      if (state.s1Mode === 'coarse') { state.tile = 1; syncSliders(); }
      else if (state.s1Mode === 'ok' && state.tile === 1) { state.tile = 8; syncSliders(); }
      refreshAll();
    }));
    panel.querySelectorAll('[data-s2]').forEach(b => b.addEventListener('click', () => { state.s2Mode = b.dataset.s2; refreshAll(); }));
    panel.querySelectorAll('[data-s3]').forEach(b => b.addEventListener('click', () => { state.s3Mode = b.dataset.s3; refreshAll(); }));
    panel.querySelectorAll('[data-s4]').forEach(b => b.addEventListener('click', () => { state.s4Mode = b.dataset.s4; refreshAll(); }));
    panel.querySelectorAll('[data-s5]').forEach(b => b.addEventListener('click', () => { state.s5Mode = b.dataset.s5; refreshAll(); }));
    panel.querySelectorAll('[data-s6]').forEach(b => b.addEventListener('click', () => { state.s6Mode = b.dataset.s6; refreshAll(); }));

    const slAtten = document.getElementById('slS4Atten');
    if (slAtten) {
      slAtten.addEventListener('input', (e) => {
        state.atten = Number(e.target.value);
        e.target.nextElementSibling.textContent = state.atten.toFixed(2);
        applySceneState();
        renderDeepDive();
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Render Synced Deep-Dive Principle Drawer (SVG + Table + Code Trace)
  // ---------------------------------------------------------------------------
  function buildRulerAndBarsSVG(diff, bugBand5, noWhite) {
    const { hf, w, white, sum } = calcWeightsJS(diff, bugBand5, noWhite);
    const all = [white, ...w]; // [white, w0, w1, w2, w3, w4, w5]
    const labels = ['白底', 'w0', 'w1', 'w2', 'w3', 'w4', 'w5'];
    const colors = ['#eceff4', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1d4ed8'];
    const px = 28 + (Math.max(0, Math.min(7, hf)) / 7) * 404;

    let bars = '';
    all.forEach((val, idx) => {
      const bx = 28 + idx * 59;
      const clamped = Math.max(0, Math.min(1, val));
      const bh = clamped * 82;
      const by = 136 - bh;
      const txtCol = val < -0.001 || val > 1.001 ? '#f87171' : '#eceff4';
      bars += `<rect x="${bx}" y="54" width="46" height="82" rx="4" fill="#13161c" stroke="#252b36"/>`;
      if (bh > 0.5) {
        bars += `<rect x="${bx}" y="${by.toFixed(1)}" width="46" height="${bh.toFixed(1)}" rx="3" fill="${colors[idx]}"/>`;
      }
      bars += `<text x="${bx + 23}" y="153" text-anchor="middle" fill="#c2cad6" font-size="11" font-family="monospace">${labels[idx]}</text>`;
      bars += `<text x="${bx + 23}" y="169" text-anchor="middle" fill="${txtCol}" font-size="11" font-family="monospace">${val.toFixed(2)}</text>`;
    });

    let ticks = '';
    for (let i = 0; i <= 7; i++) {
      const tx = 28 + (i / 7) * 404;
      ticks += `<line x1="${tx.toFixed(1)}" y1="22" x2="${tx.toFixed(1)}" y2="34" stroke="#586274" stroke-width="1.5"/>`;
      ticks += `<text x="${tx.toFixed(1)}" y="16" text-anchor="middle" fill="#828d9e" font-size="10.5" font-family="monospace">${i}</text>`;
    }

    return `
      <svg viewBox="0 0 460 182" aria-label="hf 七档刻度尺与权重分配柱图">
        <line x1="28" y1="28" x2="432" y2="28" stroke="#353e4d" stroke-width="2"/>
        ${ticks}
        <line x1="${px.toFixed(1)}" y1="18" x2="${px.toFixed(1)}" y2="40" stroke="#fbbf24" stroke-width="2.6"/>
        <circle cx="${px.toFixed(1)}" cy="28" r="4" fill="#fbbf24"/>
        <text x="${Math.min(410, Math.max(58, px)).toFixed(1)}" y="48" text-anchor="middle" fill="#fbbf24" font-size="11" font-family="monospace">hf=${hf.toFixed(2)} (和=${(sum + white).toFixed(2)})</text>
        ${bars}
      </svg>`;
  }

  function buildBugLineChartSVG(curMode) {
    const X = (hf) => 48 + ((hf - 4.0) / 3.0) * 378;
    const Y = (lum) => 186 - ((lum - 0.72) / 0.30) * 144;

    let bugPts = '';
    let fixPts = '';
    for (let i = 0; i <= 60; i++) {
      const hf = 4.0 + (i / 60) * 3.0;
      const b = calcWeightsJS(hf / 7.0, true, false).mean;
      const f = calcWeightsJS(hf / 7.0, false, false).mean;
      bugPts += `${X(hf).toFixed(1)},${Y(b).toFixed(1)} `;
      fixPts += `${X(hf).toFixed(1)},${Y(f).toFixed(1)} `;
    }

    const pts = [
      { hf: 4.90, b: calcWeightsJS(4.90 / 7, true, false).mean, f: calcWeightsJS(4.90 / 7, false, false).mean },
      { hf: 5.10, b: calcWeightsJS(5.10 / 7, true, false).mean, f: calcWeightsJS(5.10 / 7, false, false).mean },
      { hf: 5.90, b: calcWeightsJS(5.90 / 7, true, false).mean, f: calcWeightsJS(5.90 / 7, false, false).mean },
      { hf: 6.01, b: 1.000, f: 1.000 }
    ];

    let yTicks = '';
    [0.75, 0.80, 0.85, 0.90, 0.95, 1.00].forEach(v => {
      yTicks += `<line x1="48" y1="${Y(v).toFixed(1)}" x2="426" y2="${Y(v).toFixed(1)}" stroke="#1c212a"/>`;
      yTicks += `<text x="42" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" fill="#828d9e" font-size="10.5" font-family="monospace">${v.toFixed(2)}</text>`;
    });
    let xTicks = '';
    [4.0, 5.0, 6.0, 7.0].forEach(v => {
      xTicks += `<line x1="${X(v).toFixed(1)}" y1="40" x2="${X(v).toFixed(1)}" y2="186" stroke="#1c212a" stroke-dasharray="3 3"/>`;
      xTicks += `<text x="${X(v).toFixed(1)}" y="202" text-anchor="middle" fill="#828d9e" font-size="11" font-family="monospace">${v.toFixed(1)}</text>`;
    });

    return `
      <svg viewBox="0 0 460 218" aria-label="hf 4.0 到 7.0 亮度单调性对比折线图">
        <!-- Legend row sits cleanly above plot area (zero overlap with curve peaks) -->
        <rect x="48" y="6" width="378" height="24" rx="5" fill="#13161c" stroke="#252b36"/>
        <text x="60" y="22" fill="#34d399" font-size="11" font-family="monospace">── 修复 6.0-hf（单调递增）</text>
        <text x="242" y="22" fill="#f87171" font-size="11" font-family="monospace">- - 原书 hf-5.0（N 字倒刺）</text>

        ${yTicks}${xTicks}
        <line x1="48" y1="186" x2="426" y2="186" stroke="#353e4d"/>
        <line x1="48" y1="40" x2="48" y2="186" stroke="#353e4d"/>
        <polyline points="${bugPts.trim()}" fill="none" stroke="#f87171" stroke-width="${curMode === 'bug' ? '3' : '2'}" stroke-dasharray="6 4"/>
        <polyline points="${fixPts.trim()}" fill="none" stroke="#34d399" stroke-width="${curMode === 'fix' ? '3' : '2'}"/>

        <circle cx="${X(4.90).toFixed(1)}" cy="${Y(pts[0].f).toFixed(1)}" r="3.5" fill="#eceff4"/>
        <rect x="${(X(4.90) - 82).toFixed(1)}" y="${(Y(pts[0].f) - 22).toFixed(1)}" width="78" height="16" rx="3" fill="#090b0e" stroke="#586274" stroke-opacity="0.6"/>
        <text x="${(X(4.90) - 43).toFixed(1)}" y="${(Y(pts[0].f) - 10).toFixed(1)}" text-anchor="middle" fill="#eceff4" font-size="10" font-family="monospace">4.90: 0.867</text>

        <circle cx="${X(5.10).toFixed(1)}" cy="${Y(pts[1].b).toFixed(1)}" r="4.5" fill="#f87171"/>
        <rect x="${(X(5.10) - 46).toFixed(1)}" y="${(Y(pts[1].b) - 21).toFixed(1)}" width="92" height="16" rx="3" fill="#090b0e" stroke="#f87171" stroke-opacity="0.5"/>
        <text x="${X(5.10).toFixed(1)}" y="${(Y(pts[1].b) - 9).toFixed(1)}" text-anchor="middle" fill="#f87171" font-size="10.5" font-family="monospace">5.10: 0.988↑</text>

        <circle cx="${X(5.90).toFixed(1)}" cy="${Y(pts[2].b).toFixed(1)}" r="4.5" fill="#f87171"/>
        <rect x="${(X(5.90) - 46).toFixed(1)}" y="${(Y(pts[2].b) + 8).toFixed(1)}" width="92" height="16" rx="3" fill="#090b0e" stroke="#f87171" stroke-opacity="0.5"/>
        <text x="${X(5.90).toFixed(1)}" y="${(Y(pts[2].b) + 20).toFixed(1)}" text-anchor="middle" fill="#f87171" font-size="10.5" font-family="monospace">5.90: 0.894↓</text>

        <circle cx="${X(5.10).toFixed(1)}" cy="${Y(pts[1].f).toFixed(1)}" r="4" fill="#34d399"/>
        <circle cx="${X(5.90).toFixed(1)}" cy="${Y(pts[2].f).toFixed(1)}" r="4" fill="#34d399"/>
        <circle cx="${X(6.01).toFixed(1)}" cy="${Y(pts[3].f).toFixed(1)}" r="3.5" fill="#eceff4"/>
        <rect x="${(X(6.01) + 8).toFixed(1)}" y="${(Y(pts[3].f) + 8).toFixed(1)}" width="78" height="16" rx="3" fill="#090b0e" stroke="#586274" stroke-opacity="0.6"/>
        <text x="${(X(6.01) + 47).toFixed(1)}" y="${(Y(pts[3].f) + 20).toFixed(1)}" text-anchor="middle" fill="#eceff4" font-size="10" font-family="monospace">6.01: 1.000</text>
      </svg>`;
  }

  function renderPixelPatch(canvasEl, isBook, atten) {
    const W = 160, H = 120;
    canvasEl.width = W; canvasEl.height = H;
    const ctx = canvasEl.getContext('2d');
    if (isBook) {
      const g = Math.round(atten * 245);
      ctx.fillStyle = `rgb(${g},${g},${g})`;
      ctx.fillRect(0, 0, W, H);
    } else {
      const d = 0.90 * atten;
      const r = calcWeightsJS(d, false, false);
      const out = ctx.createImageData(W, H);
      for (let py = 0; py < H; py++) {
        for (let px = 0; px < W; px++) {
          const u = ((px * 2.2) % TEX_SIZE + TEX_SIZE) % TEX_SIZE;
          const v = ((py * 2.2) % TEX_SIZE + TEX_SIZE) % TEX_SIZE;
          const ti = Math.floor(v) * TEX_SIZE + Math.floor(u);
          let lum = r.white;
          for (let k = 0; k < 6; k++) {
            if (r.w[k] > 0.001) lum += hatchGrayBuffers[k][ti] * r.w[k];
          }
          const c = Math.round(Math.max(0, Math.min(1, lum)) * 244);
          const idx = (py * W + px) * 4;
          out.data[idx] = c; out.data[idx + 1] = c; out.data[idx + 2] = Math.max(0, c - 4); out.data[idx + 3] = 255;
        }
      }
      ctx.putImageData(out, 0, 0);
    }
  }

  function renderDeepDive() {
    const s = state.step;
    ddSub.textContent = `${s}/6`;
    const names = [
      '1/6 · 6 级嵌套排线与 Repeat 平铺',
      '2/6 · 7 档刻度尺与降序区间映射',
      '3/6 · 纯白留白与原书 (5,6] 倒刺拆解',
      '4/6 · 阴影乘入位置与重心插值反例',
      '5/6 · URP 14 白名单双 Pass 调度流',
      '6/6 · 6 张灰度图 → 2 张 RGB 打包等价验算'
    ];
    ddTitle.textContent = `本步底层原理与逐行推导：${names[s - 1]}`;

    if (s === 1) {
      const uvOut = (0.28 * state.tile).toFixed(2);
      const uvFrac = ((0.28 * state.tile) % 1).toFixed(2);
      deepBody.innerHTML = `
        <div class="code-focus-bar">
          <div class="cf-top"><span class="cf-loc">原书 Built-in · L76</span><code class="cf-code">o.uv = v.texcoord.xy * <mark>_TileFactor</mark>;</code></div>
          <div class="cf-map">当前 <code>_TileFactor = ${state.tile}</code>：输入 <code>(0.28, 0.28)</code> → 输出 <code>(${uvOut}, ${uvOut})</code> → <code>Repeat</code> 截掉整数后读 <code>(${uvFrac}, ${uvFrac})</code>。</div>
        </div>
        <p style="font-size:13px;color:var(--muted);margin-bottom:6px;">下面 6 张预览由本页离线程序生成，亮度阶梯贴合仓库 <code>hatch_0.jpg ~ hatch_5.jpg</code> 实测均值（灰度 <code>0~255 ÷ 255</code>）：</p>
        <div class="hatch-strip" id="hatchStripRow"></div>
        <div class="note-box"><strong>为什么必须是“嵌套”的？</strong> <code>hatch_1</code> 保留了 <code>hatch_0</code> 的旧线条再添新线，这样在两张图混合过渡时，旧笔触稳稳留在纸上不会虚化重影。</div>`;
      const strip = document.getElementById('hatchStripRow');
      hatchCanvases.forEach((srcC, idx) => {
        const card = document.createElement('div');
        card.className = 'hatch-card';
        const thumb = document.createElement('canvas');
        thumb.width = 96; thumb.height = 96;
        thumb.getContext('2d').drawImage(srcC, 0, 0, 96, 96);
        const title = document.createElement('strong');
        title.textContent = `hatch_${idx}`;
        const sub = document.createElement('span');
        sub.textContent = `均亮 ${REPO_MEANS[idx].toFixed(3)} (${REPO_255[idx]}/255)`;
        card.appendChild(thumb);
        card.appendChild(title);
        card.appendChild(sub);
        strip.appendChild(card);
      });
    } else if (s === 2) {
      const r = calcWeightsJS(state.probeDiff, false, false);
      const bandIdx = r.hf > 6 ? 0 : r.hf > 5 ? 1 : r.hf > 4 ? 2 : r.hf > 3 ? 3 : r.hf > 2 ? 4 : r.hf > 1 ? 5 : 6;
      const rows = [
        ['hf > 6.0', '全 0（仅留纯白纸底）', '纯白'],
        ['5.0 < hf ≤ 6.0', 'w0 = 6.0 - hf（下一步详拆）', '纯白 ↔ hatch_0'],
        ['4.0 < hf ≤ 5.0', 'w0 = hf - 4.0, w1 = 1 - w0', 'hatch_0 ↔ hatch_1'],
        ['3.0 < hf ≤ 4.0', 'w1 = hf - 3.0, w2 = 1 - w1', 'hatch_1 ↔ hatch_2'],
        ['2.0 < hf ≤ 3.0', 'w2 = hf - 2.0, w3 = 1 - w2', 'hatch_2 ↔ hatch_3'],
        ['1.0 < hf ≤ 2.0', 'w3 = hf - 1.0, w4 = 1 - w3', 'hatch_3 ↔ hatch_4'],
        ['else (≤ 1.0)', 'w4 = hf, w5 = 1 - w4（无条件兜底）', 'hatch_4 ↔ hatch_5']
      ];
      deepBody.innerHTML = `
        <div class="code-focus-bar">
          <div class="cf-top"><span class="cf-loc">原书 Built-in · L88-L110</span><code class="cf-code">float hatchFactor = <mark>diff * 7.0</mark>; // 降序 if / else if</code></div>
          <div class="cf-map">拖动下方亮度滑块观察指针在 <code>0~7</code> 七格滑轨上滑动，相邻两根权重柱始终此消彼长、总和恒为 <code>1.00</code>。</div>
        </div>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
          <label class="ctrl">试算亮度 diff <input id="slProbeDiff" type="range" min="0" max="1" step="0.01" value="${state.probeDiff.toFixed(2)}" /><output id="outProbeDiff">${state.probeDiff.toFixed(2)}</output></label>
          <span class="val-pill val-ok" id="s2HfPill">hf = ${r.hf.toFixed(2)}</span>
          <span class="val-pill">常用口算：0.50→3.50 (w1=0.5, w2=0.5) · 0.10→0.70 (w4=0.7, w5=0.3)</span>
        </div>
        <div class="split-2">
          <div class="svg-box" id="s2SvgSlot">${buildRulerAndBarsSVG(state.probeDiff, false, false)}</div>
          <div>
            <table class="mini-table">
              <thead><tr><th>区间（从大到小）</th><th>赋值式</th><th>混合两档</th></tr></thead>
              <tbody id="s2TableBody">
                ${rows.map((rw, i) => `<tr class="${i === bandIdx ? 'is-cur' : ''}"><td><code>${rw[0]}</code></td><td><code>${rw[1]}</code></td><td>${rw[2]}</td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="note-box"><strong>为什么必须从大到小写 <code>else if</code>？</strong> 若用独立 <code>if</code> 或从小到大拦截，<code>hf = 4.5</code> 会同时满足 <code>&gt; 3.0 / &gt; 2.0 / &gt; 1.0</code>，权重会被后面分支覆盖；末尾用无条件 <code>else</code>，所以必须靠前面 <code>max(0, dot(N, L))</code> 拦住负数（否则 <code>-3.50</code> 掉进来算出 <code>w4=-3.5, w5=4.5</code>）。</div>`;
      // Update only child readout/SVG/table so the range input never destroys itself while dragging
      document.getElementById('slProbeDiff').addEventListener('input', (e) => {
        state.probeDiff = Number(e.target.value);
        const nr = calcWeightsJS(state.probeDiff, false, false);
        const nIdx = nr.hf > 6 ? 0 : nr.hf > 5 ? 1 : nr.hf > 4 ? 2 : nr.hf > 3 ? 3 : nr.hf > 2 ? 4 : nr.hf > 1 ? 5 : 6;
        document.getElementById('outProbeDiff').textContent = state.probeDiff.toFixed(2);
        document.getElementById('s2HfPill').textContent = `hf = ${nr.hf.toFixed(2)}`;
        document.getElementById('s2SvgSlot').innerHTML = buildRulerAndBarsSVG(state.probeDiff, false, false);
        document.getElementById('s2TableBody').innerHTML = rows.map((rw, i) => `<tr class="${i === nIdx ? 'is-cur' : ''}"><td><code>${rw[0]}</code></td><td><code>${rw[1]}</code></td><td>${rw[2]}</td></tr>`).join('');
      });
    } else if (s === 3) {
      const f546 = calcWeightsJS(0.78, false, false);
      const b510 = calcWeightsJS(5.10 / 7, true, false);
      const b590 = calcWeightsJS(5.90 / 7, true, false);
      const f510 = calcWeightsJS(5.10 / 7, false, false);
      const f590 = calcWeightsJS(5.90 / 7, false, false);
      deepBody.innerHTML = `
        <div class="code-focus-bar">
          <div class="cf-top"><span class="cf-loc">原书 Built-in · L93-L94 &amp; L128-L129</span><code class="cf-code">w0 = <mark>6.0 - hatchFactor</mark>; // 原书 L94 错写 hatchFactor - 5.0</code></div>
          <div class="cf-map">右侧紧贴纯白纸底，故先定 <code>whiteWeight = hf - 5.0</code>，再反推 <code>w0 = 1 - (hf - 5.0) = 6.0 - hf</code>。试算 <code>diff=0.78 → hf=5.46</code>：修复后 <code>w0=${f546.w[0].toFixed(2)}, white=${f546.white.toFixed(2)}</code>。</div>
        </div>
        <div class="split-2">
          <div class="svg-box">${buildBugLineChartSVG(state.s3Mode)}</div>
          <div class="code-trace">
            <div class="trace-row"><span class="trace-ln">4.90</span><code class="trace-code">w0=0.90, w1=0.10, white=0.00</code><div class="trace-note">两版均亮 <span class="val-pill">0.867</span></div></div>
            <div class="trace-row"><span class="trace-ln">5.10</span><code class="trace-code">原书 w0=0.10 ｜ 修复 w0=0.90</code><div class="trace-note">原书 <span class="val-pill val-danger">${b510.mean.toFixed(3)} (猛跳+0.121!)</span> · 修复 <span class="val-pill val-ok">${f510.mean.toFixed(3)} (+0.027)</span></div></div>
            <div class="trace-row"><span class="trace-ln">5.90</span><code class="trace-code">原书 w0=0.90 ｜ 修复 w0=0.10</code><div class="trace-note">原书 <span class="val-pill val-danger">${b590.mean.toFixed(3)} (反跌-0.094!)</span> · 修复 <span class="val-pill val-ok">${f590.mean.toFixed(3)} (+0.094)</span></div></div>
            <div class="trace-row"><span class="trace-ln">6.01</span><code class="trace-code">w0=0.00, white=1.00</code><div class="trace-note">两版均亮 <span class="val-pill">1.000</span>（纯白纸底）</div></div>
          </div>
        </div>
        <div class="note-box is-warn"><strong>为什么原书会写反？</strong> 因为下方 <code>(4,5] / (3,4] / (2,3] / (1,2]</code> 全部是“主权重 = <code>hf - 下界</code>”，作者惯性照搬到 <code>(5,6]</code>，忘了这一格的右邻居是纯白而不是 <code>hatch_0</code>。</div>`;
    } else if (s === 4) {
      const d = 0.90 * state.atten;
      const r = calcWeightsJS(d, false, false);
      const urpMean = r.mean;
      const bookMean = 1.0 * state.atten;
      deepBody.innerHTML = `
        <div class="code-focus-bar">
          <div class="cf-top"><span class="cf-loc">原书 Built-in · L135-L138 vs URP 14 片元</span><code class="cf-code">half diff = saturate(dot(N, L)) <mark>* atten</mark>;</code></div>
          <div class="cf-map">同一观察点：迎光面 <code>dot(N, L) = 0.90</code>、<code>_Color = (1,1,1,1)</code>、落进阴影 <code>atten = ${state.atten.toFixed(2)}</code>。</div>
        </div>
        <div class="split-2">
          <div class="pix-pair">
            <div class="pix-card is-bad">
              <h4>原书：atten 乘在最后</h4>
              <canvas id="cvBookPatch"></canvas>
              <p>权重停在 <code>hf=6.30</code>（纯白），乘 <code>${state.atten.toFixed(2)}</code> → <strong>均亮 ${bookMean.toFixed(3)} 平涂灰块</strong>（0 根排线）</p>
            </div>
            <div class="pix-card is-ok">
              <h4>URP：atten 乘进 diff</h4>
              <canvas id="cvUrpPatch"></canvas>
              <p><code>diff = ${d.toFixed(2)} → hf = ${r.hf.toFixed(2)}</code><br/><strong>均亮 ${urpMean.toFixed(3)} · 自动交叉密排线</strong></p>
            </div>
          </div>
          <div>
            <div class="code-trace">
              <div class="trace-row"><span class="trace-ln">原因1</span><code class="trace-code">顶点重心插值反例</code><div class="trace-note">低模 3 顶点若 A=纯白、B=<code>(3,4]</code>、C=<code>[0,1]</code>，三角形正中会把不相邻的排线硬混成脏块。</div></div>
              <div class="trace-row"><span class="trace-ln">原因2</span><code class="trace-code">TransformWorldToShadowCoord(posWS)</code><div class="trace-note"><code>posWS</code> 由顶点世界位置插值传进片元，再算出阴影贴图采样坐标给 <code>GetMainLight</code>。</div></div>
            </div>
            <div class="note-box is-ok"><strong>为何 <code>0.419 &gt; 0.300</code> 反倒更像真素描？</strong> 当 <code>atten=0.30</code> 时，人眼判断素描阴影靠的是<strong>密交叉笔触与白纸底纹的对比</strong>，而不是把白纸均匀涂灰（若嫌不够暗，可额外微乘暗部压色系数）。</div>
          </div>
        </div>`;
      renderPixelPatch(document.getElementById('cvBookPatch'), true, state.atten);
      renderPixelPatch(document.getElementById('cvUrpPatch'), false, state.atten);
    } else if (s === 5) {
      deepBody.innerHTML = `
        <div class="code-focus-bar">
          <div class="cf-top"><span class="cf-loc">URP 14 DrawObjectsPass 白名单</span><code class="cf-code">Pass 1: <mark>SRPDefaultUnlit</mark> (Cull Front) → Pass 2: <mark>UniversalForward</mark> (Cull Back)</code></div>
          <div class="cf-map">URP 默认只绘制白名单工牌上的 Pass；旧版 <code>ForwardBase</code> 会被静默跳过。</div>
        </div>
        <div class="svg-box">
          <svg viewBox="0 0 760 156" aria-label="URP 14 白名单 Pass 调度流程图">
            <defs>
              <marker id="arrOk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#34d399"/></marker>
              <marker id="arrBad" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#f87171"/></marker>
              <marker id="arrBlue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#60a5fa"/></marker>
            </defs>
            <rect x="16" y="42" width="150" height="68" rx="8" fill="#13161c" stroke="#3b82f6" stroke-width="1.5"/>
            <text x="91" y="70" text-anchor="middle" fill="#eceff4" font-size="13" font-weight="700">URP 渲染队列</text>
            <text x="91" y="90" text-anchor="middle" fill="#828d9e" font-size="11" font-family="monospace">查 LightMode 白名单</text>

            <line x1="166" y1="60" x2="250" y2="33" stroke="#34d399" stroke-width="2" marker-end="url(#arrOk)"/>
            <rect x="186" y="29" width="42" height="16" rx="3" fill="#090b0e"/>
            <text x="207" y="41" text-anchor="middle" fill="#34d399" font-size="10.5" font-family="monospace">draws</text>
            <rect x="254" y="10" width="222" height="46" rx="7" fill="#13161c" stroke="#34d399" stroke-width="1.5"/>
            <text x="365" y="30" text-anchor="middle" fill="#34d399" font-size="12" font-family="monospace">SRPDefaultUnlit + Cull Front</text>
            <text x="365" y="46" text-anchor="middle" fill="#c2cad6" font-size="11">沿法线外扩画背面纯黑壳</text>

            <line x1="166" y1="78" x2="250" y2="78" stroke="#60a5fa" stroke-width="2" marker-end="url(#arrBlue)"/>
            <rect x="186" y="61" width="42" height="15" rx="3" fill="#090b0e"/>
            <text x="207" y="72" text-anchor="middle" fill="#60a5fa" font-size="10.5" font-family="monospace">draws</text>
            <rect x="254" y="60" width="222" height="42" rx="7" fill="#13161c" stroke="#60a5fa" stroke-width="1.5"/>
            <text x="365" y="79" text-anchor="middle" fill="#60a5fa" font-size="12" font-family="monospace">UniversalForward + Cull Back</text>
            <text x="365" y="95" text-anchor="middle" fill="#c2cad6" font-size="11">逐像素 7 档排线 + 阴影</text>

            <line x1="166" y1="95" x2="250" y2="124" stroke="#f87171" stroke-width="2" stroke-dasharray="4 3" marker-end="url(#arrBad)"/>
            <rect x="183" y="108" width="42" height="16" rx="3" fill="#090b0e"/>
            <text x="204" y="120" text-anchor="middle" fill="#f87171" font-size="10.5" font-family="monospace">skips</text>
            <rect x="254" y="108" width="222" height="38" rx="7" fill="rgba(239,68,68,0.12)" stroke="#f87171" stroke-width="1.5"/>
            <text x="365" y="131" text-anchor="middle" fill="#f87171" font-size="12" font-family="monospace">ForwardBase (旧版工牌被忽略)</text>

            <line x1="476" y1="33" x2="556" y2="62" stroke="#34d399" stroke-width="2" marker-end="url(#arrOk)"/>
            <line x1="476" y1="81" x2="556" y2="81" stroke="#60a5fa" stroke-width="2" marker-end="url(#arrBlue)"/>
            <rect x="494" y="50" width="46" height="17" rx="3" fill="#090b0e" stroke="#252b36"/>
            <text x="517" y="62" text-anchor="middle" fill="#eceff4" font-size="10.5" font-family="monospace">writes</text>
            <rect x="560" y="42" width="182" height="68" rx="8" fill="#13161c" stroke="#353e4d" stroke-width="1.5"/>
            <text x="651" y="70" text-anchor="middle" fill="#eceff4" font-size="13" font-weight="700">屏幕素描成品</text>
            <text x="651" y="90" text-anchor="middle" fill="#828d9e" font-size="11">共享 UnityPerMaterial 保合批</text>
          </svg>
        </div>
        <div class="note-box"><strong>为何不再跨 Shader 用 <code>UsePass</code>？</strong> 原书借用了卡通 Shader 的描边 Pass；在 URP 14 里只要两个 Shader 的 <code>UnityPerMaterial</code> 字段布局不一致，整份 Shader 就会退出 SRP Batcher 加速。完整的额外阴影/深度 Pass 代码与 7 条迁移避坑表见配套笔记 <a href="Chapter14-Hatching.md">Chapter14-Hatching.md</a>。</div>`;
    } else if (s === 6) {
      const r = calcWeightsJS(state.probeDiff, false, false);
      const t012 = [1.0, 0.8, 0.4];
      const t345 = [0.2, 0.1, 0.0];
      const sixSum = t012[0] * r.w[0] + t012[1] * r.w[1] + t012[2] * r.w[2] + t345[0] * r.w[3] + t345[1] * r.w[4] + t345[2] * r.w[5] + r.white;
      const dotA = t012[0] * r.w[0] + t012[1] * r.w[1] + t012[2] * r.w[2];
      const dotB = t345[0] * r.w[3] + t345[1] * r.w[4] + t345[2] * r.w[5];
      const packSum = dotA + dotB + r.white;
      const renderS6Inner = (diffVal) => {
        const nr = calcWeightsJS(diffVal, false, false);
        const sSum = t012[0] * nr.w[0] + t012[1] * nr.w[1] + t012[2] * nr.w[2] + t345[0] * nr.w[3] + t345[1] * nr.w[4] + t345[2] * nr.w[5] + nr.white;
        const dA = t012[0] * nr.w[0] + t012[1] * nr.w[1] + t012[2] * nr.w[2];
        const dB = t345[0] * nr.w[3] + t345[1] * nr.w[4] + t345[2] * nr.w[5];
        const pSum = dA + dB + nr.white;
        return { nr, sSum, dA, dB, pSum };
      };
      deepBody.innerHTML = `
        <div class="code-focus-bar">
          <div class="cf-top"><span class="cf-loc">进阶优化 · 通道打包等价式</span><code class="cf-code">gray = <mark>dot(hatch012.rgb, hatchWeights0)</mark> + <mark>dot(hatch345.rgb, hatchWeights1)</mark> + whiteWeight;</code></div>
          <div class="cf-map">因纯白 <code>whiteColor = (1,1,1,1) * whiteWeight</code> 三通道都是 <code>1</code>，单亮度通道下退化为 <code>+ whiteWeight</code>。</div>
        </div>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
          <label class="ctrl">试算亮度 diff <input id="slProbeDiff6" type="range" min="0" max="1" step="0.01" value="${state.probeDiff.toFixed(2)}" /><output id="outProbeDiff6">${state.probeDiff.toFixed(2)}</output></label>
          <span class="val-pill">像素样例：hatch012=(1.0, 0.8, 0.4) · hatch345=(0.2, 0.1, 0.0)</span>
        </div>
        <div class="split-2">
          <div class="svg-box">
            <svg viewBox="0 0 460 144" aria-label="6 张灰度图打包进 2 张 RGB 贴图示意图">
              <defs><marker id="arrPack" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#60a5fa"/></marker></defs>
              <g font-family="monospace" font-size="11" fill="#c2cad6">
                <rect x="12" y="10" width="90" height="18" rx="3" fill="#13161c" stroke="#353e4d"/><text x="57" y="23" text-anchor="middle">hatch_0 (1.0)</text>
                <rect x="12" y="31" width="90" height="18" rx="3" fill="#13161c" stroke="#353e4d"/><text x="57" y="44" text-anchor="middle">hatch_1 (0.8)</text>
                <rect x="12" y="52" width="90" height="18" rx="3" fill="#13161c" stroke="#353e4d"/><text x="57" y="65" text-anchor="middle">hatch_2 (0.4)</text>
                <rect x="12" y="77" width="90" height="18" rx="3" fill="#13161c" stroke="#353e4d"/><text x="57" y="90" text-anchor="middle">hatch_3 (0.2)</text>
                <rect x="12" y="98" width="90" height="18" rx="3" fill="#13161c" stroke="#353e4d"/><text x="57" y="111" text-anchor="middle">hatch_4 (0.1)</text>
                <rect x="12" y="119" width="90" height="18" rx="3" fill="#13161c" stroke="#353e4d"/><text x="57" y="132" text-anchor="middle">hatch_5 (0.0)</text>
              </g>
              <line x1="104" y1="40" x2="180" y2="40" stroke="#60a5fa" stroke-width="2" marker-end="url(#arrPack)"/>
              <line x1="104" y1="107" x2="180" y2="107" stroke="#60a5fa" stroke-width="2" marker-end="url(#arrPack)"/>
              <text x="142" y="32" text-anchor="middle" fill="#60a5fa" font-size="10.5" font-family="monospace">packs</text>
              <text x="142" y="99" text-anchor="middle" fill="#60a5fa" font-size="10.5" font-family="monospace">packs</text>
              <rect x="184" y="16" width="136" height="48" rx="6" fill="#13161c" stroke="#3b82f6" stroke-width="1.5"/>
              <text x="252" y="36" text-anchor="middle" fill="#eceff4" font-size="12" font-family="monospace">hatch012.rgb</text>
              <text x="252" y="54" text-anchor="middle" fill="#828d9e" font-size="10.5" font-family="monospace">R=1.0 G=0.8 B=0.4</text>
              <rect x="184" y="83" width="136" height="48" rx="6" fill="#13161c" stroke="#3b82f6" stroke-width="1.5"/>
              <text x="252" y="103" text-anchor="middle" fill="#eceff4" font-size="12" font-family="monospace">hatch345.rgb</text>
              <text x="252" y="121" text-anchor="middle" fill="#828d9e" font-size="10.5" font-family="monospace">R=0.2 G=0.1 B=0.0</text>
              <line x1="322" y1="40" x2="366" y2="68" stroke="#34d399" stroke-width="2"/>
              <line x1="322" y1="107" x2="366" y2="78" stroke="#34d399" stroke-width="2"/>
              <rect x="366" y="48" width="82" height="50" rx="6" fill="rgba(52,211,153,0.14)" stroke="#34d399" stroke-width="1.5"/>
              <text x="407" y="70" text-anchor="middle" fill="#34d399" font-size="12" font-family="monospace">dot() +</text>
              <text x="407" y="88" id="s6SvgResult" text-anchor="middle" fill="#eceff4" font-size="12" font-family="monospace">${packSum.toFixed(3)}</text>
            </svg>
          </div>
          <div class="code-trace" id="s6TraceBox">
            <div class="trace-row"><span class="trace-ln">6 次</span><code class="trace-code">t0*${r.w[0].toFixed(2)} + t1*${r.w[1].toFixed(2)} + t2*${r.w[2].toFixed(2)} + t3*${r.w[3].toFixed(2)} + t4*${r.w[4].toFixed(2)} + t5*${r.w[5].toFixed(2)} + ${r.white.toFixed(2)}</code><div class="trace-note">逐张采样总和 = <span class="val-pill">${sixSum.toFixed(3)}</span></div></div>
            <div class="trace-row"><span class="trace-ln">2 次</span><code class="trace-code">dot(hatch012, hatchWeights0) = ${dotA.toFixed(3)} · dot(hatch345, hatchWeights1) = ${dotB.toFixed(3)}</code><div class="trace-note">加 <code>whiteWeight=${r.white.toFixed(2)}</code> = <span class="val-pill val-ok">${packSum.toFixed(3)}（完全相等，采样 -67%）</span></div></div>
          </div>
        </div>`;
      // Update only SVG readout & trace box so the range input stays focused during drag
      document.getElementById('slProbeDiff6').addEventListener('input', (e) => {
        state.probeDiff = Number(e.target.value);
        const { nr, sSum, dA, dB, pSum } = renderS6Inner(state.probeDiff);
        document.getElementById('outProbeDiff6').textContent = state.probeDiff.toFixed(2);
        document.getElementById('s6SvgResult').textContent = pSum.toFixed(3);
        document.getElementById('s6TraceBox').innerHTML = `
          <div class="trace-row"><span class="trace-ln">6 次</span><code class="trace-code">t0*${nr.w[0].toFixed(2)} + t1*${nr.w[1].toFixed(2)} + t2*${nr.w[2].toFixed(2)} + t3*${nr.w[3].toFixed(2)} + t4*${nr.w[4].toFixed(2)} + t5*${nr.w[5].toFixed(2)} + ${nr.white.toFixed(2)}</code><div class="trace-note">逐张采样总和 = <span class="val-pill">${sSum.toFixed(3)}</span></div></div>
          <div class="trace-row"><span class="trace-ln">2 次</span><code class="trace-code">dot(hatch012, hatchWeights0) = ${dA.toFixed(3)} · dot(hatch345, hatchWeights1) = ${dB.toFixed(3)}</code><div class="trace-note">加 <code>whiteWeight=${nr.white.toFixed(2)}</code> = <span class="val-pill val-ok">${pSum.toFixed(3)}（完全相等，采样 -67%）</span></div></div>`;
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Wire Step Tabs, Nav, Toolbar Controls & Render Loop
  // ---------------------------------------------------------------------------
  const tabBtns = Array.from(document.querySelectorAll('[data-w3dstep]'));
  const modelBtns = Array.from(document.querySelectorAll('[data-model]'));
  const btnPrev = document.getElementById('w3dPrev');
  const btnNext = document.getElementById('w3dNext');
  const slLight = document.getElementById('sl3dLightAz');
  const outLight = document.getElementById('out3dLightAz');
  const slTile = document.getElementById('sl3dTile');
  const outTile = document.getElementById('out3dTile');

  function syncSliders() {
    slLight.value = String(state.lightAz);
    outLight.textContent = `${state.lightAz}°`;
    slTile.value = String(state.tile);
    outTile.textContent = String(state.tile);
  }

  function refreshAll() {
    tabBtns.forEach(b => {
      const act = Number(b.dataset.w3dstep) === state.step;
      b.classList.toggle('is-active', act);
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    modelBtns.forEach(b => b.classList.toggle('is-active', b.dataset.model === state.model));
    btnPrev.disabled = state.step === 1;
    btnNext.disabled = state.step === 6;
    btnNext.textContent = state.step === 6 ? '已看完 6/6 ✓' : '下一步 →';
    renderRightPanel();
    applySceneState();
    renderDeepDive();
  }

  tabBtns.forEach(b => b.addEventListener('click', () => {
    state.step = Number(b.dataset.w3dstep);
    if (state.step === 4) state.model = 'box';
    if (state.step === 6 && Math.abs(state.probeDiff - 0.78) < 0.005) state.probeDiff = 0.50;
    refreshAll();
  }));
  btnPrev.addEventListener('click', () => { if (state.step > 1) { state.step--; refreshAll(); } });
  btnNext.addEventListener('click', () => { if (state.step < 6) { state.step++; refreshAll(); } });
  modelBtns.forEach(b => b.addEventListener('click', () => { state.model = b.dataset.model; refreshAll(); }));

  slLight.addEventListener('input', (e) => {
    state.lightAz = Number(e.target.value);
    outLight.textContent = `${state.lightAz}°`;
    applySceneState();
  });
  slTile.addEventListener('input', (e) => {
    state.tile = Number(e.target.value);
    outTile.textContent = String(state.tile);
    if (state.step === 1 && state.s1Mode === 'coarse' && state.tile > 1) state.s1Mode = 'ok';
    refreshAll();
  });

  window.addEventListener('resize', () => {
    const w = Math.max(280, vp.clientWidth || 640);
    const h = Math.max(260, vp.clientHeight || 440);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    renderOnce();
  });

  let rafId = 0;
  function animate() {
    rafId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  syncSliders();
  refreshAll();
  animate();
  window.__hatchCleanup = () => cancelAnimationFrame(rafId);
})();

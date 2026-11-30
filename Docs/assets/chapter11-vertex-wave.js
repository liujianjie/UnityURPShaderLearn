(() => {
  "use strict";

  const STEPS = ["swing", "wave", "uv", "shadow"];
  const PRESETS = {
    study: { frequency: Math.PI / 2, magnitude: 0.5, invWave: Math.PI / 2, speed: 0.25 },
    material: { frequency: 5.94, magnitude: 1.24, invWave: 5.63, speed: 0.8 }
  };
  const STAGE_TITLES = {
    swing: "俯看河面：盯住黄点 A 怎样左右摇",
    wave: "俯看河面：同一秒里 A、B、C 错开扭成波浪",
    uv: "左边看动态河面，右边看原图取色位置",
    shadow: "双层对比：水面与地面阴影能不能对上"
  };

  const COLORS = {
    amber: "#ffc86b",
    sky: "#7ec8ff",
    pink: "#ff7eb3",
    mint: "#7de8be",
    sea: "#0f2e2a",
    seaDeep: "#0a221f",
    grid: "rgba(180, 230, 210, 0.24)",
    rest: "rgba(195, 224, 212, 0.55)",
    warn: "#ff7b61"
  };

  const COLS = 8;
  const ROWS = 18;
  const X_MIN = -1.2;
  const X_MAX = 1.2;
  const Z_MIN = -0.5;
  const Z_MAX = 2.5;
  const BAND_V = 0.75;

  const grid = Array.from({ length: ROWS + 1 }, (_, row) =>
    Array.from({ length: COLS + 1 }, (_, col) => {
      const u = col / COLS;
      const v = row / ROWS;
      return {
        x: X_MIN + (X_MAX - X_MIN) * u,
        y: 0,
        z: Z_MIN + (Z_MAX - Z_MIN) * v,
        u,
        v
      };
    })
  );

  const POINTS = [
    { id: "A", x: 0, y: 0, z: 0, color: COLORS.amber },
    { id: "B", x: 0, y: 0, z: 1, color: COLORS.sky },
    { id: "C", x: 0, y: 0, z: 2, color: COLORS.pink }
  ];

  const state = {
    step: "swing",
    preset: "study",
    time: 1.0,
    playing: false,
    frequency: PRESETS.study.frequency,
    magnitude: PRESETS.study.magnitude,
    invWave: PRESETS.study.invWave,
    speed: PRESETS.study.speed,
    usePositionTerm: true,
    uvWaveOn: true,
    uvScrollOn: true,
    baseV: 0.5,
    shadowSyncOn: true
  };

  const byId = id => document.getElementById(id);
  const mainCanvas = byId("main-canvas");
  const waveCanvas = byId("wave-canvas");
  const sourceImg = byId("water-tex-img");

  let rafId = null;
  let lastFrameMs = 0;
  let markedTexture = null;
  let texturePattern = null;

  function buildMarkedTexture() {
    const canvas = document.createElement("canvas");
    const width = 256;
    const height = 512;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    if (sourceImg.complete && sourceImg.naturalWidth > 0) {
      ctx.drawImage(sourceImg, 0, 0, width, height);
      ctx.fillStyle = "rgba(18, 72, 66, 0.22)";
      ctx.fillRect(0, 0, width, height);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, "#5e978f");
      grad.addColorStop(0.5, "#74aba2");
      grad.addColorStop(1, "#5e978f");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = "rgba(230, 250, 245, 0.45)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 42; i++) {
        const sx = ((i * 53) % (width - 20)) + 10;
        const sy = (i * 37) % height;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, sy + 26);
        ctx.stroke();
      }
    }

    // Draw a visible pink foam band at V = 0.75 (image Y = (1 - 0.75) * height)
    const bandY = (1 - BAND_V) * height;
    const bandHalf = 16;
    ctx.fillStyle = "rgba(255, 126, 179, 0.52)";
    ctx.fillRect(0, bandY - bandHalf, width, bandHalf * 2);
    ctx.strokeStyle = "#ffd6e8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, bandY);
    ctx.lineTo(width, bandY);
    ctx.stroke();

    markedTexture = canvas;
    texturePattern = null;
  }

  function cleanZero(num) {
    return Math.abs(num) < 0.004 ? 0 : num;
  }

  function fmt(num, digits = 2) {
    return cleanZero(num).toFixed(digits);
  }

  function fmtSigned(num, digits = 2) {
    const val = cleanZero(num);
    return (val > 0 ? "+" : "") + val.toFixed(digits);
  }

  function fmtAngle(rad) {
    const quarter = Math.round(rad / (Math.PI / 2));
    if (Math.abs(rad - quarter * Math.PI / 2) < 0.015) {
      if (quarter === 0) return "0";
      if (quarter === 1) return "π/2";
      if (quarter === 2) return "π";
      if (quarter === 3) return "3π/2";
      if (quarter === 4) return "2π";
      if (quarter === 5) return "5π/2";
      if (quarter === 6) return "3π";
      if (quarter % 2 === 0) return (quarter / 2) + "π";
      return quarter + "π/2";
    }
    return fmt(rad);
  }

  function wrapRepeat(v) {
    const out = v - Math.floor(v);
    return Math.abs(out - 1) < 1e-6 || Math.abs(out) < 1e-6 ? 0 : out;
  }

  function effectiveInvWave() {
    if (state.step === "swing") return 0;
    if (state.step === "wave" && !state.usePositionTerm) return 0;
    return state.invWave;
  }

  function effectiveMagnitude() {
    if (state.step === "uv" && !state.uvWaveOn) return 0;
    return state.magnitude;
  }

  function effectiveSpeed() {
    if (state.step === "uv" && !state.uvScrollOn) return 0;
    return state.speed;
  }

  function calcAngle(vertex, t, invWave = effectiveInvWave()) {
    return state.frequency * t + (vertex.x + vertex.y + vertex.z) * invWave;
  }

  function calcOffset(vertex, t, mag = effectiveMagnitude(), invWave = effectiveInvWave()) {
    return Math.sin(calcAngle(vertex, t, invWave)) * mag;
  }

  function prepareCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    return { ctx, width: rect.width, height: rect.height };
  }

  function tracePolyline(ctx, pts, close = false) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (close) ctx.closePath();
  }

  function meshRim(nodes) {
    return [
      ...nodes[0],
      ...nodes.slice(1).map(row => row[COLS]),
      ...nodes[ROWS].slice(0, COLS).reverse(),
      ...nodes.slice(1, ROWS).reverse().map(row => row[0])
    ];
  }

  function fillTexturedMesh(ctx, nodes, vShift) {
    if (!markedTexture) buildMarkedTexture();
    if (!texturePattern) texturePattern = ctx.createPattern(markedTexture, "repeat");
    ctx.fillStyle = texturePattern;
    const tw = markedTexture.width;
    const th = markedTexture.height;

    function drawTri(a, b, c) {
      const du = (b.u - a.u) * tw;
      const dv = (a.v - c.v) * th;
      if (Math.abs(du) < 1e-4 || Math.abs(dv) < 1e-4) return;
      const mA = (b.x - a.x) / du;
      const mB = (b.y - a.y) / du;
      const mC = (c.x - a.x) / dv;
      const mD = (c.y - a.y) / dv;
      const imgX = a.u * tw;
      const imgY = (1 - a.v - vShift) * th;
      texturePattern.setTransform(
        new DOMMatrix([
          mA, mB, mC, mD,
          a.x - mA * imgX - mC * imgY,
          a.y - mB * imgX - mD * imgY
        ])
      );
      tracePolyline(ctx, [a, b, c], true);
      ctx.fill();
    }

    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const a = nodes[row][col];
        const b = nodes[row][col + 1];
        const c = nodes[row + 1][col];
        const d = nodes[row + 1][col + 1];
        drawTri(a, b, c);
        drawTri(d, c, b);
      }
    }
  }

  function fillSolidMesh(ctx, nodes, fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const a = nodes[row][col];
        const b = nodes[row][col + 1];
        const c = nodes[row + 1][col];
        const d = nodes[row + 1][col + 1];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(d.x, d.y);
        ctx.lineTo(c.x, c.y);
        ctx.closePath();
      }
    }
    ctx.fill();
  }

  function strokeGrid(ctx, nodes, strokeColor, rimColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1;
    for (let r = 0; r <= ROWS; r += 2) {
      tracePolyline(ctx, nodes[r]);
      ctx.stroke();
    }
    for (let c = 0; c <= COLS; c += 2) {
      tracePolyline(ctx, nodes.map(row => row[c]));
      ctx.stroke();
    }
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 2;
    tracePolyline(ctx, meshRim(nodes), true);
    ctx.stroke();
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, lineWidth = 2.6) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const dist = Math.hypot(x2 - x1, y2 - y1);
    if (dist > 10) {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - 9 * Math.cos(ang - 0.45), y2 - 9 * Math.sin(ang - 0.45));
      ctx.lineTo(x2 - 9 * Math.cos(ang + 0.45), y2 - 9 * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawDot(ctx, x, y, fill, stroke, radius = 5.5) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function drawLabel(ctx, text, x, y, color, align = "left") {
    ctx.font = '700 12.5px "Cascadia Mono", "Microsoft YaHei UI", monospace';
    ctx.textAlign = align;
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0a221f";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.textAlign = "left";
  }

  function drawSubtleBackdrop(ctx, width, height) {
    ctx.strokeStyle = "rgba(145, 200, 178, 0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 24; x < width; x += 24) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = 24; y < height; y += 24) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
  }

  function drawTopDownAxes(ctx, x, y) {
    ctx.font = '600 11px "Cascadia Mono", Consolas, monospace';
    drawArrow(ctx, x, y, x + 38, y, "#9ec2b2", 1.4);
    ctx.fillStyle = "#b8d6c8";
    ctx.fillText("+X (左右摆)", x + 42, y + 4);
    drawArrow(ctx, x, y, x, y - 34, "#9ec2b2", 1.4);
    ctx.fillText("+Z (沿河道)", x - 6, y - 40);
  }

  function drawSwingOrWave(ctx, width, height) {
    drawSubtleBackdrop(ctx, width, height);
    const padX = 44;
    const padTop = 30;
    const padBottom = 38;
    const spanX = (X_MAX - X_MIN) + 2 * Math.max(state.magnitude, 1.25);
    const spanZ = Z_MAX - Z_MIN;
    const scale = Math.min((width - padX * 2) / spanX, (height - padTop - padBottom) / spanZ);
    const centerX = width / 2;
    const originY = height - padBottom - (0 - Z_MIN) * scale;

    const project = (mx, mz) => ({
      x: centerX + mx * scale,
      y: originY - mz * scale
    });

    const restNodes = grid.map(row => row.map(v => ({ ...project(v.x, v.z), u: v.u, v: v.v })));
    const curNodes = grid.map(row =>
      row.map(v => ({ ...project(v.x + calcOffset(v, state.time), v.z), u: v.u, v: v.v }))
    );

    // Water body fill
    const waterGrad = ctx.createLinearGradient(0, padTop, 0, height - padBottom);
    waterGrad.addColorStop(0, "rgba(38, 126, 114, 0.72)");
    waterGrad.addColorStop(0.5, "rgba(56, 154, 136, 0.78)");
    waterGrad.addColorStop(1, "rgba(34, 112, 102, 0.72)");
    fillSolidMesh(ctx, curNodes, waterGrad);
    strokeGrid(ctx, curNodes, COLORS.grid, COLORS.mint);

    // Original dashed outline
    ctx.strokeStyle = COLORS.rest;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    tracePolyline(ctx, meshRim(restNodes), true);
    ctx.stroke();

    // Center axis x = 0 dashed reference
    const axisStart = project(0, Z_MIN);
    const axisEnd = project(0, Z_MAX);
    ctx.beginPath();
    ctx.moveTo(axisStart.x, axisStart.y);
    ctx.lineTo(axisEnd.x, axisEnd.y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (state.step === "swing") {
      const aPt = POINTS[0];
      const dx = calcOffset(aPt, state.time);
      const p0 = project(0, 0);
      const p1 = project(dx, 0);

      // Horizontal X ruler right below point A
      const rulerY = p0.y + 34;
      const ticks = [-1, -0.5, 0, 0.5, 1];
      ctx.strokeStyle = "rgba(255, 200, 107, 0.45)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(project(-1.2, 0).x, rulerY);
      ctx.lineTo(project(1.2, 0).x, rulerY);
      ctx.stroke();
      ctx.font = '600 11px "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = "center";
      for (const tk of ticks) {
        const tx = project(tk, 0).x;
        ctx.beginPath();
        ctx.moveTo(tx, rulerY - 4);
        ctx.lineTo(tx, rulerY + 4);
        ctx.stroke();
        ctx.fillStyle = tk === 0 ? "#ffffff" : "#cde2d8";
        ctx.fillText(tk === 0 ? "0" : fmtSigned(tk, 1), tx, rulerY + 16);
      }
      ctx.textAlign = "left";

      drawArrow(ctx, p0.x, p0.y, p1.x, p1.y, COLORS.amber, 3);
      drawDot(ctx, p0.x, p0.y, COLORS.sea, "#ffffff", 5.5);
      drawDot(ctx, p1.x, p1.y, COLORS.amber, "#112b26", 6.5);
      drawLabel(ctx, "A 原位", p0.x, p0.y - 12, "#e8f4ee", "center");
      drawLabel(ctx, "offset.x = " + fmtSigned(dx), p1.x, p1.y + 21, COLORS.amber, "center");
    } else {
      // Step 2: highlight deformed centerline spine + A, B, C
      const midCol = COLS / 2;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.6;
      tracePolyline(ctx, curNodes.map(row => row[midCol]));
      ctx.stroke();

      for (const pt of POINTS) {
        const dx = calcOffset(pt, state.time);
        const p0 = project(0, pt.z);
        const p1 = project(dx, pt.z);
        drawArrow(ctx, p0.x, p0.y, p1.x, p1.y, pt.color, 2.8);
        drawDot(ctx, p0.x, p0.y, COLORS.sea, "#ffffff", 4.5);
        drawDot(ctx, p1.x, p1.y, pt.color, "#0e2925", 6);
        const side = dx >= -0.02 ? 12 : -12;
        const align = dx >= -0.02 ? "left" : "right";
        drawLabel(ctx, pt.id + " (" + fmtSigned(dx) + ")", p1.x + side, p1.y + 4, pt.color, align);
      }
    }

    drawTopDownAxes(ctx, 18, height - 16);
  }

  function drawUvStage(ctx, width, height) {
    drawSubtleBackdrop(ctx, width, height);
    const splitX = Math.round(width * 0.62);

    // Divider between mesh view and source texture view
    ctx.strokeStyle = "#274f48";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(splitX, 12);
    ctx.lineTo(splitX, height - 12);
    ctx.stroke();

    // --- Left: textured moving river ---
    const padTop = 34;
    const padBottom = 30;
    const spanX = (X_MAX - X_MIN) + 2 * Math.max(state.magnitude, 1.25);
    const spanZ = Z_MAX - Z_MIN;
    const scale = Math.min((splitX - 36) / spanX, (height - padTop - padBottom) / spanZ);
    const centerX = splitX / 2;
    const originY = height - padBottom - (0 - Z_MIN) * scale;
    const project = (mx, mz) => ({ x: centerX + mx * scale, y: originY - mz * scale });

    const vShift = wrapRepeat(state.time * effectiveSpeed());
    const restNodes = grid.map(row => row.map(v => ({ ...project(v.x, v.z), u: v.u, v: v.v })));
    const curNodes = grid.map(row =>
      row.map(v => ({ ...project(v.x + calcOffset(v, state.time), v.z), u: v.u, v: v.v }))
    );

    fillTexturedMesh(ctx, curNodes, vShift);
    strokeGrid(ctx, curNodes, "rgba(18, 56, 50, 0.25)", COLORS.mint);

    ctx.strokeStyle = COLORS.rest;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    tracePolyline(ctx, meshRim(restNodes), true);
    ctx.stroke();
    ctx.setLineDash([]);

    // Bottom V=0 and Top V=1 labels on river
    const botPt = project(0, Z_MIN);
    const topPt = project(0, Z_MAX);
    drawLabel(ctx, "河底 V = 0", botPt.x, botPt.y + 18, "#cbe1d6", "center");
    drawLabel(ctx, "河顶 V = 1", topPt.x, topPt.y - 10, "#cbe1d6", "center");

    // Point P on river surface (u = 0.5, v = state.baseV)
    const pZ = Z_MIN + (Z_MAX - Z_MIN) * state.baseV;
    const pDx = calcOffset({ x: 0, y: 0, z: pZ }, state.time);
    const pPos = project(pDx, pZ);
    drawDot(ctx, pPos.x, pPos.y, COLORS.amber, "#112b26", 6.5);
    const pLabel = width < 460 ? "P" : "P (原V=" + fmt(state.baseV) + ")";
    drawLabel(ctx, pLabel, pPos.x + 11, pPos.y + 4, COLORS.amber, "left");

    // --- Right: source texture V-ruler window ---
    if (!markedTexture) buildMarkedTexture();
    const rightAreaW = width - splitX;
    const texH = height - 68;
    const texW = Math.min(Math.round(texH * 0.5), Math.max(46, rightAreaW - 64));
    const texX = splitX + Math.round((rightAreaW - texW) / 2) + 16;
    const texY = 38;

    drawLabel(ctx, "原图 _MainTex", texX + texW / 2, 22, "#d8ebe1", "center");
    ctx.drawImage(markedTexture, texX, texY, texW, texH);
    ctx.strokeStyle = "#88b4a4";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(texX, texY, texW, texH);

    // V ticks on left of source texture
    ctx.font = '600 11px "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = "right";
    for (const tv of [0, 0.25, 0.5, 0.75, 1]) {
      const ty = texY + (1 - tv) * texH;
      ctx.strokeStyle = tv === BAND_V ? COLORS.pink : "#6a8e80";
      ctx.lineWidth = tv === BAND_V ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(texX - 6, ty);
      ctx.lineTo(texX, ty);
      ctx.stroke();
      ctx.fillStyle = tv === BAND_V ? COLORS.pink : "#bfd7cb";
      ctx.fillText(fmt(tv), texX - 9, ty + 4);
    }
    ctx.textAlign = "left";

    // Marker for raw V vs wrapped sample V
    const rawV = state.baseV + state.time * effectiveSpeed();
    const wrappedV = wrapRepeat(rawV);
    const basePy = texY + (1 - state.baseV) * texH;
    const samplePy = texY + (1 - wrappedV) * texH;
    const centerTexX = texX + texW / 2;

    // Hollow circle at original baseV
    drawDot(ctx, centerTexX, basePy, COLORS.sea, "#ffffff", 4.5);

    // Connect baseV to sampleV
    if (rawV > 1.001) {
      // Wrapped around top -> bottom
      ctx.strokeStyle = COLORS.amber;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(centerTexX, basePy);
      ctx.lineTo(centerTexX, texY);
      ctx.lineTo(texX + texW + 14, texY);
      ctx.lineTo(texX + texW + 14, texY + texH);
      ctx.lineTo(centerTexX, texY + texH);
      ctx.lineTo(centerTexX, samplePy);
      ctx.stroke();
      ctx.setLineDash([]);
      drawLabel(ctx, "Repeat", texX + texW + 6, texY + texH / 2, COLORS.amber, "left");
    } else if (Math.abs(samplePy - basePy) > 3) {
      drawArrow(ctx, centerTexX, basePy, centerTexX, samplePy, COLORS.amber, 2.2);
    }

    drawDot(ctx, centerTexX, samplePy, COLORS.amber, "#112b26", 6);
    drawLabel(ctx, "P 取色 V=" + fmt(wrappedV), texX + texW / 2, height - 10, COLORS.amber, "center");
  }

  function drawShadowStage(ctx, width, height) {
    drawSubtleBackdrop(ctx, width, height);
    const depthTilt = 0.30;
    const shearX = 0.22;
    const layerGap = 1.32;
    const spanX = (X_MAX - X_MIN) + shearX * (Z_MAX - Z_MIN) + 2 * Math.max(state.magnitude, 1.25);
    const spanY = depthTilt * (Z_MAX - Z_MIN) + layerGap;
    const scale = Math.min((width - 56) / spanX, (height - 76) / spanY);
    const centerX = width / 2 - shearX * 0.5 * scale;
    const waterBaseY = height * 0.31;
    const groundBaseY = waterBaseY + layerGap * scale;

    const projWater = (mx, mz) => ({
      x: centerX + (mx + shearX * (mz - 1)) * scale,
      y: waterBaseY - depthTilt * (mz - 1) * scale
    });
    const projGround = (mx, mz) => ({
      x: centerX + (mx + shearX * (mz - 1)) * scale,
      y: groundBaseY - depthTilt * (mz - 1) * scale
    });

    const waterNodes = grid.map(row =>
      row.map(v => ({ ...projWater(v.x + calcOffset(v, state.time), v.z), u: v.u, v: v.v }))
    );
    const restGroundNodes = grid.map(row =>
      row.map(v => ({ ...projGround(v.x, v.z), u: v.u, v: v.v }))
    );
    const shadowNodes = state.shadowSyncOn
      ? grid.map(row => row.map(v => ({ ...projGround(v.x + calcOffset(v, state.time), v.z), u: v.u, v: v.v })))
      : restGroundNodes;

    // Ground floor plane
    const floorCorners = [
      projGround(X_MIN - 1.3, Z_MIN - 0.35),
      projGround(X_MAX + 1.3, Z_MIN - 0.35),
      projGround(X_MAX + 1.3, Z_MAX + 0.35),
      projGround(X_MIN - 1.3, Z_MAX + 0.35)
    ];
    ctx.fillStyle = "rgba(182, 208, 198, 0.14)";
    tracePolyline(ctx, floorCorners, true);
    ctx.fill();
    ctx.strokeStyle = "rgba(182, 208, 198, 0.32)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Cast shadow silhouette
    fillSolidMesh(ctx, shadowNodes, "rgba(6, 18, 16, 0.72)");
    ctx.strokeStyle = state.shadowSyncOn ? "#92b8aa" : COLORS.warn;
    ctx.lineWidth = 2;
    tracePolyline(ctx, meshRim(shadowNodes), true);
    ctx.stroke();

    // Vertical light rays from water A, B, C straight down to ground
    for (const pt of POINTS) {
      const dx = calcOffset(pt, state.time);
      const wPt = projWater(dx, pt.z);
      const hitGround = projGround(dx, pt.z);
      const shPt = projGround(state.shadowSyncOn ? dx : 0, pt.z);

      ctx.strokeStyle = "rgba(255, 200, 107, 0.45)";
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(wPt.x, wPt.y);
      ctx.lineTo(hitGround.x, hitGround.y);
      ctx.stroke();
      ctx.setLineDash([]);

      if (!state.shadowSyncOn && Math.abs(dx) > 0.02) {
        drawArrow(ctx, shPt.x, shPt.y, hitGround.x, hitGround.y, COLORS.warn, 2.2);
      }
      drawDot(ctx, shPt.x, shPt.y, state.shadowSyncOn ? pt.color : COLORS.warn, "#0a1e1b", 4.5);
      const lblY = !state.shadowSyncOn && Math.abs(dx) > 0.02 ? shPt.y - 10 : shPt.y + 4;
      const lblX = !state.shadowSyncOn && Math.abs(dx) > 0.02 ? shPt.x : shPt.x - 12;
      const lblAlign = !state.shadowSyncOn && Math.abs(dx) > 0.02 ? "center" : "right";
      drawLabel(ctx, pt.id + "'", lblX, lblY, state.shadowSyncOn ? pt.color : COLORS.warn, lblAlign);
    }

    // Upper water mesh
    const waterGrad = ctx.createLinearGradient(0, waterBaseY - 60, 0, waterBaseY + 60);
    waterGrad.addColorStop(0, "rgba(44, 140, 126, 0.78)");
    waterGrad.addColorStop(1, "rgba(72, 174, 152, 0.84)");
    fillSolidMesh(ctx, waterNodes, waterGrad);
    strokeGrid(ctx, waterNodes, COLORS.grid, COLORS.mint);

    for (const pt of POINTS) {
      const dx = calcOffset(pt, state.time);
      const wPt = projWater(dx, pt.z);
      drawDot(ctx, wPt.x, wPt.y, pt.color, "#0f2e2a", 5.5);
      drawLabel(ctx, pt.id, wPt.x + 9, wPt.y - 6, pt.color);
    }

    drawLabel(ctx, "上层：相机看到的水面", 16, 24, "#cfe6db");
    drawLabel(ctx, "下层：灯光投出的地面阴影", 16, height - 14, state.shadowSyncOn ? "#9ec4b5" : COLORS.warn);
  }

  function drawWaveChart() {
    const box = byId("wave-box");
    const showChart = state.step === "swing" || state.step === "wave";
    box.hidden = !showChart;
    if (!showChart) return;

    const surface = prepareCanvas(waveCanvas);
    if (!surface) return;
    const { ctx, width, height } = surface;
    const left = 44;
    const right = width - 18;
    const top = 16;
    const bottom = height - 22;
    const midY = (top + bottom) / 2;

    if (state.step === "swing") {
      const maxAmp = Math.max(state.magnitude, 0.5);
      const xAt = t => left + (right - left) * (t / 4);
      const yAt = val => midY - (val / maxAmp) * (midY - top);

      // Horizontal guides
      ctx.font = '600 10.5px "Cascadia Mono", Consolas, monospace';
      for (const val of [-maxAmp, 0, maxAmp]) {
        const yy = yAt(val);
        ctx.strokeStyle = val === 0 ? "#466e61" : "#22443d";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(left, yy);
        ctx.lineTo(right, yy);
        ctx.stroke();
        ctx.fillStyle = "#9ec0b2";
        ctx.fillText(val === 0 ? "0" : fmtSigned(val), 4, yy + 3);
      }

      // Time labels
      ctx.textAlign = "center";
      for (let t = 0; t <= 4; t++) {
        ctx.fillStyle = "#9ec0b2";
        ctx.fillText(t + "s", xAt(t), height - 5);
      }
      ctx.textAlign = "left";

      // Sine curve over time
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        const t = (4 * i) / 200;
        const val = Math.sin(state.frequency * t) * state.magnitude;
        if (i === 0) ctx.moveTo(xAt(t), yAt(val));
        else ctx.lineTo(xAt(t), yAt(val));
      }
      ctx.strokeStyle = COLORS.amber;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Current time cursor + dot
      const curX = xAt(state.time);
      const curVal = calcOffset(POINTS[0], state.time);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(curX, top - 4);
      ctx.lineTo(curX, bottom + 2);
      ctx.stroke();
      drawDot(ctx, curX, yAt(curVal), COLORS.amber, "#0a221f", 5.5);

      byId("wave-title").textContent = "点 A 的横向位移 offset.x 随时间的变化";
      byId("wave-readout").textContent = "t=" + fmt(state.time) + "s → offset.x=" + fmtSigned(curVal);
    } else {
      // Step 2: ONE shared sin(angle) curve with A, B, C placed on it
      const invW = effectiveInvWave();
      const angles = POINTS.map(pt => calcAngle(pt, state.time, invW));
      const minAng = Math.min(...angles);
      const maxAng = Math.max(...angles);
      const useFixedStudyWindow = maxAng <= 3.05 * Math.PI && minAng >= -0.05;
      const winMin = useFixedStudyWindow ? 0 : Math.floor((minAng - 0.6) / (Math.PI / 2)) * (Math.PI / 2);
      const winMax = useFixedStudyWindow ? 3 * Math.PI : Math.max(winMin + 3 * Math.PI, maxAng + 0.8);

      const xAt = ang => left + (right - left) * ((ang - winMin) / (winMax - winMin));
      const yAt = s => midY - s * (midY - top);

      ctx.font = '600 10.5px "Cascadia Mono", Consolas, monospace';
      for (const s of [-1, 0, 1]) {
        const yy = yAt(s);
        ctx.strokeStyle = s === 0 ? "#466e61" : "#22443d";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(left, yy);
        ctx.lineTo(right, yy);
        ctx.stroke();
        ctx.fillStyle = "#9ec0b2";
        ctx.fillText(s === 0 ? "0" : (s > 0 ? "+1" : "-1"), 8, yy + 3);
      }

      // Angle ticks
      ctx.textAlign = "center";
      const stepTick = (winMax - winMin) > 4.5 * Math.PI ? Math.PI : Math.PI / 2;
      const firstTick = Math.ceil(winMin / stepTick) * stepTick;
      for (let ang = firstTick; ang <= winMax + 0.01; ang += stepTick) {
        const tx = xAt(ang);
        ctx.fillStyle = "#9ec0b2";
        ctx.fillText(fmtAngle(ang), tx, height - 5);
      }
      ctx.textAlign = "left";

      // Shared sin curve
      ctx.beginPath();
      for (let i = 0; i <= 240; i++) {
        const ang = winMin + ((winMax - winMin) * i) / 240;
        const sy = yAt(Math.sin(ang));
        if (i === 0) ctx.moveTo(xAt(ang), sy);
        else ctx.lineTo(xAt(ang), sy);
      }
      ctx.strokeStyle = "rgba(232, 245, 238, 0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Plot A, B, C on the same curve
      const overlapped = invW < 0.001;
      POINTS.forEach((pt, idx) => {
        const ang = angles[idx];
        const sVal = Math.sin(ang);
        const px = xAt(ang) + (overlapped ? (idx - 1) * 5 : 0);
        const py = yAt(sVal);
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(px, midY);
        ctx.lineTo(px, py);
        ctx.stroke();
        ctx.setLineDash([]);
        drawDot(ctx, px, py, pt.color, "#0a221f", 5);
        drawLabel(ctx, pt.id, px, py - 9, pt.color, "center");
      });

      byId("wave-title").textContent = "同一条 sin(角度) 曲线：A、B、C 在不同位置取值";
      byId("wave-readout").textContent = overlapped
        ? "无坐标项：A、B、C 重合在同一点"
        : "有坐标项：三点错开取值";
    }
  }

  function updateTextAndReadouts() {
    byId("time-slider").value = state.time;
    byId("time-out").textContent = fmt(state.time) + " s";
    document.querySelectorAll("[data-time]").forEach(btn => {
      btn.setAttribute("aria-pressed", Math.abs(Number(btn.dataset.time) - state.time) < 0.005);
    });

    byId("freq-slider").value = state.frequency;
    byId("freq-out").textContent = fmt(state.frequency);
    byId("mag-slider").value = state.magnitude;
    byId("mag-out").textContent = fmt(state.magnitude);
    byId("invwave-slider").value = state.invWave;
    byId("invwave-out").textContent = fmt(state.invWave);
    byId("wave-pos-toggle").checked = state.usePositionTerm;

    byId("uv-wave-on").checked = state.uvWaveOn;
    byId("uv-scroll-on").checked = state.uvScrollOn;
    byId("base-v-slider").value = state.baseV;
    byId("base-v-out").textContent = fmt(state.baseV);
    byId("speed-slider").value = state.speed;
    byId("speed-out").textContent = fmt(state.speed);
    byId("shadow-sync-on").checked = state.shadowSyncOn;

    // Combo pill pressed state
    const comboKey = !state.uvWaveOn && !state.uvScrollOn
      ? "none"
      : state.uvWaveOn && !state.uvScrollOn
        ? "wave"
        : !state.uvWaveOn && state.uvScrollOn
          ? "uv"
          : "both";
    document.querySelectorAll("[data-combo]").forEach(btn => {
      btn.setAttribute("aria-pressed", btn.dataset.combo === comboKey);
    });

    if (state.step === "swing") {
      const ang = state.frequency * state.time;
      const sinV = Math.sin(ang);
      const dx = sinV * state.magnitude;
      byId("swing-math").textContent = [
        "角度     = " + fmt(state.frequency) + " × " + fmt(state.time) + " = " + fmtAngle(ang) + " (" + fmt(ang) + " 弧度)",
        "sin(角度) = " + fmtSigned(sinV),
        "offset.x = " + fmtSigned(sinV) + " × " + fmt(state.magnitude) + " = " + fmtSigned(dx),
        "新位置 A  = (0 + " + fmtSigned(dx) + ", 0, 0) = (" + fmtSigned(dx) + ", 0, 0)"
      ].join("\n");
    } else if (state.step === "wave") {
      const invW = effectiveInvWave();
      const timeAng = state.frequency * state.time;
      const rows = byId("wave-table-body").rows;
      POINTS.forEach((pt, i) => {
        const posAng = (pt.x + pt.y + pt.z) * invW;
        const total = timeAng + posAng;
        const sinV = Math.sin(total);
        const dx = sinV * state.magnitude;
        rows[i].cells[1].textContent = fmtAngle(timeAng) + " + " + fmtAngle(posAng) + " = " + fmtAngle(total);
        rows[i].cells[2].textContent = fmtSigned(sinV);
        rows[i].cells[3].textContent = fmtSigned(dx);
      });
      const status = byId("wave-status");
      if (invW < 0.001) {
        status.className = "status-banner warn";
        status.textContent = "当前无坐标项：A、B、C 位移完全一样，整条河像硬木板一样整体平移。";
      } else {
        status.className = "status-banner";
        status.textContent = "当前有坐标项：同一帧里 A、B、C 位移错开，连起来的河面自然弯成波浪。";
      }
    } else if (state.step === "uv") {
      const spd = effectiveSpeed();
      const rawV = state.baseV + state.time * spd;
      const wrappedV = wrapRepeat(rawV);
      const status = byId("uv-status");
      const desc = {
        none: "全关：河道静止不动，粉色水花也停在原地。",
        wave: "只摆动：河道扭来扭去，粉色水花死死粘在河面上跟着变形，不往前流。",
        uv: "只流水：河道像直尺一样笔直不动，只有粉色水花顺着河面往下流。",
        both: "摆动 + 流水：河道左右扭成波浪，同时水花在河面里顺着往下流！"
      };
      status.className = comboKey === "none" ? "status-banner warn" : "status-banner";
      status.textContent = desc[comboKey];

      const hitBand = Math.abs(wrappedV - BAND_V) < 0.03 ? " ← 正好踩中粉色水花！" : "";
      byId("uv-math").textContent = [
        "原始 UV   v.texcoord = (0.50, " + fmt(state.baseV) + ")",
        "加上滚动  新 V = " + fmt(state.baseV) + " + " + fmt(state.time) + " × " + fmt(spd) + " = " + fmt(rawV),
        "Repeat后  实际取色 V = " + fmt(wrappedV) + hitBand
      ].join("\n");
    } else if (state.step === "shadow") {
      const dxA = calcOffset(POINTS[0], state.time);
      const dxC = calcOffset(POINTS[2], state.time);
      const shA = state.shadowSyncOn ? dxA : 0;
      const shC = state.shadowSyncOn ? dxC : 0;
      const maxErr = Math.max(Math.abs(dxA - shA), Math.abs(dxC - shC));
      const status = byId("shadow-status");
      if (state.shadowSyncOn) {
        status.className = "status-banner";
        status.textContent = "已同步：ShadowCaster 算了同样的 offset.x，地面阴影严丝合缝跟着水面扭动。";
      } else {
        status.className = "status-banner warn";
        status.textContent = "穿帮了！阴影 Pass 没加位移，水面在扭动，影子却是一块笔直呆板的矩形。";
      }
      byId("shadow-math").textContent = [
        "水面 A 的 X = " + fmtSigned(dxA) + "    地面阴影 A' 的 X = " + fmtSigned(shA),
        "水面 C 的 X = " + fmtSigned(dxC) + "    地面阴影 C' 的 X = " + fmtSigned(shC),
        "当前最大错位距离 = " + fmt(maxErr) + " 模型单位"
      ].join("\n");
    }
  }

  function renderAll() {
    const surface = prepareCanvas(mainCanvas);
    if (surface) {
      const { ctx, width, height } = surface;
      if (state.step === "swing" || state.step === "wave") {
        drawSwingOrWave(ctx, width, height);
      } else if (state.step === "uv") {
        drawUvStage(ctx, width, height);
      } else {
        drawShadowStage(ctx, width, height);
      }
    }
    drawWaveChart();
    updateTextAndReadouts();
  }

  function stopPlayback() {
    state.playing = false;
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    byId("play-btn").textContent = "▶ 播放";
  }

  function startPlayback() {
    if (state.playing) { stopPlayback(); return; }
    state.playing = true;
    byId("play-btn").textContent = "⏸ 暂停";
    lastFrameMs = performance.now();
    function tick(now) {
      if (!state.playing) return;
      const dt = (now - lastFrameMs) / 1000;
      lastFrameMs = now;
      state.time = (state.time + dt) % 4;
      renderAll();
      rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
  }

  function applyPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    state.preset = name;
    state.frequency = p.frequency;
    state.magnitude = p.magnitude;
    state.invWave = p.invWave;
    state.speed = p.speed;
    document.querySelectorAll("[data-preset]").forEach(btn => {
      btn.setAttribute("aria-pressed", btn.dataset.preset === name);
    });
    renderAll();
  }

  function markCustomPreset() {
    state.preset = "custom";
    document.querySelectorAll("[data-preset]").forEach(btn => btn.setAttribute("aria-pressed", "false"));
  }

  function setStep(nextStep, updateHash = true) {
    const valid = STEPS.includes(nextStep) ? nextStep : "swing";
    state.step = valid;
    if (updateHash && location.hash !== "#" + valid) {
      history.replaceState(null, "", "#" + valid);
    }

    document.querySelectorAll("[data-step-link]").forEach(a => {
      if (a.dataset.stepLink === valid) a.setAttribute("aria-current", "step");
      else a.removeAttribute("aria-current");
    });
    document.querySelectorAll("[data-panel]").forEach(el => {
      el.hidden = el.dataset.panel !== valid;
    });

    byId("stage-title").textContent = STAGE_TITLES[valid];

    // Legend visibility
    document.querySelectorAll('[data-legend="a"]').forEach(el => { el.hidden = valid === "uv"; });
    document.querySelectorAll('[data-legend="bc"]').forEach(el => { el.hidden = valid !== "wave" && valid !== "shadow"; });
    document.querySelectorAll('[data-legend="uv"]').forEach(el => { el.hidden = valid !== "uv"; });
    document.querySelectorAll('[data-legend="shadow"]').forEach(el => { el.hidden = valid !== "shadow"; });
    document.querySelectorAll('[data-legend="mesh"]').forEach(el => { el.hidden = valid === "shadow"; });

    const idx = STEPS.indexOf(valid);
    byId("prev-step").disabled = idx === 0;
    byId("next-step").disabled = idx === STEPS.length - 1;
    renderAll();
  }

  // Wire navigation
  document.querySelectorAll("[data-step-link]").forEach(link => {
    link.addEventListener("click", e => {
      e.preventDefault();
      setStep(link.dataset.stepLink, true);
    });
  });
  byId("prev-step").addEventListener("click", () => {
    const i = STEPS.indexOf(state.step);
    if (i > 0) setStep(STEPS[i - 1], true);
  });
  byId("next-step").addEventListener("click", () => {
    const i = STEPS.indexOf(state.step);
    if (i < STEPS.length - 1) setStep(STEPS[i + 1], true);
  });
  window.addEventListener("hashchange", () => {
    const raw = location.hash.slice(1);
    const alias = raw === "motion" ? "swing" : raw === "phase" ? "wave" : raw;
    setStep(alias, false);
  });

  // Wire presets
  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.addEventListener("click", () => applyPreset(btn.dataset.preset));
  });

  // Wire unified time controls
  byId("play-btn").addEventListener("click", startPlayback);
  byId("time-slider").addEventListener("input", e => {
    stopPlayback();
    state.time = Number(e.target.value);
    renderAll();
  });
  document.querySelectorAll("[data-time]").forEach(btn => {
    btn.addEventListener("click", () => {
      stopPlayback();
      state.time = Number(btn.dataset.time);
      renderAll();
    });
  });

  // Wire step-specific sliders and toggles
  byId("freq-slider").addEventListener("input", e => {
    state.frequency = Number(e.target.value);
    markCustomPreset();
    renderAll();
  });
  byId("mag-slider").addEventListener("input", e => {
    state.magnitude = Number(e.target.value);
    markCustomPreset();
    renderAll();
  });
  byId("invwave-slider").addEventListener("input", e => {
    state.invWave = Number(e.target.value);
    state.usePositionTerm = state.invWave > 0;
    markCustomPreset();
    renderAll();
  });
  byId("wave-pos-toggle").addEventListener("change", e => {
    state.usePositionTerm = e.target.checked;
    renderAll();
  });
  byId("uv-wave-on").addEventListener("change", e => {
    state.uvWaveOn = e.target.checked;
    renderAll();
  });
  byId("uv-scroll-on").addEventListener("change", e => {
    state.uvScrollOn = e.target.checked;
    renderAll();
  });
  document.querySelectorAll("[data-combo]").forEach(btn => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.combo;
      state.uvWaveOn = k === "wave" || k === "both";
      state.uvScrollOn = k === "uv" || k === "both";
      renderAll();
    });
  });
  byId("base-v-slider").addEventListener("input", e => {
    state.baseV = Number(e.target.value);
    renderAll();
  });
  byId("speed-slider").addEventListener("input", e => {
    state.speed = Number(e.target.value);
    markCustomPreset();
    renderAll();
  });
  byId("shadow-sync-on").addEventListener("change", e => {
    state.shadowSyncOn = e.target.checked;
    renderAll();
  });

  sourceImg.addEventListener("load", () => {
    buildMarkedTexture();
    renderAll();
  });
  if (sourceImg.complete) buildMarkedTexture();

  new ResizeObserver(renderAll).observe(mainCanvas);

  // Support both new hashes (#swing/#wave/#uv/#shadow) and legacy hashes (#motion/#phase)
  const initialHash = location.hash.slice(1);
  const initialStep = initialHash === "motion" ? "swing" : initialHash === "phase" ? "wave" : initialHash;
  setStep(STEPS.includes(initialStep) ? initialStep : "swing", false);
})();

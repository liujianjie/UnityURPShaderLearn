(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const presets = {
    study: { magnitude: 0.5, frequency: Math.PI / 2, spatial: Math.PI / 2, speed: 0.25 },
    material: { magnitude: 1.24, frequency: 5.94, spatial: 5.63, speed: 0.8 }
  };
  const titles = { motion: "模型空间中的水面", phase: "同一帧里的 P 与 Q", uv: "网格上的水纹", shadow: "水面与地面投影" };
  const descriptions = {
    motion: "斜看 XZ 水面，黄色 P 沿水平 X 轴移动，空心圆是原位。",
    phase: "黄色 P 与蓝色 Q 的原始 X 相同，Q 在正 Z 方向多一个单位。比较它们和空心原位的水平距离。",
    uv: "将原图贴在各三角形上。黄色 P 是网格中心顶点，下面的原图标出它的采样位置。",
    shadow: "上层是水面，下层是竖直平行光在地面的投影。比较水面黄点与地面方点的横坐标。"
  };
  const state = { step: "motion", time: 1, part: "time" };
  const mesh = byId("mesh");
  const trace = byId("trace");
  const texture = document.querySelector(".source-map img");
  const frameButtons = [...document.querySelectorAll("[data-time]")];
  const readerButtons = [...document.querySelectorAll("[data-read]")];
  const quarterAngles = ["0", "π/2", "π", "3π/2", "2π", "5π/2"];
  const amber = "#ffc77c";
  const blue = "#bad5ff";
  const mint = "#a4e7ca";
  const divisions = 12;
  const middle = divisions / 2;
  const qRow = middle + divisions / 4;
  const grid = Array.from({ length: divisions + 1 }, (_, row) =>
    Array.from({ length: divisions + 1 }, (_, col) => ({
      x: 4 * col / divisions - 2, y: 0, z: 4 * row / divisions - 2,
      u: col / divisions, v: row / divisions
    }))
  );
  const p = grid[middle][middle];
  const q = grid[qRow][middle];
  let waterPattern;
  let animation = null;

  function comparingPoints() {
    return state.step === "phase" && state.part === "compare";
  }

  function parameters() {
    const params = { ...presets[byId("preset").value] };
    if (comparingPoints() && !byId("position-term").checked) params.spatial = 0;
    if (state.step === "uv") {
      if (!byId("geometry").checked) params.magnitude = 0;
      if (!byId("scroll").checked) params.speed = 0;
    }
    return params;
  }

  function positionAngle(vertex, params) {
    return (vertex.x + vertex.y + vertex.z) * params.spatial;
  }

  function phaseAt(vertex, t, params) {
    return params.frequency * t + positionAngle(vertex, params);
  }

  function displacement(vertex, t, params) {
    return Math.sin(phaseAt(vertex, t, params)) * params.magnitude;
  }

  function fixed(value) {
    return (Math.abs(value) < 0.005 ? 0 : value).toFixed(2);
  }

  function signed(value) {
    return (value >= 0.005 ? "+" : "") + fixed(value);
  }

  function factor(value) {
    return value === Math.PI / 2 ? "(π/2)" : fixed(value);
  }

  function formatAngle(value) {
    const quarter = Math.round(value / (Math.PI / 2));
    if (quarterAngles[quarter] && Math.abs(value - quarter * Math.PI / 2) < 1e-9) return quarterAngles[quarter];
    return fixed(value);
  }

  function repeat(value) {
    return value - Math.floor(value);
  }

  // Canvas drawing uses CSS pixels. The backing store follows the display density.
  function surface(canvas) {
    const { width, height } = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelsWide = Math.round(width * ratio);
    const pixelsHigh = Math.round(height * ratio);
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  }

  function path(ctx, points, close = false) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    if (close) ctx.closePath();
  }

  function rim(nodes) {
    const last = divisions;
    return [
      ...nodes[0], ...nodes.slice(1).map(row => row[last]),
      ...nodes[last].slice(0, last).reverse(), ...nodes.slice(1, last).reverse().map(row => row[0])
    ];
  }

  function outline(ctx, nodes, color, dashed) {
    ctx.strokeStyle = color;
    ctx.lineWidth = dashed ? 1.5 : 2;
    ctx.setLineDash(dashed ? [5, 4] : []);
    path(ctx, rim(nodes), true);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Map three image points to the same three displaced mesh vertices.
  // Image Y runs down, so sampling V + shift reads image Y = (1 - V - shift) * height.
  function texturedFace(ctx, origin, alongU, alongV, shift) {
    const du = (alongU.u - origin.u) * texture.naturalWidth;
    const dv = (origin.v - alongV.v) * texture.naturalHeight;
    const a = (alongU.x - origin.x) / du;
    const b = (alongU.y - origin.y) / du;
    const c = (alongV.x - origin.x) / dv;
    const d = (alongV.y - origin.y) / dv;
    const imageX = origin.u * texture.naturalWidth;
    const imageY = (1 - origin.v - shift) * texture.naturalHeight;
    waterPattern.setTransform(new DOMMatrix([a, b, c, d,
      origin.x - a * imageX - c * imageY, origin.y - b * imageX - d * imageY]));
    path(ctx, [origin, alongU, alongV], true);
    ctx.fill();
  }

  function drawSurface(ctx, nodes, fill, shift = 0) {
    const textured = fill === waterPattern;
    ctx.fillStyle = fill;
    ctx.beginPath();
    function face(a, b, c) {
      if (textured) {
        texturedFace(ctx, a, b, c, shift);
        return;
      }
      // One solid silhouette, even where high-amplitude triangles fold over each other.
      if ((b.x - a.x) * (c.y - a.y) < (b.y - a.y) * (c.x - a.x)) [b, c] = [c, b];
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.closePath();
    }
    for (let row = 0; row < divisions; row++) {
      for (let col = 0; col < divisions; col++) {
        const a = nodes[row][col], b = nodes[row][col + 1];
        const c = nodes[row + 1][col], d = nodes[row + 1][col + 1];
        face(a, b, c);
        face(d, c, b);
      }
    }
    if (!textured) ctx.fill();
  }

  function wireframe(ctx, nodes, textured) {
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = textured ? "#174b4336" : "#9ed9be52";
    ctx.beginPath();
    for (let row = 0; row < divisions; row++) {
      for (let col = 0; col < divisions; col++) {
        const b = nodes[row][col + 1], c = nodes[row + 1][col];
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = textured ? "#1a514885" : "#b3ecd1ab";
    ctx.lineWidth = 1;
    for (let i = 0; i <= divisions; i++) {
      path(ctx, nodes[i]);
      ctx.stroke();
      path(ctx, nodes.map(row => row[i]));
      ctx.stroke();
    }
    outline(ctx, nodes, mint, false);
  }

  function probe(ctx, start, end, color, label, square = false) {
    const distance = end.x - start.x;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.fillStyle = "#173e35";
    ctx.beginPath();
    ctx.arc(start.x, start.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (Math.abs(distance) > 20) {
      const tail = end.x - 8 * Math.sign(distance);
      path(ctx, [{ x: tail, y: end.y - 3 }, end, { x: tail, y: end.y + 3 }]);
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.strokeStyle = "#163a31";
    ctx.beginPath();
    if (square) ctx.rect(end.x - 4.5, end.y - 4.5, 9, 9);
    else ctx.arc(end.x, end.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = 'bold 13px "Cascadia Mono", Consolas, "Microsoft YaHei", monospace';
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.strokeText(label, end.x + 7, end.y - 7);
    ctx.fillText(label, end.x + 7, end.y - 7);
  }

  function axes(ctx, height, depth) {
    const base = { x: 18, y: height - 13 };
    ctx.strokeStyle = "#b7d4c5";
    ctx.fillStyle = "#c8ded2";
    ctx.lineWidth = 1;
    ctx.font = '11px Consolas, monospace';
    for (const [dx, dy, label] of [[31, 0, "+X"], [17, -32 * depth, "+Z"]]) {
      const end = { x: base.x + dx, y: base.y + dy };
      path(ctx, [base, end]);
      ctx.stroke();
      const angle = Math.atan2(dy, dx);
      path(ctx, [-0.5, 0.5].map(a => ({
        x: end.x - 5 * Math.cos(angle + a), y: end.y - 5 * Math.sin(angle + a)
      })).concat([end]), true);
      ctx.fill();
      ctx.fillText(label, end.x + 2, end.y + (dy ? 0 : 4));
    }
  }

  function drawMesh(params) {
    const { ctx, width, height } = surface(mesh);
    const shadow = state.step === "shadow";
    const depth = shadow ? 0.29 : 0.56;
    const gap = shadow ? 1.75 : 0;
    // Keep the same X ruler when switching presets or turning geometry off.
    const fullWidth = 4 * (1 + 0.55) + 2 * presets.material.magnitude;
    const scale = Math.min((width - 48) / fullWidth, (height - 35) / (4 * depth + gap));
    const top = height / 2 - gap * scale / 2;
    function projectGrid(deform, ground = false) {
      return grid.map(row => row.map(v => ({
        x: width / 2 + scale * (v.x + (deform ? displacement(v, state.time, params) : 0) + 0.55 * v.z),
        y: top - scale * depth * v.z + (ground ? gap * scale : 0), u: v.u, v: v.v
      })));
    }

    ctx.strokeStyle = "#a1ccac13";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = width / 2 % 24; x < width; x += 24) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = top % 24; y < height; y += 24) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();

    const rest = projectGrid(false);
    const current = projectGrid(true);
    const actualP = current[middle][middle];
    if (shadow) {
      const groundRest = projectGrid(false, true);
      const ground = byId("caster").checked ? projectGrid(true, true) : groundRest;
      drawSurface(ctx, ground, "#50675f");
      outline(ctx, ground, "#a5b9aa", false);
      outline(ctx, groundRest, "#b4c6b8", true);
      const groundP = ground[middle][middle];
      ctx.strokeStyle = amber;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      path(ctx, [actualP, { x: actualP.x, y: groundP.y }, groundP]);
      ctx.stroke();
      ctx.setLineDash([]);
      probe(ctx, groundRest[middle][middle], groundP, amber, "P 影", true);
    }
    const wash = ctx.createLinearGradient(0, top - scale, width, top + scale);
    wash.addColorStop(0, "#28665c");
    wash.addColorStop(0.55, "#438675");
    wash.addColorStop(1, "#236258");
    const textured = state.step === "uv" && texture.complete && texture.naturalWidth > 0;
    if (textured && !waterPattern) waterPattern = ctx.createPattern(texture, "repeat");
    drawSurface(ctx, current, textured ? waterPattern : wash, repeat(state.time * params.speed));
    wireframe(ctx, current, textured);
    outline(ctx, rest, "#cfdecbbe", true);
    if (comparingPoints()) {
      ctx.strokeStyle = "#f5fad3";
      ctx.lineWidth = 2.5;
      path(ctx, current.slice(middle, qRow + 1).map(row => row[middle]));
      ctx.stroke();
      probe(ctx, rest[qRow][middle], current[qRow][middle], blue, "Q");
    }
    probe(ctx, rest[middle][middle], actualP, amber, "P");
    axes(ctx, height, depth);
  }

  function drawTrace(params) {
    const { ctx, width, height } = surface(trace);
    const left = 42, right = width - 15, mid = (height - 12) / 2;
    const x = t => left + (right - left) * t / 4;
    const y = dx => mid - dx * (mid - 7) / params.magnitude;
    ctx.font = '11px Consolas, monospace';
    ctx.fillStyle = "#b6d0c3";
    ctx.textAlign = "left";
    ctx.lineWidth = 1;
    for (const dx of [-params.magnitude, 0, params.magnitude]) {
      const chartY = y(dx);
      ctx.fillText(dx === 0 ? "0" : signed(dx), 0, chartY + 3);
      ctx.strokeStyle = dx === 0 ? "#557869" : "#36584e";
      path(ctx, [{ x: left, y: chartY }, { x: right, y: chartY }]);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    for (let t = 0; t <= 4; t++) ctx.fillText(t + " s", x(t), height - 2);
    ctx.textAlign = "left";
    ctx.strokeStyle = "#d9e9d1a8";
    path(ctx, [{ x: x(state.time), y: 3 }, { x: x(state.time), y: height - 15 }]);
    ctx.stroke();
    function curve(vertex, color, dashed) {
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) {
        const t = i * 4 / 180;
        const chartY = y(displacement(vertex, t, params));
        if (i === 0) ctx.moveTo(x(t), chartY);
        else ctx.lineTo(x(t), chartY);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = dashed ? 2 : 2.4;
      ctx.setLineDash(dashed ? [4, 6] : []);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x(state.time), y(displacement(vertex, state.time, params)), dashed ? 2.8 : 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    curve(p, amber, false);
    if (comparingPoints()) curve(q, blue, true);
  }

  function drawSineCircle(angle) {
    const { ctx, width, height } = surface(byId("sine-circle"));
    const cx = width / 2, cy = height / 2;
    const radius = 30;
    const dot = { x: cx + radius * Math.cos(angle), y: cy - radius * Math.sin(angle) };
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#94a99a";
    path(ctx, [{ x: 7, y: cy }, { x: width - 7, y: cy }]);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
    ctx.stroke();
    path(ctx, [{ x: cx, y: cy }, dot]);
    ctx.stroke();
    ctx.strokeStyle = "#99612b";
    ctx.lineWidth = 2;
    path(ctx, [{ x: dot.x, y: cy }, dot]);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 4, 0, 2 * Math.PI);
    ctx.fillStyle = "#99521a";
    ctx.fill();
    ctx.fillStyle = "#355e4d";
    ctx.font = '11px Consolas, monospace';
    ctx.fillText("+1", cx - 7, cy - radius - 6);
    ctx.fillText("0", width - 7, cy + 4);
    ctx.fillText("−1", cx - 7, cy + radius + 12);
  }

  function renderReader(params, t) {
    const timeAngle = formatAngle(params.frequency * t);
    const startAngle = formatAngle(positionAngle(p, params));
    const spatial = factor(params.spatial);
    const amplitude = fixed(params.magnitude);
    const preset = byId("preset");
    const caption = byId("scope-formula");
    byId("reader-frame").textContent = preset.selectedOptions[0].textContent + " · " + fixed(t) + " s";
    switch (state.part) {
      case "time":
        byId("time-term-math").textContent = factor(params.frequency) + " 弧度/秒 × " + fixed(t) + " 秒 → " + timeAngle + " 弧度";
        caption.textContent = "P 的时间项　" + factor(params.frequency) + " × " + fixed(t) + " → " + timeAngle + " 弧度";
        break;
      case "position": {
        const lines = ["x", "y", "z"].map(axis => axis + " 项　" + p[axis] + " × " + spatial + " → " + formatAngle(p[axis] * params.spatial));
        const terms = [p.x, p.y, p.z].map(value => formatAngle(value * params.spatial));
        lines.push("起始角　" + terms.join(" + ") + " → " + startAngle + " 弧度");
        byId("position-term-math").textContent = lines.join("\n");
        caption.textContent = "P 的位置项　" + terms.join(" + ") + " → " + startAngle + " 弧度";
        break;
      }
      case "offset": {
        const sum = phaseAt(p, t, params);
        const dx = displacement(p, t, params);
        drawSineCircle(sum);
        byId("offset-term-math").textContent = [
          "送入 sin 的角　" + timeAngle + " + " + startAngle + " → " + formatAngle(sum) + " 弧度",
          "取正弦　sin(" + formatAngle(sum) + ") → " + fixed(Math.sin(sum)),
          "offset.x　" + fixed(Math.sin(sum)) + " × " + amplitude + " → " + signed(dx),
          "本帧 X = 原始 X + offset.x　" + p.x + " + (" + signed(dx) + ") → " + signed(p.x + dx),
          "本帧 P　(" + signed(p.x + dx) + ", " + p.y + ", " + p.z + ")"
        ].join("\n");
        caption.textContent = "P　sin(" + timeAngle + " + " + startAngle + ") × " + amplitude + " → " + signed(dx);
        break;
      }
      case "compare": {
        const rows = byId("pair-math").tBodies[0].rows;
        caption.textContent = "Q　sin(" + timeAngle + " + " + formatAngle(positionAngle(q, params)) + ") × " + amplitude + " → " + signed(displacement(q, t, params));
        for (const [column, vertex] of [p, q].entries()) {
          const coordinates = [vertex.x, vertex.y, vertex.z];
          const terms = coordinates.map(value => formatAngle(value * params.spatial));
          const total = phaseAt(vertex, t, params);
          const sine = fixed(Math.sin(total));
          const values = [
            factor(params.frequency) + " × " + fixed(t) + " → " + timeAngle,
            ...coordinates.map((value, i) => value + " × " + spatial + " → " + terms[i]),
            [timeAngle, ...terms].join(" + ") + " → " + formatAngle(total),
            "sin(" + formatAngle(total) + ") → " + sine,
            sine + " × " + amplitude + " → " + signed(displacement(vertex, t, params))
          ];
          values.forEach((value, row) => { rows[row].cells[column + 1].textContent = value; });
        }
        break;
      }
    }
  }

  function render() {
    const params = parameters();
    const t = state.time;
    const dt = displacement(p, t, params);
    const timeAngle = params.frequency * t;
    byId("time").value = t;
    byId("time-value").textContent = fixed(t) + " s";
    frameButtons.forEach(button => button.setAttribute("aria-pressed", Number(button.dataset.time) === t));
    drawMesh(params);

    if (state.step === "motion" || state.step === "phase") {
      drawTrace(params);
      byId("trace-value").textContent = "P " + signed(dt) + (comparingPoints() ? "  /  Q " + signed(displacement(q, t, params)) : "");
    }
    switch (state.step) {
      case "motion":
        byId("motion-math").textContent = [
          "时间给的角　" + factor(params.frequency) + " × " + fixed(t) + " → " + formatAngle(timeAngle) + " 弧度",
          "正弦给的比例　sin(" + formatAngle(timeAngle) + ") → " + fixed(Math.sin(timeAngle)),
          "offset.x　" + fixed(Math.sin(timeAngle)) + " × " + fixed(params.magnitude) + " → " + signed(dt),
          "P′ ≈ (" + signed(dt) + ", 0, 0)"
        ].join("\n");
        break;
      case "phase":
        renderReader(params, t);
        break;
      case "uv": {
        const sampleV = p.v + t * params.speed;
        byId("uv-math").textContent = "V = 0.50 + " + fixed(t) + " × " + fixed(params.speed) + " ≈ " + fixed(sampleV)
          + "\nRepeat 后 V ≈ " + repeat(sampleV).toFixed(3) + "　 P 的 Δx ≈ " + signed(dt);
        byId("texture-value").textContent = "原图 V ≈ " + repeat(sampleV).toFixed(3);
        byId("uv-marker").style.bottom = repeat(sampleV) * 100 + "%";
        break;
      }
      case "shadow": {
        const shadowX = byId("caster").checked ? dt : 0;
        byId("shadow-math").textContent = "水面 P 的 X = 0 + Δx ≈ " + signed(dt)
          + "\n投影 P 的 X = 0" + (byId("caster").checked ? " + Δx" : "") + " ≈ " + signed(shadowX);
        byId("shadow-value").textContent = "两点的 X 相差 " + fixed(Math.abs(dt - shadowX));
        break;
      }
    }
  }

  function stop() {
    if (animation !== null) cancelAnimationFrame(animation);
    animation = null;
    byId("play").textContent = "▶ 播放";
  }

  function selectStep(navigate) {
    const hash = location.hash.slice(1);
    state.step = Object.hasOwn(titles, hash) ? hash : "motion";
    document.querySelector(".lab").dataset.step = state.step;
    stop();
    for (const link of document.querySelectorAll(".steps a")) {
      if (link.hash === "#" + state.step) link.setAttribute("aria-current", "step");
      else link.removeAttribute("aria-current");
    }
    for (const article of document.querySelectorAll("[data-lesson]")) article.hidden = article.dataset.lesson !== state.step;
    for (const controls of document.querySelectorAll("[data-options]")) controls.hidden = controls.dataset.options !== state.step;
    byId("figure-title").textContent = titles[state.step];
    mesh.setAttribute("aria-label", descriptions[state.step]);
    byId("q-key").hidden = true;
    byId("shadow-key").hidden = byId("shadow-strip").hidden = state.step !== "shadow";
    byId("texture-strip").hidden = state.step !== "uv";
    byId("scope-formula").hidden = state.step !== "phase";
    byId("scope").hidden = !["motion", "phase"].includes(state.step);
    if (state.step === "phase") selectPart("time");
    else render();
    const nav = document.querySelector(".steps");
    if (navigate && nav.getBoundingClientRect().top < 0) nav.scrollIntoView({ block: "start" });
  }

  function selectPart(part) {
    stop();
    state.part = part;
    byId("reader").dataset.part = part;
    for (const button of readerButtons) button.setAttribute("aria-pressed", button.dataset.read === part);
    for (const panel of byId("reader").querySelectorAll("[data-panel]")) panel.hidden = panel.dataset.panel !== part;
    const compare = comparingPoints();
    byId("figure-title").textContent = compare ? titles.phase : "原点 P 的本帧位移";
    mesh.setAttribute("aria-label", compare ? descriptions.phase : descriptions.motion);
    byId("q-key").hidden = !compare;
    byId("position-term").closest("fieldset").hidden = !compare;
    byId("scope-formula").classList.toggle("compare", compare);
    byId("reader-next").disabled = compare;
    render();
  }

  for (const button of readerButtons) {
    button.addEventListener("click", () => selectPart(button.dataset.read));
  }
  byId("reader-next").addEventListener("click", () => {
    const current = readerButtons.findIndex(button => button.dataset.read === state.part);
    const nextButton = readerButtons[current + 1];
    selectPart(nextButton.dataset.read);
    if (byId("reader-next").disabled) nextButton.focus({ preventScroll: true });
  });

  byId("play").addEventListener("click", () => {
    if (animation !== null) { stop(); return; }
    const start = performance.now() - (state.time === 4 ? 0 : state.time * 1000);
    byId("play").textContent = "Ⅱ 暂停";
    function tick(now) {
      state.time = Math.max(0, Math.min(4, Math.round((now - start) / 10) / 100));
      render();
      if (state.time === 4) stop();
      else animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
  });
  byId("time").addEventListener("input", event => {
    stop();
    state.time = Number(event.target.value);
    render();
  });
  for (const button of frameButtons) {
    button.addEventListener("click", () => {
      stop();
      state.time = Number(button.dataset.time);
      render();
    });
  }
  for (const input of document.querySelectorAll("select, input[type=checkbox]")) {
    input.addEventListener("change", () => { stop(); render(); });
  }
  window.addEventListener("hashchange", () => selectStep(true));
  texture.addEventListener("load", render);
  new ResizeObserver(render).observe(mesh);
  selectStep(false);
})();

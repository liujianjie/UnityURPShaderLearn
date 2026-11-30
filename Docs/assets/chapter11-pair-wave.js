(() => {
  "use strict";

  const curve = document.getElementById("pair-curve");
  const vertices = document.getElementById("pair-vertices");
  const position = document.getElementById("pair-position");
  const slider = document.getElementById("pair-time");
  const buttons = [...document.querySelectorAll("[data-pair-time]")];
  const colors = ["#ffc77c", "#bad5ff"];
  const names = ["P", "Q"];
  const angleLabels = ["0", "π/2", "π", "3π/2", "2π"];
  let time = 0;

  function fixed(value) {
    return (Math.abs(value) < 0.0005 ? 0 : value).toFixed(2);
  }

  function signed(value) {
    return (value >= 0.0005 ? "+" : "") + fixed(value);
  }

  function angle(step) {
    const nearest = Math.round(step);
    if (Math.abs(step - nearest) < 0.000001) return angleLabels[nearest];
    return fixed(step * Math.PI / 2);
  }

  function prepare(canvas) {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(box.width * scale);
    canvas.height = Math.round(box.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, box.width, box.height);
    ctx.font = '12px "Microsoft YaHei", sans-serif';
    return { ctx, width: box.width, height: box.height };
  }

  function line(ctx, a, b, color, width = 1, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function circle(ctx, x, y, fill, stroke) {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function plotCurve(steps) {
    const view = prepare(curve);
    if (!view) return;
    const { ctx, width, height } = view;
    const left = 38, right = width - 23, top = 36, bottom = height - 45;
    const x = angle => left + (right - left) * angle / (2 * Math.PI);
    const y = value => top + (bottom - top) * (1 - value) / 2;
    ctx.fillStyle = "#d6e8d8";
    ctx.fillText("sin 值", 6, 17);
    for (const value of [-1, 0, 1]) {
      line(ctx, { x: left, y: y(value) }, { x: right, y: y(value) }, "#4d7061");
      ctx.fillText(String(value), 10, y(value) + 4);
    }
    ctx.textAlign = "center";
    angleLabels.forEach((label, i) => {
      const tick = x(i * Math.PI / 2);
      line(ctx, { x: tick, y: bottom }, { x: tick, y: bottom + 4 }, "#a9c3b2");
      ctx.fillText(label, tick, bottom + 18);
    });
    ctx.fillText("送入 sin 的角度（弧度）", (left + right) / 2, height - 7);
    ctx.textAlign = "left";
    ctx.beginPath();
    for (let i = 0; i <= 240; i++) {
      const a = 2 * Math.PI * i / 240;
      if (i === 0) ctx.moveTo(x(a), y(Math.sin(a)));
      else ctx.lineTo(x(a), y(Math.sin(a)));
    }
    ctx.strokeStyle = "#e2eee2";
    ctx.lineWidth = 2;
    ctx.stroke();

    const overlap = Math.abs(steps[0] - steps[1]) < 0.000001;
    steps.forEach((step, i) => {
      const angle = step * Math.PI / 2;
      const px = x(angle), py = y(Math.sin(angle));
      line(ctx, { x: px, y: py }, { x: px, y: y(0) }, colors[i], 1, [3, 3]);
      circle(ctx, px + (overlap ? (i ? 5 : -5) : 0), py, colors[i], "#113d38");
      ctx.fillStyle = colors[i];
      ctx.fillText(names[i], Math.min(right - 6, Math.max(left, px + (overlap && !i ? -19 : 8))), py - 9);
    });
  }

  function plotVertices(offsets) {
    const view = prepare(vertices);
    if (!view) return;
    const { ctx, width } = view;
    const center = width * 0.53;
    const unit = Math.min((width - 130) / 1.5, 105);
    const x = value => center + unit * value;
    ctx.fillStyle = "#d6e8d8";
    ctx.fillText("模型空间 X", 12, 20);
    const yRows = [80, 157];
    for (let i = 0; i < 2; i++) {
      const y = yRows[i], target = x(offsets[i]);
      ctx.fillStyle = colors[i];
      ctx.fillText(names[i] + (i === 0 ? "  z = 0" : "  z = 1"), 12, y - 17);
      line(ctx, { x: x(-0.6), y }, { x: x(0.6), y }, "#789989");
      line(ctx, { x: x(0), y }, { x: target, y }, colors[i], 3);
      if (Math.abs(offsets[i]) >= 0.005) {
        const direction = Math.sign(offsets[i]);
        line(ctx, { x: target - 8 * direction, y: y - 4 }, { x: target, y }, colors[i], 2);
        line(ctx, { x: target - 8 * direction, y: y + 4 }, { x: target, y }, colors[i], 2);
      }
      circle(ctx, x(0), y, "#113d38", "#ffffff");
      if (Math.abs(offsets[i]) < 0.005) {
        circle(ctx, target, y, colors[i], "#ffffff");
      } else {
        circle(ctx, target, y, colors[i], "#113d38");
      }
      ctx.fillStyle = "#d6e8d8";
      ctx.textAlign = "center";
      ctx.fillText("原始 x = 0", x(0), y + 24);
      ctx.textAlign = "left";
      ctx.fillStyle = colors[i];
      ctx.fillText("位移 " + signed(offsets[i]), 12, y + 43);
    }
    ctx.fillStyle = "#bcd4c4";
    ctx.fillText("+X →", Math.max(12, width - 55), 20);
    ctx.fillText("两行是不同的 z 位置", 12, 226);
  }

  function render() {
    const spatialSteps = [0, position.checked ? 1 : 0];
    const steps = spatialSteps.map(value => time + value);
    const offsets = steps.map(value => Math.sin(value * Math.PI / 2) * 0.5);
    slider.value = time;
    document.getElementById("pair-time-value").textContent = fixed(time) + " 秒";
    for (let i = 0; i < 2; i++) {
      const sine = Math.sin(steps[i] * Math.PI / 2);
      const z = i;
      const spatialText = position.checked
        ? "(0 + 0 + " + z + ") × π/2 = " + angleLabels[spatialSteps[i]]
        : "关闭 → 0";
      document.getElementById(i ? "pair-q" : "pair-p").textContent = [
        "时间项  " + fixed(time) + " × π/2 ≈ " + angle(time),
        "坐标项  " + spatialText,
        "sin 输入 ≈ " + angle(time) + " + " + angle(spatialSteps[i]) + " = " + angle(steps[i]) + " 弧度",
        "sin 值  ≈ " + fixed(sine),
        "X 位移  " + fixed(sine) + " × 0.5 = " + signed(offsets[i])
      ].join("\n");
    }
    buttons.forEach(button => button.setAttribute("aria-pressed", Number(button.dataset.pairTime) === time));
    plotCurve(steps);
    plotVertices(offsets);
  }

  buttons.forEach(button => button.addEventListener("click", () => {
    time = Number(button.dataset.pairTime);
    render();
  }));
  slider.addEventListener("input", () => {
    time = Number(slider.value);
    render();
  });
  position.addEventListener("change", render);
  new ResizeObserver(render).observe(curve);
  new ResizeObserver(render).observe(vertices);
  render();
})();

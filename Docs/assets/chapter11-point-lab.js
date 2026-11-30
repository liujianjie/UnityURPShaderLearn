(() => {
  "use strict";

  const canvas = document.getElementById("point-diagram");
  const time = document.getElementById("point-time");
  const buttons = [...document.querySelectorAll("[data-point]")];
  let position = [0, 0, 0];

  function number(value) {
    return (Math.abs(value) < 0.0005 ? 0 : value).toFixed(2);
  }

  function draw(offset) {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const width = box.width, height = box.height;
    const unit = Math.min(width / 5, 61);
    const origin = { x: width * 0.30, y: height * 0.68 };
    const project = ([x, y, z]) => ({
      x: origin.x + unit * (x + 0.50 * z),
      y: origin.y - unit * (0.85 * y + 0.42 * z)
    });
    const line = (a, b, color, thickness = 1) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };
    const dot = (point, fill, stroke) => {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    };
    const label = (point, message, dx, dy, color = "#e8f3e7") => {
      ctx.font = '12px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = color;
      ctx.fillText(message, point.x + dx, point.y + dy);
    };
    ctx.fillStyle = "#113d38";
    ctx.fillRect(0, 0, width, height);
    for (const [axis, name] of [[[2.1, 0, 0], "+X"], [[0, 1.7, 0], "+Y"], [[0, 0, 1.7], "+Z"]]) {
      const end = project(axis);
      line(origin, end, "#75998a");
      label(end, name, 3, 0, "#bcd4c4");
    }
    dot(origin, "#113d38", "#719182");
    label(origin, "模型原点", -25, 22, "#bcd4c4");
    const original = project(position);
    const moved = project([position[0] + offset, position[1], position[2]]);
    line(original, moved, "#ffc77c", 3);
    label({ x: 10, y: 17 }, "offset.x = " + number(offset), 0, 0, "#ffc77c");
    if (Math.abs(offset) > 0.005) {
      const direction = Math.sign(offset);
      line(moved, { x: moved.x - 8 * direction, y: moved.y - 4 }, "#ffc77c", 2);
      line(moved, { x: moved.x - 8 * direction, y: moved.y + 4 }, "#ffc77c", 2);
    }
    if (Math.abs(offset) < 0.005) {
      ctx.beginPath();
      ctx.arc(original.x, original.y, 7, 0, Math.PI * 2);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
      dot(moved, "#ffc77c", "#113d38");
      label(original, "原位置 = 新位置", 9, -10);
    } else {
      dot(original, "#113d38", "#ffffff");
      dot(moved, "#ffc77c", "#113d38");
      label(original, "原位置", -16, -13);
      label(moved, "新位置", 7, 18, "#ffc77c");
    }
  }

  function render() {
    const [x, y, z] = position;
    const t = Number(time.value);
    const waveFactor = Math.PI / 2;
    const phase = (t + x + y + z) * waveFactor;
    const sine = Math.sin(phase);
    const offset = sine * 0.5;
    document.getElementById("point-time-value").textContent = number(t) + " 秒";
    document.getElementById("point-calculation").textContent = [
      "原始位置 v.vertex = (" + [x, y, z].join(", ") + ")",
      "时间项       (π/2) × " + number(t) + " = " + number(t * waveFactor),
      "x、y、z 项  (π/2) × " + x + " = " + number(x * waveFactor)
        + "，(π/2) × " + y + " = " + number(y * waveFactor)
        + "，(π/2) × " + z + " = " + number(z * waveFactor),
      "四项相加 ≈ " + number(phase) + " 弧度",
      "sin(四项之和) ≈ " + number(sine) + "，乘 0.50",
      "offset.x ≈ " + number(offset) + "，offset ≈ (" + number(offset) + ", 0, 0)",
      "新位置 ≈ (" + number(x + offset) + ", " + y + ", " + z + ")"
    ].join("\n");
    draw(offset);
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      position = button.dataset.point.split(",").map(Number);
      for (const item of buttons) item.setAttribute("aria-pressed", item === button);
      render();
    });
  }
  time.addEventListener("input", render);
  new ResizeObserver(render).observe(canvas);
  render();
})();

/* Independent Three.js experiments for the four Billboard lesson sections. */
(() => {
  const lib = window.ShadowLabThree;
  if (!lib) {
    document.querySelectorAll('[data-lab]').forEach(el => {
      el.querySelector('[data-view]').textContent = '三维资源未加载，请保持 HTML 与 assets 目录在一起。';
    });
    return;
  }
  const { THREE: T, OrbitControls } = lib;
  const vec = (x, y, z) => new T.Vector3(x, y, z);
  const fmt = n => (Math.abs(n) < .0005 ? 0 : Number(n.toFixed(3))).toString();
  const tuple = v => `(${fmt(v.x)}, ${fmt(v.y)}, ${fmt(v.z)})`;
  const rgb = a => `(${a.map(fmt).join(', ')})`;
  const mix = (a, b, k) => a.map((x, i) => x * k + b[i] * (1 - k));

  function createView(root) {
    const host = root.querySelector('[data-view]');
    host.textContent = '';
    let renderer;
    try { renderer = new T.WebGLRenderer({ antialias: true }); }
    catch (e) { host.textContent = '此浏览器无法启动 WebGL，无法显示三维图。'; return null; }
    host.appendChild(renderer.domElement);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setClearColor(0x173a38);
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(42, 1, .1, 100);
    camera.position.set(7, 5, 9);
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.target.set(0, .5, 0); orbit.enablePan = false;
    orbit.minDistance = 3; orbit.maxDistance = 24; orbit.update();
    const grid = new T.GridHelper(10, 10, 0x53796c, 0x355a53);
    scene.add(grid);
    const layer = new T.Group(); scene.add(layer);
    let lost = false;
    renderer.domElement.addEventListener('webglcontextlost', () => {
      lost = true; host.textContent = '三维画面不可用，请尝试重新打开页面。';
    });
    function render() {
      if (lost) return;
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(280, Math.min(390, width * .62));
      if (renderer.domElement.width !== Math.floor(width * renderer.getPixelRatio()) ||
          renderer.domElement.height !== Math.floor(height * renderer.getPixelRatio())) {
        renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
    }
    orbit.addEventListener('change', render);
    window.addEventListener('resize', render);
    function clear() {
      while (layer.children.length) {
        const child = layer.children[0]; layer.remove(child);
        child.traverse(item => {
          if (item.geometry) item.geometry.dispose();
          if (item.material) (Array.isArray(item.material) ? item.material : [item.material]).forEach(m => {
            if (m.map) m.map.dispose(); m.dispose();
          });
        });
      }
    }
    function label(text, point, color = '#fff', offset = vec(.12, .14, 0), side) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const ctx = c.getContext('2d'); ctx.font = 'bold 26px Microsoft YaHei, sans-serif';
      let x = 6;
      if (side === 'left') x = c.width / 2 - 16 - ctx.measureText(text).width;
      if (side === 'right') x = c.width / 2 + 16;
      ctx.lineWidth = 6; ctx.strokeStyle = '#173a38'; ctx.strokeText(text, x, 44);
      ctx.fillStyle = color; ctx.fillText(text, x, 44);
      const sprite = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthTest: false }));
      sprite.position.copy(point).add(offset); sprite.scale.set(1.7, .425, 1); sprite.renderOrder = 3; layer.add(sprite);
    }
    function line(a, b, color, dashed = false) {
      const mat = dashed ? new T.LineDashedMaterial({ color, dashSize: .13, gapSize: .09 }) : new T.LineBasicMaterial({ color });
      const obj = new T.Line(new T.BufferGeometry().setFromPoints([a, b]), mat);
      if (dashed) obj.computeLineDistances(); layer.add(obj);
    }
    function dot(p, color, text, offset, side) {
      const item = new T.Mesh(new T.SphereGeometry(.075, 12, 8), new T.MeshBasicMaterial({ color }));
      item.position.copy(p); layer.add(item); if (text) label(text, p, `#${new T.Color(color).getHexString()}`, offset, side);
    }
    function arrow(start, direction, color, text, offset) {
      const len = direction.length(); if (len < 1e-8) return;
      layer.add(new T.ArrowHelper(direction.clone().normalize(), start, len, color, .22, .13));
      if (text) label(text, start.clone().add(direction), `#${new T.Color(color).getHexString()}`, offset);
    }
    function plane(corners, color, opacity = .25) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(corners.flatMap(v => v.toArray()), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
      layer.add(new T.Mesh(g, new T.MeshBasicMaterial({ color, side:T.DoubleSide, transparent: opacity < 1, opacity, depthWrite:opacity >= 1 })));
      corners.forEach((p, i) => line(p, corners[(i + 1) % 4], color));
    }
    function axes() {
      arrow(vec(0,0,0), vec(1.4,0,0), 0x9db5ad, 'X');
      arrow(vec(0,0,0), vec(0,1.4,0), 0x9db5ad, 'Y');
      arrow(vec(0,0,0), vec(0,0,1.4), 0x9db5ad, 'Z');
    }
    return { scene, camera, orbit, grid, layer, clear, label, line, dot, arrow, plane, axes, render };
  }

  function startLab(name, config) {
    const root = document.querySelector(`[data-lab="${name}"]`); if (!root) return;
    const ui = root.querySelector('[data-controls]'), out = root.querySelector('[data-readout]');
    const view = createView(root); if (!view) return;
    if (name === 'basis') view.camera.position.set(3.5, 3, 4.8);
    if (name === 'vertex') { view.camera.position.set(3.4, 2.7, 4.6); view.orbit.target.set(.55, .35, 0); }
    if (name === 'render') { view.camera.position.set(2.6, 2, 4.4); view.grid.visible = false; }
    view.orbit.update();
    ui.innerHTML = `<div class="lab-options">${config.options}</div><div class="lab-steps" role="group" aria-label="实验步骤">${config.steps.map((s,i) => `<button type="button" data-step="${i}">${i+1} · ${s}</button>`).join('')}</div><p class="lab-hint">拖动图旋转观察角度，滚轮缩放；切换步骤观察箭头和结果。</p>`;
    let step = 0;
    const redraw = () => {
      ui.querySelectorAll('[data-step]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.step) === step)));
      view.clear(); config.draw(view, ui, out, step); view.render();
    };
    ui.addEventListener('click', e => { const button = e.target.closest('[data-step]'); if (button) { step = Number(button.dataset.step); redraw(); } });
    ui.addEventListener('input', redraw); ui.addEventListener('change', redraw);
    redraw();
  }

  const origin = () => vec(0,0,0);
  const optionsK = `<label>竖直参数 k <input data-k type="range" min="0" max="1" step="0.1" value="1"><output data-k-value>1</output></label>`;
  startLab('direction', {
    options: optionsK,
    steps: ['相机方向', '调整 Y', '归一化'],
    draw(v, ui, out, step) {
      const k = Number(ui.querySelector('[data-k]').value); ui.querySelector('[data-k-value]').textContent = fmt(k);
      const O = origin(), C = vec(0,3,4), foot = vec(0,0,4), D = vec(0,3*k,4), N = D.clone().normalize();
      v.axes(); v.dot(O,0xffffff,'O'); v.dot(C,0xffd07a,'相机 C',vec(.12,.42,0));
      v.dot(foot,0xffd07a,'投影'); v.line(C,foot,0xffd07a,true); v.line(O,foot,0xffd07a,true);
      v.arrow(O,C,0xffd07a);
      if (step >= 1) { v.dot(D,0xff9274,'D',vec(.15,-.3,0)); v.arrow(O,D,0xff9274); }
      if (step >= 2) v.arrow(O,N,0xa9dfb4,'N',vec(.14,.18,0));
      const descriptions = [
        `C − O = ${tuple(C)} − (0, 0, 0) = ${tuple(C)}。黄色箭头从中心指向相机。`,
        `D = (0, 3 × ${fmt(k)}, 4) = ${tuple(D)}。橙色 D 的高度缩放，水平分量不变。`,
        `|D| = ${fmt(D.length())}；N = D ÷ |D| = ${tuple(N)}。绿色方向箭头长度为 1。`
      ];
      out.innerHTML = `<strong>${descriptions[step]}</strong><br><span>把 k 从 1 调到 0：D 从指向 C 降到水平面，N 也指向 C 的水平投影。</span>`;
    }
  });

  startLab('basis', {
    options: `<label>观察方向 <select data-case><option value="default">教学例子 C = (0, 3, 4)</option><option value="overhead">正上方 C = (0, 4, 0)</option></select></label>`,
    steps: ['选参考轴 A', '叉积求 R', '叉积求 U'],
    draw(v, ui, out, step) {
      const overhead = ui.querySelector('[data-case]').value === 'overhead';
      const N = overhead ? vec(0,1,0) : vec(0,.6,.8);
      const A = overhead ? vec(0,0,1) : vec(0,1,0);
      const cross = A.clone().cross(N), R = cross.clone().normalize(), U = N.clone().cross(R).normalize();
      const O = origin(); v.axes(); v.dot(O,0xffffff,'O');
      v.arrow(O,N.clone().multiplyScalar(2),0xff9274,'N');
      v.arrow(O,A.clone().multiplyScalar(2),0xffd07a,overhead ? 'A = Z' : 'A = Y');
      if (step >= 1) v.arrow(O,R.clone().multiplyScalar(2),0x82c7ec,'R');
      if (step >= 2) v.arrow(O,U.clone().multiplyScalar(2),0xa9dfb4,'U');
      const reason = overhead ? 'N = (0, 1, 0)，Y × N = (0, 0, 0)，因此选 A = Z。' : 'N = (0, 0.6, 0.8)，不接近平行 Y，因此选 A = Y。';
      const lines = [reason, `A × N = ${tuple(cross)}；R = normalize(A × N) = ${tuple(R)}。`, `N × R = ${tuple(U)}；归一化后 U = ${tuple(U)}。`];
      out.innerHTML = `<strong>${lines[step]}</strong><br><span>A 是计算右方向的参考轴，U 才是最后得到的板面上方向。</span>`;
    }
  });

  startLab('vertex', {
    options: `<label>旋转中心 <select data-center><option value="actual">源码：O = (0, 0, 0)</option><option value="teaching">教学假设：O = (2, 0, 0)</option></select></label>`,
    steps: ['求偏移', '沿 R 走', '再沿 U 走', '连两条边'],
    draw(v, ui, out, step) {
      const shifted = ui.querySelector('[data-center]').value === 'teaching';
      const O = shifted ? vec(2,0,0) : origin();
      const R = vec(1,0,0), U = vec(0,.8,-.6);
      const Rpoint = O.clone().add(R), result = Rpoint.clone().add(U);
      v.dot(O, 0xffffff, 'O');
      const old = [vec(-1,-1,0),vec(1,-1,0),vec(1,1,0),vec(-1,1,0)].map(p => p.add(O));
      const [, B, P] = old;
      old.forEach((p,i) => v.line(p,old[(i+1)%4],0xffffff,true));
      v.dot(P, 0xffffff, '原 P', vec(0,.24,0), 'right');
      v.dot(B, 0xffffff, '原 B', origin(), 'right');
      if (step === 3) {
        const leftTop = O.clone().sub(R).add(U);
        const rightBottom = Rpoint.clone().sub(U);
        const leftBottom = O.clone().sub(R).sub(U);
        const topEdge = result.clone().sub(leftTop);
        const rightEdge = result.clone().sub(rightBottom);
        v.plane([leftBottom, rightBottom, result, leftTop], 0xa9dfb4);
        v.arrow(leftTop, topEdge, 0x82c7ec);
        v.arrow(rightBottom, rightEdge, 0xa9dfb4);
        v.label('2R', leftTop.clone().lerp(result, .5), '#82c7ec', vec(.3,.43,0));
        v.label('2U', rightBottom.clone().lerp(result, .5), '#a9dfb4', vec(1.1,0,0));
        v.line(P, result, 0xffd07a, true);
        v.line(B, rightBottom, 0xffd07a, true);
        v.dot(leftTop, 0x82c7ec, 'L′', origin(), 'left');
        v.dot(rightBottom, 0xffb361, 'B′', origin(), 'left');
        v.dot(result, 0xffb361, 'P′', origin(), 'right');
        out.innerHTML = `<strong>右上 P ${tuple(P)} → P′ ${tuple(result)}</strong><br>
          <strong>右下 B ${tuple(B)} → B′ ${tuple(rightBottom)}</strong><br>
          <span>横边 L′ → P′。两点都沿 U 走 1，沿 R 一左一右，相隔 2R = ${tuple(topEdge)}。</span><br>
          <span>竖边 B′ → P′。两点都沿 R 走 1，沿 U 一下一上，相隔 2U = ${tuple(rightEdge)}。</span>`;
        return;
      }
      v.axes(); v.line(O,P,0xffffff,true);
      if (step >= 1) { v.arrow(O,R,0x82c7ec,'1 × R',vec(.1,-.22,0)); v.dot(Rpoint,0x82c7ec); }
      if (step === 2) { v.arrow(Rpoint,U,0xa9dfb4); v.label('1 × U',Rpoint.clone().addScaledVector(U,.5),'#a9dfb4',vec(.55,0,0)); v.dot(result, 0xffb361, 'P′', origin(), 'right'); }
      const lines = [
        `centerOffs = P − O = ${tuple(P)} − ${tuple(O)} = (1, 1, 0)。先获得相对中心的偏移。`,
        `O + 1 × R = ${tuple(O)} + ${tuple(R)} = ${tuple(Rpoint)}。`,
        `O + 1 × R + 1 × U = ${tuple(Rpoint)} + ${tuple(U)} = ${tuple(result)}。`
      ];
      out.innerHTML = `<strong>${lines[step]}</strong><br><span>原板右上 P = ${tuple(P)}，右下 B = ${tuple(B)}。</span>`;
    }
  });

  startLab('render', {
    options: `<label>表面点的 U <input data-u type="range" min="0.05" max="0.95" step="0.05" value="0.25"><output data-u-value>.25</output></label><label>表面点的 V <input data-v type="range" min="0.05" max="0.95" step="0.05" value="0.25"><output data-v-value>.25</output></label><label>纹理 Alpha <input data-alpha type="range" min="0" max="1" step="0.1" value="0.5"><output data-alpha-value>.5</output></label><label>_Color.a <input data-color-alpha type="range" min="0" max="1" step="0.1" value="0"><output data-color-alpha-value>0</output></label>`,
    steps: ['插值得 UV', '采样纹理', '染色 RGB', '透明混合'],
    draw(v, ui, out, step) {
      const number = key => Number(ui.querySelector(`[data-${key}]`).value);
      const u = number('u'), w = number('v'), alpha = number('alpha'), ca = number('color-alpha');
      ['u','v','alpha','color-alpha'].forEach(key => ui.querySelector(`[data-${key}-value]`).textContent = fmt(number(key)));
      const samples = [[1,.5,0], [.2,.7,1], [.3,.8,.4], [1,.85,.2]];
      const selected = (u >= .5 ? 1 : 0) + (w >= .5 ? 2 : 0), sample = samples[selected], tint = [.5,1,1], src = sample.map((c,i) => c*tint[i]);
      const bg = [0,0,1], blended = mix(src,bg,alpha);
      // Draw a simplified UV-aligned board in object XY; select the matching colored texel region.
      const bgMesh = new T.Mesh(new T.PlaneGeometry(3,3),new T.MeshBasicMaterial({color:0x0000ff,side:T.DoubleSide})); bgMesh.position.z = -.1; v.layer.add(bgMesh);
      samples.forEach((s,i) => {
        const color = step >= 2 ? s.map((x,j) => x*tint[j]) : s;
        const mat = new T.MeshBasicMaterial({color:new T.Color(...color),side:T.DoubleSide,transparent:step >= 3,opacity:step >= 3 ? alpha : 1,depthWrite:step < 3});
        const mesh = new T.Mesh(new T.PlaneGeometry(1,1),mat);
        mesh.position.set(i%2 ? .5 : -.5, i>=2 ? .5 : -.5,0); v.layer.add(mesh);
      });
      const Q = vec(2*u-1,2*w-1,.08);
      v.dot(Q,0xffffff,'Q'); v.label('UV (0, 0)',vec(-1,-1,.05));
      const lines = [
        `此示例四角 UV 分别为 (0,0) 到 (1,1)；光栅化后 Q 插值得到 UV = (${fmt(u)}, ${fmt(w)})。`,
        `tex2D(_MainTex, UV) → 纹理 RGBA = ${rgb([...sample,alpha])}。白点选中的色块决定 RGB。`,
        `采样 RGB ${rgb(sample)} × _Color.rgb ${rgb(tint)} = ${rgb(src)}；输出 Alpha 仍为 ${fmt(alpha)}。`,
        `源 RGB ${rgb(src)} × ${fmt(alpha)} + 背景 ${rgb(bg)} × (1 − ${fmt(alpha)}) = ${rgb(blended)}。_Color.a = ${fmt(ca)}，没有参与。`
      ];
      out.innerHTML = `<strong>${lines[step]}</strong><br><span>色块、坐标和颜色为线性教学示例；UV 是纹理的二维坐标，不是三维空间位置。画面仅示意，数值以公式为准。</span>`;
    }
  });
})();

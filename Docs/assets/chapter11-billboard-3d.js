/* Billboard teaching scene. All coordinates below are in object space. */
(() => {
  const host = document.getElementById('three-view');
  const fallback = document.getElementById('view');
  const message = document.getElementById('three-message');
  if (!window.ShadowLabThree) {
    message.textContent = 'Three.js 未加载，以下显示静态投影；请确认本页与 Docs/assets 目录一起保存。';
    return;
  }
  const { THREE, OrbitControls } = window.ShadowLabThree;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (error) {
    message.textContent = '当前浏览器无法启动 WebGL，以下显示静态投影。';
    return;
  }
  fallback.setAttribute('hidden', '');
  host.appendChild(renderer.domElement);
  let contextLost = false;
  renderer.domElement.addEventListener('webglcontextlost', () => {
    contextLost = true;
    host.hidden = true;
    fallback.removeAttribute('hidden');
    message.textContent = '三维画面不可用，以下显示静态投影；请尝试重新打开页面。';
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x173a38);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(44, 1, .1, 100);
  camera.position.set(7, 5, 9);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.7, 0);
  controls.enablePan = false;
  controls.minDistance = 4;
  controls.maxDistance = 24;
  controls.update();
  const grid = new THREE.GridHelper(10, 10, 0x53796c, 0x355a53);
  scene.add(grid);
  const movable = new THREE.Group();
  scene.add(movable);
  const V = (a) => new THREE.Vector3(...a);
  const origin = new THREE.Vector3();
  function label(text, point, color = '#ffffff') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.font = 'bold 28px Microsoft YaHei, sans-serif';
    ctx.strokeStyle = '#173a38';
    ctx.lineWidth = 6;
    ctx.strokeText(text, 5, 42);
    ctx.fillStyle = color;
    ctx.fillText(text, 5, 42);
    const map = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }));
    sprite.position.copy(point).add(new THREE.Vector3(.3, .2, 0));
    sprite.scale.set(1.45, .36, 1);
    sprite.renderOrder = 3;
    movable.add(sprite);
  }
  function dot(pos, color, name) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(.075, 14, 10), new THREE.MeshBasicMaterial({ color }));
    mesh.position.copy(pos);
    movable.add(mesh);
    if (name) label(name, pos, '#' + new THREE.Color(color).getHexString());
  }
  function line(a, b, color, dashed = false) {
    const geometry = new THREE.BufferGeometry().setFromPoints([a, b]);
    const material = dashed ? new THREE.LineDashedMaterial({ color, dashSize: .15, gapSize: .09 }) : new THREE.LineBasicMaterial({ color });
    const item = new THREE.Line(geometry, material);
    if (dashed) item.computeLineDistances();
    movable.add(item);
  }
  function arrow(from, direction, color, name) {
    const len = direction.length();
    if (len < 1e-8) return;
    const item = new THREE.ArrowHelper(direction.clone().normalize(), from, len, color, .25, .13);
    movable.add(item);
    if (name) label(name, from.clone().add(direction), '#' + new THREE.Color(color).getHexString());
  }
  function release(obj) {
    obj.traverse((item) => {
      if (item.geometry) item.geometry.dispose();
      for (const material of item.material ? [item.material].flat() : []) {
        if (material.map) material.map.dispose();
        material.dispose();
      }
    });
  }
  function update(c, n, r, u, p) {
    while (movable.children.length) {
      const item = movable.children[0];
      movable.remove(item);
      release(item);
    }
    // Object-space axes and original (unrotated) XY board.
    arrow(origin, V([2, 0, 0]), 0xb4c5bf, 'X');
    arrow(origin, V([0, 2, 0]), 0xb4c5bf, 'Y');
    arrow(origin, V([0, 0, 2]), 0xb4c5bf, 'Z');
    const original = [V([-1,-1,0]), V([1,-1,0]), V([1,1,0]), V([-1,1,0]), V([-1,-1,0])];
    original.slice(0, -1).forEach((v, i) => line(v, original[i + 1], 0xe8e8e8, true));
    const cameraPoint = V(c);
    const foot = V([c[0], 0, c[2]]);
    dot(origin, 0xffffff, 'O');
    dot(cameraPoint, 0xffd07a, 'C 相机');
    dot(foot, 0xffd07a, 'C 的水平投影');
    line(cameraPoint, foot, 0xffd07a, true);
    line(origin, foot, 0xffd07a, true);
    line(origin, cameraPoint, 0xffd07a, true);
    const oldPoint = V([1,1,0]);
    dot(oldPoint, 0xffffff, 'P 原点位');
    if (r && u && n && p) {
      const R = V(r), U = V(u), N = V(n), point = V(p);
      const corners = [R.clone().negate().sub(U), R.clone().sub(U), R.clone().add(U), R.clone().negate().add(U)];
      const vertices = corners.flatMap(v => v.toArray());
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      geometry.computeVertexNormals();
      movable.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xa9dfb4, side: THREE.DoubleSide, transparent: true, opacity: .28, depthWrite: false })));
      corners.forEach((v, i) => line(v, corners[(i + 1) % 4], 0xa9dfb4));
      arrow(origin, R, 0x82c7ec, '1 × R');
      arrow(R, U, 0xa9dfb4, '再走 1 × U');
      arrow(origin, U, 0xa9dfb4, 'U');
      arrow(origin, N.multiplyScalar(1.35), 0xff9274, 'N');
      dot(point, 0xffb361, 'P′ 新点位');
      line(oldPoint, point, 0xffb361, true);
    }
    render();
  }
  function render() {
    if (contextLost) return;
    const width = host.clientWidth || 600;
    const height = Math.max(300, Math.min(440, width * .62));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  controls.addEventListener('change', render);
  window.addEventListener('resize', render);
  message.textContent = '拖动三维图旋转观察视角；滚轮缩放。图中 C 是 Shader 用的相机位置，拖动画面只改变观察角度，不移动 C。';
  window.renderBillboard3D = update;
})();

---
name: interactive-html-tutorial
description: 设计、修订并验收 Shader/图形学交互式 HTML 与 Three.js 3D 教程页。新建或修改 Docs/*.html 可视化实验、降噪排版或排查孤儿数字/文字墙/标签遮挡时触发。
---

# Shader / 图形学交互式 HTML & Three.js 教程制作指南

> 融合开源社区五个交互讲解与设计 Skill 的核心方法论（均 MIT）：
> - [`nicobailon/visual-explainer`](https://github.com/nicobailon/visual-explainer)（视觉优先、箭头带动词、大表转图）
> - [`barisgit/explainer-skill`](https://github.com/barisgit/explainer-skill)（动笔前三问 Click / Picture / What-if）
> - [`gmchande/explorable-skills`](https://github.com/gmchande/explorable-skills)（先猜再揭晓、教学测试、变量同色、删口水话）
> - [`pbakaus/impeccable`](https://github.com/pbakaus/impeccable)（反 AI 味减法 `distill` 与微文案澄清 `clarify`）
> - [`analyticalmonk/explain-this`](https://github.com/analyticalmonk/explain-this)（源码事实核对门禁）
> 并结合本仓库 Unity URP / Three.js 离线实验的实踩坑位。

## 1. 动笔前先定死 3 件事（Explainer 三问）

写任何一行 HTML/JS 之前先定清，定不清就不动笔：
1. **The Click（顿悟句）**：读者看完 1 分钟后能脱口而出的那一句话（直接回答原问题，不写标题党）。
2. **The Picture（核心图）**：不读正文、光看这张图就能看懂顿悟句的画面——**直接画机制本身，不画写着名字的方块流程**。
3. **The What-if（第一控件）**：读者对着图最想拨动的 1 个滑块或反例开关（改输入 → 眼前画面立即给出肉眼可见的后果）。

## 2. 视觉优先与反 AI 味降噪

1. **图是脊梁，文字只是图注（Show, don't tell）**：
   - 每一步都要有**画布/SVG 视觉变化**直接对应本步代码；**绝不允许某一步只剩文字算式没有对应图示**（如讲 `_BlitScaleBias.xy` + `clamp` 必须画出“大显存黑边外框 vs 有效画面内框 + 点撞墙弹回边界”）。
   - **能写进图里当标注的短语，不要写成段落句子**；正文每段严格 **1–2 句短句**，每段只做一件事。删除“值得一提的是 / 值得注意的是 / 在现代渲染中”等口水开头；按钮和标签写清行为结果，不用“继续 / 提交”等空泛词。
2. **架构与管线图规范**：
   - 箭头必须标注**具体动词**（如 `writes`、`samples`、`invalidates`、`blits`），禁止光秃秃的连线。
   - 数据对照超过 **4 行 3 列** 时，优先转成可视化图示或小倍数对比，不堆大表格。
3. **锁定唯一共享色板，严禁自由发明 hex**：
   - 所有新建或翻新的 `Docs/*.html` **必须**引入 `<link rel="stylesheet" href="assets/tutorial-theme.css">` 并直接复用其中的 CSS 变量（`--bg / --surface / --canvas / --code-bg / --ink / --muted / --line / --accent / --ok / --warn / --danger`）。
   - **禁用**：旧版脏黄米纸/老式墨绿/浑浊深青黑/荧光薄荷（`#f4f1e6 / #f4f0e4 / #1d5d4d / #216150 / #0b1e23 / #4ee6b8`）、背景圆点 `radial-gradient` 纹理、紫蓝渐变、玻璃拟态、`卡片套卡片`、装饰性 emoji、无意义圆角图标块、灰字压彩色底。
   - **版式服从内容，不设固定栏宽或死模板**：按画面与推导密度自由选宽幅单栏叙事流、上实验下讲解、或宽画布 + 轻量侧控，底线是**留白舒展、图与公式不挤成窄条**。修订时整合替换旧块，绝不往同一页堆叠零散小实验。
4. **变量颜色恒定（Color-stable variables）**：
   - 在 `<style>` 顶部为关键命名量定义固定 CSS 变量（如 `--c-world`、`--c-depth`、`--c-normal`）。
   - 正文首次提及、画布描边/点、滑块、行内算式项**全程复用同一颜色**，让读者记一次就能跨图秒懂；同时仍用形状、位置、虚实和差异编码状态（不只靠颜色），几何变换同屏保留原位（空心/虚线）与新位（实心/实线箭头）。

## 3. 交互设计：教学测试与先猜再揭晓

1. **每个交互必须过教学测试**：填完 `读者改变 ___，以理解 ___`。写不出或显得敷衍（如“改配色看数据”“点按钮看下一段”）就**砍掉**；静态排版胜过无效交互。
2. **反直觉处先猜再揭晓（Predict-then-reveal）**：遇到反直觉机制（如关掉 `ZWrite`、透视除 `w`、`clamp` 边界、URP Pass 顺序、权重归零），优先放一个**先选/先拖再点揭晓**的小步骤，让读者在看到真相前先做判断（哪怕猜错，也远胜被动阅读）。
3. **一键反例开关**：关键步骤必须配“少这行代码会坏成什么样”的预设（如不除 `D.w`、关掉 `clamp` 采到黑边、步长过大裂成重影）。

## 4. 推导自洽、不凭空冒数

1. **顶部精简「当前核心前提条」**：只列主推导链真正用到的核心输入（当前点、深度、滑块值），不把干扰视线的底层投影常数全摊在顶部刷屏。
2. **公式与代码双轨分流（严禁硬套公式）**：
   - **真有代数/几何推导**的步骤（如矩阵求逆 `D / D.w`、透视除法、权重归一化）：用「清晰符号公式 ↔ 同结构实时数值代入」成对呈现（如 $C \xrightarrow{\div w_c} H$、$D = \frac{1}{w_c}W$、$W = D / D.w$）；每步只展示 2–5 行关键代码，完整 4×4 矩阵等放 `<details>`。
   - **普通赋值、API 调用、`if`/`for`/`clamp`、累加求平均**的步骤：**禁止**翻译成自造数学符号（如把 `stepUV` / `clampedUV` / `sum` 改写成 `Δuv` / `uv_k^safe` / `∑`），改用**左完整真实代码（带源文件行号、不删关键行、不扔到底部孤岛）· 右实时值与 1 句白话**的逐行对照；循环追踪表必须与真实 `for` 初值一致（循环前初始化就标「循环前」，禁止编造 `it = 0`）。
3. **单点固定复算**：同一推导链锁定同一观察点与符号，拖动滑块时图与实值同步更新。

## 5. 本仓库离线 Three.js 工程约定

- **零外链离线可开**：禁止外部 CDN；3D 页面加载本地包 `<script src="assets/three-shadowlab.js"></script>`。
- **正确导出名**：`three-shadowlab.js` 挂在 **`window.ShadowLabThree`**（`const { THREE, OrbitControls } = window.ShadowLabThree;`），**不是** `window.THREE`。
- **真实矩阵驱动**：3D 视口、2D 放大镜与页面算式共用同一套 `THREE.Matrix4` 实时计算，绝不手写假数。
- **3D 悬浮标签防叠字**：同位置相机/落点/世界点标签按上下左右错开偏移；改版本地 `.js` 时给 `<script src="...?v=N">` 递增版本号防浏览器缓存旧脚本。
- **默认参数有对比度**：正常默认参数必须平滑自然，反例预设必须肉眼刺眼。

## 6. 交付前自动验收（无需用户提醒，主代理自动执行）

1. **动笔前内部自检**：先在内部列清两件事再写 HTML——① 本页出现但未在当前文件声明、也未在前几章讲过的隐式符号（用**不含生僻 API 名的大白话**写清“是什么、从哪来、常见值”）；② 每一步判定为「公式推导」还是「逐行代码对照」。
2. **源码事实核对门禁（Fact-check）**：凡涉及 URP/Shader **可核查断言**（函数/宏作用、API 签名、版本差异、行号与引用代码），必须核对本仓库或当前会话已读的真实源码；未核实不得放行。
3. **脚本实测 + 截图目检**（自动检查零报错、全步骤 1440px/390px 溢出、禁色黑名单、`tutorial-theme.css` 引入、`for (it = 1)` 与 `it = 0` 矛盾）：

```powershell
py -3 .agents/skills/interactive-html-tutorial/scripts/audit_html_tutorial.py Docs/<页面名>.html --shot-dir <scratch目录> --text-out <scratch目录>/text.txt --quiet-text
```

   随后用 `read_file` 直接目检 **1–3 张**关键截图（如 `hero-top.jpg` 与改动的步骤图），确认色温统一、无换行挤爆、无遮挡重叠。
4. **自动独立初读者挑刺（仅新建或大改 HTML 时自动触发）**：不要只靠同一上下文自己夸自己。自动调用 `invoke_subagent`（`TypeName: "research"`, `Model: "flash"`）扮演**“只学完上一章、不懂 URP 内部 API 的初学者”**，只读 `<scratch目录>/text.txt`，限 500 字内只挑 3 类硬伤：① 突然冒出或套娃解释的符号；② 对普通赋值/`for`/`clamp` 硬套公式、砍行或 `it=0` 造假；③ 读不通的逻辑跳跃或孤儿数字。命中硬伤直接修完再交付给用户。
5. **自愈闭环**：每当用户在对话中指出新的讲解或审美缺陷，修完当前文件后顺手把根因沉淀为 1 条不可违背的禁令（写入本文件或 `audit_html_tutorial.py`），不等待用户提醒。

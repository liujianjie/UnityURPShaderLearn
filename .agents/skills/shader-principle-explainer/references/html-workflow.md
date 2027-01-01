# HTML 交互教程工作流（零人工中间闸门 · 隶属 `shader-principle-explainer`）

> 仅在**新建或大改 `Docs/*.html` 交互教程**时按本文件执行。核心铁律：**黄金平衡双段骨架**——顶部先用“解决什么问题 + 现实形象映射 + 干净 3D/2D 成品全貌”建立整体印象，下方顺着**纯 URP 14 HLSL/C# 源码**一步步阅读（连续上下文高亮 + 步内可拖数值滑块 + 本步专属图示），**绝不塞入 Built-in 代码（`CGPROGRAM` / `ForwardBase` / `tex2D` / `UNITY_LIGHT_ATTENUATION`）、Built-in/原书对比或半截工程杂项**。

## 0. 适用范围与免检快车道

- **新建或大改 HTML 教程**（新增推导步骤、重构实验、重写章节）：**强制全自动跑完以下 3 个内部阶段**，全部过线后再向用户交付成品链接。
- **快车道（跳过阶段 1/2，直接改 HTML + 跑脚本 + 自检截图）**：仅改配色/错别字、修单纯 JS 报错、微调标签位置，或 `< 3` 步且不引入新公式/新术语的局部小修。**凡是响应用户「看不懂 / 太干瘪」而重构配图、补写原理正文或拆分步骤的修订，禁止走免检快车道，必须跑完 Playwright 截图 + 独立新鲜 `research` 子代理（`Model: "inherit"`）5 维验收（全部 `≥ 4/5` 才交付）。**
- **禁止中途打扰用户**：全流程默认零暂停；仅当用户在当次请求中**主动**说“先看大纲”时才暂停展示。

## 1. 阶段 1：Planner 冻结「分镜/模型卡」（禁写任何 HTML）

按需读取：
1. [learner-profile.md](learner-profile.md)（知识基线 + 常见误区）。
2. [storyboard-and-review.md](storyboard-and-review.md)（分镜模板）。

执行：
- **源码事实核对（区分已迁 URP 与未迁旧文件）**：
  - 仓库该章**已有 URP 源码**（含 `UniversalPipeline` / `HLSLPROGRAM`）：通读该份真实 URP Shader / C# 源码；所有函数/宏作用、API 签名、行号与常数必须来自已读源码。
  - 仓库该章**仍是 Built-in 旧文件（`CGPROGRAM` / `ForwardBase` 等）或尚无源码**：**严禁绑定 Built-in 文件及其行号**，改用标准 URP 14 精炼参考代码（`HLSLPROGRAM`、`CBUFFER_START(UnityPerMaterial)`、`SAMPLE_TEXTURE2D`、`GetMainLight`）按功能区块展开 Walkthrough。
- **落盘分镜稿**：写入 `<scratch>/storyboard.md`（不污染 `Docs/`），必须写清：
  - **核心现实形象映射（必填，与真实数学方向 100% 一致）**：<用一秒有画面感的现实实体翻译抽象概念，如“亮度 → 地形海拔图，轮廓 → 悬崖”“模糊 → 沙堆向四周摊平”“素描 → 7 张半透明描图纸 + 1 个 7 档调光推子”，并写明**解决什么问题**>
  - **完整的具体数字举例表格 / 1D 过程切片**（如 6–7 格输入 → 中间过程 → 输出）；
  - **顶部全貌视口设计**：<干净克制的 3D/2D 成品全貌，只给 `成品 ↔ 原始对比` 2 态切换 + 1 个全局观察滑块>
  - 动笔前三问（Click / Picture / What-if）、形式化模型表、隐式符号白话表、前置配图词典清单、**原子步骤卡**（顺当前真实源码、带步内可调数值滑块与默认固定试算值）、样段试写。
- **3D 题材硬门禁**：涉及 3D 空间、法线、光照、视锥或观察角度的教程，分镜阶段必须规划离线 Three.js 可旋转 3D 成品全貌视口（`assets/three-shadowlab.js`），严禁降级为纯 2D 纸片图。
- **不自己出考题**：阶段 2 的 5 道闭卷题由独立审稿员自己出。

## 2. 阶段 2：盲审闭卷考 + 双栏冷读（AI 内部互搏）

**严禁**在同一上下文自查，也**严禁**使用 `flash` 轻量模型。

1. 派发**新鲜** `research` 子代理（**`Model: "inherit"`**；不传历史对话、不传 Shader/C# 源码）。
2. 只传 `<scratch>/storyboard.md`、[learner-profile.md](learner-profile.md) 路径，以及 [storyboard-and-review.md](storyboard-and-review.md) 第 3 节的**闭卷审稿 Prompt**，要求输出：
   - **符号依赖溯源表**（含 `❌ 未定义` 即失败）。
   - **审稿员自出 5 道刁钻题并闭卷作答**（缺依据判 `FAIL`）。
   - **逐步复算与 `JUMP` 清单**。
   - **双栏冷读**（“缺了什么” / “多了什么废话”）。
3. **全自动内部回炉**：只要有任一 `❌` / `FAIL` / `JUMP`，主代理直接修订分镜并派新子代理复测（最多 **2 轮全量**；若第 2 轮仍有少数未决项，全部修完后加跑 **1 轮仅查未决项** 的极速复测即收口，随后直接进入阶段 3）。

## 3. 阶段 3：Generator 编码 + 交互冒烟 + 独立 Evaluator 打分

**进入本阶段时再读取** [visual-and-three.md](visual-and-three.md)。

1. **锁定分镜施工**：按「黄金平衡双段骨架」施工——顶部全景区（解决什么问题 + 现实形象映射 + 干净 3D/2D 成品全貌）+ 下方顺纯 URP 14 源码 Walkthrough（连续上下文高亮 + 步内可拖数值滑块 + 本步专属图示）；**严禁塞入 Built-in 语法/宏、原书/Built-in 对比或与主线无关的工程杂项**。
2. **代码行号自动化核对**：
   - 若仓库该章**已有 URP 源码**（强制）：编码后用 Python 脚本把页面 JS/HTML 中标注的每一处 `{ ln, code }` 行号与仓库真实 URP `.shader` / `.cs` 文件逐行比对，确保 **0 行号漂移**后再进视觉验收。
   - 若仓库该章**尚未迁为 URP（仍是 Built-in 旧文件）或尚无源码**：**严禁引用 Built-in 行号**，按功能区块展示标准 URP 14 参考代码（不做 Built-in 行号比对）。
3. **自动化审计 + 真实交互冒烟**（Playwright）：
   ```powershell
   py -3 .agents/skills/shader-principle-explainer/scripts/audit_html_tutorial.py Docs/<页面名>.html --shot-dir <scratch目录> --text-out <scratch目录>/text.txt --quiet-text --smoke-interact
   ```
   过关线：`ERRORS: 0`、`WARNINGS: 0`、全步骤桌面/移动端零溢出、`INTERACT_CHECK: PASS`。
3. **独立 Evaluator 5 维验收**：
   - 将 `--shot-dir` 自动导出的**全部核心步骤低体积截图**（单张 `≤ 250 KB`；图数较多时先用轻量脚本拼成带标签的低体积拼图）与 `<scratch>/text.txt`、`<scratch>/storyboard.md` 交给**独立新鲜 `research` 子代理**（**`Model: "inherit"`**），使用 [storyboard-and-review.md](storyboard-and-review.md) 第 4 节 Prompt 打分（1–5 分）。
   - **一票否决条款**：维度 3（教学连贯性）中，若页面只剩干瘪的 3 行卡片提纲与术语摘要、缺少生动顺畅的原理讲解段落与具体数字/表格举例，直接判 `< 4` 分打回。
   - **回炉线**：任一项 **`< 4` 分** → 主代理直接修 HTML/JS、递增本地 JS `?v=N`、重跑脚本并复测（**最多 2 轮**），**全部 `≥ 4` 分** 后直接交付成品链接。
4. **交付极简**：只给成品链接、3 行以内“本页核心看点 / 关键改进”、验证结果与提交号；不要求用户复核推导或大纲。

## 4. 反打地鼠修订 & 克制沉淀

- **反打地鼠**：用户指出某处看不懂或太干瘪时，修完该处后**必须顺手排查同推导链的后续/同级步骤**，一并修完再交付。
- **克制沉淀**：仅当某类缺陷**重复出现 ≥ 2 次**或属严重回归时，才沉淀 1 条规则进 `references/` 或 `scripts/audit_html_tutorial.py`，禁止堆肥入口 `SKILL.md`。

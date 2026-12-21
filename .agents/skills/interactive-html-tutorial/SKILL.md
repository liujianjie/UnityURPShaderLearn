---
name: interactive-html-tutorial
description: 设计、修订并全自动验收 Shader/图形学交互式 HTML 与 Three.js 教程页（零人工中间闸门：分镜→闭卷考→编码→独立打分）。新建或大改 Docs/*.html 时触发。
---

# Shader / 图形学交互式 HTML 教程工作流（零人工中间闸门）

> **核心定位**：用户是**学习者**而非领域专家，**只看最终成品**。绝不把抽象大纲、试算参数或未决数学项甩给用户审批。
> 借鉴社区面向“无人干预 / 非专家验收”的 6 项实践，并保留本仓库 100% 本地资产：
> - **零人工闭环架构**：Anthropic *Harness Design*（`Planner + Generator + Independent Evaluator` + Playwright，消除自评陷阱）、`TIGER-AI-Lab/TheoremExplainAgent`（5 维自动评分 + 视觉反馈循环）、`HKUDS/DeepTutor`（带常见误区的学习者画像模拟）、`zivtech/harsh-critic`（零上下文盲审防阿谀奉承）、`ifrit98/Explainer`（形式化模型中间层 + 缺了/多了双栏冷读）、`gmchande/explorable-skills`（按需拆文件防规则稀释）。
> - **视觉与写作**：下沉至 [references/visual-and-three.md](references/visual-and-three.md)（仅在编码阶段读取）。

## 0. 适用范围与免检快车道

- **新建或大改 HTML 教程**（新增推导步骤、重构实验、重写章节）：**强制全自动跑完以下 3 个内部阶段**，全部过线后再向用户交付成品链接。
- **快车道（跳过阶段 1/2，直接改 HTML + 跑脚本 + 自检截图）**：仅改配色/错别字、修单纯 JS 报错、微调标签位置，或 `< 3` 步且不引入新公式/新术语的局部小修。**凡是响应用户「看不懂」而重构配图或拆分步骤的修订，禁止走免检快车道跳过独立 Evaluator，必须跑完 Playwright 截图 + 独立新鲜 `research` 子代理（`Model: "inherit"`）5 维验收（全部 `≥ 4/5` 才交付）。**
- **禁止中途打扰用户**：全流程默认零暂停；仅当用户在当次请求中**主动**说“先看大纲”时才暂停展示。

## 1. 阶段 1：Planner 冻结「分镜/模型卡」（禁写任何 HTML）

按需读取：
1. [references/learner-profile.md](references/learner-profile.md)（知识基线 + 常见误区）。
2. [references/storyboard-and-review.md](references/storyboard-and-review.md)（分镜模板）。

执行：
- **源码事实核对**：通读本页涉及的真实 Shader / C# 源码；所有函数/宏作用、API 签名、行号与常数必须来自已读源码。
- **落盘分镜稿**：写入 `<scratch>/storyboard.md`（不污染 `Docs/`），包含：动笔前三问（Click / Picture / What-if）、形式化模型表（实体、固定口算数值、反例）、隐式符号白话表（写明 HTML 落位）、前置配图词典清单、**4 格原子步骤卡**（每步 ≤ 1 个新量、强制走 **Why 坏现场 → What 直观修好 → How 1–2 行代码** 的 *But / Therefore* 因果链、禁跳步词）、样段试写。
- **3D 题材硬门禁**：涉及 3D 空间、法线、光照、视锥或观察角度的教程，分镜阶段必须规划离线 Three.js 可旋转 3D 主视口（`assets/three-shadowlab.js`），严禁降级为纯 2D 纸片图。
- **不自己出考题**：为防止“泄题/只考自己写清楚的”，阶段 2 的 5 道闭卷题由独立审稿员自己出。

## 2. 阶段 2：盲审闭卷考 + 双栏冷读（AI 内部互搏）

**严禁**在同一上下文自查，也**严禁**使用 `flash` 轻量模型“假装初学者挑硬伤”。

1. 派发**新鲜** `research` 子代理（**`Model: "inherit"`**，同级强模型；不传历史对话、不传 Shader/C# 源码）。
2. 只传 `<scratch>/storyboard.md`、[references/learner-profile.md](references/learner-profile.md) 路径，以及 [references/storyboard-and-review.md](references/storyboard-and-review.md) 第 3 节的**闭卷审稿 Prompt**，要求输出：
   - **符号依赖溯源表**（按页面阅读顺序；含 `❌ 未定义` 即失败）。
   - **审稿员自出 5 道刁钻题并闭卷作答**（至少 2 题直击常见误区；只凭字面作答，缺依据判 `FAIL`）。
   - **逐步复算与 `JUMP` 清单**（拿固定数字从头手算；缺依据、超量或用禁词标 `JUMP`）。
   - **双栏冷读**（“缺了什么” / “多了什么废话”）。
3. **全自动内部回炉（绝不甩给用户）**：只要有任一 `❌` / `FAIL` / `JUMP`，主代理直接修订分镜并派新子代理复测（最多 **2 轮全量**；若第 2 轮仍有少数未决项，全部修完后加跑 **1 轮仅查未决项** 的极速复测即收口，随后直接进入阶段 3）。

## 3. 阶段 3：Generator 编码 + 交互冒烟 + 独立 Evaluator 打分

**进入本阶段时再读取** [references/visual-and-three.md](references/visual-and-three.md)。

1. **锁定分镜施工**：把过关分镜当作施工图，**严禁为追求“简洁”擅自删掉推导步骤、变形依据或更换固定数字**。
2. **自动化审计 + 真实交互冒烟**（Playwright）：
   ```powershell
   py -3 .agents/skills/interactive-html-tutorial/scripts/audit_html_tutorial.py Docs/<页面名>.html --shot-dir <scratch目录> --text-out <scratch目录>/text.txt --quiet-text --smoke-interact
   ```
   过关线：`ERRORS: 0`、`WARNINGS: 0`、全步骤桌面/移动端零溢出、`INTERACT_CHECK: PASS`（脚本自动探测 `.steps button` / `[data-w3dstep]` / `.stage-tabs button`，切遍全部步骤并核对按钮/滑块触发变化与 3D 原理双轨完整性）。
3. **独立 Evaluator 5 维验收（消除自评陷阱）**：
   - 将 `--shot-dir` 自动导出的**全部核心步骤低体积截图**（3D 舞台 + 同步原理抽屉，单张 `≤ 250 KB`；若图数较多先用 `py -3.11 -B H:/Orcal/tools/media_prep.py sheet` 拼图）与 `<scratch>/text.txt`、`<scratch>/storyboard.md` 交给**独立新鲜 `research` 子代理**（**`Model: "inherit"`**），使用 [references/storyboard-and-review.md](references/storyboard-and-review.md) 第 4 节 Prompt，按 `TheoremExplainBench` **5 个维度（1–5 分）** 打分，且必查“切换坏现场/修复状态后文案与算式是否同步切换”及“SVG 标注有无压线/压弧/叠字”：
     1. 数学/源码正确性（是否与分镜一致、有无算错）
     2. 图文对齐度（文里说的线/角/箭头在截图里能否直接指出）
     3. 教学连贯性（有无擅自砍步、跳步或过早剧透）
     4. 运行与交互可靠性（结合 `--smoke-interact` 结果）
     5. 视觉排版质量（有无叠字、裁切、换行挤爆、灰字压彩底）
   - **回炉线**：任一项 **`< 4` 分** → 主代理直接修 HTML、递增本地 JS `?v=N`、重跑脚本并复测（**最多 2 轮**），**全部 `≥ 4` 分** 后直接把成品链接交付给用户。
4. **交付极简**：只给成品链接、3 行以内“本页核心看点 / 关键改进”、验证结果与提交号；不要求用户去复核推导或大纲。

## 4. 反打地鼠修订 & 克制沉淀

- **反打地鼠**：若用户看完最终成品指出某处仍看不懂，修完该处后**必须顺手排查同推导链的后续/同级步骤**，一并修完再交付。
- **克制沉淀**：仅当某类缺陷**重复出现 ≥ 2 次**或属严重回归时，才沉淀 1 条规则进 `references/` 或 `audit_html_tutorial.py`，禁止堆肥本文件。

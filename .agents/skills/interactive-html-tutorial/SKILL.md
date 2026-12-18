---
name: interactive-html-tutorial
description: 设计、修订并验收 Shader/图形学交互式 HTML 与 Three.js 教程页（三闸门：分镜→闭卷考→编码）。新建或大改 Docs/*.html 可视化实验、降噪排版或排查跳步/标签遮挡时触发。
---

# Shader / 图形学交互式 HTML 教程工作流

> 融合开源社区 7 项实践的精华并保留本仓库 100% 本地资产：
> - **流程与验收**：`ndif-team/explainer`（大纲审批、先见图再命名、每次 1 个新概念）、`ifrit98/Explainer`（形式化模型中间层、缺了/多了双栏冷读）、Anthropic `doc-coauthoring`（新鲜上下文问答式 Reader Testing）、`gmchande/explorable-skills`（按需拆文件防规则稀释）。
> - **视觉与写作**：`nicobailon/visual-explainer`、`barisgit/explainer-skill`、`pbakaus/impeccable`、`analyticalmonk/explain-this`（均下沉至 [references/visual-and-three.md](references/visual-and-three.md)，写 HTML 时再读）。

## 0. 适用范围与免检快车道

- **新建或大改 HTML 教程**（新增推导步骤、重构实验、重写章节）：**强制走完三道闸门**，严禁跳过分镜直接写 HTML。
- **快车道（跳过闸门 1/2，直接改 HTML + 跑脚本）**：仅改配色/错别字、修单纯 JS 报错、微调标签位置，或极短的 `< 3` 步局部小修（且不引入新公式/新术语）。

## 1. 闸门 1：冻结「分镜/模型卡」（禁写任何 HTML）

写任何一行 HTML/CSS/JS 之前，先按需读取两份参考：
1. [references/learner-profile.md](references/learner-profile.md)（确认哪些基础概念可直接用、哪些必须配图展开）。
2. [references/storyboard-and-review.md](references/storyboard-and-review.md)（按模板填写分镜卡）。

然后执行：
- **源码事实核对（Fact-check）**：通读本页涉及的真实 Shader / C# 源码；凡可核查断言（函数/宏作用、API 签名、行号、公式常数）必须来自已读源码，未核实不得写入。
- **落盘分镜稿**：把分镜写入 `<scratch>/storyboard.md`（不污染 `Docs/`），包含：
  1. 动笔前三问（Click 顿悟句 / Picture 核心图 / What-if 第一控件）。
  2. 形式化模型表（实体、来源、固定试算数值、反例与边界条件）+ 隐式符号白话表。
  3. **4 格原子步骤卡**（每步最多引入 **1 个新量**；**先见图/例，再给术语命名**；显式写出变形依据；禁止出现“显然/易得/从而/直接可得”）。
  4. **5 题预测读者问题**（供闸门 2 闭卷考使用，专挑最容易跳步的“为什么/怎么变”）。
- **样段试写**：若本页包含全新风格的长推导，在分镜末尾附 1 段 3–4 句的示范正文，供后续校准颗粒度。

## 2. 闸门 2：闭卷考 + 双栏冷读（AI 互搏，最多 2 轮）

**严禁**在同一上下文自查自夸，也**严禁**使用 `flash` 轻量模型“假装初学者挑硬伤”。

1. 调用 `invoke_subagent`（`TypeName: "research"`，**`Model: "inherit"`**，与主代理同级强模型；不传历史对话、不传 Shader/C# 源码路径）。
2. 只把 `<scratch>/storyboard.md` 和 [references/learner-profile.md](references/learner-profile.md) 的路径，连同 [references/storyboard-and-review.md](references/storyboard-and-review.md) 中的**闭卷审稿 Prompt 模板**交给它，要求输出 4 项硬检查：
   - **符号依赖溯源表**（每出现 1 个变量/术语必须标注来源；出现 `❌ 未定义` 即判失败）。
   - **5 题闭卷作答**（只凭分镜字面作答；答错或需外部脑补即判 `FAIL`）。
   - **逐步复算与 `JUMP` 清单**（拿分镜固定数字从头算到尾；缺依据或出现禁词标 `JUMP`）。
   - **双栏冷读**（“缺了什么” / “多了什么废话”，防止一压缩就跳步、一展开就啰嗦）。
3. **自动回炉闭环**：只要存在任一 `❌`、`FAIL` 或 `JUMP`，主代理**不打扰用户**，直接修订 `<scratch>/storyboard.md` 并重跑闸门 2（**最多 2 轮**；若第 2 轮仍未归零，停下把具体未决项呈报用户）。

## 3. 闸门 1→3 人工确认暂停（默认开启）

闸门 2 清单归零（`PASS`）后，**先停下来**向用户展示精简版分镜大纲（一行一步：概念 + 新量 + 变形依据 + 配图，必要时附样段与 5 题闭卷通过摘要），请用户花 1–2 分钟扫一眼确认是否还有卡点。
- 收到“行/继续/开始写”后进入闸门 3；收到修改意见后先改分镜（仅对改动步复查，不重跑无关步）。
- **例外**：若用户在当次请求中明确说“全自动 / 直接出成品 / 不用先看大纲”，可跳过此暂停直接进入闸门 3。

## 4. 闸门 3：按图施工写 HTML + 审计 + 图文对照

**进入本阶段时再读取** [references/visual-and-three.md](references/visual-and-three.md)（严格遵守色板、双轨分流、交互设计与离线 Three.js 约定）。

1. **锁定分镜施工**：把已通过的分镜当作施工图，**严禁为了“简洁/好看”擅自砍掉推导步骤、删掉变形依据或更换固定试算数字**。
2. **跑自动化脚本审计**：
   ```powershell
   py -3 .agents/skills/interactive-html-tutorial/scripts/audit_html_tutorial.py Docs/<页面名>.html --shot-dir <scratch目录> --text-out <scratch目录>/text.txt --quiet-text
   ```
   确认零报错、无桌面/移动端溢出、无禁色与教学契约错误。
3. **截图目检 + 图文对照**：用 `read_file` 查看 **1–3 张**关键截图（如 `hero-top.jpg` 与核心 `lab-XX.jpg` / `step-XX.jpg`），按 [references/storyboard-and-review.md](references/storyboard-and-review.md) 第 4 节逐项核对：
   - 分镜要求的每条线、角、步进箭头、标签在图里能否直接指出来？
   - 色温是否统一、无文字换行挤爆、无标签遮挡重叠？
   - **若 HTML 相对分镜做了实质改动**，顺手对照 `<scratch>/text.txt` 复核无新增 `JUMP`。
4. **交付提示**：交付链接时简明说明“哪些已通过闭卷考”，若本页有尚未核实的视觉假设一并标出。

## 5. 反打地鼠修订铁律 & 自愈闭环

- **反打地鼠**：当用户在成品 HTML 上指出某一处跳步或图示不清时，**修完该处后必须顺手排查同推导链的后续/同级步骤是否存在同类跳步**，一并修完再交付，禁止“点一处补一处”。
- **克制沉淀**：仅当某类教学或审美缺陷**重复出现 ≥ 2 次**或属于严重回归时，才沉淀为 1 条规则写入对应的 `references/` 或 `audit_html_tutorial.py`；**不要**把一次性禁令堆回本 `SKILL.md` 稀释主流程注意力。

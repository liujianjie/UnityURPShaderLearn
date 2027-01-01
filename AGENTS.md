# Unity URP Shader 学习项目

用中文交流。学习笔记放在 [Docs](Docs/README.md)。

## 高频任务 → 必读 Skill

| 任务 | 必读 Skill |
| --- | --- |
| 讲解章节 / Shader / URP / 图形学原理，或新建/大改 `Docs/*.md` 与 `Docs/*.html` 交互教程 | [.agents/skills/shader-principle-explainer/SKILL.md](.agents/skills/shader-principle-explainer/SKILL.md) |
| 用户说“教我 / 带我学 / 考考我” | [.agents/skills/socratic-tutor/SKILL.md](.agents/skills/socratic-tutor/SKILL.md) |

## 按任务切片自动提交并推送

- 每完成一个能独立验证、能单独回退的成果，做与改动相称的检查，通过后立即执行 `git commit`，随后执行 `git push` 推送到当前分支的上游。长任务在进入下一个独立切片前完成提交和推送，最后一个切片在答复前推送，无需用户另行提醒。
- 服务于同一成果的小改动合为一次提交。例如，修正一节序列帧教程时，交互页面和配套笔记一起提交。纯问答没有文件改动就跳过。
- 开始前用 `git status --short` 认清已有改动，提交前核对差异，只提交本切片的文件或代码块，保留用户已有的工作区和暂存区改动。提交说明写清完成了什么，交付时附短提交号和实际推送结果。用户明确要求暂缓提交或推送时，按当次要求执行。

## 代码注释规范（按关键度分配，不按行数平摊）

在本项目落地 C# / Shader 学习代码时，拒绝“全文件写教科书式废话”和“为了精简一刀切删光注释”两个极端，遵守**平凡留白、关键讲透**：
- **必须写透的 4 类关键处（2–4 行，必要时附极简数字算例，说清“为什么 + 不这么写会怎样”）**：① 反直觉的数学/Shader 计算（如除以 `lum` 防 `10×9=90` 平方炸亮、`1 - blur` 权重反转）；② GPU 与管线硬约束（如 `cmd.SetGlobalFloat` 录命令流、双图 Ping-Pong、`Load+Store` 防 Tile GPU 丢原图、`Blend` + `ColorMask`）；③ 生僻 URP/HLSL 宏、语义、隐式符号与同名变量跨阶段指向变化（如 `UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX` 与 `SAMPLE_TEXTURE2D_X` 的 VR 配套用途、`Blit.hlsl` 隐式提供的 `Vert / _BlitTexture`、`: SV_Target`，在文件首次出现时讲清，不重复抄）；④ 面板参数的视觉后果与失效边界（如 `iterations = 1` 时 `blurSpread` 不生效、`blurAmount = 1.0` 定格）。
- **跨阶段联动与隐式硬件行为必须写明“谁传给谁 + 谁在算”**：① 涉及多张 RT 或跨帧底片时，在 `Execute()` 开头用 2–3 行标清每张图每帧谁被重画、谁被保留；② 遇到 `Blitter.BlitCameraTexture` 等隐式接线调用，首次出现时直接写清 `source → _BlitTexture`、`destination → RenderTarget (Blend Dst / SV_Target)`、`passIndex → Pass 0/1` 及不传材质即纯拷贝；③ 当核心计算由 GPU 固定管线（如 `Blend`、`ColorMask`）而非 HLSL 函数体完成时，明确点破“Shader 里没写加法、是硬件算的”，并附 1 行单像素或 4 通道具体数值算例（含该 Pass 能否省略的取舍）。
- **多 Pass Shader 必须写清“总览分工 + 真实执行顺序（书写序 ≠ 执行序）”**：凡含 `≥ 2` 个 `Pass` 的 Shader，必须在首个 `Pass` 前用 4–6 行总览注释交代：① 为什么需要这些 Pass（哪些画前台画面、哪些给管线后台供料，以及为何不能合并/为何内联）；② URP 按 `LightMode` 分阶段点名的真实执行顺序与互斥跳过条件（明确点破“书写顺序是把核心画面放前面方便阅读，并非执行顺序”）；③ 每个 `Pass` 标题禁止只写误导顺序的裸编号 `// Pass 1..5`，须标清阶段与角色（如 `[阶段 1 · 后台阴影]`、`[阶段 2 · 后台预处理，与 DepthOnly 互斥]`、`[阶段 3 · 前台画面]`）。
- **明确留白不写**：不给 `Create / Dispose / IsActive / getter` 或 Pass `Name` 写逐行翻译注释；不在同类新脚本里重复抄写前几节已写过的框架教科书（如 `*Parameter`、5 阶段生命周期套话）。
- **隐式符号禁止套娃解释**：凡使用未在当前文件声明且前几章未讲过的引擎变量/宏（如 `_BlitScaleBias`），必须先用**不含生僻 API 名的大白话**写清“是什么、从哪来、常见值是多少”（禁止只写“由 XX 隐式提供”或拿另一个内部属性名解释它），并在实际使用行旁补一句短提示或行号指针（如 `见 L13`）。

## 学习问答自动归档授权

回答本项目学习问题时，默认授权直接将可复用的已核实结论沉淀到 `Docs/*.md`（用户要求只读或本轮不记时跳过）；具体判断标准、分类分流与写作约束见 [study-notes-archiving.md](.agents/skills/shader-principle-explainer/references/study-notes-archiving.md)。

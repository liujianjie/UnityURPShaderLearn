---
name: shader-code-authoring
description: 按学习者知识基线编写、迁移或补注本项目 URP Shader 与 C# 代码：含多 Pass 总览、#pragma 变体宏、固定管线与 6 项注释自检。写/改/补注章节 Shader 或 RendererFeature 时触发。
---

# URP Shader 与配套 C# 代码编写及注释规范

在本项目新建、迁移或补注章节 Shader 与 URP C# 脚本（如 `RendererFeature` / `RenderPass`）时，拒绝“全文件写教科书式废话”和“为了精简一刀切删光注释”两个极端，遵守**平凡留白、关键讲透、每份 Shader 自包含可读**。

## 1. 前置：读取学习者水平基线

动手前先读取 [learner-profile.md](../shader-principle-explainer/references/learner-profile.md)：
- 凡代码涉及 `❌ 默认易忘 / 需补足` 清单或 URP 生僻语法，必须在**当前文件首次出现时**用大白话写清“是什么 + 为什么 + 漏写会怎样”。
- **每个独立 Shader 文件必须自包含可读**：禁止因为“上一章 Shader 写过”而对 `#pragma multi_compile`、多 Pass 顺序、`ColorMask`、`ApplyShadowBias` 等关键处直接裸贴留白。
- 学习者把某项移入 `✅ 已掌握` 后，后续新章节即可自然省略对应展开。

## 2. 5 类必须写透的关键注释

1. **多 Pass 总览 + 阶段标题（书写序 ≠ 执行序）**
   - 凡含 `≥ 2` 个 `Pass` 的 Shader，必须在首个 `Pass` 前用 4–6 行总览注释交代：① 为什么需要这些 Pass（哪些画前台画面、哪些给管线后台供料，以及为何不能合并 / 为何内联）；② URP 按 `LightMode` 分阶段点名的真实执行顺序与互斥跳过条件（明确点破“书写顺序是把核心画面放前面方便阅读，并非执行顺序”）。
   - 每个 `Pass` 标题禁止只写误导顺序的裸编号 `// Pass 1..5`，须标清阶段与角色（如 `[阶段 1 · 后台阴影]`、`[阶段 2 · 后台预处理 · 与 DepthOnly 互斥]`、`[阶段 3 · 前台画面 1/2]`）。

2. **编译变体宏（`#pragma multi_compile*` / `shader_feature*`）**
   - 写清编了哪几档（明确点破开头的 `_` 代表“关闭该组宏的默认档”）、`_vertex` / `_fragment` 缩小裂变范围的用意，以及**漏写这行的直接后果**（如 `MAIN_LIGHT_CALCULATE_SHADOWS` 未定义，导致 `shadowAttenuation` 恒为 `1` 收不到实时阴影）。

3. **反直觉数学与边界保护（2–4 行，必要时附极简数字算例）**
   - 说清“为什么 + 不这么写会怎样”，例如：`6.0 - hatchFactor` 防亮部白环、`normalVS.z = -0.5` 防背面外扩戳破正面、`ApplyShadowBias` 防阴影暗疮、除以 `lum` 防平方炸亮、`1 - blur` 权重反转。

4. **GPU / URP 管线硬约束与固定管线状态（写明“谁传给谁 + 谁在算”）**
   - 说明 `CBUFFER_START(UnityPerMaterial)` 保 SRP Batcher、`cmd.SetGlobalFloat` 录命令流、双图 Ping-Pong、`Load+Store` 防 Tile GPU 丢原图等约束。
   - 非平凡的 `Cull / ZWrite / ZTest / Blend / ColorMask` 须说明视觉或带宽目的；核心计算由硬件固定管线完成而非 HLSL 函数体时，明确点破“Shader 里没写加法、是硬件算的”并附 1 行数值算例。
   - 后处理 C# 涉及多张 RT 或跨帧底片时，在 `Execute()` 开头用 2–3 行标清每张图谁被重画、谁被保留；首次出现 `Blitter.BlitCameraTexture` 时写清 `source → _BlitTexture`、`destination → RenderTarget (Blend Dst / SV_Target)`、`passIndex → Pass 0/1` 及不传材质即纯拷贝。

5. **隐式引擎变量与宏（禁止套娃解释）**
   - 凡使用未在当前文件声明的引擎变量/宏（如 `_BlitScaleBias`、`_LightDirection`、`UNITY_REVERSED_Z`、`UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX`、`SAMPLE_TEXTURE2D_X`、`Blit.hlsl` 提供的 `Vert / _BlitTexture`、`: SV_Target`），首次出现须先用**不含生僻 API 名的大白话**写清“是什么、从哪来、常见值是多少”（禁止只写“由 XX 隐式提供”或拿另一个内部属性名解释它），并在使用行旁补短提示或行号指针。

## 3. 明确留白边界（不写教科书废话）

- 不给 `Create / Dispose / IsActive / getter`、Pass `Name` 或直观的简单赋值写逐行翻译注释。
- 不在同类 C# `RendererFeature` 脚本里重复抄写前几节已讲透的框架生命周期套话（如 `*Parameter`、5 阶段生命周期模板）。

## 4. 交付前 6 项强制自检表

写完或补注完 Shader / C# 后，逐项核对再交付：

- [ ] `≥ 2` 个 Pass 时，首个 Pass 前有总览地图，各 Pass 标题标了 `[阶段 · 角色]` 而非裸编号 `Pass 1..5`？
- [ ] 所有 `#pragma multi_compile*` / `shader_feature*` 均已写清“开关档位 + `_` 默认档 + 漏写后果”？
- [ ] 所有 `ColorMask / Blend / Cull / ZWrite / ZTest` 中非平凡状态均已写清视觉/带宽目的？
- [ ] 所有隐式变量/宏（`_LightDirection`、`UNITY_REVERSED_Z`、`_BlitScaleBias` 等）首次出现均已用大白话讲透？
- [ ] 反直觉数学/边界保护与面板失效边界（如 `iterations = 1` 时 `blurSpread` 不生效）均有极简因果或数字例？
- [ ] 对照 `learner-profile.md` 的 `❌` 清单，无生僻概念一笔带过？

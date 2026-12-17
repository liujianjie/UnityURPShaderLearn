# 第 12 章 URP 自定义后处理

<!-- prompt-archive:begin -->

## 当前方向

用 interactive-html-tutorial Skill 自主安排基于深度纹理的运动模糊 HTML 的版式和阅读节奏，讲清 `Frag()` 四步及数值变化。保留 Three.js 双相机视锥，把公式和同结构的实时代入放在一起，并在第四步展示 `_BlitScaleBias.xy` 界定的有效画面、黑边留白、UV 采样步进、边界钳制与颜色累加。

## 关键转折

- **2026-12-10** 用户反馈移除后仍报错。（原文 [#112](#prompt-112)）
- **2026-12-11** 用户反馈报错已消失，边缘检测仍未生效，排查重点转到恢复边缘检测效果。（原文 [#113](#prompt-113)、[#114](#prompt-114)、[#115](#prompt-115)）
- **2026-12-11** 在追问 `Vertex` 与 `vertex` 的报错差异后，用户确认三个类已写好，学习重点从补齐代码转到理解 C# 的协作流程。（原文 [#116](#prompt-116)、[#117](#prompt-117)、[#118](#prompt-118)）
- **2026-12-11** 用户明确要求把这次讲解保存在项目中合适的位置。（原文 [#119](#prompt-119)）
- **2026-12-11** 用户从 `edge=1` 追问到卷积逐格计算怎样找出轮廓。确认海拔图和滑窗算例能讲清原因后，决定把这种讲法留给后续模型复用。（原文 [#120](#prompt-120)、[#121](#prompt-121)、[#122](#prompt-122)、[#123](#prompt-123)、[#124](#prompt-124)）
- **2026-12-12** 用户明确要照着给出的源码和步骤自行修改。讲解高斯模糊时，用户指出在简单算例中间插入复杂内核会打断阅读，并追问怎样让后续对话也按由浅入深的顺序解释原理。（原文 [#126](#prompt-126)、[#127](#prompt-127)、[#128](#prompt-128)、[#129](#prompt-129)、[#130](#prompt-130)）
- **2026-12-15** 用户确认已做出第 12.4 节的高斯模糊效果，学习重点转到理解 C#、Unity 配置和 Shader 在一帧里如何接力。（原文 [#138](#prompt-138)、[#139](#prompt-139)、[#140](#prompt-140)、[#143](#prompt-143)）
- **2026-12-15** 用户明确要弄懂运动模糊效果是怎么产生的，并沿用由浅入深的原理讲解规则。此前同链接的两次提问见《零散提示词》[#141](零散提示词.md#prompt-141)、[#142](零散提示词.md#prompt-142)。（原文 [#144](#prompt-144)）
- **2026-12-16** 运动模糊的提问从原理延伸到更改步骤和源码，随后要求沿用项目规则讲解 Bloom 效果的原理。（原文 [#145](#prompt-145)、[#146](#prompt-146)）
- **2026-12-16** 用户希望讲解配上效果前后对照，并认可用 HTML 保留交互图示。Bloom 从原理讲解推进到实现代码和注释，手动操作由用户负责。（原文 [#147](#prompt-147)、[#148](#prompt-148)、[#151](#prompt-151)）
- **2026-12-16** 用户指出 Bloom 正常合成分支的写法难懂，随后把审查范围扩展到 Bloom 实现中其余难读或多余的代码和注释。（原文 [#156](#prompt-156)、[#158](#prompt-158)、[#160](#prompt-160)）
- **2026-12-16** 用户指出 Bloom 第一版注释过多，调整后又过少，要求在两版之间找到合适的注释详略。（原文 [#163](#prompt-163)）
- **2026-12-16** 用户明确要求按关键逻辑分配注释篇幅，确认调整后的 Bloom 注释符合预期，并要求把这一标准延续到后续对话。（原文 [#166](#prompt-166)、[#167](#prompt-167)、[#168](#prompt-168)）
- **2026-12-16** 用户指出 Bloom Shader 的注释还有没讲清的地方，举出 `UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX`，随后追问 `FragExtractBright` 怎样提取亮部并让暗部输出为 0。（原文 [#169](#prompt-169)、[#170](#prompt-170)、[#171](#prompt-171)）
- **2026-12-16** 用户要求按新规则配图重讲，随后推进到实现代码和注释，手动操作由用户负责。场景物体的材质先核对并使用对应的 Shader。（原文 [#172](#prompt-172)、[#173](#prompt-173)、[#174](#prompt-174)）
- **2026-12-16** 运动模糊的关注点从核对场景材质转向逐帧追踪底片。用户要求用前两帧的新旧底片把格子的变化落实到代码，随后追问 C# 向 Shader 传图的过程和两个 Pass 的分工，明确要加强这些地方的注释。（原文 [#176](#prompt-176)、[#177](#prompt-177)、[#178](#prompt-178)、[#179](#prompt-179)、[#180](#prompt-180)）
- **2026-12-16** 用户先追问累积式运动模糊的注释规则有无落地，随后转向基于深度纹理的运动模糊，要求按本地规则讲清原理，接着实现代码并写注释，手动操作由用户负责。（原文 [#181](#prompt-181)、[#182](#prompt-182)、[#183](#prompt-183)）
- **2026-12-17** 用户指出只看 Frag 的源码难以理解，要求用 HTML 和 Three.js 展示其运算原理。（原文 [#184](#prompt-184)）
- **2026-12-17** 用户反馈 HTML 排版过挤，页面直接给出数值后仍看不出 D.w 为什么恰好等于 1 ÷ 2.85（约 0.351）。另有追问要求解释由 NDC 补 w = 1 得到齐次形式时，NDC、齐次形式和齐次坐标各是什么意思。（原文 [#188](#prompt-188)、[#189](#prompt-189)、[#190](#prompt-190)）
- **2026-12-17** 用户核对 D.w 算例时发现页面缺少代入数值的出处，要求检查整页的同类问题。第四步也缺少采样代码的讲解，用户要求借助 GitHub 上合适的讲解 Skill 重构页面，并用 Skill 记录历次网页教程的问题。（原文 [#191](#prompt-191)、[#192](#prompt-192)、[#193](#prompt-193)、[#194](#prompt-194)、[#195](#prompt-195)）
- **2026-12-17** 用户对照对话里的公式与网页里的代入值才看懂 D.w 的推导，明确要求讲解时把两者放在一起。随后指出右侧讲解区过窄，要求核对新版讲解 Skill 的布局建议，并为后续教程留出足够的讲解空间。（原文 [#196](#prompt-196)、[#197](#prompt-197)、[#198](#prompt-198)、[#199](#prompt-199)、[#200](#prompt-200)、[#201](#prompt-201)）
- **2026-12-17** 右侧讲解区过于拥挤，用户撤销固定双栏和栏宽要求，将版式与交互叙事交由交互教程 Skill 根据内容自主设计。（原文 [#202](#prompt-202)、[#203](#prompt-203)、[#204](#prompt-204)）

## 提示词原文

<a id="prompt-110"></a>

### 2026-12-10 22:39:10+08:00 · Antigravity · #110

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
https://zhuanlan.zhihu.com/p/573381831
这个帖子我学不会，你来教我
```

<a id="prompt-111"></a>

### 2026-12-10 23:35:59+08:00 · Antigravity · #111

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
The script 'BrightnessSaturationContrastVolume' does not derive from MonoBehaviour, but has been added to Game Object 'Main Camera'. Please remove the script from the Game Object to avoid crashes.
```

<a id="prompt-112"></a>

### 2026-12-10 23:37:55+08:00 · Antigravity · #112

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
删掉了，还报错
```

<a id="prompt-113"></a>

### 2026-12-10 23:40:25+08:00 · Antigravity · #113

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
没报错了，但是边缘检测无效了！
```

<a id="prompt-114"></a>

### 2026-12-10 23:42:13+08:00 · Antigravity · #114

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
你指出我怎么修！
```

<a id="prompt-115"></a>

### 2026-12-11 20:54:57+08:00 · Antigravity · #115

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
能不能给个完整的shader、cs这些
```

<a id="prompt-116"></a>

### 2026-12-11 21:15:11+08:00 · Antigravity · #116

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
用了你这个控制台直接报错了
```

<a id="prompt-117"></a>

### 2026-12-11 21:33:56+08:00 · Antigravity · #117

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
为什么你写float4 _BlitTexture_TexelSize;  Vertex不报错而vertex报错？
```

<a id="prompt-118"></a>

### 2026-12-11 21:46:41+08:00 · Antigravity · #118

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
已经把这3个类搞好了，但是不知道cs的作用，你在关键处打上注释，在合适的地方讲解这样的写法作用，是怎么协作和流程的。
```

<a id="prompt-119"></a>

### 2026-12-11 21:50:12+08:00 · Antigravity · #119

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
你为我讲解的东西留着对话里是没用的，得搞到项目中合适的地方
```

<a id="prompt-120"></a>

### 2026-12-11 21:55:21+08:00 · Antigravity · #120

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
shader代码我看得懂，但是其实核心原理为什么edge=1的时候能够让图像的边缘突出呢？。。
```

<a id="prompt-121"></a>

### 2026-12-11 22:01:57+08:00 · Antigravity · #121

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
你跟我扯lerp这些基本代码是没用的，扯什么edge不edge细节也没用。我的疑惑是为什么能够实现图像轮廓，核心原理是什么，核心原理我知道是卷积，但这个卷积为什么能够实现轮廓，其中间过程是啥，如果太深我又不懂，太浅又不明白道理。
```

<a id="prompt-122"></a>

### 2026-12-11 22:07:48+08:00 · Antigravity · #122

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
又是文字，用html + threedjs 可视化图像表达
```

<a id="prompt-123"></a>

### 2026-12-11 22:16:04+08:00 · Antigravity · #123

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
你用文字说的 这套底层原理（海拔图、一维滑窗过程、[1,2,1] × [-1,0,1] 拆解与方向盲区） 这个我懂了，这就是我想要的 为什么能够实现轮廓，其中间过程是啥，如果太深我又不懂，太浅又不明白道理。

是否做成解答规则还是skill，让之后新模型或者其它原理也能这样形象通俗易懂的解答！
```

<a id="prompt-124"></a>

### 2026-12-11 22:30:23+08:00 · Antigravity · #124

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
两个都做，全局的说明是解答shader urp原理才需要，而且别放在plugins中，直接gemini自带rule，顺便给codex也加上这个rule
```

<a id="prompt-125"></a>

### 2026-12-12 16:31:22+08:00 · Codex · #125

<!-- 会话 01a26960-8c7f-7b80-b1a8-0e5662bf7e79 -->

```text
[https://zhuanlan.zhihu.com/p/573505361](https://zhuanlan.zhihu.com/p/573505361)

这个我学不会，给出我应该如何更改才能实现它。
```

<a id="prompt-126"></a>

### 2026-12-12 16:43:57+08:00 · Antigravity · #126

<!-- 会话 64393410-d036-469a-84ce-930720a5f306 -->

```text
https://zhuanlan.zhihu.com/p/573505361

讲解高斯模糊的原理，需遵守rule。
```

<a id="prompt-127"></a>

### 2026-12-12 16:47:10+08:00 · Codex · #127

<!-- 会话 01a26960-8c7f-7b80-b1a8-0e5662bf7e79 -->

```text
你在搞勾八，慢的要死。
```

<a id="prompt-128"></a>

### 2026-12-12 16:47:46+08:00 · Codex · #128

<!-- 会话 01a26960-8c7f-7b80-b1a8-0e5662bf7e79 -->

```text
你吃饱了没事干，我叫你给我要改的源码和步骤，我自己对着搞。
```

<a id="prompt-129"></a>

### 2026-12-12 17:12:10+08:00 · Antigravity · #129

<!-- 会话 64393410-d036-469a-84ce-930720a5f306 -->

```text
？？？为什么要掺杂这么复杂的内核原理，明明例子举得好。就算要插入为什么要在例子中插入，搞得简单可阅读-复杂难不好阅读——简单可阅读，穿插，导致观感不好。为什么不是由简单到难？
```

<a id="prompt-130"></a>

### 2026-12-12 17:12:58+08:00 · Antigravity · #130

<!-- 会话 64393410-d036-469a-84ce-930720a5f306 -->

```text
你改这个没用，如何让之后对话解释原理不会犯同样错误？
```

<a id="prompt-131"></a>

### 2026-12-12 17:15:38+08:00 · Antigravity · #131

<!-- 会话 64393410-d036-469a-84ce-930720a5f306 -->

```text
改
```

<a id="prompt-136"></a>

### 2026-12-15 16:45:28+08:00 · Antigravity · #136

<!-- 会话 f6a66c8d-c4c7-4f5e-87d5-e8b4411bdae2 -->

```text
https://zhuanlan.zhihu.com/p/573505361

当前项目urp版本要改哪些文件能实现对应效果
```

<a id="prompt-138"></a>

### 2026-12-15 16:59:31+08:00 · Antigravity · #138

<!-- 会话 f6a66c8d-c4c7-4f5e-87d5-e8b4411bdae2 -->

```text
已经做好了，cs代码、配置、shader 各个流程是什么，谁调用谁
```

<a id="prompt-139"></a>

### 2026-12-15 17:10:45+08:00 · Antigravity · #139

<!-- 会话 f6a66c8d-c4c7-4f5e-87d5-e8b4411bdae2 -->

```text
这个可视化 html上看
```

<a id="prompt-140"></a>

### 2026-12-15 17:14:39+08:00 · Antigravity · #140

<!-- 会话 f6a66c8d-c4c7-4f5e-87d5-e8b4411bdae2 -->

```text
在md中记录吧，算是笔记！
```

<a id="prompt-143"></a>

### 2026-12-15 17:20:20+08:00 · Antigravity · #143

<!-- 会话 f6a66c8d-c4c7-4f5e-87d5-e8b4411bdae2 -->

```text
给cs加上注释，让我看得懂。
```

<a id="prompt-144"></a>

### 2026-12-15 17:24:20+08:00 · Antigravity · #144

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
https://zhuanlan.zhihu.com/p/574118904
讲解运动模糊原理，需遵守rule。不是讲解这个文章原理。。
```

<a id="prompt-145"></a>

### 2026-12-15 17:35:50+08:00 · Antigravity · #145

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
给出更改步骤和源码
```

<a id="prompt-146"></a>

### 2026-12-16 14:37:49+08:00 · Antigravity · #146

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
https://zhuanlan.zhihu.com/p/573886210

讲解bloom原理，需遵守rule。不是讲解这个文章原理。。
```

<a id="prompt-147"></a>

### 2026-12-16 14:47:38+08:00 · Antigravity · #147

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
更改rule，除了文字讲解，最好能够配上图示，之前什么效果，加上是什么效果这种表达，你觉得呢？
```

<a id="prompt-148"></a>

### 2026-12-16 14:53:11+08:00 · Antigravity · #148

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
你这个图示这么落地到md中呢？我挺喜欢这个交互的，如果md无法存储表达，不必要一定md，可以是html
```

<a id="prompt-151"></a>

### 2026-12-16 15:30:07+08:00 · Antigravity · #151

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
落地bloom相关代码+注释，手动操作我来。
```

<a id="prompt-156"></a>

### 2026-12-16 15:50:18+08:00 · Antigravity · #156

<!-- 会话 beca26ad-5ac5-4dcb-910b-3e1b48d5a744 -->

```text
// 第 3 步（输出或加法合成）：
                if (m_Volume.debugShowGlowOnly.value)
                {
                    // 调试模式：直接把中间光晕图放大铺到屏幕，方便观察亮度门槛是否把暗部过滤干净。
                    Blitter.BlitCameraTexture(cmd, m_BloomA, cameraColor, bilinear: true);
                }
                else
                {
                    // 先把清晰原图备份到 m_SourceCopy，避免 Pass 3 对 cameraColor 同时读写。
                    Blitter.BlitCameraTexture(cmd, cameraColor, m_SourceCopy);

                    // 绑定模糊好的光晕图，并同步计算两张 RTHandle 的有效 UV 缩放比（防止窗口缩放时错位）。
                    Vector2 srcScale = m_SourceCopy.useScaling
                        ? new Vector2(m_SourceCopy.rtHandleProperties.rtHandleScale.x, m_SourceCopy.rtHandleProperties.rtHandleScale.y)
                        : Vector2.one;
                    Vector2 bloomScale = m_BloomA.useScaling
                        ? new Vector2(m_BloomA.rtHandleProperties.rtHandleScale.x, m_BloomA.rtHandleProperties.rtHandleScale.y)
                        : Vector2.one;
                    Vector4 uvScale = new Vector4(
                        srcScale.x > 0f ? bloomScale.x / srcScale.x : 1f,
                        srcScale.y > 0f ? bloomScale.y / srcScale.y : 1f,
                        0f,
                        0f);

                    cmd.SetGlobalVector(BloomUvScaleId, uvScale);
                    cmd.SetGlobalTexture(BloomTexId, m_BloomA);

                    // Pass 3 合成：Blitter 把 m_SourceCopy 绑到 _BlitTexture，与 _Chapter12BloomTex 相加后写回 cameraColor。
                    Blitter.BlitCameraTexture(cmd, m_SourceCopy, cameraColor, m_Material, 3);
                }

为什么这里的else部分写的这么垃圾？看不懂啥
```

<a id="prompt-158"></a>

### 2026-12-16 15:52:55+08:00 · Antigravity · #158

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
// 第 3 步（输出或加法合成）：
                if (m_Volume.debugShowGlowOnly.value)
                {
                    // 调试模式：直接把中间光晕图放大铺到屏幕，方便观察亮度门槛是否把暗部过滤干净。
                    Blitter.BlitCameraTexture(cmd, m_BloomA, cameraColor, bilinear: true);
                }
                else
                {
                    // 先把清晰原图备份到 m_SourceCopy，避免 Pass 3 对 cameraColor 同时读写。
                    Blitter.BlitCameraTexture(cmd, cameraColor, m_SourceCopy);

                    // 绑定模糊好的光晕图，并同步计算两张 RTHandle 的有效 UV 缩放比（防止窗口缩放时错位）。
                    Vector2 srcScale = m_SourceCopy.useScaling
                        ? new Vector2(m_SourceCopy.rtHandleProperties.rtHandleScale.x, m_SourceCopy.rtHandleProperties.rtHandleScale.y)
                        : Vector2.one;
                    Vector2 bloomScale = m_BloomA.useScaling
                        ? new Vector2(m_BloomA.rtHandleProperties.rtHandleScale.x, m_BloomA.rtHandleProperties.rtHandleScale.y)
                        : Vector2.one;
                    Vector4 uvScale = new Vector4(
                        srcScale.x > 0f ? bloomScale.x / srcScale.x : 1f,
                        srcScale.y > 0f ? bloomScale.y / srcScale.y : 1f,
                        0f,
                        0f);

                    cmd.SetGlobalVector(BloomUvScaleId, uvScale);
                    cmd.SetGlobalTexture(BloomTexId, m_BloomA);

                    // Pass 3 合成：Blitter 把 m_SourceCopy 绑到 _BlitTexture，与 _Chapter12BloomTex 相加后写回 cameraColor。
                    Blitter.BlitCameraTexture(cmd, m_SourceCopy, cameraColor, m_Material, 3);
                }

为什么这里的else部分写的这么垃圾？看不懂啥
```

<a id="prompt-160"></a>

### 2026-12-16 15:57:07+08:00 · Antigravity · #160

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
还有其它的烂代码，多余代码，多余注释吗。
```

<a id="prompt-162"></a>

### 2026-12-16 15:59:14+08:00 · Antigravity · #162

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
可以
```

<a id="prompt-163"></a>

### 2026-12-16 16:00:29+08:00 · Antigravity · #163

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
你走极端啊，现在的注释又很少了！第一版的注释又多，你怎么不找个平衡走极端
```

<a id="prompt-166"></a>

### 2026-12-16 16:02:57+08:00 · Antigravity · #166

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
还是少了点。。
```

<a id="prompt-167"></a>

### 2026-12-16 16:03:19+08:00 · Antigravity · #167

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
关键地方少了点，不是看密度平分的，该讲清楚的清楚点。
```

<a id="prompt-168"></a>

### 2026-12-16 16:10:17+08:00 · Antigravity · #168

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
这版注释还行，符合我想要的，你看怎么让之后对话也可以这样的注释水平。
```

<a id="prompt-169"></a>

### 2026-12-16 16:56:20+08:00 · Antigravity · #169

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
感觉shader没注释明白，有些东西不动没注释，不然：UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX
```

<a id="prompt-170"></a>

### 2026-12-16 16:56:26+08:00 · Antigravity · #170

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
感觉shader没注释明白，有些东西不动没注释，比如：UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX
```

<a id="prompt-171"></a>

### 2026-12-16 17:28:49+08:00 · Antigravity · #171

<!-- 会话 82999a09-a96f-4181-b75c-f0dd87d11445 -->

```text
我有点不懂FragExtractBright是怎么做到暗部为0的，提取亮度的？
```

<a id="prompt-172"></a>

### 2026-12-16 17:39:55+08:00 · Antigravity · #172

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
按照新规则重新讲解下，图示。
```

<a id="prompt-173"></a>

### 2026-12-16 17:52:11+08:00 · Antigravity · #173

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
落地相关代码+注释，手动操作我来。
```

<a id="prompt-174"></a>

### 2026-12-16 18:06:59+08:00 · Antigravity · #174

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
先帮我把场景下的物体 的材质对应的shader使用正确
```

<a id="prompt-175"></a>

### 2026-12-16 18:10:39+08:00 · Antigravity · #175

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
plan还是紫色的啊
```

<a id="prompt-176"></a>

### 2026-12-16 18:33:38+08:00 · Antigravity · #176

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
我有点不懂，哪里的代码或者代码是怎么实现 原理说的格子 变化的？
```

<a id="prompt-177"></a>

### 2026-12-16 18:42:23+08:00 · Antigravity · #177

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
还是有点不懂，你给出第一帧代码中新旧底片、第二帧代码中新旧底片这种流程。。。最好图示。
```

<a id="prompt-178"></a>

### 2026-12-16 18:44:45+08:00 · Antigravity · #178

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
BlitCameraTexture 是什么作用，怎么和shader联动，不懂，谁传给谁，我发现注释似乎有点不清晰。
```

<a id="prompt-179"></a>

### 2026-12-16 18:50:59+08:00 · Antigravity · #179

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
我不懂什么pass0 产出 rbg混合，pass1又恢复alpha，是什么，有什么用，是怎么做到
```

<a id="prompt-180"></a>

### 2026-12-16 18:54:14+08:00 · Antigravity · #180

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
看怎么加强注释，然后统一提交推送。
```

<a id="prompt-181"></a>

### 2026-12-16 19:35:16+08:00 · Antigravity · #181

<!-- 会话 fb70f577-2006-4b73-bdd5-4cd5e797cc95 -->

```text
是否落地注释规则，免得之后又讲不明白。。
```

<a id="prompt-182"></a>

### 2026-12-16 19:46:01+08:00 · Antigravity · #182

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
https://zhuanlan.zhihu.com/p/574118904
讲解深度纹理运动模糊原理，需遵守rule。不是讲解这个文章原理。。
```

<a id="prompt-183"></a>

### 2026-12-16 20:33:32+08:00 · Antigravity · #183

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
落地相关代码+根据本地规则注释，手动操作我来。
```

<a id="prompt-184"></a>

### 2026-12-17 11:29:40+08:00 · Antigravity · #184

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
Frag 是核心吧，这么复杂，光看代码怎么看得懂，需要用html+threed js来可视化其原理。
```

<a id="prompt-188"></a>

### 2026-12-17 15:51:17+08:00 · Antigravity · #188

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
在html中怎么没讲解为什么要D.w 得到 worldpos？这些东西，直接给值的？而且html讲解太挤了吧。。
```

<a id="prompt-189"></a>

### 2026-12-17 16:05:54+08:00 · Antigravity · #189

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
直接乘逆矩阵得到 D，D.w为什么恰好把 1 ÷ 2.85 = 0.351 给“吐”了出来，这个没说清！代值或者数值什么的说清楚点。
```

<a id="prompt-190"></a>

### 2026-12-17 16:28:18+08:00 · Antigravity · #190

<!-- 会话 85aeae7c-c0ef-476a-9066-eea200d46baa -->

```text
NDC（标准化设备坐标，OpenGL 约定）：
𝑥
,
𝑦
,
𝑧
∈
[
−
1
,
1
]
x,y,z∈[−1,1]，补上 w = 1 得到齐次形式 
𝐻
=
(
2
𝑢
−
1
,
 
2
𝑣
−
1
,
 
2
𝑑
−
1
,
 
1
)
H=(2u−1, 2v−1, 2d−1, 1)。

这里说的NDC、齐次形式是什么意思？所谓的齐次坐标又是什么，齐不齐次又怎么了？
```

<a id="prompt-191"></a>

### 2026-12-17 17:06:19+08:00 · Antigravity · #191

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
我不理解：D.w = (0.00)×(-0.48) + (0.00)×(-0.02) + (-0.40)×(+0.30) + (0.47)×1 = 0.351
```

<a id="prompt-192"></a>

### 2026-12-17 17:11:25+08:00 · Antigravity · #192

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
离谱，我怎么没在网页上看到这些数。检查下是否还有其它这种情况，莫名奇妙冒出来了数，如何防止之后又出现这种sb问题情况。
```

<a id="prompt-193"></a>

### 2026-12-17 17:18:52+08:00 · Antigravity · #193

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
就是啊，AI写这个教程时候自己脑子里有，就默认页面上有了，我真的服了。你别搞agents.md，还是搞skill吧！之前网页教程也遇到各种问题，也需要记录进去，以免之后又犯。
```

<a id="prompt-194"></a>

### 2026-12-17 17:23:35+08:00 · Antigravity · #194

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
html你改了吗，我怎么还是没看到数值的来源？
```

<a id="prompt-195"></a>

### 2026-12-17 17:27:22+08:00 · Antigravity · #195

<!-- 会话 a19b7633-cf0c-41c3-a8a2-3031b87c7b51 -->

```text
int count = max(_Chapter13SampleCount, 2);
            float2 texVelocity = velocity * _BlitScaleBias.xy;
            float2 stepUV = (2.0 * texVelocity * _Chapter13BlurSize) / (count - 1);

            float2 sampleUV = input.texcoord;
            half3 sum = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, sampleUV).rgb;
            for (int it = 1; it < count; it++)
            {
                sampleUV += stepUV;
                // 钳制在 _BlitScaleBias.xy 内，既防越出屏幕边缘又防采到 RTHandle 右上角未使用的黑边留白。
                float2 clampedUV = clamp(sampleUV, float2(0.0, 0.0), _BlitScaleBias.xy);
                sum += SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, clampedUV).rgb;
            }

这块的解释都没有，这块我看不懂，网页上对第四步的讲解也垃圾。

你还是网上 github上找合适的讲解skill进入复用来重构吧，真的我看得头皮发麻，讲的什么玩意？就那个threed.js还行！
```

<a id="prompt-196"></a>

### 2026-12-17 17:47:04+08:00 · Antigravity · #196

<!-- 会话 537ab22b-3e10-45c3-8ff8-1dd2943c750f -->

```text
所在分支 main（提交 3544e31）。先读项目 Skill .agents/skills/interactive-html-tutorial/SKILL.md，对照其中的「图主导 + Click/Picture/What-if + 默认可见零孤儿数字」规范，彻底重构 Docs/Chapter13-MotionBlurWithDepthTexture-3D.html（及 Docs/assets/chapter13-depth-motionblur-3d.js）的右侧讲解——重点重做 Step 4（直接画出 _BlitScaleBias.xy 大贴图黑边留白 vs 有效画面内框、逐次 for 循环迈步与 clamp 撞墙弹回的一键对比交互图，并大刀砍掉冗余文字墙），保持左侧 Three.js 3D 视口优势；改完用内置 audit_html_tutorial.py 验收并提交推送。
```

<a id="prompt-197"></a>

### 2026-12-17 18:00:39+08:00 · Antigravity · #197

<!-- 会话 537ab22b-3e10-45c3-8ff8-1dd2943c750f -->

````text
网页讲解还是很离谱，在这么挤的地方塞了这么多莫名奇妙的东西，我突然回看之前给出的 对话回答 有公式很清晰，现在网页莫名的代值，却没有公式对应，之前md只有公式又没值，两边都有问题，我结合看才明白了，我真服了。！

```
````

<a id="prompt-198"></a>

### 2026-12-17 18:00:51+08:00 · Antigravity · #198

<!-- 会话 537ab22b-3e10-45c3-8ff8-1dd2943c750f -->

````text
网页讲解还是很离谱，在这么挤的地方塞了这么多莫名奇妙的东西，我突然回看之前给出的 对话回答 有公式很清晰，现在网页莫名的代值，却没有公式对应，之前md只有公式又没值，两边都有问题，我结合看才明白了，我真服了。！

```
第二层：数学与常数身世（进阶选读）
1. 坐标系前提：为什么乘完当前 VP 逆矩阵后必须再除以 D.w？

先明确各套坐标范围：

屏幕采样坐标 uv：
(
𝑢
,
𝑣
)
∈
[
0
,
1
]
2
(u,v)∈[0,1]
2
。
NDC（标准化设备坐标，OpenGL 约定）：
𝑥
,
𝑦
,
𝑧
∈
[
−
1
,
1
]
x,y,z∈[−1,1]，补上 w = 1 得到齐次形式 
𝐻
=
(
2
𝑢
−
1
,
 
2
𝑣
−
1
,
 
2
𝑑
−
1
,
 
1
)
H=(2u−1, 2v−1, 2d−1, 1)。
世界坐标 
𝑊
=
(
𝑊
𝑥
,
𝑊
𝑦
,
𝑊
𝑧
,
1
)
W=(W
x
	​

,W
y
	​

,W
z
	​

,1)，经当前帧视图投影矩阵 
𝑀
VP
=
𝑃
⋅
𝑉
M
VP
	​

=P⋅V 变换到裁剪空间。

正向渲染时，一个世界点 
𝑊
W 变到屏幕 NDC 点 
𝐻
H 经历了两步：

𝐶
=
𝑀
VP
⋅
𝑊
=
(
𝑥
𝑐
,
𝑦
𝑐
,
𝑧
𝑐
,
𝑤
𝑐
)
→
÷
𝑤
𝑐
𝐻
=
1
𝑤
𝑐
𝐶
=
(
𝑥
𝑐
𝑤
𝑐
,
𝑦
𝑐
𝑤
𝑐
,
𝑧
𝑐
𝑤
𝑐
,
1
)
C=M
VP
	​

⋅W=(x
c
	​

,y
c
	​

,z
c
	​

,w
c
	​

)
÷w
c
	​

	​

H=
w
c
	​

1
	​

C=(
w
c
	​

x
c
	​

	​

,
w
c
	​

y
c
	​

	​

,
w
c
	​

z
c
	​

	​

,1)

反推时，我们手头只有 
𝐻
H，并不知道当初除以的那个 
𝑤
𝑐
w
c
	​

 是多少。但矩阵乘法满足数乘结合律，把 
𝐻
H 直接乘以逆矩阵 
𝑀
VP
−
1
M
VP
−1
	​

：

𝐷
=
𝑀
VP
−
1
⋅
𝐻
=
𝑀
VP
−
1
(
1
𝑤
𝑐
𝐶
)
=
1
𝑤
𝑐
𝑊
=
(
𝑊
𝑥
𝑤
𝑐
,
𝑊
𝑦
𝑤
𝑐
,
𝑊
𝑧
𝑤
𝑐
,
1
𝑤
𝑐
)
D=M
VP
−1
	​

⋅H=M
VP
−1
	​

(
w
c
	​

1
	​

C)=
w
c
	​

1
	​

W=(
w
c
	​

W
x
	​

	​

,
w
c
	​

W
y
	​

	​

,
w
c
	​

W
z
	​

	​

,
w
c
	​

1
	​

)

妙处就在第四分量：
𝐷
.
𝑤
D.w 恰好等于 
1
𝑤
𝑐
w
c
	​

1
	​

！ 所以整体除以自己的第四分量：

𝑊
=
𝐷
𝐷
.
𝑤
=
(
𝑊
𝑥
,
𝑊
𝑦
,
𝑊
𝑧
,
1
)
W=
D.w
D
	​

=(W
x
	​

,W
y
	​

,W
z
	​

,1)

未知的缩放因子 
1
/
𝑤
𝑐
1/w
c
	​

 被精准抵消，真实世界坐标 
𝑊
W 完整复原。接着乘以上一帧矩阵 
𝑀
VP,prev
M
VP,prev
	​

 并再做一次透视除法，就得到它在上一帧里的 NDC 位置：

𝑃
prev
=
𝑀
VP,prev
⋅
𝑊
,
𝐻
prev
=
𝑃
prev
𝑃
prev
.
𝑤
P
prev
	​

=M
VP,prev
	​

⋅W,H
prev
	​

=
P
prev
	​

.w
P
prev
	​

	​
```
````

<a id="prompt-199"></a>

### 2026-12-17 18:01:34+08:00 · Antigravity · #199

<!-- 会话 537ab22b-3e10-45c3-8ff8-1dd2943c750f -->

```text
网页讲解还是很离谱，在这么挤的地方塞了这么多莫名奇妙的东西，我突然回看之前给出的 对话回答 有公式很清晰，现在网页莫名的代值，却没有公式对应，之前md只有公式又没值，两边都有问题，我结合看才明白了，我真服了。！
```

<a id="prompt-200"></a>

### 2026-12-17 18:11:33+08:00 · Antigravity · #200

<!-- 会话 537ab22b-3e10-45c3-8ff8-1dd2943c750f -->

```text
网页中把右边一小块地方来讲解是谁的设计，脑残一样，挤在这里，网上github上 skill有这种表达吗？当前下载的最新讲解skill，也赞同这种方式吗？
```

<a id="prompt-201"></a>

### 2026-12-17 18:12:36+08:00 · Antigravity · #201

<!-- 会话 537ab22b-3e10-45c3-8ff8-1dd2943c750f -->

```text
网页中把右边一小块地方来讲解是谁的设计，脑残一样，挤在这里，网上github上 skill有这种表达吗？当前下载的最新讲解skill，也赞同这种方式吗？
如果赞同，我感觉右边有点挤了，需要扩大，并且之后的对话也要扩大右边区域，不然挤在这里有毛病一样。
```

<a id="prompt-202"></a>

### 2026-12-17 18:26:12+08:00 · Antigravity · #202

<!-- 会话 537ab22b-3e10-45c3-8ff8-1dd2943c750f -->

```text
废除之前的，也不是固定宽度讲解，发挥skill自己的能力！
```

<a id="prompt-203"></a>

### 2026-12-17 18:27:36+08:00 · Antigravity · #203

<!-- 会话 537ab22b-3e10-45c3-8ff8-1dd2943c750f -->

```text
给我提示词，发挥skill能力重构！
```

<a id="prompt-204"></a>

### 2026-12-17 18:34:56+08:00 · Antigravity · #204

<!-- 会话 7efd5a86-fc57-4e80-a782-ede24fe536a7 -->

```text
所在分支 main（提交 b8dc882）。目标文件：Docs/Chapter13-MotionBlurWithDepthTexture-3D.html 与 Docs/assets/chapter13-depth-motionblur-3d.js（配套笔记 Docs/Chapter13-MotionBlurWithDepthTexture.md）。

已确认结论：
1. 现有的真实 Three.js 双相机视锥、「清晰公式 ↔ 同结构实时代入」以及 Step 4 的 _BlitScaleBias 黑边留白与 clamp 弹回机制方向都已验证有效。
2. 之前把讲解挤在右侧窄栏的固定双栏骨架体验很差，AGENTS.md 与 SKILL.md 里的固定栏宽/分栏死框现已全部废除。

本轮目标：先读 .agents/skills/interactive-html-tutorial/SKILL.md，彻底跳出旧的双栏布局，充分发挥 Skill 原生的视觉设计与交互叙事能力，自主重选最舒展的整体版式与阅读节奏重构该页面，让读者一眼顺畅看懂 Frag() 四步机制与数值变化。
```

<!-- prompt-archive:end -->

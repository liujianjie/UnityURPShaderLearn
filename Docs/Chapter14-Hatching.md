# Chapter 14.2：素描风格的渲染（Hatching）原理与 URP 14 实现

一句话先给结论：**显卡没有灰色油漆，素描风格渲染靠的是“提前准备 6 块逐层加笔的铅笔排线印章 + 1 份纯白纸底”，沿着 7 格滑轨让相邻两块印章接力交班，再套一层略大的背面黑气球壳；搬进 URP 14 时只需要改 3 处接线：换新工牌（`SRPDefaultUnlit` + `UniversalForward`）、描边内联共用参数托盘（保 SRP Batcher），并把 7 格滑轨搬进片元让阴影先压低亮度再长出密排线（顺手修好原书 L94 的 `hatchFactor - 5.0` 反转小乌龙）。**

> 参考说明：本笔记对照《Unity Shader 入门精要》原书 Built-in 写法（`L24 / L27 / L76 / L88-L110 / L93-L94 / L128-L138`）与仓库已迁移为 **URP 14.0.12** 的 [Chapter14-Hatching.shader](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader)（commit `7675317`，GUID `c60faad770c205b4cb5bdd2c88317bc4`：已完成 `LightMode` 更换、内联 Pass/`UnityPerMaterial` 与 `6.0h - hatchFactor` 修复；当前仍保留在 `ForwardVert` 算权重并在片元末尾乘 `atten`，下述“搬进片元 + 阴影先压亮度”为进阶推荐升级写法）。材质 [HatchingMat.mat](../Assets/Materials/Chapter14/HatchingMat.mat)（`_TileFactor = 8`，`_Outline = 0.005`，`_Color = (1, 1, 1, 1)`，绑定 `hatch_0.jpg ~ hatch_5.jpg`）与场景 [Scene_14_2素描风格的渲染.unity](../Assets/Scenes/Chapter14/Scene_14_2素描风格的渲染.unity)。

```mermaid
flowchart LR
    subgraph BuiltIn["Built-in 原书（Chapter14-Hatching.shader）"]
        direction LR
        B1["Pass 1 · UsePass 借卡通描边"] --> B2["Pass 2 · ForwardBase<br/>顶点算权重 + 片元最后乘 atten"]
    end

    subgraph URP["URP 14 现行（3 处接线升级）"]
        direction LR
        U1["Pass 1 · 内联 SRPDefaultUnlit + Cull Front<br/>共用 UnityPerMaterial"] --> U2["Pass 2 · UniversalForward + Cull Back<br/>推荐升级：片元 GetMainLight + 阴影先压亮度"]
    end

    B2 --> Core["核心原理完全通用<br/>6 块套娃排线印章 + 7 格交班滑轨<br/>+ 补纯白纸底 + 修正 6.0 - hf"]
    U2 --> Core
```

---

## 第一层：先从直觉懂全貌（零公式、零代码 · 4 个被逼出来的麻烦）

![素描风格渲染加之前、中间产物与加上后三联对比](assets/chapter14-hatching-compare.png)

> 配套 3D 交互页：[素描风格渲染（Hatching）：原理精讲与 3D 实验室（HTML）](Chapter14-Hatching.html)（含完整印章/滑轨正文讲解 + 可拖转离线 Three.js 3D 视口，支持亲眼切换坏现场与一键修复）。

普通 3D 渲染像拿一把**灰色喷枪**喷石膏球——迎光喷白、侧面喷浅灰、背光喷深灰。但真人拿 2B 铅笔画石膏球时**手里没有灰颜料**，笔芯只有黑、画纸只有白，明暗全靠**线条疏密**。

显卡最拿手的本事只有**往物体表面“盖印章”（采样贴图）**。整个素描算法不是凭空背出来的公式，而是顺着 **4 个实际麻烦**一步步逼出来的：

### 麻烦 1：直接按亮度硬挑 1 块印章盖上去——裂成一圈圈“拼布接缝”

假设我们刻了 6 块从疏到密的排线印章（0 号最疏，5 号最密），加上“啥也不盖留白纸”，一共 **7 个明暗档位**。如果硬挑 1 块盖上去，亮度从 `0.51` 滑到 `0.49` 那一瞬间，1 号疏线突然“啪”切成 2 号密线，石膏球上会出现一圈圈像地图等高线一样生硬的断层。

**逼出的解法：把 `0 ~ 1` 亮度拉成一条 7 格滑轨，让相邻两块印章“接力交班”。** 每跨过 1 格，上一块印章逐渐淡出、下一块逐渐淡入，**两块印章的总墨水量永远凑满 100%**：

```text
滑轨刻度：  0 -------- 1 -------- 2 -------- 3 -------- 4 -------- 5 -------- 6 -------- 7
对应印章：  [5号最密]  [4号]      [3号]      [2号]      [1号]      [0号最疏]  [纯白纸]   [纯白纸]

滑块停在 3.5（3 和 4 正中间）：
  → 2 号印章出 50% 的力 + 1 号印章出 50% 的力（其余 4 块印章全歇着，出 0%）

滑块往亮推到 3.8：
  → 2 号印章退到 20%   + 1 号印章加到 80%

滑块刚跨过 4.0 来到 4.1：
  → 2 号印章下班（0%），1 号印章占 90%，把接力棒交给刚上场的 0 号印章（10%）
```

取 7 个代表亮度点排成表，一眼看清接力过程：

| 球面亮度 | 落到哪一格？ | 左邻（较密）印章占比 | 右邻（较疏/白纸）占比 | 肉眼效果 |
| :---: | :---: | :---: | :---: | :--- |
| 最暗 `0.00` | 第 1 格 | 5 号 `100%` | 4 号 `0%` | 交叉密排线 |
| 暗部 `0.10` | 第 1 格 | 5 号 `30%` | 4 号 `70%` | 密排线微微透气 |
| 灰暗 `0.27` | 第 2 格 | 4 号 `11%` | 3 号 `89%` | 清晰交叉排线阴影 |
| 中灰 `0.50` | 第 4 格 | 2 号 `50%` | 1 号 `50%` | 中等排线柔和交班 |
| 偏亮 `0.78` | 第 6 格 | 0 号 `54%` | 纯白纸 `46%` | 疏线逐渐让位给白纸 |
| 亮面 `0.90` | 第 7 格 | 全部印章 `0%` | 纯白纸 `100%` | 干净留白 |
| 最亮 `1.00` | 第 7 格 | 全部印章 `0%` | 纯白纸 `100%` | 干净留白 |

### 麻烦 2：两块印章混着盖——为什么线条不会发虚重影？

如果 0 号印章画左斜线、1 号印章画全新一批右斜线，混到 `50% + 50%` 时两拨线都变半透明灰影，球面会像印花重影一样软绵绵的。

**逼出的解法：“套娃底稿”。** 每一张更暗的印章，都**原封不动保留上一张的所有旧线**，再往空隙里添新线：
- **旧线**：在 0 号和 1 号印章上都是纯黑，`50% 黑 + 50% 黑 = 100% 实黑`，稳稳留在纸上；
- **新线**：在 0 号上是白纸，在 1 号上是黑线，随着往暗处滑动从无到有浮现。

这就是论文里 **TAM（色调艺术图）** 听着玄乎背后的大白话。本仓库 `Assets/Textures/Chapter14/hatch_0.jpg ~ hatch_5.jpg`（256×256）实测平均亮度均匀递减：**`0.882 → 0.735 → 0.588 → 0.436 → 0.284 → 0.132`**（每级暗约 `0.15`；配套 `paper.jpg` 为 `0.869`）。

### 麻烦 3：最亮处“啥印章也不盖”——为什么反而塌成一个黑洞？

滑块冲过刻度 `6` 时，6 块排线印章全部休息（占比全给 `0%`）。但显卡不是在白纸上盖章，而是在**纯黑屏幕**上把结果相加：`0 + 0 + 0 + 0 + 0 + 0 = 0`——在显卡眼里 `0` 不是留白，而是**纯黑**！

**逼出的解法：“补白纸”。** 6 块印章用完的份额加起来离 `100%` 还差多少，就用纯白纸把差额补齐。刻度 `0 ~ 5` 差额是 `0%`；`5 ~ 6` 补掉剩下的份额；超过 `6` 直接补满 `100%` 纯白纸。

### 麻烦 4：内部排线画好了——外圈会融进白纸里

**逼出的解法：“套一个大一号的黑气球壳”。** 把同一个模型画两遍：第一遍只留背对你的背面，沿法线稍微撑大一点（仓库 `_Outline = 0.005`）涂纯黑；第二遍只画朝向你的正面排线。正面离眼睛更近挡住中间黑底，外圈就稳稳镶上一圈细黑轮廓线。

- **面板 4 个核心参数**：`_Color` 整体染色（默认纯白保留纸色）、`_TileFactor` 印章铺贴密度（仓库实值 `8`，调到 `1` 会粗像斑马纹）、`_Outline` 黑气球壳撑开量（仓库实值 `0.005`）、`_Hatch0 ~ _Hatch5` 六张套娃排线印章。
- **天然局限与演进**：顶点算权重会在低模上糊出三角脏块且不认逐像素阴影（搬进片元解决）；模型 UV 拉伸或拉远线条太碎（改屏幕空间 UV 或 TAM 自定义 Mipmap）；6 张灰度图采样 6 次费带宽（3 张一组打包进 2 张 RGB 图，省 2/3 采样）。

---

## 第二层：数学原理与常数身世（进阶选读 · 零跳步）

<details>
<summary><strong>前置名词白话短表（点此展开）</strong></summary>

1. **`N`、`L` 与 `cosθ`**：`N` 垂直表面朝外、`L` 从表面指向光源（长度均为 `1`）。直角三角形 `cosθ = 邻边 ÷ 斜边`；超过 `90°` 垂足落在 `N` 反向延长线上故为负（`120° → -0.50`）。
2. **`dot(a, b)` 的两种面孔**：单位箭头上等于投影 `cosθ`；通用代数式是 `ax×bx + ay×by + az×bz`（单位向量 `(1,0,0)·(0.5,0.866,0) = 0.50 = cos 60°`）。
3. **`0~255` 转 `0~1` 与 `saturate(x)`**：贴图灰度除以 `255` 得小数（`225/255 ≈ 0.882`，`33.7/255 ≈ 0.132`）；`saturate(x)` 等价 `clamp(x, 0, 1)`。
4. **`Repeat` 平铺**：`o.uv = v.texcoord.xy * _TileFactor;` 超出 `0~1` 截掉整数从 `0` 循环读取，如 `(0.28, 0.28) × 8 = (2.24, 2.24)` 实际读 `(0.24, 0.24)`。
5. **`posWS` 与 `shadowCoord`**：`posWS` 是世界空间位置；`TransformWorldToShadowCoord(posWS)` 算出太阳阴影贴图采样坐标给 `GetMainLight`。
6. **`Cull Front / Back`**：`Cull Front` 扔正面只留背面（黑壳）；`Cull Back` 扔背面只留正面（素描正球）。

</details>

### 1. 为什么乘 `7.0`？完整 7 档降序区间表

“1 份纯白 + 6 张印章”共 **7 档**，把 `[0, 1]` 亮度乘 `7.0` 正好拉成 7 个等宽刻度格。分支必须**从大到小用 `if / else if` 拦截**，否则 `4.5` 会同时满足 `> 3.0 / > 2.0 / > 1.0` 被覆盖：

| `hf = diff × 7.0` 区间 | 非零权重（`w0~w2` 存 `hatchWeights0`，`w3~w5` 存 `hatchWeights1`） | 交班的两档 | 总和 |
| --- | --- | --- | --- |
| `hf > 6.0` | 全为 `0`（`whiteWeight = 1.0`） | 纯白纸 | `1.0` |
| `5.0 < hf ≤ 6.0` | **修复**：`w0 = 6.0 - hf`（原书错写 `hf - 5.0`） | 纯白 ↔ `hatch_0` | `1.0` |
| `4.0 < hf ≤ 5.0` | `w0 = hf - 4.0`, `w1 = 1.0 - w0` | `hatch_0` ↔ `hatch_1` | `1.0` |
| `3.0 < hf ≤ 4.0` | `w1 = hf - 3.0`, `w2 = 1.0 - w1` | `hatch_1` ↔ `hatch_2` | `1.0` |
| `2.0 < hf ≤ 3.0` | `w2 = hf - 2.0`, `w3 = 1.0 - w2` | `hatch_2` ↔ `hatch_3` | `1.0` |
| `1.0 < hf ≤ 2.0` | `w3 = hf - 1.0`, `w4 = 1.0 - w3` | `hatch_3` ↔ `hatch_4` | `1.0` |
| **`else`（无条件兜底）** | `w4 = hf`, `w5 = 1.0 - w4` | `hatch_4` ↔ `hatch_5` | `1.0` |

> **为什么前面必须用 `max(0, dot(N, L))` 或 `saturate`？** 末尾是无条件 `else`；不拦住负数的话，背光面 `-0.50 × 7.0 = -3.50` 会直接掉进末尾，推出 `w4 = -3.50`、`w5 = 4.50` 的严重越界。

### 2. 原书 `L93-L94` 反转小乌龙的四点实证

`(4, 5] ~ (1, 2]` 右边都是另一张印章，规律是 `左邻权重 = hf - 下界`。原书作者惯性照搬到 `(5, 6]` 写了 `w0 = hf - 5.0`，却忘了 **`(5, 6]` 右边是纯白纸**。正确做法：先定纯白占 `whiteWeight = hf - 5.0`，再反推 **`w0 = 1.0 - (hf - 5.0) = 6.0 - hf`**。

按 `hf` **从暗到亮递增**代入实测均亮（`hatch_0 = 0.882`、`hatch_1 = 0.735`、`white = 1.000`）：

| `hf`（由暗到亮） | 原书 `w0 = hf - 5.0` → 均亮 | 修复 `w0 = 6.0 - hf` → 均亮 | 现象 |
| :---: | :---: | :---: | :--- |
| `4.90` | `w0=0.90, w1=0.10` → **`0.867`** | 同左 → **`0.867`** | 起点一致 |
| `5.10` | `w0=0.10, white=0.90` → **`0.988`** | `w0=0.90, white=0.10` → **`0.894`** | 原书猛跳 **`+0.121`** 出白环！ |
| `5.90` | `w0=0.90, white=0.10` → **`0.894`** | `w0=0.10, white=0.90` → **`0.988`** | 原书反跌 **`-0.094`**（N 字倒刺） |
| `6.01` | `w0=0, white=1.00` → **`1.000`** | 同左 → **`1.000`** | 修复版全程单调递增 |

*(中间点 `diff = 0.78 → hf = 5.46`：修复版 `w0 = 0.54`，`whiteWeight = 0.46`。)*

### 3. 阴影乘进亮度 & 2 图 RGB 打包等价性

- **阴影去向**（迎光面 `dot(N, L) = 0.90`，`_Color = (1,1,1,1)`，进入阴影 `atten = 0.30`）：
  - 原书乘在最后：停在 `hf = 6.30`（纯白 `1.000`）× `0.30` = **`0.300` 平涂死灰（0 根线）**；
  - URP 乘进 `diff`：`diff = 0.90 × 0.30 = 0.27 → hf = 1.89` → 落 `(1, 2]`（`w3=0.89, w4=0.11`）→ 均亮 **`0.419` 交叉密排线**（人眼靠密排线认阴影，而不是死灰）。
- **RGB 打包优化**：6 张图全是黑白灰度（R=G=B），把前 3 张塞 `hatch012.rgb`、后 3 张塞 `hatch345.rgb`，用代数 `dot()` 一次算 3 路乘加：取 `hf = 3.50`（`w012=(0,0.5,0.5), w345=(0,0,0), white=0`），样例像素 `hatch012=(1.0,0.8,0.4), hatch345=(0.2,0.1,0.0)` → 6 次采样和与 2 次 `dot()` 和都是 **`0.60`**，采样数 **6 → 2（-67%）**。

---

## 第三层：短平快收口——URP 14 三处接线与源码对照

素描算法本身一点没变，搬进 URP 14 只需要改 **3 处接线**：

1. **换新工牌，不然主体不画只剩黑剪影**：URP 14 默认只认 `SRPDefaultUnlit` 与 `UniversalForward`（`DrawObjectsPass.cs` L133）。老书 `L27` 的 `"ForwardBase"` 会被直接跳过，改成 **描边 `SRPDefaultUnlit` + 主体 `UniversalForward`**。
2. **别借隔壁描边，自己内联进同一个 Shader**：老书 `L24` 用 `UsePass` 借卡通描边；URP 的 **SRP Batcher** 要求同一份 Shader 全部 Pass 共用完全相同的参数托盘（`CBUFFER_START(UnityPerMaterial)`），内联描边 + `ShadowCaster / DepthOnly / DepthNormals`（模板见 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader#L30-L326)）才能保住加速。这 5 个 Pass 由 URP 按 `LightMode` 分阶段点名（开启 SSAO 时实际跑 `ShadowCaster → DepthNormals → Outline & ForwardLit`，跳过 `DepthOnly`），详见 [URP 多 Pass 执行顺序与 DepthOnly/DepthNormals](Unity-Shader-Practice.md#urp-pass-order-and-depth-normals)。
3. **先乘阴影再查 7 格滑轨**：在片元调用 `GetMainLight(shadowCoord)`，把 `atten` 提前乘进 `diff`，并修好 `(5, 6]` 反转 Bug。

```hlsl
// 原书（顶点算权重、5~6 写反、阴影乘在最后变死灰）
o.hatchWeights0.x = hatchFactor - 5.0;                       // L94：写反了
return fixed4(hatchColor.rgb * _Color.rgb * atten, 1.0);     // L138：白纸变灰块

// URP 14（片元算、阴影先压亮度、5~6 改顺、共享 UnityPerMaterial）
CBUFFER_START(UnityPerMaterial)
    half4 _Color; float _TileFactor; float _Outline;
CBUFFER_END

float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
Light mainLight = GetMainLight(shadowCoord);
half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;
half diff = saturate(dot(normalWS, normalize(mainLight.direction))) * atten;
float hf = diff * 7.0;
// else if (hf > 5.0) { w0.x = 6.0 - hf; }                   // 修复反转跳变
// whiteWeight = 1.0h - (w0.x+w0.y+w0.z+w1.x+w1.y+w1.z); col += whiteWeight;
```

### URP 14 工程避坑清单（7 条）

1. **主体消失只剩黑剪影**：把 `"ForwardBase"` 改为 `"UniversalForward"`，描边用 `"SRPDefaultUnlit"`（不能两个 Pass 同写 `"UniversalForward"`）。
2. **`UsePass` 导致退出 SRP Batcher**：内联描边与辅助 Pass，统一共享 `CBUFFER_START(UnityPerMaterial)`。
3. **高光外圈反常白环**：将原书 `L94` 的 `hatchFactor - 5.0` 改为 `6.0 - hatchFactor`。
4. **阴影变平涂死灰无排线**：移至片元并将 `atten` 提前乘进 `diff`。
5. **背光面炸出越界色块**：末尾是无条件 `else`，必须先用 `saturate(dot(N, L))` 截掉负数。
6. **接缝断开或远景闪烁**：6 张 `hatch_0~5.jpg` 导入 Wrap Mode 须为 `Repeat`（`wrapMode: 0`）并开 Mipmap（仓库 meta 已开启）。
7. **硬边裂口 / 收不到阴影**：棱角裂口需烘烤平滑法线；阴影关键词须补齐 `#pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN`。

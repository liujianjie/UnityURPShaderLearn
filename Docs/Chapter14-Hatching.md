# Chapter 14.2：素描风格的渲染（Hatching）原理与 URP 14 实现

一句话先给结论：**素描风格渲染把 `0~1` 的连续光照亮度拉成 `0~7` 的七档刻度尺，用“1 份纯白纸底 + 6 张从疏到密的嵌套铅笔排线图”在相邻两档间此消彼长地接力混合，再套一层背面黑边壳；迁移到 URP 14 时，必须内联白名单双 Pass（`SRPDefaultUnlit` + `UniversalForward`）并共享同一份 `UnityPerMaterial` 以保住 SRP Batcher 合批，同时把光照权重计算搬进片元着色器、把阴影 `atten` 乘进 `diff`（并修正原书 L93-L94 的 `(5, 6]` 方向写反跳变 Bug），才能让阴影区域自动画出交叉密排线。**

> 参考说明：本笔记对应本仓库当前仍为 Built-in 原书代码的 [Chapter14-Hatching.shader](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader)（GUID `c60faad770c205b4cb5bdd2c88317bc4`）、材质 [HatchingMat.mat](../Assets/Materials/Chapter14/HatchingMat.mat)（`_Color = (1, 1, 1, 1)`，`_TileFactor = 8`，`_Outline = 0.005`，绑定 `hatch_0.jpg ~ hatch_5.jpg`）、场景 [Scene_14_2素描风格的渲染.unity](../Assets/Scenes/Chapter14/Scene_14_2素描风格的渲染.unity)，以及同章已原地迁移到 **Unity 2022.3 + URP 14.0.12** 的 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader)。
>
> *(注：提问附带的知乎专栏链接 `zhuanlan.zhihu.com/p/576017322` 访问时重定向至知乎登录页，本文未绕过验证，而是直接结合仓库源码与 URP 14.0.12 现行架构讲透素描渲染底层原理与迁移机制。本轮仅归档学习笔记与交互教程，未改动仓库 Shader / 材质 / 场景。)*
>
> **读前先分清：Built-in 原书做法与 URP 14 现行做法在哪分叉、在哪合流？**
> - **分叉点**：
>   1. **双 Pass 调度与合批**：**【Built-in 原书】**用 `UsePass` 跨 Shader 借用卡通描边（L24）、主体写 `"LightMode"="ForwardBase"`（L27）；**【URP 14 现行】**`DrawObjectsPass` 默认只认 `SRPDefaultUnlit` / `UniversalForward` / `UniversalForwardOnly` 白名单（`DrawObjectsPass.cs` L133），应在同一 Shader 内联双 Pass 并共享 `CBUFFER_START(UnityPerMaterial)`（否则退出 SRP Batcher），再补齐内联 `ShadowCaster` / `DepthOnly` / `DepthNormals`。
>   2. **权重计算阶段与阴影去向**：**【Built-in 原书】**在顶点着色器算 6 个权重（L79-L110），片元最后才乘 `atten`（L135-L138）；**【URP 14 现行】**改在片元用 `GetMainLight(shadowCoord)`（`RealtimeLights.hlsl` L118）取阴影衰减并先乘进 `diff = saturate(dot(N, L)) * atten`，让阴影区自动切换密排线。
> - **合流点**：进入计算后，**6 级嵌套排线平铺、`diff * 7.0` 七档区间接力、`whiteColor` 留白补位与 `w0 = 6.0 - hf` 单调修正（【通用】）**的原理完全一致。

```mermaid
flowchart LR
    subgraph BuiltIn["路线 A · Built-in 原书（Chapter14-Hatching.shader）"]
        direction LR
        B1["Pass 1 · UsePass 借卡通 OUTLINE"] --> B2["Pass 2 · ForwardBase<br/>顶点算权重 + 片元最后乘 atten"]
    end

    subgraph URP["路线 B · URP 14 现行（推荐迁移）"]
        direction LR
        U1["Pass 1 · 内联 SRPDefaultUnlit + Cull Front<br/>共享 UnityPerMaterial"] --> U2["Pass 2 · UniversalForward + Cull Back<br/>片元 GetMainLight + atten 乘进 diff"]
        U2 --> U3["内联辅助 Pass<br/>ShadowCaster + DepthOnly + DepthNormals"]
    end

    B2 --> Core["合流 · 核心算法通用<br/>① o.uv = uv * _TileFactor 平铺<br/>② diff * 7.0 分 7 档相邻双图接力<br/>③ whiteColor 留白 + 修正 w0 = 6.0 - hf"]
    U2 --> Core
```

---

## 第一层：纯直觉与例子（零公式、零代码 · 【Built-in & URP 通用】）

![素描风格渲染加之前、中间产物与加上后三联对比](assets/chapter14-hatching-compare.png)

> 交互式 3D 教程页：[素描风格渲染（Hatching）：3D 通关实验室（HTML）](Chapter14-Hatching.html)（零外链离线可开，内置真实 WebGL 3D 视口：支持拖转圆球 / 环面结 / 低模立方体，6 步亲眼对比无排线灰球、粗斑马纹、硬切拼布、背光越界、漏白纸死黑洞、原书 `hf - 5.0` 白环跳变、阴影灰块 vs 密排线、URP 丢主体与 2 图 RGB 打包等价验算）。

### 1. 物理心智模型：6 张越来越密的透明铅笔胶片 + 1 张白纸 + 1 个黑边壳

看上方三联对比图：左图是平滑写实灰球，亮度丝滑渐变但毫无手绘笔触；中图是显卡在背后做的“7 档分派”——把明暗切分成 7 个等级（最亮留纯白，往暗依次叠上更密的排线）；右图是素描成品。

可以把整套算法想象成画师手里的 **3 件套**：

1. **6 张“嵌套”铅笔排线图**：最疏的一张只稀疏斜画几笔；第 2 张**保留第 1 张的所有线条**再加几笔；越往后越密、甚至交叉叠画。这样两张相邻的图淡入淡出时，旧线条稳稳留在纸上，不会糊成虚影。
   - 仓库 `Assets/Textures/Chapter14/` 下 6 张 256×256 排线图的实测平均亮度呈均匀阶梯递减：**`0.882 → 0.735 → 0.588 → 0.436 → 0.284 → 0.132`**（每级恰好暗约 `0.15`；而配套白纸贴图 `paper.jpg` 平均亮度 `0.869`）。
2. **1 份纯白留白底**：迎光最亮的地方应该露出干净的画纸，而不是靠排线硬凑。
3. **1 个略大的背面黑边壳**：和上一节卡通渲染一样，把模型背面稍微吹大一圈涂成纯黑，正中重叠部分被正面挡住，只在最外缘露出一圈干脆的铅笔轮廓线。

观察上方三联对比图的三个重点位置：**右上最亮留白区**、**明暗交界的交叉排线过渡带**、**球体外圈的细黑边**。

### 2. 最小 1D 切片：7 格明暗条怎样“接力”换笔触？

从最暗背光侧走到最亮迎光侧，取 7 个代表亮度点（`0.00` 最暗 → `1.00` 最亮），拉成 7 格刻度尺，看相邻两张排线图怎样“此消彼长”地接力：

| 亮度位置 | 落入哪一档？ | 左邻（较密）占比 | 右邻（较疏/白纸）占比 | 肉眼效果 |
| :---: | :---: | :---: | :---: | :--- |
| 最暗 `0.00` | 第 1 格 | 最密第 5 张 `100%` | 第 4 张 `0%` | 几乎全黑的交叉密排线 |
| 暗部 `0.10` | 第 1 格 | 第 5 张 `30%` | 第 4 张 `70%` | 交叉密排线微微透气 |
| 灰暗 `0.27`（如受影亮面） | 第 2 格 | 第 4 张 `11%` | 第 3 张 `89%` | 明显交叉排线阴影 |
| 中灰 `0.50` | 第 4 格 | 第 2 张 `50%` | 第 1 张 `50%` | 单向/斜向中等排线平滑过渡 |
| 偏亮 `0.78` | 第 6 格 | 第 0 张 `54%` | 纯白纸底 `46%` | 稀疏细线逐渐让位给白纸 |
| 亮面 `0.90` | 第 7 格 | 全部排线 `0%` | 纯白纸底 `100%` | 干净留白 |
| 最亮 `1.00` | 第 7 格 | 全部排线 `0%` | 纯白纸底 `100%` | 干净留白 |

**每一行两份占比相加永远等于 `100%`**，所以既不会整片过黑、也不会哪一段突然过白。

### 3. 三个反例与面板核心参数

- **反例 1：硬切只选 1 张排线图** → 明暗交界会出现像地图等高线一样生硬的一圈圈“拼布断层线”；必须让相邻两张图按比例交叉混合。
- **反例 2：删掉纯白留白底** → 迎光最亮处 6 张排线图占比全为 `0%`，结果最亮的高光反而塌成一个**纯黑洞**。
- **反例 3：原书在高光外圈写反了混合方向** → 接近纯白的位置反而混进了 `90%` 的排线，稍暗一点的位置却只有 `10%` 排线，结果高光外圈多出一圈反常的**亮白环跳变**。
- **反例 4：把阴影暗度直接涂在最终画面上** → 原来纯白的迎光面落进阴影后，只是把白纸刷成了一块死板深灰，连一根铅笔线都没多画。
- **材质面板 4 个核心参数**：
  - **`_Color`**：整体染色（默认纯白保留纸张本色，调成暖米黄就是旧牛皮纸素描）。
  - **`_TileFactor`**：排线铺得多密（仓库 `HatchingMat.mat` 实值为 `8`；设为 `1` 线条粗大像斑马纹）。
  - **`_Outline`**：外圈黑边壳撑开多少（仓库实值为 `0.005`，偏克制的手绘细边）。
  - **`_Hatch0 ~ _Hatch5`**：6 张从疏到密的排线贴图（依次对应最亮疏线到最暗密线）。

### 4. 天然局限与进阶演进

1. **逐顶点计算导致低模“三角脏块”且无法响应逐像素阴影**：把计算从顶点搬进片元、把阴影衰减提前乘进亮度即可解决。
2. **模型 UV 拉伸导致线条粗细不均**：如果美术模型 UV 缩放不一，或者拉近拉远想保持笔触恒定粗细，进阶管线会改用**屏幕空间 UV**（让排线像贴在玻璃窗上一样粗细统一，但镜头移动时可能出现“游泳/滑移”现象），或者用论文原版的 **TAM（Tonal Art Map）自定义 Mipmap** 为远近层级专门重画等粗线条。
3. **采样 6 次贴图带宽开销偏高**：6 张排线全是黑白灰度图，工程里常把前 3 张装进一张图的红/绿/蓝通道、后 3 张装进另一张图的红/绿/蓝通道，采样次数直接从 **6 次砍到 2 次**。

---

## 第二层：数学与常数身世（进阶选读 · 零跳步验算）

<details>
<summary><strong>扩展阅读：读公式前先认全 6 组基础名词（零基础白话版，点此展开）</strong></summary>

1. **表面法线 `N`、光照方向 `L` 与 `cosθ`**：`N` 是垂直朝外的单位箭头（长 `1`），`L` 是从表面指向光源的单位箭头（长 `1`）。直角三角形里 `cosθ = 邻边 ÷ 斜边`；超过 `90°` 的钝角（如 `120°`）垂足落在 `N` 的**反方向延长线**上，故取负值 `-0.50`。
2. **点乘 `dot(a, b)` 的几何与代数两张面孔**：对长度都是 `1` 的 `N, L`，`dot(N, L) = cosθ`；通用代数算式是 `ax×bx + ay×by + az×bz`（交换顺序结果相同）。用单位向量 `(1, 0, 0)` 与 `(0.5, 0.866, 0)`（夹角 `60°`）验算：`1×0.5 + 0×0.866 + 0×0 = 0.50 = cos 60°`。
3. **0~255 转 0~1 与 `max(0, x)` / `saturate(x)`**：看图软件里灰度 `0~255` 在 Shader 里自动除以 `255` 变成 `0~1`（如 `225 / 255 ≈ 0.882`、`33.7 / 255 ≈ 0.132`）。`max(0, x)` 把负数截成 `0`；`saturate(x)` 等价于 `clamp(x, 0, 1)`。
4. **UV 平铺与 `Repeat`**：`o.uv = v.texcoord.xy * _TileFactor;`（`.xy` 取前 2 个分量）。贴图导入模式为 `Repeat`（`wrapMode: 0`）时，超出 `0~1` 自动截掉整数从 `0` 循环读取，如 `(0.28, 0.28) × 8 = (2.24, 2.24)` 实际读 `(0.24, 0.24)`。
5. **坐标空间、`posWS` 与 `shadowCoord`**：**模型空间**绑在物体自身；**世界空间**是全场景共用大房间坐标（`posWS`）；**观察空间**原点在相机眼睛。`TransformWorldToShadowCoord(posWS)` 把世界位置换算成太阳阴影贴图上的采样坐标 `shadowCoord`，交给 `GetMainLight(shadowCoord)` 查询遮挡。
6. **`float / half / fixed` 与 `Cull Front / Back`**：标量精度依次为 32 位 `float`、16 位 `half`、老版 Built-in 低精度 `fixed`（URP 14 统一推荐 `half`）。`Cull Front` 扔正面只画背面；`Cull Back` 扔背面只画正面。

</details>

### A. 为什么乘 `7.0`？完整 7 档降序区间映射表

“1 份纯白纸底 + 6 张排线图”一共 **7 个等级**，而正向亮度 `diff = max(0, dot(N, L))` 在 `[0, 1]` 之间。把 `diff` 乘 `7.0` 后，刚好拉开成 **7 个宽度都是 `1.0` 的整数格**：

```hlsl
float hatchFactor = diff * 7.0; // 原书 L88
```

所有分支必须**从大到小用 `if / else if` 拦截**（否则 `hf = 4.5` 会同时满足 `> 3.0 / > 2.0 / > 1.0` 并被后方分支反复覆盖）：

| `hf = diff × 7.0` 区间 | 非零排线权重（打包进 `hatchWeights0 = (w0,w1,w2)`、`hatchWeights1 = (w3,w4,w5)`） | 混合的两档 | 6 权重 + 纯白总和 |
| --- | --- | --- | --- |
| `hf > 6.0` | 全为 `0`（`whiteWeight = 1.0`） | 纯白纸底 | `1.0` |
| `5.0 < hf ≤ 6.0` | **修复**：`w0 = 6.0 - hf`（原书错误：`w0 = hf - 5.0`） | 纯白 ↔ `hatch_0` | `1.0` |
| `4.0 < hf ≤ 5.0` | `w0 = hf - 4.0`, `w1 = 1.0 - w0` | `hatch_0` ↔ `hatch_1` | `1.0` |
| `3.0 < hf ≤ 4.0` | `w1 = hf - 3.0`, `w2 = 1.0 - w1` | `hatch_1` ↔ `hatch_2` | `1.0` |
| `2.0 < hf ≤ 3.0` | `w2 = hf - 2.0`, `w3 = 1.0 - w2` | `hatch_2` ↔ `hatch_3` | `1.0` |
| `1.0 < hf ≤ 2.0` | `w3 = hf - 1.0`, `w4 = 1.0 - w3` | `hatch_3` ↔ `hatch_4` | `1.0` |
| **`else`（`≤ 1.0`，无条件兜底）** | `w4 = hf`, `w5 = 1.0 - w4` | `hatch_4` ↔ `hatch_5` | `1.0` |

- **截断保护**：代码末尾是无条件 `else`，如果漏掉 `max(0, dot(N, L))`，背光面 `-0.50 × 7.0 = -3.50` 会直接掉进末尾，推出 `w4 = -3.50`、`w5 = 1 - (-3.50) = 4.50` 的严重越界值！
- **固定点复算**：`diff = 0.50 → hf = 3.50`（落 `(3, 4]`）→ `w1 = 0.50, w2 = 0.50`；`diff = 0.10 → hf = 0.70`（落 `else`）→ `w4 = 0.70, w5 = 0.30`。
- **不变量**：在 `[0, 5]` 任意位置，相邻两权重之和恒为 `1.0`，所以 `whiteWeight = 1.0 - sum = 0.0`（不会变负）。

### B. `whiteColor` 留白推导与原书 L93-L94 `hatchFactor - 5.0` 反转跳变 Bug

对照原书 [Chapter14-Hatching.shader](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L91-L97) 与 [L128-L129](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L128-L129)：

1. **为什么必须补 `whiteColor`**：当 `diff = 0.90 → hf = 6.30` 时，6 个排线权重全为 `0`。没有 `whiteColor = (1,1,1,1) * (1 - wSum)` 补位，输出就是 `(0, 0, 0)` 纯黑洞。
2. **为什么原书 `(5, 6]` 写反了**：下方 `(4, 5] ~ (1, 2]` 的右边都是另一张排线图，规律都是 `左邻(较疏)权重 = hf - 下界`。原书作者惯性照搬到 `(5, 6]` 写了 `w0 = hf - 5.0`，却忘了 **`(5, 6]` 的右邻居是纯白而不是 `hatch_0`**！
3. **代数修正**：在 `(5, 6]` 先按规律定**纯白份额** `whiteWeight = hf - 5.0`（越接近 `6.0` 越白），再用总和等于 `1` 反推：`w0 = 1.0 - (hf - 5.0) = 6.0 - hf`。
4. **四点连续性实证**（按 `hf` **从暗到亮递增** `4.90 → 5.10 → 5.90 → 6.01`，代入仓库实测均值 `hatch_0 = 0.882`、`hatch_1 = 0.735`、`white = 1.000`）：

| `hf`（由暗到亮） | 原书 `w0 = hf - 5.0` → 均亮 | 修复 `w0 = 6.0 - hf` → 均亮 | 现象诊断 |
| :---: | :---: | :---: | :--- |
| `4.90` | `w0=0.90, w1=0.10` → **`0.867`** | 同左 → **`0.867`** | 两版起点一致 |
| `5.10` | `w0=0.10, white=0.90` → **`0.988`** | `w0=0.90, white=0.10` → **`0.894`** | 原书跨 `5.0` **猛跳 `+0.121`**，冒出白环！ |
| `5.90` | `w0=0.90, white=0.10` → **`0.894`** | `w0=0.10, white=0.90` → **`0.988`** | 原书越亮反而**骤跌 `-0.094`**（N 字倒刺） |
| `6.01` | `w0=0, white=1.00` → **`1.000`** | 同左 → **`1.000`** | 修复版全程 `0.867 → 0.894 → 0.988 → 1.000` 单调递增 |

*(中间试算点 `diff = 0.78 → hf = 5.46`：修复版 `w0 = 6.0 - 5.46 = 0.54`，`whiteWeight = 0.46`。)*

### C. 阴影 `atten` 乘在最后 vs 乘进 `diff`（含顶点重心插值反例）

- **原书顶点插值反例**：三角形三个顶点若 A 在纯白区（`white=1`）、B 在 `(3,4]`（`w1=0.5, w2=0.5`）、C 在 `[0,1]`（`w4=0.5, w5=0.5`），显卡传给片元时按距离比例做重心插值，三角形正中会把不相邻的排线硬混成脏块；且顶点阶段还不知道逐像素实时阴影。
- **固定点验算**（迎光面 `dot(N, L) = 0.90`，`_Color = (1,1,1,1)`，进入阴影 `atten = 0.30`）：
  - **原书乘在最后**（L138）：权重停在 `hf = 6.30`（纯白 `1.000`），乘 `0.30` → **`0.300` 平涂深灰块（0 根排线）**。
  - **URP 乘进 `diff`**：`diff = 0.90 × 0.30 = 0.27 → hf = 1.89` → 落 `(1, 2]`（`w3 = 0.89, w4 = 0.11`）→ 均亮 `0.89×0.436 + 0.11×0.284 =` **`0.419` 交叉密排线**。
- **为何 `0.419 > 0.300` 反而更像真素描阴影？** 人眼读懂素描阴影依靠的是**交叉笔触覆盖密度与白纸底纹的对比**，而不是把白纸均匀涂灰（若美术嫌整体不够暗，可在片元额外微乘暗部压色系数）。

### D. 进阶优化：6 张灰度图打包为 2 张 RGB 贴图 + 代数 `dot()`

因 6 张排线全是黑白灰度图（R = G = B），单独采样 6 次浪费了 2/3 通道。把前 3 张装进 `hatch012.rgb`、后 3 张装进 `hatch345.rgb`，利用代数 `dot(a, b) = ax×bx + ay×by + az×bz`，且因纯白 `(1,1,1,1) * whiteWeight` 三通道都是 `1`，单亮度下退化为 `+ whiteWeight`：

- 固定点 `hf = 3.50`（`w012 = (0, 0.5, 0.5)`，`w345 = (0, 0, 0)`，`whiteWeight = 0`），某像素 `hatch012 = (1.0, 0.8, 0.4)`、`hatch345 = (0.2, 0.1, 0.0)`：
  - **6 次逐张采样**：`1.0×0 + 0.8×0.5 + 0.4×0.5 + 0.2×0 + 0.1×0 + 0.0×0 + 0 = 0.60`。
  - **2 次 RGB 打包点乘**：`dot((1.0, 0.8, 0.4), (0, 0.5, 0.5)) + dot((0.2, 0.1, 0.0), (0, 0, 0)) + 0 = (0 + 0.40 + 0.20) + 0 = 0.60`。
  - 结果完全等价，显存采样次数减少 **2/3（-67%）**！

### E. URP 14 双 Pass 白名单、`Cull` 对调与 SRP Batcher

1. **白名单机制**：URP 14 `DrawObjectsPass.cs` L133 只执行 `{"SRPDefaultUnlit", "UniversalForward", "UniversalForwardOnly"}`；保留旧版 `"LightMode"="ForwardBase"` 会让主体 Pass 被跳过只剩黑壳。
2. **`Cull` 对调反例**：Pass 1（描边）必须用 `Cull Front` 留背面、Pass 2（主体）必须用 `Cull Back` 留正面；若对调，沿法线外扩后的黑正面离相机比原球正面**更近**，深度测试会优先保留黑正面盖死全图。
3. **SRP Batcher 约束**：同一 Shader 所有 Pass 必须看到布局完全一致的 `CBUFFER_START(UnityPerMaterial)`；跨 Shader 用 `UsePass` 借用 `Lit` 或字段不同的描边 Pass，会导致整份 Shader 退出 SRP Batcher 合批。

---

## 第三层：源码对照与 URP 14 工程避坑（写代码时再看）

### 3.1 Built-in 原书 vs URP 14.0.12 对照表

| 模块 | 仓库 Built-in 原书（[Chapter14-Hatching.shader](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader)） | URP 14.0.12 正确迁移写法 |
| --- | --- | --- |
| 常量缓冲区 | 散装 `fixed4 _Color; float _TileFactor;`（L43-L50） | 放进 `HLSLINCLUDE` 共享 `CBUFFER_START(UnityPerMaterial)`（纹理放外面） |
| Pass 1 描边 | `UsePass ".../Toon Shading/OUTLINE"`（L24） | **内联** `Tags { "LightMode" = "SRPDefaultUnlit" }` + `Cull Front`（复用 [ToonShading L47-L96](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader#L47-L96) 压负 `normalVS.z = -0.5`） |
| Pass 2 主体 | `Tags { "LightMode"="ForwardBase" }`（L27） | `Tags { "LightMode" = "UniversalForward" }` + `Cull Back` |
| 权重与阴影 | 顶点算权重（L78-L110）+ 片元最后乘 `atten`（L135-L138） | **片元** `GetMainLight(shadowCoord)` + `diff = saturate(dot(N, L)) * atten` + 修正 `w0 = 6.0 - hf` |
| 纹理采样 | 6 张 `tex2D(_Hatch0~5, i.uv)`（L120-L125） | `SAMPLE_TEXTURE2D`（进阶可用 2 张 RGB 打包贴图 + `dot()` 省 2/3 采样） |
| 辅助 Pass | `FallBack "Diffuse"`（L143） | 内联 `ShadowCaster` / `DepthOnly` / `DepthNormals`（模板见 [ToonShading L173-L326](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader#L173-L326)） |

### 3.2 URP 14 核心迁移片段（关键逻辑参考）

> 注：按项目规范，本片段为笔记参考代码，未改写仓库原 Shader 文件；额外 `ShadowCaster / DepthOnly / DepthNormals` 可直接复用同章 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader#L173-L326)。

```hlsl
// 共享 CBUFFER 保证同一 Shader 全部 Pass 满足 SRP Batcher 布局一致
CBUFFER_START(UnityPerMaterial)
    half4 _Color;
    float _TileFactor;
    float _Outline;
CBUFFER_END

TEXTURE2D(_Hatch0); SAMPLER(sampler_Hatch0);
// ... _Hatch1 ~ _Hatch5 同理（导入设置保持 Repeat，避免平铺出现黑边）

// Pass 2 ("LightMode" = "UniversalForward") 片元关键部分：
half4 ForwardFrag(Varyings input) : SV_Target
{
    half3 normalWS = NormalizeNormalPerPixel(input.normalWS);
    float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
    Light mainLight = GetMainLight(shadowCoord);

    // 方向光 distanceAttenuation 恒为 1；shadowAttenuation 在影内靠近 0。
    // 把 atten 提前乘进 diff，阴影区域就会自动落入低档位并画出交叉密排线。
    half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;
    half diff = saturate(dot(normalWS, normalize(mainLight.direction))) * atten;

    half3 w0 = 0, w1 = 0;
    float hf = diff * 7.0;
    if (hf > 6.0) {
        // 最亮纯白区：6 个排线权重保持 0，交给下方 whiteColor 补满 1.0
    } else if (hf > 5.0) {
        // 修正原书 L94 的 hatchFactor - 5.0 反转跳变 Bug：
        // 此档右邻是纯白，故 white = hf - 5.0，反推 w0 = 1 - white = 6.0 - hf。
        w0.x = 6.0 - hf;
    } else if (hf > 4.0) {
        w0.x = hf - 4.0; w0.y = 1.0 - w0.x;
    } else if (hf > 3.0) {
        w0.y = hf - 3.0; w0.z = 1.0 - w0.y;
    } else if (hf > 2.0) {
        w0.z = hf - 2.0; w1.x = 1.0 - w0.z;
    } else if (hf > 1.0) {
        w1.x = hf - 1.0; w1.y = 1.0 - w1.x;
    } else {
        // 无条件兜底分支：依赖上方 saturate() 已截掉负数，防 w4 为负、w5 超过 1。
        w1.y = hf; w1.z = 1.0 - w1.y;
    }

    half3 col =
        SAMPLE_TEXTURE2D(_Hatch0, sampler_Hatch0, input.uv).rgb * w0.x +
        SAMPLE_TEXTURE2D(_Hatch1, sampler_Hatch1, input.uv).rgb * w0.y +
        SAMPLE_TEXTURE2D(_Hatch2, sampler_Hatch2, input.uv).rgb * w0.z +
        SAMPLE_TEXTURE2D(_Hatch3, sampler_Hatch3, input.uv).rgb * w1.x +
        SAMPLE_TEXTURE2D(_Hatch4, sampler_Hatch4, input.uv).rgb * w1.y +
        SAMPLE_TEXTURE2D(_Hatch5, sampler_Hatch5, input.uv).rgb * w1.z;

    half whiteWeight = 1.0h - (w0.x + w0.y + w0.z + w1.x + w1.y + w1.z);
    col += whiteWeight; // 三通道都是 1，直接加标量补足白纸底
    return half4(col * _Color.rgb, 1.0h);
}
```

### 3.3 URP 14 工程避坑清单（7 条）

1. **迁移后主体消失、只剩纯黑轮廓剪影**：原书 L27 `"LightMode"="ForwardBase"` 不在 URP 14 白名单内；必须改为 `"UniversalForward"`，且描边 Pass 用 `"SRPDefaultUnlit"`（不能两个 Pass 同写 `"UniversalForward"`，第二个会被忽略）。
2. **跨 Shader `UsePass` 导致整份 Shader 退出 SRP Batcher**：原书 L24 借用 `Toon Shading/OUTLINE`；URP 14 应内联描边 Pass 及 `ShadowCaster / DepthOnly / DepthNormals`，共享同一份 `CBUFFER_START(UnityPerMaterial)`。
3. **高光外圈出现反常白环/亮度跳变**：原书 L93-L94 错写了 `hatchFactor - 5.0`，务必改为 `6.0 - hatchFactor`。
4. **阴影里变成一块死板深灰、没有交叉排线**：把权重计算从顶点搬进片元，并把 `atten` 乘进 `diff`（而不是乘在最终输出颜色上）。
5. **模型背面炸亮/炸黑或出现越界色块**：末尾分支是无条件 `else`，必须用 `saturate(dot(N, L))`（或 `max(0, ...)`）挡住负数与超过 `1` 的值。
6. **排线接缝断开或远景发闪烁噪点**：6 张 `hatch_0~5.jpg` 的导入 Wrap Mode 必须是 **`Repeat`**（`wrapMode: 0`）并开启 Mipmap（仓库 meta 实测已开启 `enableMipMap: 1`）；若仍嫌远景线条闪烁，可在贴图生成时采用 TAM 自定义 Mipmap 或调整 `Mip Bias`。
7. **硬边物体描边在棱角裂开 / 缺少阴影投射**：与上一节卡通渲染一样，硬棱角需烘烤平滑法线；阴影关键词需补齐 `#pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN`，否则 `mainLight.shadowAttenuation` 恒为 `1.0`。

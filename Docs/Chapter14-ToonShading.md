# Chapter 14.1：卡通风格的渲染（Toon Shading）原理与 URP 14 实现

一句话先给结论：**卡通风格渲染把写实连续光影拆成“两遍绘制 + 三步切分”——用一个只画背面并略微外扩（且把观察空间 `normalVS.z` 压为 `-0.5` 防戳破正面）的纯色壳套出轮廓线，再用半兰伯特映射配合 1D Ramp 色卡把明暗切成硬朗色块，并用 `fwidth(spec)` 自适应抗锯齿的 `smoothstep` 画出硬边高光；迁移到 URP 14 时，须把两个 Pass 的 `LightMode` 分别设为白名单内的 `UniversalForward` 与 `SRPDefaultUnlit`（或用自定义标签 + `RenderObjects` Feature 集中调度），并改用 `CBUFFER_START(UnityPerMaterial)` 与 `GetMainLight(shadowCoord)`。**

> 参考说明：本笔记基于本仓库 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader)（Built-in 原书代码）、材质 [ToonShadingMat.mat](../Assets/Materials/Chapter14/ToonShadingMat.mat)（引用 `Ramp_Texture0.psd`，`_Outline = 0.04`，`_SpecularScale = 0.0268`，`_Color = (0.94, 0.82, 0.64)`）以及本仓库环境 **Unity 2022.3 + URP 14.0.12**（`Packages/manifest.json` L8）整理核对。
>
> *(注：提问附带的知乎专栏链接 `zhuanlan.zhihu.com/p/576002602` 访问时触发了知乎登录/安全验证，本文未绕过验证，而是直接结合仓库源码与 URP 14 现行架构讲透卡通渲染底层原理与迁移机制。)*
>
> **读前先分清：Built-in 原书做法与 URP 14 现行做法在哪分叉、在哪合流？**
> - **分叉点**：
>   1. **双 Pass 调度标签**：**【Built-in 原书】**描边 Pass 不写 `LightMode`、主体 Pass 写 `"LightMode"="ForwardBase"`；**【URP 14 现行】**`DrawObjectsPass` 只认 `SRPDefaultUnlit` / `UniversalForward` / `UniversalForwardOnly` 白名单（`DrawObjectsPass.cs` L133），主体须写 `UniversalForward`，描边须写 `SRPDefaultUnlit`（或自定义工牌配 `RenderObjects` Feature 集中调度）。
>   2. **空间变换与光照宏**：**【Built-in 原书】**用 `UNITY_MATRIX_MV` / `UNITY_MATRIX_IT_MV` 与 `UNITY_LIGHT_ATTENUATION`；**【URP 14 现行】**改用 `TransformObjectToWorld` + `TransformWorldToView` / `TransformObjectToWorldNormal` + `TransformWorldToViewDir` / `TransformWViewToHClip`、`GetMainLight(shadowCoord)` 与 `CBUFFER_START(UnityPerMaterial)`（保 SRP Batcher 合批），并补齐 `ShadowCaster` 与 `DepthNormals` Pass。
> - **合流点**：进入计算后，**观察空间压负 `normal.z = -0.5` 外扩、半兰伯特 `(N·L×0.5+0.5)×atten` 查 `_Ramp`、以及 `fwidth` 抗锯齿硬边高光（【通用】）**的数学与视觉原理完全一致。

```mermaid
flowchart LR
    subgraph BuiltIn["路线 A · Built-in 原书（Chapter14-ToonShading.shader）"]
        direction LR
        B1["Pass 1 · 无标签 + Cull Front<br/>UNITY_MATRIX_IT_MV 外扩"] --> B2["Pass 2 · ForwardBase + Cull Back<br/>UNITY_LIGHT_ATTENUATION"]
    end

    subgraph URP["路线 B · URP 14 现行（DrawObjectsPass 白名单）"]
        direction LR
        U1["Pass 1 · SRPDefaultUnlit + Cull Front<br/>(或自定义标签 + RenderObjects)"] --> U2["Pass 2 · UniversalForward + Cull Back<br/>GetMainLight(shadowCoord) + CBUFFER"]
        U2 --> U3["配套 Pass<br/>ShadowCaster + DepthNormals"]
    end

    B2 --> Core["合流 · 核心算法完全通用<br/>① normalVS.z = -0.5 防穿模外扩<br/>② (dot(N,L)×0.5+0.5)×atten 查 Ramp<br/>③ smoothstep(-w,w,spec+_SpecularScale-1)×step"]
    U2 --> Core
```

---

## 第一层：纯直觉与例子（零公式、零代码 · 【Built-in & URP 通用】）

![卡通渲染加之前、中间产物与加上后三联对比](assets/chapter14-toon-shading-compare.png)

> 交互式教程页：[卡通风格渲染（Toon Shading）：原理与 URP 14 双 Pass 机制（HTML）](Chapter14-ToonShading.html)（零外链离线可开，含同构图三联实时对比、7 格色卡切片、观察空间俯视剖面、半兰伯特双刻度尺、`2×2` 像素 `fwidth` 实验与 `Z-Buffer` 深度账本模拟）。

### 1. 物理心智模型：把写实 3D 球拆成“三道手绘工序”

看上方三联对比图：左图是传统写实球，明暗从亮面一路丝滑渐变到暗面，高光是一团边缘发虚的光晕，边缘直接贴着背景；右图是卡通成品，像漫画师用马克笔涂色、拿勾线笔收边。

显卡并不是真的拿笔沿轮廓画线，而是把同一个模型悄悄拆成三道工序：

1. **套黑边外壳（轮廓线）**：把模型再多画一遍，专门扔掉朝向你的正面、只留背对你的背面，把背面像吹气球一样略微撑大一圈并涂成纯黑。因为正面离眼睛更近，中间重叠的黑底全被正面盖住，最后只在最外圈露出一圈匀称黑框。
2. **切硬明暗块（色阶）**：不让亮度丝滑滑坡，而是准备一张分好“暗 / 中灰 / 亮”3 格颜色的调色卡，原本连续的明暗落到哪一格就统一涂哪一格的颜色。
3. **剪锐利高光片（高光）**：把模糊发虚的反光晕剪成一个边缘干脆的小白片，只在最外缘留出极窄的柔边用来抗锯齿。

观察上方三联对比图的三个重点位置：**球体外圈**（黑边壳）、**明暗交界线**（渐变切成硬台阶）、**右上反光点**（光晕剪成锐利白片）。

### 2. 最小 1D 切片：7 格明暗条怎样压成 3 级台阶？

从球体最背光一侧走到最迎光一侧，取 7 个小方格，用 `0.00`（最暗）到 `1.00`（最亮）记录原本的平滑亮度，再去横向 3 档色卡（`0~0.33` 暗 `0.32`、`0.33~0.67` 中灰 `0.62`、`0.67~1.00` 亮 `1.00`）上对号入座：

| 球面采样格 | 原始平滑亮度 | 落入色卡哪一档？ | 最终输出亮度比例 |
| :---: | :---: | :---: | :---: |
| 第 1 格（最背光） | `0.00` | 左段 `[0, 0.33)` | **`0.32`（暗块）** |
| 第 2 格 | `0.20` | 左段 `[0, 0.33)` | **`0.32`（暗块）** |
| 第 3 格（交界微暗） | `0.40` | 中段 `[0.33, 0.67)` | **`0.62`（中灰块）** |
| 第 4 格 | `0.55` | 中段 `[0.33, 0.67)` | **`0.62`（中灰块）** |
| 第 5 格 | `0.70` | 右段 `[0.67, 1.00]` | **`1.00`（亮块）** |
| 第 6 格 | `0.85` | 右段 `[0.67, 1.00]` | **`1.00`（亮块）** |
| 第 7 格（最迎光） | `1.00` | 右段 `[0.67, 1.00]` | **`1.00`（亮块）** |

只要把这张色卡换成平滑渐变，输出就会立刻变回写实连续明暗——也就是说，**硬边风格与档位数量完全由色卡本身决定**。

### 3. 反例与面板 5 个核心参数的大白话作用

- **反例 1：外扩背面时不把背面往远离镜头方向压一压** → 在模型凹槽或转折处，略微朝向镜头的背面会向前冲破正面，脸上莫名冒出黑斑。
- **反例 2：背光面不做拉伸直接把负值全砍成 0** → 只要刚转过明暗交界线，整个背光半球全挤成同一块死黑，丢掉卡通画常见的柔和阴影层次。
- **反例 3：关掉高光时不加“归零保护”** → 把高光大小滑块拖到 0 后，球体反光最正中的像素仍会留下一颗关不掉的半亮白点。
- **材质面板核心参数**：
  - **`_Color` / `_MainTex`**：物体的固有底色与贴图。
  - **`_Ramp`**：决定明暗分几档、每档是什么冷暖色与过渡软硬的调色卡。
  - **`_Outline`**：背面黑壳往外撑开多少（数值越大描边越粗；本仓库 `ToonShadingMat.mat` L78 实值为 `0.04`）。
  - **`_OutlineColor`**：轮廓线颜色（常取深棕、深蓝或纯黑，避免全用死黑显脏）。
  - **`_Specular` / `_SpecularScale`**：高光白片的颜色与大小（拖到 `0` 关闭高光；仓库 `ToonShadingMat.mat` L82 实值为 `0.0268`）。

### 4. 天然局限与进阶演进

1. **硬边模型“断线裂口”**：立方体等硬棱角的同一个拐角拆分成多个法线朝向不同的顶点，外扩时会往不同方向扯开，导致轮廓线在棱角处断开。**进阶解法**：预处理把相邻面的平均法线（**平滑法线**）烤进顶点色或备用 UV，描边外扩时专门读平滑法线。
2. **近粗远细与内部折棱缺失**：观察空间等距外扩有透视近大远小，且只画外轮廓、画不出物体内部折棱。**进阶解法**：搭配 [Chapter 13.4 基于深度和法线纹理的边缘检测](Chapter13-EdgeDetectNormalsAndDepth.md) 补场景结构线，或用裁剪空间按 `pos.w` 缩放实现等宽屏幕描边。
3. **角色脸部阴影“穿帮”**：人脸起伏复杂，直接按真实顶点法线算明暗会在鼻梁、眼窝产生碎黑阴影。**进阶解法**：《原神》《崩坏3》等商业卡通管线常用 **SDF（符号距离场）面部阴影图**，让光照角度在任何时候都能切出干净好看的手绘阴影线；头发高光则常用异向性条状高光（**天使环**）替代圆点高光。

---

## 第二层：数学与常数身世（进阶选读 · 零跳步验算）

<details>
<summary><strong>扩展阅读：读公式前先认全 5 组基础名词（零基础白话版，点此展开）</strong></summary>

1. **表面法线 `N` 与点乘 `dot(N, L)`（附 `cosθ`）**：`N` 是垂直朝外的单位箭头（长度 `1`），`L` 是从表面指向灯泡的单位箭头。直角三角形里 `cosθ = 邻边 ÷ 斜边`，因两箭头长都为 `1`，`dot(N, L) = cosθ = ax·bx + ay·by + az·bz` 就是 `L` 落在 `N` 方向上的投影：正对 `0° → +1.0`，垂直 `90° → 0.0`，超过 `90°` 多 `11.5°`（共 `101.5°`）→ 约 **`-0.20`**。
2. **视线 `V` 与半程向量 `H`**：`V` 从表面指向相机眼睛；`H = normalize(L + V)` 是 `L` 与 `V` 的角平分单位箭头（如 `L=(-0.707, 0.707, 0)`、`V=(0.707, 0.707, 0)` → `L+V=(0, 1.414, 0)` → `H=(0, 1, 0)`）。`N` 与 `H` 越重合，镜面反光越强。
3. **观察空间（View Space）与垂直 `-Z` 深度**：把原点搬到相机眼睛并随相机旋转，相机恒朝 `-Z` 看。深度比较的是点到相机竖直平面的**最短垂直距 `|-z|`**，不是斜线卷尺距离（如 `(2.0, 0, -3.95)` 斜距 `4.43` > `(1.0, 0, -4.00)` 斜距 `4.12`，但垂直距 `3.95 < 4.00`，故深度比较里偏侧点更近）。
4. **法线逆转置变换 `UNITY_MATRIX_IT_MV`**：拆成 3 个独立小步与交互图解，见下方 **「0. 搬运法线前先看清的 3 个矩阵小问题」** 与 [交互图解：法线逆转置 3 步实验](Chapter14-ToonShading.html#step-normal-matrix)。
5. **`fwidth`、`smoothstep`、`step` 与绝对值记号**：GPU 按 `2×2` 像素方阵执行片元着色器，`ddx` 为右减左、`ddy` 为下减上，`fwidth(v) = |ddx(v)| + |ddy(v)|`（竖线包单数表示去负号的绝对值，包向量 `|v|` 表示三维长度）。`smoothstep(a, b, v)` 先算 `t = clamp((v-a)/(b-a), 0, 1)`，再过 S 曲线 `s = t²(3-2t)`；`step(edge, v)` 在 `v < edge` 得 `0`、`v ≥ edge` 得 `1`。

</details>

### 0. `mul` 怎么算？为什么搬运法线要用逆转置矩阵？（3 个小问题）

> 建议直接拖滑块看动态图：[交互图解：法线逆转置 3 步实验（HTML）](Chapter14-ToonShading.html#step-normal-matrix)

| 小问题 | 做了什么变换 | 直接用错矩阵会怎样 | 正确矩阵怎么救回来 |
| --- | --- | --- | --- |
| **1. 为何写 `(float3x3)`？** | 物体整体向右平移 `+5` | 箭头带进平移量：`(0, 1) → (5, 1)`，被拽斜 | 切掉第 4 行与第 4 列（平移项所在列），只留旋转/缩放 |
| **2. 为何要“求逆”？** | 三角形横向拉宽 `2` 倍 | 法线 `(-1, 1) → (-2, 1)`，与新斜边 `(2, 1)` 点乘 `-3 ≠ 0` | 横向改乘倒数 `1/2` 得 `(-0.5, 1)`，点乘 `0`（锁回 `90°`） |
| **3. 为何还“转置”？** | 纸盒推歪（斜切 `x'=x+y`） | 仅求逆 `M⁻¹` 右上角 `-1` 把平顶法线 `(0,1)` 拉成 `(-1,1)` | 再沿对角线翻到左下角得 `M⁻ᵀ`，顶边 `(0,1)` 与右斜边 `(1,-1)` 全是 `90°` |

在 URP 14 中，不必手动算逆转置矩阵——`TransformObjectToWorldNormal`（`SpaceTransforms.hlsl` L199-L211）在非均匀缩放/斜切下会自动完成这一步。

### A. 为什么观察空间外扩必须写 `normal.z = -0.5f` 并重新归一化？

对照 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader#L50-L57)（顶点着色器）：

```hlsl
float4 pos = mul(UNITY_MATRIX_MV, v.vertex);
float3 normal = mul((float3x3)UNITY_MATRIX_IT_MV, v.normal);
normal.z = -0.5f;
pos = pos + float4(normalize(normal), 0) * _Outline;
o.pos = mul(UNITY_MATRIX_P, pos);
```

- **固定试算**：正面参考点 `(1.0, 0.0, -4.000)`；背后凹槽背面点 `posVS = (1.0, 0.0, -4.050)`，因跨曲面平滑顶点法线微微翘向相机 `normalVS = (0.8, 0.0, +0.6)`，外扩 `_Outline = 0.20`。
- **不改 `z`（反例）**：`z = -4.050 + 0.6 × 0.20 = -3.930`（垂直距离 `3.930 < 4.000`，**背面戳破正面！**）。
- **改 `z = -0.5` 并 `normalize`**：`(0.8, 0, -0.5)` 长度变为 $\sqrt{0.8^2 + (-0.5)^2} = \sqrt{0.89} \approx 0.943$，归一化得 `(0.848, 0, -0.530)`；外扩后 `x = 1.0 + 0.848 × 0.20 = 1.170`（侧向照样鼓出黑边）、`z = -4.050 + (-0.530) × 0.20 = -4.156`（比正面 `-4.000` 退后 `0.156`，安全隐藏在后面）。

### B. 半兰伯特映射、`atten` 乘法与 `float2(diff, diff)` 的来历

对照 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader#L135-L142)（片元着色器）：

- `dot(N, L)` 范围 `[-1, 1]`（跨度 `2`）而贴图横坐标 `u` 只收 `[0, 1]`（跨度 `1`）：先 `× 0.5` 压缩至 `[-0.5, +0.5]`，再 `+ 0.5` 平移至 `[0, 1]`。
- **固定试算微背光点 `dot(N, L) = -0.20`**：
  - 普通 Lambert：`max(0, -0.20) = 0.00` → 整个背光面挤进色卡最左端 `0.32`（死黑）。
  - 半兰伯特无阴影（`atten = 1.0`）：`(-0.20 × 0.5 + 0.5) × 1.0 = 0.40` → 落进 `[0.33, 0.67)` 中灰档 `0.62`（约 `158/255`）。
  - 半兰伯特受影（`atten = 0.3`）：`0.40 × 0.3 = 0.12` → 跌进 `[0, 0.33)` 最暗档 `0.32`（约 `82/255`）。
- **为何写 `float2(diff, diff)`**：对于竖向纯色的 1D `_Ramp`，`float2(diff, 0.5)` 与 `float2(diff, diff)` 结果完全一致；若换成上下带冷暖/湿润变化的 2D 色卡，`float2(diff, diff)` 会沿对角线采样。

### C. 高光圆盘、`fwidth` 自适应抗锯齿与 `step(0.0001, _SpecularScale)`

对照 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader#L145-L148)：

1. **圆盘移项**：高光中心 `spec = dot(N, H) = 1.0`。截取 `spec > 1 - _SpecularScale` 移项记作 `specOffset = spec + _SpecularScale - 1 > 0`。设 `spec = 0.960, _SpecularScale = 0.05`，门槛 `0.950`，`specOffset = +0.010`。
2. **`halfBand = fwidth(spec) * 2.0` 的像素宽推导**：`smoothstep(-halfBand, +halfBand, specOffset)` 总宽为 `2 × halfBand = 4 × fwidth(spec)`。因 `_SpecularScale - 1` 为常数故 `ΔspecOffset = Δspec`；横/竖边界占 **`4` 像素**，`45°` 斜边界垂直方向变化率为 $\frac{\sqrt{2}}{2}\text{fwidth} \approx 0.707\text{fwidth}$，故占 `4√2 ≈ 5.66` 像素——不管拉近拉远始终锁在少数几个柔和抗锯齿像素。
   - **近景**（2×2 格 `0.960 / 0.963 / 0.962 / 0.965`，`fwidth = 0.005 → halfBand = 0.010`）：`t = clamp((0.010 - (-0.010)) / 0.020, 0, 1) = 1.00 → s = 1.00`。
   - **远景**（2×2 格 `0.960 / 0.978 / 0.972 / 0.990`，`fwidth = 0.030 → halfBand = 0.060`）：`t = 0.070 / 0.120 = 7/12 ≈ 0.583 → s = (7/12)² × (3 - 14/12) = 539/864 ≈ 0.624`。
3. **关灯保护为何写 `0.0001` 而非 `0`**：当 `_SpecularScale = 0` 时，反光最中心 `spec = 1.0 → specOffset = 0`，落在 `[-halfBand, +halfBand]` 正中导致 `smoothstep` 输出 `0.5`（残点！）；而 `step(0, 0) = 1` 关不掉，必须写 `step(0.0001, _SpecularScale)` 才能让 `0 < 0.0001` 稳稳输出 `0`（原代码中的 `lerp(0, 1, s)` 等价于 `s`）。

### D. URP 14 双 Pass 白名单、`Z-Buffer` 与 `RenderObjects` 的真实定位

1. **白名单机制**：URP 14 `DrawObjectsPass.cs` L133 定义默认不透明绘制标签数组为 `{"SRPDefaultUnlit", "UniversalForward", "UniversalForwardOnly"}`（不写 `LightMode` 默认视作 `SRPDefaultUnlit`）。同一个 Shader 里不能给两个 Pass 都贴 `UniversalForward`，否则第二个会被忽略。
2. **单物体顺序无关性**（用正垂直距离演示，默认 `ZWrite On + ZTest LEqual`，背景 `100.0 m`）：
   - 先背 `4.156 m` 后正 `4.000 m`：重叠区 `4.000 ≤ 4.156` 覆盖成彩，外扩圈留黑边；
   - 先正 `4.000 m` 后背 `4.156 m`：重叠区 `4.156 > 4.000` 淘汰，外扩圈留黑边。
   - **反例**：描边 `ZWrite Off` 会让外扩圈不记账（后续物体可错覆）；正面 `ZWrite Off` 在“先正后背”顺序下会让重叠区仍停在 `100.0 m`，背面 `4.156 m ≤ 100.0 m` 直接把正面覆成全黑！
3. **`RenderObjects` 的真实定位**：如果角色 A 的描边 `3.90 m ≤ 角色 B 正面 4.00 m`，**单靠**把描边放进 `RenderObjects` 排到所有主体之后画并不会阻止黑边切进 B；`RenderObjects` 提供的是**集中调度入口**，便于统一配合 Stencil 模板测试、Depth Bias 或分层过滤。

---

## 第三层：源码对照与 URP 14 工程避坑（写代码时再看）

### 3.1 Built-in 原书源码关键片段（[Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader)）

- **L46–L59**：Pass 1（无 `LightMode`，`Cull Front`）观察空间法线外扩描边；
- **L135–L151**：Pass 2（`ForwardBase`，`Cull Back`）半兰伯特 + `_Ramp` + `fwidth` 抗锯齿高光 + `step(0.0001, _SpecularScale)`。

### 3.2 URP 14.0.12 完整规范参考实现（不修改仓库原 Built-in 文件，可直接新建 `.shader` 使用）

```hlsl
Shader "Unity Shaders Book/Chapter 14/Toon Shading (URP)"
{
    Properties
    {
        _Color ("Color Tint", Color) = (1, 1, 1, 1)
        _MainTex ("Main Tex", 2D) = "white" {}
        _Ramp ("Ramp Texture", 2D) = "white" {}
        _Outline ("Outline", Range(0, 1)) = 0.04
        _OutlineColor ("Outline Color", Color) = (0, 0, 0, 1)
        _Specular ("Specular", Color) = (1, 1, 1, 1)
        _SpecularScale ("Specular Scale", Range(0, 0.1)) = 0.0268
    }

    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

        // SRP Batcher 硬约束：两个绘制 Pass 须共享完全一致的 UnityPerMaterial 常量块布局，
        // 否则引擎无法合批，甚至报 SRP Batcher 不兼容。
        CBUFFER_START(UnityPerMaterial)
            half4 _Color;
            float4 _MainTex_ST;
            float _Outline;
            half4 _OutlineColor;
            half4 _Specular;
            half _SpecularScale;
        CBUFFER_END

        TEXTURE2D(_MainTex); SAMPLER(sampler_MainTex);
        TEXTURE2D(_Ramp);    SAMPLER(sampler_Ramp);
        ENDHLSL

        // Pass 1：轮廓线（使用 URP 14 白名单标签 SRPDefaultUnlit，免写 C# RendererFeature 即可执行）
        Pass
        {
            Name "Outline"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            Cull Front
            ZWrite On
            ZTest LEqual

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
            };

            Varyings vert(Attributes input)
            {
                Varyings output;
                float3 posWS = TransformObjectToWorld(input.positionOS.xyz);
                float3 posVS = TransformWorldToView(posWS);

                // TransformObjectToWorldNormal 内部在非均匀缩放下自动使用逆转置矩阵；
                // View 矩阵为刚体正交变换，可直接用 TransformWorldToViewDir 转入观察空间。
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);
                float3 normalVS = TransformWorldToViewDir(normalWS, true);

                // 强压远离相机的 -Z，防凹槽/平滑法线朝前的背面外扩后戳破正面（如 z=-4.05 变 -3.93 盖住 -4.00）
                normalVS.z = -0.5;
                posVS += normalize(normalVS) * _Outline;

                output.positionCS = TransformWViewToHClip(posVS);
                return output;
            }

            half4 frag(Varyings input) : SV_Target
            {
                return half4(_OutlineColor.rgb, 1.0h);
            }
            ENDHLSL
        }

        // Pass 2：卡通主体光照
        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Back

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile _ _SHADOWS_SOFT

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float2 uv         : TEXCOORD0;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv         : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float3 positionWS : TEXCOORD2;
            };

            Varyings vert(Attributes input)
            {
                Varyings output;
                VertexPositionInputs posInputs = GetVertexPositionInputs(input.positionOS.xyz);
                output.positionCS = posInputs.positionCS;
                output.positionWS = posInputs.positionWS;
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.uv = TRANSFORM_TEX(input.uv, _MainTex);
                return output;
            }

            half4 frag(Varyings input) : SV_Target
            {
                half3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
                Light mainLight = GetMainLight(shadowCoord);

                half3 lightDirWS = normalize(mainLight.direction);
                half3 viewDirWS = normalize(GetCameraPositionWS() - input.positionWS);
                half3 halfDirWS = normalize(lightDirWS + viewDirWS);

                half3 albedo = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, input.uv).rgb * _Color.rgb;
                half3 ambient = SampleSH(normalWS) * albedo;

                half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;
                half diff = (dot(normalWS, lightDirWS) * 0.5h + 0.5h) * atten;
                half3 ramp = SAMPLE_TEXTURE2D(_Ramp, sampler_Ramp, float2(diff, 0.5)).rgb;
                half3 diffuse = mainLight.color * albedo * ramp;

                // 用 float 算 spec/fwidth 可避免移动端 half 精度下边缘闪烁抖动
                float spec = dot(normalWS, halfDirWS);
                float w = max(fwidth(spec) * 2.0, 1e-5);
                half specMask = (half)(smoothstep(-w, w, spec + _SpecularScale - 1.0) * step(0.0001, _SpecularScale));
                half3 specular = _Specular.rgb * specMask;

                return half4(ambient + diffuse + specular, 1.0h);
            }
            ENDHLSL
        }

        // 投影 Pass：缺少则角色无法投射实时阴影（复用官方标准实现最省心）
        UsePass "Universal Render Pipeline/Lit/ShadowCaster"
        // 法线深度 Pass：供 Chapter 13.4 屏幕边缘检测或 SSAO 正确读取该物体法线
        UsePass "Universal Render Pipeline/Lit/DepthNormals"
    }

    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}
```

### 3.3 URP 14 工程避坑清单（7 条）

1. **双 Pass 描边凭空消失**：确认 Pass 1 的 `LightMode` 设为 `SRPDefaultUnlit`（或自定义工牌配 `RenderObjects` Feature），Pass 2 为 `UniversalForward`；**绝不能**两个 Pass 都写 `UniversalForward`。
2. **模型最亮处出现一圈诡异黑线/黑点**：检查 `_Ramp` 贴图的 **Wrap Mode**——必须是 `Clamp`（仓库 [Ramp_Texture0.psd.meta](../Assets/Textures/Chapter7/Ramp_Texture0.psd.meta) L35 为 `wrapMode: 1`，即 Clamp），若误设为 `Repeat`，`diff = 1.0` 处可能绕回 `u = 0.0` 采到最暗色！
3. **SRP Batcher 失效 / 多 Pass 报错**：所有材质属性必须放进 `HLSLINCLUDE` 的同一份 `CBUFFER_START(UnityPerMaterial)` 中，纹理用 `TEXTURE2D / SAMPLER` 放外面。
4. **移动端高光边缘闪烁抖动**：`spec` 与 `fwidth(spec)` 在移动端用 `half` 容易发生量化跳变（且平坦区可能出现 `fwidth == 0`），建议升到 `float` 并用 `max(fwidth(spec) * 2.0, 1e-5)` 兜底。
5. **非均匀缩放物体描边与光照歪斜**：不要手写 `mul((float3x3)UNITY_MATRIX_M, normalOS)`；统一用 `TransformObjectToWorldNormal`，它在非均匀缩放时自动乘逆转置矩阵（`SpaceTransforms.hlsl` L205）。
6. **硬边物体描边在棱角处裂口**：属于几何法线不连续导致的固有现象，不是 Shader 写错；工程里常用离线脚本烘烤平滑法线（Average Normal）存进顶点色或 `TEXCOORD3`。
7. **配合 SSAO / 屏幕边缘检测（Chapter 13.4）法线丢失**：手写卡通 Shader 若不加 `DepthNormals` Pass，在 `_CameraNormalsTexture` 里会是全黑 `(0,0,0)`；复用 `UsePass "Universal Render Pipeline/Lit/DepthNormals"` 或手写一份输出世界法线的 Pass 即可。

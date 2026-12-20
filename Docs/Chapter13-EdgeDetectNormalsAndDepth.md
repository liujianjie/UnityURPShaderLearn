# Chapter 13.4：基于法线和深度纹理的边缘检测原理与 URP 14 实现

一句话先给结论：**基于法线和深度纹理的边缘检测在后处理阶段不看画面颜色明暗，而是分别对比相邻像素的深度差（抓前后遮挡外轮廓）与表面法线差（抓同一物体内部折棱），再用 Roberts 交叉对角线只采 4 个斜角点合并判定描边；在 URP 14 中通过 `ConfigureInput(ScriptableRenderPassInput.Depth | ScriptableRenderPassInput.Normal)` 自动准备分离的 `_CameraDepthTexture` 与 `_CameraNormalsTexture`，并在 `BeforeRenderingTransparents` 阶段用 `Blitter.BlitCameraTexture` 完成全屏描边。**

> 参考来源：《Unity Shader 入门精要》13.4 节及知乎 URP 移植帖（[`zhuanlan.zhihu.com/p/575272215`](https://zhuanlan.zhihu.com/p/575272215)），已按本仓库 **Unity 2022.3 + URP 14.0.12** 实测核对并升级 API。
>
> **读前先分清：Built-in 原书做法与 URP 14 做法在哪分叉、在哪合流？**
> - **分叉点**：
>   1. **深度与法线存储**：**【Built-in 原书】**将视角空间压缩法线与 16 位线性深度打包进同一张 `_CameraDepthNormalsTexture`；**【URP 14 现行】**拆为两张独立纹理——`_CameraDepthTexture`（原始非线性硬件深度，须经 `Linear01Depth` 拉直）与 `_CameraNormalsTexture`（世界空间完整 3D 法线，须比全 3 个分量 `.xyz`）。
>   2. **管线接入与 UV**：**【Built-in 原书】**用 `OnRenderImage` + `[ImageEffectOpaque]` + `_MainTex_TexelSize`；**【URP 14 现行】**用 `VolumeComponent` + `RendererFeature` + `ConfigureInput(Depth | Normal)` + `BeforeRenderingTransparents`，并把原画坐标 `input.texcoord` 与整屏视口坐标 `viewportUV` 严格拆开。
> - **合流点**：拿到 4 个斜角点的线性深度与法线后，**Roberts 交叉对角线、`CheckSame` 乘法一票否决与最后 3 行 `lerp` 混色（【通用】）**在两套管线里完全一致。

```mermaid
flowchart LR
    subgraph BuiltIn["路线 A · Built-in 原书（合体贴图）"]
        direction LR
        B1["camera.depthTextureMode<br/>DepthNormals"] --> B2["采样 _CameraDepthNormalsTexture<br/>.xy 2分量法线 + DecodeFloatRG(.zw)线性深度"]
    end

    subgraph URP["路线 B · URP 14 现行（分离双贴图）"]
        direction LR
        U1["ConfigureInput(Depth | Normal)<br/>触发 DepthNormalOnlyPass"] --> U2["viewportUV 采样双图<br/>Linear01Depth(SampleSceneDepth)<br/>+ SampleSceneNormals(世界3D法线)"]
    end

    B2 --> Roberts["合流 · 通用：Roberts 交叉 4 角对角线<br/>uv1↔uv2 与 uv3↔uv4"]
    U2 --> Roberts
    Roberts --> Check["CheckSame 乘法一票否决<br/>深度跳变 或 法线折角 → edge = 0"]
    Check --> Mix["3 行 lerp 混色<br/>原画 + 描边色 / 纯线稿背景色"]
```

---

## 第一层：纯直觉与例子（零公式、零代码 · 【Built-in & URP 通用】）

![基于法线与深度纹理边缘检测加之前、中间产物与加上后三联对比](assets/chapter13-edge-depth-normal-compare.png)

> 交互式 3D + 2D 教程页：[基于法线和深度纹理的边缘检测：原理、3D 视口与 URP 14 实现（HTML）](Chapter13-EdgeDetectNormalsAndDepth.html)（零外链离线可开，含同构图三联对比、可拖拽 3D Three.js 法线/深度视口、7 格竖向切片、Roberts 交叉网格、深度拉直双尺、扇形视线相对阈值、URP 14 逐行实时联动与半透明玻璃穿帮对比）。

### 1. 物理心智模型：告别“看明暗”，改查两张“几何体检表”

**后处理**是在整幅 3D 场景先画成一张完整屏幕成品图后，再对着这张图统一叠加全局滤镜或描边的阶段。

在 [Chapter 12.3 边缘检测](Chapter12-EdgeDetection.md) 中，Sobel 算子用 `3×3` 九宫格比较像素亮度差。它不认识 3D 物体，只认明暗突变——结果如上图场景所示，如果给斑马纹立方体做亮度描边，箱子上的黑白条纹和地面投影边界全会被描成一团乱线；反过来，右侧前景灰色平行板靠在同色系后墙前，亮度几乎没差，真轮廓反而容易漏掉。

基于深度和法线的边缘检测彻底绕开颜色明暗，改查两张只记录 3D 几何信息、无视贴图花纹和阴影的“体检表”：

1. **深度表（抓距离悬崖）**：记录屏幕每个像素对应的表面离相机有多远。前后物体错开时距离会猛跳（如前景灰板 `20 m`、后方平行墙 `50 m`），专门负责抓**物体外轮廓与前后遮挡边**。
2. **法线表（抓朝向悬崖）**：记录每个表面垂直朝向哪边。同一个立方体的顶面（朝天）和正面（朝前）紧挨在一起、距离几乎相等，但表面朝向猛拐了 `90°`，专门负责抓**物体内部的锐利折棱**。

观察上方三联对比图：中图遮罩里，**蓝色**标出仅靠法线抓到的立方体内部折棱，**红色**标出仅靠深度抓到的前景平行板外框，**紫色**标出两者都抓到的物体外轮廓；右图叠加描边后，黑白斑马条纹与地面阴影彻底被忽略，只留下干干净净的物体结构线。

### 2. 最小 1D 切片：7 格竖向像素带怎样互相补漏？

取一条**自上而下竖向**切过悬空立方体与背后平墙的 7 格像素带（截取紧贴折棱的一小段，顶面与正面在交界处距离非常接近，先近似记作 `20 m`）：

| 像素格 | 所在表面 | 距相机距离 | 表面朝向 | 与上一格比对结果 | 最终表现 |
| :---: | --- | :---: | :---: | --- | --- |
| 第 1 格 | 立方体顶面 | `20 m` | `↑ 朝上` | 起点 | 保留原画 |
| 第 2 格 | 立方体顶面 | `20 m` | `↑ 朝上` | 距离差 `0`、朝向不变 | 保留原画 |
| **第 3 格** | **立方体正面** | **`20 m`** | **`⊙ 朝前`** | 距离差 `0`（深度抓不到），但朝向猛拐 `90°` → **法线报警！** | **描黑边（内部折棱）** |
| 第 4 格 | 立方体正面 | `20 m` | `⊙ 朝前` | 距离差 `0`、朝向不变 | 保留原画 |
| **第 5 格** | **后方平行墙** | **`50 m`** | **`⊙ 朝前`** | 朝向同为 `⊙`（法线抓不到），但距离猛跳 `+30 m` → **深度报警！** | **描黑边（遮挡轮廓）** |
| 第 6 格 | 后方平行墙 | `50 m` | `⊙ 朝前` | 距离差 `0`、朝向不变 | 保留原画 |
| 第 7 格 | 后方平行墙 | `50 m` | `⊙ 朝前` | 距离差 `0`、朝向不变 | 保留原画 |

### 3. 反例与面板 4 个参数的大白话作用

- **反例 1：只用深度、关掉法线** → 立方体顶面与正面交界处深度连续，物体所有内部折棱全部消失。
- **反例 2：只用法线、关掉深度** → 前景平墙与后方平行墙法线完全一致，前后遮挡外轮廓漏掉。
- **面板 4 个核心参数（URP 里挂在 `Volume` 后处理参数面板中）**：
  - **采样距离（`sampleDistance`）**：往外跨几格像素去比对邻居。调大后，离真实边界 `2–3` 格远的像素也能把探针跨界踩到另一侧，导致轮廓周围多出几圈像素一起亮灯，描边变粗。
  - **深度灵敏度（`sensitivityDepth`）**：把深度差放大的倍率；越大越容易因微小距离差触发描边，调 `0` 则彻底关闭深度描边。
  - **法线灵敏度（`sensitivityNormals`）**：把朝向差放大的倍率；越大越容易对平缓折角描边，调 `0` 则彻底关闭法线描边。
  - **仅显示边缘（`edgesOnly`）**：`0` 把描边叠加在原画上，`1` 抽掉原画只剩纯背景色上的线稿。

### 4. 天然局限与演进方向

1. **半透明物体穿帮**：玻璃、水面、烟雾粒子通常不写深度和法线。若在半透明画完后才描边，背后箱子的黑边会硬生生印在玻璃最表面（解决见第三层执行时机 `BeforeRenderingTransparents`）。
2. **自定义 Shader 未写 `DepthNormals` Pass**：URP 前置法线图只收录带 `"LightMode" = "DepthNormals"` Pass 的物体；自定义 Unlit/卡通 Shader 若没补这个 Pass，法线图里会是全黑 `(0,0,0)`，导致内部折棱失效。
3. **极掠射角（Grazing Angle）地面误描与远景线宽不均**：屏幕空间采样步长固定为像素数，远景小物体可能被糊成黑团；贴近地平线的平坦地面因视角极斜，深度剧烈变化容易出现杂斑。
4. **演进方向**：风格化二次元渲染常搭配**背面法线外扩描边（Inverted Hull）**保证角色外框顺滑、再用深度+法线后处理补场景结构线；工业级屏幕空间描边还会引入**视角点乘 `dot(N, V)` 掠射角修正**来抑制极斜地面的深度误描。

---

## 第二层：数学与常数身世（进阶选读 · 分清通用原理与 URP 14 差异）

<details>
<summary><strong>扩展阅读：读公式前先认全 5 组基础名词（零基础白话版，点此展开）</strong></summary>

1. **垂直深度 `z` 与 `near / far`**：深度图记的是物体到相机所在竖直平面的**最短垂直距离 `z`**（不是从眼睛斜着拉卷尺的斜线距离）；比近裁剪面 `near` 还近或比远裁剪面 `far` 还远的物体会被裁掉。例如正前方 `20 m` 的竖直平墙，墙心和墙角的垂直深度都是 `20 m`。
2. **非线性深度 `rawDepth` 与 `Linear01Depth`**：显卡按 `1/z` 倒数把深度压扁存进缓冲（近松远密），且不同图形接口方向不同——**OpenGL** 近 `0` 远 `1`，**DX11 / Metal / Vulkan（Reversed-Z）**近 `1` 远 `0`。`Linear01Depth` 把两大平台的非线性值统一拉直成 `0`（相机处）到 `1`（远平面）的线性比例 `z / far`。
3. **世界空间、表面法线与 3D 长度 `|v| = 1`**：世界空间是整个 3D 场景固定不变的全局坐标系（天空永远朝 `+Y`）。法线是垂直粘在物体表面、三维长度 $\sqrt{x^2 + y^2 + z^2} = 1$ 的单位方向箭头；例如顶面 `(0, 1, 0)`、正面 `(0, 0, -1)`，斜向法线 `(0.6, 0, +0.8)` 满足 $\sqrt{0.6^2 + 0^2 + 0.8^2} = 1.0$。
4. **三分量曼哈顿差与 `abs(...)`**：分别量两根 3D 法线在 X/Y/Z 三个方向的绝对差并相加 `|Δx| + |Δy| + |Δz|`（HLSL 中 `abs(...)` 即取绝对值，对 `float3` 逐分量取绝对值）。*(补充另一种常见尺子：点乘 `dot(n1, n2) = n1.x·n2.x + n1.y·n2.y + n1.z·n2.z` 返回两单位箭头的余弦值，同向 `1`、垂直 `0`、反向 `-1`，也可用 `1 - dot(n1, n2)` 量法线拐弯程度。)*
5. **`viewportUV`、`input.texcoord` 与 `_ScaledScreenParams`**：Shader 中 4 维数用 `.x/.y/.z/.w` 读第 1~4 位。URP 规定 `_ScaledScreenParams = (宽, 高, 1 + 1/宽, 1 + 1/高)`，故 `viewportUV = input.positionCS.xy / _ScaledScreenParams.xy` 严格落在 `[0, 1]`，而 `_ScaledScreenParams.zw - 1.0` 恒得 1 像素步长 `texelSize = (1/宽, 1/高)`；原画 `_BlitTexture` 则因大显存贴图只扩不缩，必须用已被 `_BlitScaleBias` 缩放过的 `input.texcoord`。

</details>

### A. 【通用】为什么改用 Roberts 交叉算子只采 4 个斜角点？

如果照搬第 12 章 Sobel 的 `3×3` 九宫格，每像素需读 9 次深度 + 9 次法线 = **18 次贴图读取**；**Roberts 交叉算子**省去中间十字，只比对**两条交叉对角线上的 4 个斜角点**（每像素仅 4 深 + 4 法 = **8 次读取**，带宽开销省 56%）：

```hlsl
// 对应原书 Chapter13-EdgeDetectNormalAndDepth.shader · L48-L51
// URP 14 中中心用整屏 viewportUV，步长用 texelSize = _ScaledScreenParams.zw - 1.0
float2 uv1 = viewportUV + texelSize * float2( 1,  1) * _SampleDistance; // 右上
float2 uv2 = viewportUV + texelSize * float2(-1, -1) * _SampleDistance; // 左下
float2 uv3 = viewportUV + texelSize * float2(-1,  1) * _SampleDistance; // 左上
float2 uv4 = viewportUV + texelSize * float2( 1, -1) * _SampleDistance; // 右下
```

- **方向无死角**：纯竖边会被两条对角线同时跨过；纯横边也会被两条对角线同时跨过；`45°` 斜边即便平行于 `uv1↔uv2`，也会被垂直于它的 `uv3↔uv4` 正面横跨。
- **固定试算验证**（分辨率 `1000 × 500`，`texelSize = (0.001, 0.002)`，`viewportUV = (0.500, 0.500)`，`_SampleDistance = 1.0`）：
  `uv1 = (0.501, 0.502)`，`uv2 = (0.499, 0.498)`，`uv3 = (0.499, 0.502)`，`uv4 = (0.501, 0.498)`。

### B. 【通用 & URP 14 必看】为什么不能直接减原始深度？以及相对阈值 `0.1 × d1` 的由来

1. **原始非线性深度 `rawDepth` 的剧烈扭曲**：
   在 OpenGL（近 `0` 远 `1`）下，硬件透视深度为 $\text{rawDepth} = \frac{\text{far}}{\text{far} - \text{near}}\left(1 - \frac{\text{near}}{z}\right)$。代入 `near = 1 m, far = 100 m`：
   - 近处仅走 `1 m`（`1 m → 2 m`）：`rawDepth` 从 `0` 猛跳到 `50/99 ≈ 0.505`（吃掉一半刻度）；
   - 远处隔整整 `30 m`（`50 m → 80 m`）：`rawDepth` 从 `98/99 ≈ 0.9899` 仅涨到 `395/396 ≈ 0.9975`，差值暴跌至 `0.0076`（缩小 66 倍，远小于 `0.1 × 0.9899 = 0.0990`，远墙彻底漏描）。
   - 而在 DX11 / Metal / Vulkan（Reversed-Z，`rawDepth_rev = 1 - rawDepth`）下，不仅方向相反，远处值还贴近 `0`（`50 m → 0.0101`、`80 m → 0.0025`），一旦套用相对门槛 `0.1 × d1`，远景门槛趋近 `0` 极易炸出满屏噪点假边。

2. **`Linear01Depth(rawDepth, _ZBufferParams)` 的通用代数证明**（URP Core `Common.hlsl · L1148`）：
   $$d = \frac{1}{\text{\_ZBufferParams}.x \cdot \text{rawDepth} + \text{\_ZBufferParams}.y}$$
   - **OpenGL**（`_ZBufferParams.xy = (1 - far/near, far/near) = (-(far - near)/near, far/near)`）：
     分母 $= -\frac{f-n}{n} \cdot \frac{f}{f-n}\left(1 - \frac{n}{z}\right) + \frac{f}{n} = -\frac{f}{n} + \frac{f}{z} + \frac{f}{n} = \frac{f}{z}$，取倒数恒得 $d = \frac{z}{f}$。
   - **DX11 / Metal / Vulkan（Reversed-Z）**（`rawDepth_rev = 1 - rawDepth`，`_ZBufferParams.xy = (far/near - 1, 1) = ((far - near)/near, 1)`）：
     先通分得 $1 - \text{rawDepth} = \frac{n}{f-n}\left(\frac{f}{z} - 1\right)$，乘以 $\frac{f-n}{n}$ 再加 `1` 同样得 $\frac{f}{z}$，取倒数恒得 $d = \frac{z}{f}$。
   - 于是 `50 m` 与 `80 m` 两墙在两大平台均精准拉直为 `0.50` 与 `0.80`（差 `0.30 > 0.1 × 0.50 = 0.05`），稳定命中！

3. **为什么深度门槛必须写成相对阈值 `0.1 × d1`，而不能写死固定数 `0.02`？**
   - 把**同一块与视线成固定倾角的斜墙**分别摆在 `10 m` 和 `60 m` 处：从相机眼睛射向相邻两像素的两条视线呈**扇形**张开，离镜头远 `6` 倍时，两线在墙面上的开口宽 `6` 倍，斜切过同倾角墙面产生的相邻像素深度差也扩大 `6` 倍（近墙 `0.10 → 0.105` 差 `0.005`，远墙 `0.60 → 0.630` 差 `0.030`）。
   - 若门槛写死 `0.02`，远墙表面会被涂满黑斑；乘上当前深度 `d1` 让门槛按同比例从 `0.010` 放宽到 `0.060` 后，远近光滑斜墙全部干净过关。

### C. 【关键分叉】法线差：Built-in `.xy` vs URP 14 `.xyz` 与乘法“一票否决”

- **Built-in 原书**（原 Built-in 版 `Chapter13-EdgeDetectNormalAndDepth.shader`，现已原地升级为 URP 14 版见 3.2 节）：`_CameraDepthNormalsTexture` 用球极投影把视角空间法线压进 `.xy` 两通道，因此只比较 `(diffNormal.x + diffNormal.y) < 0.1`。
- **URP 14 现行**（`DeclareNormalsTexture.hlsl · L8`）：`SampleSceneNormals(uv)` 解包返回**完整世界空间 3D 法线 `float3 (x, y, z)`**。如果照搬旧版只比 `.xy`，面对沿 Z 轴翻折的两个合法单位斜面 `(0.6, 0, +0.8)` 与 `(0.6, 0, -0.8)`，会算出 `|0.6-0.6| + |0-0| = 0 < 0.1` 彻底漏描！因此 URP 14 **必须比全 3 个分量**：
  ```hlsl
  float3 diffNormal = abs(n1 - n2) * _Sensitivity.x;
  int isSameNormal = (diffNormal.x + diffNormal.y + diffNormal.z) < 0.1;
  ```
- **为什么法线门槛固定 `0.1` 不用乘 `d1`？** 因为法线是长度恒为 `1` 的纯方向箭头，同一个 `90°` 折角不管在 `10 m` 还是 `60 m` 处，方向差永远是 `2.0`，不随距离缩放。
- **乘法“一票否决”与 3 行 `lerp`**：
  - 单对角线：`CheckSame = (isSameDepth * isSameNormal) ? 1.0 : 0.0`（条件位非 `0` 返 `1.0`，`0` 返 `0.0`）；
  - 双对角线合并：`edge = 1.0 * CheckSame(d1, n1, d2, n2) * CheckSame(d3, n3, d4, n4)`——**4 项检查只要任意 1 项为 `0`，`edge` 立刻变 `0.0`（描边）**；
  - 混色：`withEdge = lerp(_EdgeColor, srcColor, edge)`、`onlyEdge = lerp(_EdgeColor, _BackgroundColor, edge)`、`return lerp(withEdge, onlyEdge, _EdgeOnly)`。

---

## 第三层：源码对照、URP 14 已落地实现与工程避坑

### 一表看清：Built-in 原书 vs 知乎 URP 12（575272215）vs URP 14.0.12

| 环节 | 【Built-in 原书】（历史对照） | 【知乎 URP 12 原帖】 | 【URP 14.0.12 现行标准】（本仓库已落地） |
| --- | --- | --- | --- |
| **入口架构** | `MonoBehaviour.OnRenderImage` | `Volume` + `RendererFeature` + `RenderTargetHandle` | `Volume` + `RendererFeature` + **`RTHandle`** |
| **全屏绘制** | `Graphics.Blit(src, dest, mat)` | `cmd.Blit(source, temp, mat)` | **`Blitter.BlitCameraTexture(cmd, src, dst, mat, 0)`** + `Blit.hlsl` |
| **获取深度与法线** | `camera.depthTextureMode \|= DepthNormals`（合体 1 张图） | 手写自定义 DepthNormals Feature 或开启内置法线 | Pass 构造中一行 **`ConfigureInput(Depth \| Normal)`** 自动生成分离双图 |
| **执行时机** | `[ImageEffectOpaque]` | `BeforeRenderingPostProcessing`（半透明易穿帮） | **`RenderPassEvent.BeforeRenderingTransparents`**（对齐 `[ImageEffectOpaque]`） |
| **原画与深度/法线 UV** | 统一 `uv` + DX 下 `1 - uv.y` 翻转 | `v.texcoord` 算 5 个 UV 传给片元 | 原画用 **`input.texcoord`**；深度/法线用 **`viewportUV = input.positionCS.xy / _ScaledScreenParams.xy`** |
| **1 像素步长** | `_MainTex_TexelSize.xy` | `_MainTex_TexelSize.xy` | **`_ScaledScreenParams.zw - 1.0`**（防 RTHandle 池比视口大） |
| **法线比较** | 2 分量 `diff.x + diff.y` | 常沿用 2~3 分量 | 世界空间 3D 法线，**必须 3 分量 `diff.x + diff.y + diff.z`**（或 `1 - dot`） |
| **深度解码** | `DecodeFloatRG(sample.zw)` | `Linear01Depth(d, _ZBufferParams)` | **`Linear01Depth(SampleSceneDepth(uv), _ZBufferParams)`** |
| **传参方式** | `material.SetFloat / SetVector` | `material.SetFloat / SetVector` | **`cmd.SetGlobal*`**（录进命令流，防 Game / SceneView 同帧串写） |

---

### 3.1 【Built-in 原书】历史源码对照

- C# 端：[EdgeDetectNormalsAndDepth.cs](../Assets/Scripts/Chapter13/EdgeDetectNormalsAndDepth.cs#L26-L49)（保留供 Built-in 对照）
  - `L28`：`GetComponent<Camera>().depthTextureMode |= DepthTextureMode.DepthNormals;` 请求合体深度法线图；
  - `L31`：`[ImageEffectOpaque]` 确保在不透明物体之后、半透明物体之前执行；
  - `L40`：`new Vector4(sensitivityNormals, sensitivityDepth, 0.0f, 0.0f)` 打包灵敏度（`.x` 法线、`.y` 深度）。
- 原 Built-in Shader 端（现 [Chapter13-EdgeDetectNormalAndDepth.shader](../Assets/Shaders/Chapter13/Chapter13-EdgeDetectNormalAndDepth.shader) 已原地升级为 URP 14 版本，见 3.2 节）：
  - 原 `vert` 中算 4 个斜角点 `uv[1..4]`；
  - 原 `CheckSame` 从合体纹理拆出 `.xy` 法线与 `DecodeFloatRG(.zw)` 深度并相乘返回 `1.0 / 0.0`；
  - 原 `fragRobertsCrossDepthAndNormal` 调用两次 `CheckSame` 相乘得 `edge`，再做 3 行 `lerp`。

---

### 3.2 【URP 14.0.12 现行】本仓库已落地三件套代码

> 已按本仓库 [Chapter 12 后处理框架](Chapter12-PostProcessingFramework.md) 与 [Chapter 13.3 深度雾](Chapter13-FogWithDepthTexture.md) 规范落盘，零废弃 API：
> - 参数面板：[EdgeDetectNormalsAndDepthVolume.cs](../Assets/Scripts/Chapter13/EdgeDetectNormalsAndDepthVolume.cs)
> - 渲染通道：[EdgeDetectNormalsAndDepthFeature.cs](../Assets/Scripts/Chapter13/EdgeDetectNormalsAndDepthFeature.cs)
> - 后处理着色器：[Chapter13-EdgeDetectNormalAndDepth.shader](../Assets/Shaders/Chapter13/Chapter13-EdgeDetectNormalAndDepth.shader)（沿用原文件名与 `.meta` GUID 原地升级）

#### ① 参数面板：[EdgeDetectNormalsAndDepthVolume.cs](../Assets/Scripts/Chapter13/EdgeDetectNormalsAndDepthVolume.cs)

```csharp
using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter13 Edge Detect Normals And Depth")]
public class EdgeDetectNormalsAndDepthVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);

    // 0 = 描边叠在原画上；1 = 抽掉原画只剩纯背景线稿。
    public ClampedFloatParameter edgesOnly = new ClampedFloatParameter(0.0f, 0f, 1f);
    public ColorParameter edgeColor = new ColorParameter(Color.black, false, false, true);
    public ColorParameter backgroundColor = new ColorParameter(Color.white, false, false, true);

    // 采样探针向外跨的像素格数；调大后轮廓周围多圈像素同时跨界触发，线条变粗。
    public ClampedFloatParameter sampleDistance = new ClampedFloatParameter(1.0f, 0.5f, 4.0f);
    // 任一灵敏度设为 0 即关闭对应通道检测（depth=0 丢平行遮挡，normals=0 丢内部折棱）。
    public ClampedFloatParameter sensitivityDepth = new ClampedFloatParameter(1.0f, 0f, 5.0f);
    public ClampedFloatParameter sensitivityNormals = new ClampedFloatParameter(1.0f, 0f, 5.0f);

    public bool IsActive() => isEnable.value && (sensitivityDepth.value > 0f || sensitivityNormals.value > 0f);
    public bool IsTileCompatible() => false;
}
```

#### ② 渲染通道：[EdgeDetectNormalsAndDepthFeature.cs](../Assets/Scripts/Chapter13/EdgeDetectNormalsAndDepthFeature.cs)

```csharp
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public class EdgeDetectNormalsAndDepthFeature : ScriptableRendererFeature
{
    public Shader shader;

    // 默认插在不透明物体画完后、半透明物体之前（对齐 Built-in [ImageEffectOpaque]），
    // 防止不写深度/法线的半透明玻璃、水面被背后箱子的黑边穿透表面。
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingTransparents;

    private EdgeDetectPass m_Pass;

    public override void Create()
    {
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new EdgeDetectPass(shader, passEvent);
    }

    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        if (m_Pass == null) return;

        var cameraData = renderingData.cameraData;
        if (cameraData.cameraType != CameraType.Game && cameraData.cameraType != CameraType.SceneView) return;

        var volume = VolumeManager.instance.stack.GetComponent<EdgeDetectNormalsAndDepthVolume>();
        if (!cameraData.postProcessEnabled || volume == null || !volume.IsActive()) return;

        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    private class EdgeDetectPass : ScriptableRenderPass
    {
        private static readonly int EdgeOnlyId = Shader.PropertyToID("_Chapter13EdgeOnly");
        private static readonly int EdgeColorId = Shader.PropertyToID("_Chapter13EdgeColor");
        private static readonly int BackgroundColorId = Shader.PropertyToID("_Chapter13BackgroundColor");
        private static readonly int SampleDistanceId = Shader.PropertyToID("_Chapter13SampleDistance");
        private static readonly int SensitivityId = Shader.PropertyToID("_Chapter13Sensitivity");

        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter13_EdgeDetectNormalsAndDepth");

        private EdgeDetectNormalsAndDepthVolume m_Volume;
        private RTHandle m_Temp;

        public EdgeDetectPass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;

            // 关键一行：同时向 URP 声明读取深度与法线纹理。
            // URP 14 看到 Normal 后会自动调度前置 DepthNormalOnlyPass，把带 "LightMode"="DepthNormals"
            // 的不透明物体画进 _CameraDepthTexture 与 _CameraNormalsTexture，无需手写额外渲染 Pass。
            ConfigureInput(ScriptableRenderPassInput.Depth | ScriptableRenderPassInput.Normal);
        }

        public void SetVolume(EdgeDetectNormalsAndDepthVolume volume) => m_Volume = volume;

        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            RenderingUtils.ReAllocateIfNeeded(
                ref m_Temp, desc, FilterMode.Bilinear, name: "_Chapter13EdgeDetectTemp");
        }

        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            if (m_Material == null || m_Volume == null) return;

            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            if (cameraColor == null || cameraColor.rt == null) return;

            // 【单帧 RT 分工】
            //   - cameraColor          ：当前已画好的不透明场景原画（先读入，最后写回描边成品）
            //   - _CameraDepthTexture  ：本帧场景深度（由 ConfigureInput(Depth | Normal) 自动准备）
            //   - _CameraNormalsTexture：本帧世界空间法线（同上，由 DepthNormalOnlyPass 写入）
            //   - m_Temp               ：单帧中转画布，避免 GPU 同一 Pass 对 cameraColor 同时读写
            var cmd = CommandBufferPool.Get();
            using (new ProfilingScope(cmd, m_Sampler))
            {
                // 录进命令流而非 material.Set*，防止 Game 与 SceneView 同帧交替执行时互写参数。
                cmd.SetGlobalFloat(EdgeOnlyId, m_Volume.edgesOnly.value);
                cmd.SetGlobalColor(EdgeColorId, m_Volume.edgeColor.value);
                cmd.SetGlobalColor(BackgroundColorId, m_Volume.backgroundColor.value);
                cmd.SetGlobalFloat(SampleDistanceId, m_Volume.sampleDistance.value);
                cmd.SetGlobalVector(SensitivityId, new Vector4(
                    m_Volume.sensitivityNormals.value,
                    m_Volume.sensitivityDepth.value, 0f, 0f));

                // 隐式接线：cameraColor -> _BlitTexture，m_Temp -> SV_Target，Pass 0 执行 Roberts 描边。
                Blitter.BlitCameraTexture(cmd, cameraColor, m_Temp, m_Material, 0);
                // 不传材质即 URP 内置纯拷贝，把描边结果写回 cameraColor。
                Blitter.BlitCameraTexture(cmd, m_Temp, cameraColor);
            }

            context.ExecuteCommandBuffer(cmd);
            CommandBufferPool.Release(cmd);
        }

        public void Dispose()
        {
            m_Temp?.Release();
            m_Temp = null;
            CoreUtils.Destroy(m_Material);
        }
    }
}
```

#### ③ 后处理着色器：[Chapter13-EdgeDetectNormalAndDepth.shader](../Assets/Shaders/Chapter13/Chapter13-EdgeDetectNormalAndDepth.shader)

```hlsl
Shader "Unity Shaders Book/Chapter 13/Edge Detection Normals And Depth (URP)"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareNormalsTexture.hlsl"
        // Blit.hlsl 提供 3 顶点全屏三角形 Vert / Varyings、_BlitTexture（源原画）与 _BlitScaleBias。
        // _BlitScaleBias 是 URP 自动填入的四维数 (scaleX, scaleY, biasX, biasY)：
        //   因 RTHandle 显存池只扩不缩，缩窗或动态分辨率时有效原画只占左下角 [0, .xy] 内框，
        //   Vert() 已帮 input.texcoord 乘好它，因此采原画用 input.texcoord，采深度/法线必须用整屏 viewportUV。
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        half _Chapter13EdgeOnly;
        half4 _Chapter13EdgeColor;
        half4 _Chapter13BackgroundColor;
        float _Chapter13SampleDistance;
        half4 _Chapter13Sensitivity; // .x = 法线灵敏度, .y = 深度灵敏度

        half CheckSame(float d1, float3 n1, float d2, float3 n2)
        {
            // URP SampleSceneNormals 返回世界空间 3D 法线，必须比全 3 个分量（只比 .xy 会漏 Z 轴翻折棱边）。
            float3 diffNormal = abs(n1 - n2) * _Chapter13Sensitivity.x;
            int isSameNormal = (diffNormal.x + diffNormal.y + diffNormal.z) < 0.1;

            // 深度阈值乘以 d1（或更对称的 min(d1, d2)），按扇形视线比例放宽远处同倾角斜墙的允许误差。
            float diffDepth = abs(d1 - d2) * _Chapter13Sensitivity.y;
            int isSameDepth = diffDepth < 0.1 * d1;

            // 1.0 = 两项都像（非边缘）；0.0 = 任一项突变（检测到边缘）。
            return (isSameDepth * isSameNormal) ? 1.0h : 0.0h;
        }

        half4 Frag(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);

            half4 srcColor = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord);

            // 深度与法线必须用严格落在 [0, 1] 的整屏视口坐标；
            // 1 像素步长用 _ScaledScreenParams.zw - 1.0 = (1/宽, 1/高)，不能用大显存贴图的 _BlitTexture_TexelSize。
            float2 viewportUV = input.positionCS.xy / _ScaledScreenParams.xy;
            float2 texelSize = _ScaledScreenParams.zw - 1.0;

            float2 uv1 = viewportUV + texelSize * float2( 1.0,  1.0) * _Chapter13SampleDistance;
            float2 uv2 = viewportUV + texelSize * float2(-1.0, -1.0) * _Chapter13SampleDistance;
            float2 uv3 = viewportUV + texelSize * float2(-1.0,  1.0) * _Chapter13SampleDistance;
            float2 uv4 = viewportUV + texelSize * float2( 1.0, -1.0) * _Chapter13SampleDistance;

            // 必须先经 Linear01Depth 拉直非线性深度，跨 OpenGL / DX11 Reversed-Z 统一映射到 z / far。
            float d1 = Linear01Depth(SampleSceneDepth(uv1), _ZBufferParams);
            float d2 = Linear01Depth(SampleSceneDepth(uv2), _ZBufferParams);
            float d3 = Linear01Depth(SampleSceneDepth(uv3), _ZBufferParams);
            float d4 = Linear01Depth(SampleSceneDepth(uv4), _ZBufferParams);

            float3 n1 = SampleSceneNormals(uv1);
            float3 n2 = SampleSceneNormals(uv2);
            float3 n3 = SampleSceneNormals(uv3);
            float3 n4 = SampleSceneNormals(uv4);

            half edge = 1.0h;
            edge *= CheckSame(d1, n1, d2, n2);
            edge *= CheckSame(d3, n3, d4, n4);

            half4 withEdgeColor = lerp(_Chapter13EdgeColor, srcColor, edge);
            half4 onlyEdgeColor = lerp(_Chapter13EdgeColor, _Chapter13BackgroundColor, edge);
            return lerp(withEdgeColor, onlyEdgeColor, _Chapter13EdgeOnly);
        }
        ENDHLSL

        Pass
        {
            Name "EDGE_DETECT_NORMALS_AND_DEPTH"

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            ENDHLSL
        }
    }

    FallBack Off
}
```

---

### 3.3 URP 14 核心避坑与排查清单

1. **找不到 `_CameraDepthNormalsTexture`**：URP 中已拆分为 `_CameraDepthTexture` 和 `_CameraNormalsTexture`。在 Pass 构造函数调用 `ConfigureInput(ScriptableRenderPassInput.Depth | ScriptableRenderPassInput.Normal)` 即可自动触发 URP 内置 `DepthNormalOnlyPass`（`Packages/com.unity.render-pipelines.universal/Runtime/Passes/DepthNormalOnlyPass.cs`），无需再像早期 URP 10/12 教程那样自己手写 `DepthNormalsFeature`。
2. **某个模型完全没有内部折棱描边**：`DepthNormalOnlyPass` 只渲染带有 `"LightMode" = "DepthNormals"` 或 `"DepthNormalsOnly"` Pass 的物体。URP 官方 `Lit / SimpleLit` 均内置了该 Pass；如果你手写了自定义前向 Shader，务必补齐一个 `DepthNormals` Pass 输出世界法线，否则该物体在法线图里是全黑 `(0,0,0)`。
3. **只比 `.xy` 导致部分棱边神秘消失**：URP `SampleSceneNormals` 内部已自动解包八面体编码（`_GBUFFER_NORMALS_OCT`）或 `R8G8B8A8_SNorm`，返回完整世界空间 `float3`。务必比全 3 个分量 `diff.x + diff.y + diff.z`（或改用 `1.0 - dot(n1, n2)`）。
4. **缩窗或动态分辨率时描边漂向右上角并放大**：因为误把已被 `_BlitScaleBias` 缩放的 `input.texcoord` 传给了 `SampleSceneDepth / SampleSceneNormals`（例如缩半时 `input.texcoord = 0.5 * viewportUV`，原画中心 `(0.5, 0.5)` 要等屏幕画到右上角 `(1, 1)` 才读到）。务必拆分 `input.texcoord`（采 `_BlitTexture`）与 `viewportUV = input.positionCS.xy / _ScaledScreenParams.xy`（采深度和法线），且步长用 `_ScaledScreenParams.zw - 1.0`。
5. **半透明玻璃、水面被背后黑边穿透**：将 `passEvent` 设为 `RenderPassEvent.BeforeRenderingTransparents`（而非 `BeforeRenderingPostProcessing`）。
6. **斜边左右粗细轻微不对称（可选微调）**：原书 `diffDepth < 0.1 * d1` 以对角线第一个采样点 `d1` 为基准；若想让边界两侧对称性更好，可微调为 `diffDepth < 0.1 * min(d1, d2)`。
7. **Unity 编辑器挂载检查清单（对应场景：[Scene_13_42描边-在深度和法线纹理上进行边缘检测.unity](../Assets/Scenes/Chapter13/Scene_13_42描边-在深度和法线纹理上进行边缘检测.unity)）**：
   - 在项目使用的 `Assets/Settings/URP-HighFidelity-Renderer.asset`（或对应 Renderer Data）中 `Add Renderer Feature` 添加 `EdgeDetectNormalsAndDepthFeature`，将 [Chapter13-EdgeDetectNormalAndDepth.shader](../Assets/Shaders/Chapter13/Chapter13-EdgeDetectNormalAndDepth.shader) 拖入 `Shader` 槽（`Pass Event` 保持默认 `BeforeRenderingTransparents`）；
   - 打开 `Scene_13_42`，移掉 `Main Camera` 上旧的 Built-in 脚本 `EdgeDetectNormalsAndDepth`，勾选相机 `Rendering -> Post Processing`；
   - 在场景中新建 `Global Volume`（新建 Profile），`Add Override` 添加 `Custom/Chapter13 Edge Detect Normals And Depth`，勾选 `Is Enable`。

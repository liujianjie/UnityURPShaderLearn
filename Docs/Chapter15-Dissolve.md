# Chapter 15.1：消融效果（Dissolve）原理与 URP 14 迁移

一句话先给结论：**消融不是把物体变透明，而是拿一张黑白噪声图当“木板薄厚 / 燃点海拔图”，用上涨的水位线 `_BurnAmount` 配合 `clip()` 把水下像素直接丢弃成洞，再在水线正上方宽度为 `_LineWidth` 的岸边用 `1 - smoothstep` 算出平滑焦化度，经双色 `lerp` 与 `pow(..., 5)` 压出深沉炭火边，最后开启 `Cull Off` 看见内壁，并在 `ShadowCaster` 里同步写同一句 `clip()` 让地上影子跟着破洞。**

> 参考说明：本笔记对应本仓库当前仍为 Built-in 管线写法的 [Chapter15-Dissolve.shader](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader)（161 行）、材质 [DissolveMat.mat](../Assets/Materials/Chapter15/DissolveMat.mat)（实值 `_BurnAmount = 0.301`、`_LineWidth = 0.2`、`_BurnFirstColor = (0.839, 0.847, 0.431)`、`_BurnSecondColor = (0.624, 0.310, 0.310)`）、场景 [Scene_15_1消融.unity](../Assets/Scenes/Chapter15/Scene_15_1消融.unity) 以及贴图 `Crate_Diffuse.jpg`（512×512）、`Crate_Normal.jpg`（512×512）、`burn_noise.png`（1024×1024，实测范围 `0.094 ~ 0.929`，均值 `0.509`）。本轮仅沉淀原理笔记与交互教程，**未改动 Shader、材质或场景文件**。
>
> *(注：提问附带的知乎专栏链接 `zhuanlan.zhihu.com/p/576204529` 访问存在登录/安全验证限制，本文未绕过验证，直接基于本仓库真实源码、材质与 **URP 14.0.12** 架构写透原理与迁移方案。)*

```mermaid
flowchart LR
    subgraph BuiltIn["Built-in 现行（Chapter15-Dissolve.shader）"]
        direction LR
        B1["Pass 1 · ForwardBase + Cull Off<br/>clip 挖洞 + 切线空间漫反射 + 焦边"] --> B2["Pass 2 · ShadowCaster<br/>同步 clip 挖破洞阴影"]
    end

    subgraph URP["URP 14 推荐迁移（3 处接线升级）"]
        direction LR
        U1["Pass 1 · UniversalForward + Cull Off<br/>CBUFFER + TransformTangentToWorld + GetMainLight"] --> U2["Pass 2 · 内联 ShadowCaster<br/>同步 clip（建议并补 DepthOnly / DepthNormals）"]
    end

    B1 --> Core["核心原理完全通用<br/>燃点海拔图 + clip + 1-smoothstep<br/>+ 双色 lerp + pow(c,5) + step 0 保护"]
    U1 --> Core
```

---

## 第一层：纯直觉与生活例子（零公式、零代码 · 4 个被逼出来的麻烦）

![消融效果加之前、中间产物燃点海拔图与加上后三联对比](assets/chapter15-dissolve-compare.png)

> 配套 3D 交互教程：[消融效果（Dissolve）：全貌直觉与顺代码逐行实验（HTML）](Chapter15-Dissolve.html)（含可旋转离线 Three.js 3D 消融木箱与破洞阴影视口，顺当前仓库源码 8 步逐行拆解，每步配实时可拖数值滑块）。

如果你只把整个木箱的透明度统一调低，它会像**幽灵一样整体均匀变淡**，既没有参差不齐烧穿的洞，也没有滚烫的焦边。

换个画面来想：把黑白噪声图 `burn_noise.png` 当成贴在木箱表面的**「木板薄厚 / 燃点海拔图」**——越黑的地方木板越薄、海拔越低、越先烧着；越白的地方越厚、海拔越高、撑到最后才烧穿。再把滑块 `_BurnAmount` 当成**匀速上涨的火焰水位线**，把 `_LineWidth` 当成水线正上方紧贴岸边的一圈**岸边灼烧焦痕带**。

整个消融效果顺着 **4 个麻烦**一步步逼出来：

1. **麻烦 1：整体改透明度像幽灵均匀变淡**
   逼出的解法：给每个像素查一次燃点海拔图，低于水位线直接扔掉不画（烧穿成洞）。黑处先消失，白处最后消失。
2. **麻烦 2：光靠硬裁挖洞，边缘像剪刀剪纸片**
   逼出的解法：紧贴水线正上方、宽度为 `_LineWidth` 的岸边地带，用一条两头平缓的 S 曲线算出 `0 ~ 1` 的焦化度——最贴洞口全用炭火色，越往岸上越平滑退回木纹，再把颜色各通道压深做出余烬感。
3. **麻烦 3：正面木板烧穿后，洞里变成透明空心**
   逼出的解法：显卡默认为了省性能不画模型背面。关闭背面剔除，把箱子内壁也画出来，破洞后就能看见阴暗的木箱内部。
4. **麻烦 4：木箱快烧没了，地上影子却还是完整实心方块**
   逼出的解法：画影子时显卡会切换到太阳视角再画一遍。必须在画影子的那一遍里也拿着同一张燃点图、同一条水位线同步丢弃破洞，阳光才能穿过破洞照亮地面。

### 7 个代表像素的过程切片

固定演示水位线 `_BurnAmount = 0.30`、焦痕带宽 `_LineWidth = 0.20`（焦痕带落在 `[0.30, 0.50)`）：

| 像素燃点 `burn.r` | 离水线高度 `diff` | 所在区间 | 焦化度 `burnLine` | 画面命运 |
| :---: | :---: | :---: | :---: | :--- |
| `0.10` | `-0.20` | 水线以下 | —（已丢弃） | 直接丢弃，烧穿成洞 |
| `0.28` | `-0.02` | 水线以下 | —（已丢弃） | 刚淹过水线，丢弃成洞 |
| `0.30` | `0.00` | 洞口边缘 | `1.000` | 100% 炭火色（最焦） |
| `0.35` | `+0.05` | 内焰区 | `0.844` | 84.4% 炭火色 + 15.6% 木纹受光色 |
| `0.40` | `+0.10` | 焦带中线 | `0.500` | 50% 炭火色 + 50% 木纹受光色 |
| `0.45` | `+0.15` | 外焰微焦 | `0.156` | 15.6% 暖黄棕焦痕 + 84.4% 木纹 |
| `0.65` | `+0.35` | 安全岸上 | `0.000` | 100% 干爽原木受光色 |

- **面板核心参数**：`_BurnAmount`（燃烧进度 `0~1`）、`_LineWidth`（焦痕宽度 `0~0.2`）、`_BurnFirstColor`（外沿淡焦黄）、`_BurnSecondColor`（洞口暗炭红）、`_MainTex`（木纹）、`_BumpMap`（法线凹凸）、`_BurnMap`（燃点海拔图）。
- **天然局限与进阶方向**：基于模型 UV 采样噪声时，UV 接缝处会出现断开的燃烧线（进阶可改为世界坐标或模型空间三平面映射 Triplanar）；`clip()` 会打断移动端部分 GPU 的 Early-Z 深度提前剔除优化，大面积消融时注意控制 Overdraw；若要做出“整体从脚底烧到头顶”的方向性消融，可把局部高度 `positionOS.y` 混入噪声值。

---

## 第二层：数学原理与常数身世（零跳步）

<details>
<summary><strong>前置名词白话短表（点此展开）</strong></summary>

- **`0~255` ÷ `255` → `0~1`**：贴图像素字节进着色器后自动除以 `255` 变为 `0~1` 小数（如 `191 / 255 = 0.74902`）。
- **`UnpackNormal(color)`**：法线贴图存不下负数，存盘时先做了 `v × 0.5 + 0.5`；解码执行逆操作 `color.xyz × 2 - 1`。例：`RGB(191,128,238) ÷ 255 = (0.74902, 0.50196, 0.93333) → (0.49804, 0.00392, 0.86667)`（原值长度 `sqrt(0.49804² + 0.00392² + 0.86667²) = 0.9996 ≈ 1.000`）。
- **`dot(a, b)` 与有符号 `cosθ`**：两单位向量做 `ax·bx + ay·by + az·bz` 等于 `b` 在 `a` 直线上的有符号投影；`0° → +1.00`、`60° → +0.50`、`90° → 0.00`、`120° → -0.50`（落到反向延长线上），因此要用 `max(0, dot)` 拦住负数防倒扣环境光。
- **`clip(x)`**：只要 `x < 0` 立刻丢弃该像素，不写入颜色也不写入深度；`x >= 0` 继续执行。
- **`step(edge, x)`**：`x < edge` 返回 `0`，`x >= edge` 返回 `1`。例：`step(0.0001, 0) = 0`，`step(0.0001, 0.30) = 1`，`step(0, 0) = 1`。
- **`Cull Off / Cull Back`**：显卡默认 `Cull Back` 剔除背对当前观察相机的面；`Cull Off` 正反都画（写在 `Pass` 内只作用于当前 `Pass`）。

</details>

### 1. 为什么用 `1 - smoothstep(0.0, _LineWidth, diff)`？

设离水线高度 `diff = burn.r - _BurnAmount`。线性归一化比例为：

$$u = \mathrm{clamp}\!\left(\frac{\text{diff}}{\text{\_LineWidth}},\, 0,\, 1\right)$$

`smoothstep(0.0, _LineWidth, diff)` 使用三次多项式把直线捏成两头平缓、中段稍快的 S 曲线：

$$s(u) = u^2(3 - 2u)$$

| `u` | 线性 `u` | `smoothstep`：`u²(3 - 2u)` | 翻转 `burnLine = 1 - smoothstep` |
| :---: | :---: | :---: | :---: |
| `0.00` | `0.000` | `0.000` | **`1.000`**（洞口最焦） |
| `0.25` | `0.250` | `0.156` | **`0.844`**（内焰区） |
| `0.50` | `0.500` | `0.500` | **`0.500`**（中线） |
| `0.75` | `0.750` | `0.844` | **`0.156`**（外焰微焦） |
| `1.00` | `1.000` | `1.000` | **`0.000`**（安全原木） |

- **为什么要加 `1 -`？** `diff = 0`（紧贴洞口）时 `smoothstep` 返回 `0`，而我们需要洞口权重为 `1`（全火色）、远处为 `0`（全木纹），方向恰好相反。
- **除零边界**：若 `_LineWidth = 0`，`diff / _LineWidth` 会触碰除零；工程上通常把最小值限制为 `0.001` 或用极小正数保护。

### 2. 为什么在 `lerp` 之后做 `pow(burnColor, 5)`，而不是直接填暗色？

固定 `DissolveMat.mat` 取整参数：`_BurnFirstColor = (0.84, 0.85, 0.43)`、`_BurnSecondColor = (0.62, 0.31, 0.31)`。

- **内焰点 `burnLine = 0.84375`**：
  - `lerp = (0.84 × 0.15625 + 0.62 × 0.84375, 0.85 × 0.15625 + 0.31 × 0.84375, 0.43 × 0.15625 + 0.31 × 0.84375) = (0.65438, 0.39438, 0.32875)`；
  - `pow(lerp, 5) = (0.120, 0.010, 0.004)`（红绿比从 **`1.66 : 1`** 拉大到约 **`12.6 : 1`**，压出深沉炭红）。
- **对比“先 5 次方填材质再 `lerp`”（取中线 `burnLine = 0.50`）**：
  - 先压暗再混合：`0.5 × (0.418, 0.444, 0.015) + 0.5 × (0.092, 0.003, 0.003) = (0.255, 0.223, 0.009)`（偏黄绿）；
  - 代码先混合再压暗：`pow((0.73, 0.58, 0.37), 5) = (0.207, 0.066, 0.007)`——绿通道暗了 **3.4 倍**，焦带过渡更锐利深沉。

### 3. 最终合成与 `_BurnAmount = 0` 漏焦斑验证

- **默认试算点**（`albedo = (0.41, 0.35, 0.28)`，`ambient ≈ (0.10, 0.09, 0.07)`，`dot = 1.00`，`atten = 1.00`）：
  - `lit = ambient + diffuse × atten = (0.51, 0.44, 0.35)`（`atten` 只乘 `diffuse`，避免阴影把环境散射底光也乘没变死黑）；
  - `finalColor = lerp(lit, burnColor, 0.844) = (0.181, 0.077, 0.058)`。
- **`_BurnAmount = 0` 漏斑验证**：仓库实测 `burn_noise.png` 最小值 `0.094`（约 `0.4%` 像素 `< 0.20`）。取暗斑 `burn.r = 0.12`、`_LineWidth = 0.20`：
  - `u = 0.12 / 0.20 = 0.60 → smoothstep = 0.36 × 1.8 = 0.648 → burnLine = 1 - 0.648 = 0.352`！
  - 修复：乘 `step(0.0001, _BurnAmount)`（不能写 `step(0, _BurnAmount)`，因为 `step(0, 0) = 1` 会失效）。

---

## 第三层：仓库源码隐患与 URP 14 迁移方案

### 1. 当前仓库 Built-in 源码里的 2 处现存隐患

核对 [Chapter15-Dissolve.shader](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader)：

1. **`L62 / L70-L83 / L107` 漏给 `o.worldPos` 赋值**：`v2f` 声明了 `float3 worldPos : TEXCOORD4;`（`L62`），片元 `L107` 调用了 `UNITY_LIGHT_ATTENUATION(atten, i, i.worldPos);`，但顶点函数 `vert`（`L67-L84`）从未给 `o.worldPos` 赋值（恒为未初始化/零向量）。
2. **`L110` 漏乘 0 进度保护**：未乘 `step(0.0001, _BurnAmount)`，当 `_BurnAmount = 0` 且 `_LineWidth = 0.2` 时，暗斑会提前发焦。

### 2. 迁移到 URP 14.0.12 的 3 处关键接线

```hlsl
// 1. 声明 URP 管线标签 + 共享 UnityPerMaterial 常量块（保 SRP Batcher 合批）
CBUFFER_START(UnityPerMaterial)
    half _BurnAmount;
    half _LineWidth;
    half4 _BurnFirstColor;
    half4 _BurnSecondColor;
    float4 _MainTex_ST;
    float4 _BumpMap_ST;
    float4 _BurnMap_ST;
CBUFFER_END

// 2. ForwardLit (LightMode = UniversalForward) 片元核心
half burnVal = SAMPLE_TEXTURE2D(_BurnMap, sampler_BurnMap, input.uvBurnMap).r;
clip(burnVal - _BurnAmount);

half3 normalTS = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, input.uvBumpMap));
half3x3 tbn = half3x3(input.tangentWS.xyz, input.bitangentWS.xyz, input.normalWS.xyz);
half3 normalWS = SafeNormalize(TransformTangentToWorld(normalTS, tbn));

float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
Light mainLight = GetMainLight(shadowCoord);
half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;

half3 albedo = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, input.uvMainTex).rgb;
half3 ambient = SampleSH(normalWS) * albedo;
half3 diffuse = mainLight.color * albedo * saturate(dot(normalWS, mainLight.direction));

half burnLine = 1.0h - smoothstep(0.0h, max(0.001h, _LineWidth), burnVal - _BurnAmount);
half3 burnColor = pow(max(lerp(_BurnFirstColor.rgb, _BurnSecondColor.rgb, burnLine), 0.0h), 5.0h);
half3 finalColor = lerp(ambient + diffuse * atten, burnColor, burnLine * step(0.0001h, _BurnAmount));
```

### URP 14 工程避坑清单（8 条）

1. **换工牌**：把 `"ForwardBase"` 改为 `"UniversalForward"`，并加 SubShader 标签 `"RenderPipeline" = "UniversalPipeline"`。
2. **保 SRP Batcher**：把所有材质属性（含 `*_ST`）放进 `HLSLINCLUDE` 中的 `CBUFFER_START(UnityPerMaterial)`，确保主 Pass 与内联的 `ShadowCaster / DepthOnly / DepthNormals` 看到完全一致的布局。
3. **补全 `positionWS` 与阴影变体**：`vert` 用 `GetVertexPositionInputs` 写入 `positionWS`，并加 `#pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN` 及软阴影片元变体。
4. **注意 `ShadowCaster` 与 `Cull Off` 作用域**：`ShadowCaster` 必须同步采样 `_BurnMap` 并 `clip(burnVal - _BurnAmount)`；若模型是单面薄片（如布料/树叶），`ShadowCaster` 也要同步设 `Cull Off`。
5. **同步 `DepthOnly / DepthNormals` 的 `clip()`**：若场景开启 SSAO、深度雾或法线边缘检测（如 Chapter 13.4），这两个预处理 Pass 里也必须同步 `clip(burnVal - _BurnAmount)`，否则被烧穿的洞口仍会写入旧深度/旧法线导致屏幕边缘幽灵轮廓。
6. **修 `0` 进度漏斑**：混合权重乘 `step(0.0001h, _BurnAmount)`（切忌写 `step(0, ...)`）。
7. **防 `_LineWidth = 0` 除零**：`smoothstep(0.0h, max(0.001h, _LineWidth), ...)` 或在面板限定下限。
8. **`pow(c, 5)` 负底数安全**：部分移动端编译器下对可能接近 `0` 的变量做 `pow` 建议用 `max(x, 0.0h)` 保护，避免 `NaN` 黑块。

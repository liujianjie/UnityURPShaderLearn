# Chapter 15.1：消融效果（Dissolve）原理与 URP 14 实现

一句话先给结论：**消融不是把物体变透明，而是拿一张黑白噪声图当“木板薄厚 / 燃点海拔图”，用上涨的水位线 `_BurnAmount` 配合 `clip()` 把水下像素直接丢弃成洞，再在水线正上方宽度为 `_LineWidth` 的岸边用 `1 - smoothstep` 算出平滑焦化度，经双色 `lerp` 与 `pow(..., 5)` 压出深沉炭火边，最后开启 `Cull Off` 看见内壁，并在 `ShadowCaster` 里同步写同一句 `clip()` 让地上影子跟着破洞。**

> 参考说明：本笔记基于 **URP 14.0.12** 正面实现讲解消融效果底层原理，并引用本仓库材质实测参数 [DissolveMat.mat](../Assets/Materials/Chapter15/DissolveMat.mat)（`_BurnAmount = 0.301`、`_LineWidth = 0.2`、`_BurnFirstColor = (0.839, 0.847, 0.431)`、`_BurnSecondColor = (0.624, 0.310, 0.310)`）与贴图 `Crate_Diffuse.jpg`（512×512）、`Crate_Normal.jpg`（512×512）、`burn_noise.png`（1024×1024，实测范围 `0.094 ~ 0.929`，均值 `0.509`）。

```mermaid
flowchart LR
    P1["阶段 1 · ShadowCaster<br/>ColorMask 0 · 同步 clip 挖破洞阴影"] --> P2["阶段 2 · DepthOnly / DepthNormals<br/>互斥二选一 · 同步 clip"]
    P2 --> P3["阶段 3 · UniversalForward + Cull Off<br/>clip + 法线光照 + 1-smoothstep<br/>+ 双色 lerp + pow(c,5) + step 保护"]
```

---

## 第一层：纯直觉与生活例子（零公式、零代码 · 4 个被逼出来的麻烦）

![消融效果加之前、中间产物燃点海拔图与加上后三联对比](assets/chapter15-dissolve-compare.png)

> 配套 3D 交互教程：[消融效果（Dissolve）：全貌直觉与纯 URP 14 逐行实验（HTML）](Chapter15-Dissolve.html)（含可旋转离线 Three.js 3D 消融木箱与破洞阴影视口，按标准 URP 14 写法 8 步拆解，每步配实时可拖数值滑块）。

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

| 像素燃点 `burnVal` | 离水线高度 `diff` | 所在区间 | 焦化度 `burnLine` | 画面命运 |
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
- **`UnpackNormal(color)` 与 `TransformTangentToWorld`**：法线贴图存不下负数，存盘时先做了 `v × 0.5 + 0.5`；解码执行逆操作 `color.xyz × 2 - 1` 得到切线空间箭头 `normalTS`（例：`RGB(191,128,238) ÷ 255 = (0.74902, 0.50196, 0.93333) → (0.49804, 0.00392, 0.86667)`，原值长度 `0.9996 ≈ 1.000`）。再用 `TransformTangentToWorld(normalTS, tbn)` 把它转到世界空间得到 `normalWS`，方便直接与主光方向 `mainLight.direction` 做点乘。
- **`dot(a, b)` 与有符号 `cosθ`**：两单位向量做 `ax·bx + ay·by + az·bz` 等于 `b` 在 `a` 直线上的有符号投影；`0° → +1.00`、`60° → +0.50`、`90° → 0.00`、`120° → -0.50`（落到反向延长线上），因此要用 `saturate(dot)` 把负数截成 `0`、超过 `1` 截成 `1`，防倒扣环境光。
- **`clip(x)`**：只要 `x < 0` 立刻丢弃该像素，不写入颜色也不写入深度；`x >= 0` 继续执行。
- **`step(edge, x)`**：`x < edge` 返回 `0`，`x >= edge` 返回 `1`。例：`step(0.0001, 0) = 0`，`step(0.0001, 0.30) = 1`，`step(0, 0) = 1`。
- **`Cull Off / Cull Back`**：显卡默认 `Cull Back` 剔除背对当前观察相机的面；`Cull Off` 正反都画（写在 `Pass` 内只作用于当前 `Pass`）。

</details>

### 1. 为什么用 `1 - smoothstep(0.0, max(0.001, _LineWidth), diff)`？

设离水线高度 `diff = burnVal - _BurnAmount`。线性归一化比例为：

$$u = \mathrm{clamp}\!\left(\frac{\text{diff}}{\max(0.001,\, \text{\_LineWidth})},\, 0,\, 1\right)$$

`smoothstep(0.0, max(0.001, _LineWidth), diff)` 使用三次多项式把直线捏成两头平缓、中段稍快的 S 曲线：

$$s(u) = u^2(3 - 2u)$$

| `u` | 线性 `u` | `smoothstep`：`u²(3 - 2u)` | 翻转 `burnLine = 1 - smoothstep` |
| :---: | :---: | :---: | :---: |
| `0.00` | `0.000` | `0.000` | **`1.000`**（洞口最焦） |
| `0.25` | `0.250` | `0.156` | **`0.844`**（内焰区） |
| `0.50` | `0.500` | `0.500` | **`0.500`**（中线） |
| `0.75` | `0.750` | `0.844` | **`0.156`**（外焰微焦） |
| `1.00` | `1.000` | `1.000` | **`0.000`**（安全原木） |

- **为什么要加 `1 -`？** `diff = 0`（紧贴洞口）时 `smoothstep` 返回 `0`，而我们需要洞口权重为 `1`（全火色）、远处为 `0`（全木纹），方向恰好相反。
- **除零边界**：若 `_LineWidth = 0`，`diff / _LineWidth` 会触碰除零；用 `max(0.001h, _LineWidth)` 托住下限即可安全过渡。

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
  - `lit = ambient + diffuse × atten = (0.51, 0.44, 0.35)`（`atten` 只乘 `diffuse`，避免阴影把环境散射底光 `SampleSH` 也乘没变死黑）；
  - `finalColor = lerp(lit, burnColor, 0.844) = (0.181, 0.077, 0.058)`。
- **`_BurnAmount = 0` 漏斑验证**：仓库实测 `burn_noise.png` 最小值 `0.094`（约 `0.4%` 像素 `< 0.20`）。取暗斑 `burnVal = 0.12`、`_LineWidth = 0.20`：
  - `u = 0.12 / 0.20 = 0.60 → smoothstep = 0.36 × 1.8 = 0.648 → burnLine = 1 - 0.648 = 0.352`！
  - 用 `step(0.0001h, _BurnAmount)` 乘在混合权重上即可在进度为 `0` 时彻底清零（不能写 `step(0, _BurnAmount)`，因为 `step(0, 0) = 1` 会失效）。

---

## 第三层：URP 14 核心源码与常见坑

以下为标准 **URP 14.0.12** 消融 Shader 核心实现片段（`CBUFFER` 放在 `HLSLINCLUDE` 内供全部 Pass 共享，保住 SRP Batcher 合批）：

```hlsl
// 共享材质常量块（所有 Pass 布局必须完全一致，否则退出 SRP Batcher）
CBUFFER_START(UnityPerMaterial)
    half _BurnAmount;
    half _LineWidth;
    half4 _BurnFirstColor;
    half4 _BurnSecondColor;
    float4 _MainTex_ST;
    float4 _BumpMap_ST;
    float4 _BurnMap_ST;
CBUFFER_END

// [阶段 3 · 前台画面] ForwardLit (Tags { "LightMode" = "UniversalForward" }, Cull Off)
half4 ForwardFrag(Varyings input) : SV_Target
{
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

    half diff = burnVal - _BurnAmount;
    half burnLine = 1.0h - smoothstep(0.0h, max(0.001h, _LineWidth), diff);
    half3 burnColor = pow(max(lerp(_BurnFirstColor.rgb, _BurnSecondColor.rgb, burnLine), 0.0h), 5.0h);

    half activeMask = step(0.0001h, _BurnAmount);
    half3 finalColor = lerp(ambient + diffuse * atten, burnColor, burnLine * activeMask);
    return half4(finalColor, 1.0h);
}

// [阶段 1 · 后台阴影] ShadowCaster (Tags { "LightMode" = "ShadowCaster" }, ColorMask 0)
half4 ShadowFrag(ShadowVaryings input) : SV_Target
{
    half burnVal = SAMPLE_TEXTURE2D(_BurnMap, sampler_BurnMap, input.uvBurnMap).r;
    clip(burnVal - _BurnAmount);
    return 0;
}
```

### URP 14 常见坑清单（7 条）

1. **漏写主光阴影变体宏**：`ForwardLit` 须声明 `#pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN` 与 `#pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH`，否则 `shadowAttenuation` 恒为 `1`，物体收不到实时阴影。
2. **退出 SRP Batcher**：所有材质标量、颜色与 `*_ST` 必须放进 `HLSLINCLUDE` 的 `CBUFFER_START(UnityPerMaterial)`，确保主 Pass 与内联的 `ShadowCaster / DepthOnly / DepthNormals` 看到完全一致的布局。
3. **阴影不同步成幽灵方影**：`ShadowCaster` 须同步采样 `_BurnMap` 并执行 `clip(burnVal - _BurnAmount)`；单面薄片（布料、树叶）还需在 `ShadowCaster` 同步加 `Cull Off`。
4. **SSAO / 深度雾 / 边缘检测出幽灵轮廓**：`DepthOnly` 与 `DepthNormals`（二者互斥二选一）里也须同步 `clip(burnVal - _BurnAmount)`，否则被烧穿的洞口仍会向预处理贴图写入旧深度与旧法线。
5. **`_BurnAmount = 0` 漏焦斑**：混合权重必须乘 `step(0.0001h, _BurnAmount)`（切忌写 `step(0, ...)`，因为 `step(0, 0) = 1`）。
6. **`_LineWidth = 0` 除零**：用 `max(0.001h, _LineWidth)` 包住带宽参数。
7. **`pow(c, 5)` 负底数安全**：部分移动端编译器下对可能接近 `0` 的值做 `pow` 须先 `max(x, 0.0h)`，防止生成 `NaN` 黑块。

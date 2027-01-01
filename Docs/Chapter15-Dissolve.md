# Chapter 15.1：消融效果（Dissolve）原理与 URP 14 实现

一句话先给结论：**消融不是把物体变透明，而是拿一张黑白噪声图当“木板薄厚 / 燃点海拔图”，用上涨的水位线 `_BurnAmount` 配合 `clip()` 把水下像素直接丢弃成洞，再在水线正上方宽度为 `_LineWidth` 的岸边用 `1 - smoothstep` 算出平滑焦化度，经双色 `lerp` 与 `pow(..., 5)` 压出深沉炭火边，最后开启 `Cull Off` 看见内壁，并在 `ShadowCaster` 里同步写同一句 `clip()` 让地上影子跟着破洞。**

> 参考说明：本笔记对应本仓库已原地落地为 **Unity 2022.3 + URP 14.0.12**（`Packages/manifest.json` L8）的 [Chapter15-Dissolve.shader](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader)（396 行）、运行时驱动脚本 [BurnHelper.cs](../Assets/Scripts/Chapter15/BurnHelper.cs)（63 行）、材质 [DissolveMat.mat](../Assets/Materials/Chapter15/DissolveMat.mat)（实测参数 `_BurnAmount = 0.301`、`_LineWidth = 0.2`、`_BurnFirstColor = (0.839, 0.847, 0.431)`、`_BurnSecondColor = (0.624, 0.310, 0.310)`）、场景 [Scene_15_1消融.unity](../Assets/Scenes/Chapter15/Scene_15_1消融.unity) 与贴图 `Crate_Diffuse.jpg`（512×512）、`Crate_Normal.jpg`（512×512）、`burn_noise.png`（1024×1024，实测范围 `0.094 ~ 0.929`，均值 `0.509`）。

```mermaid
flowchart LR
    CB["共享 HLSLINCLUDE<br/>UnityPerMaterial（保 SRP Batcher）<br/>7 个材质参数 + 3 张贴图"]
    P1["阶段 1 · ShadowCaster<br/>BeforeRenderingShadows<br/>Cull Off + ColorMask 0 + 同步 clip"]
    P2["阶段 2 · DepthNormals / DepthOnly 互斥<br/>BeforeRenderingPrePasses<br/>Cull Off + 同步 clip"]
    P3["阶段 3 · ForwardLit (UniversalForward)<br/>BeforeRenderingOpaques<br/>clip + 切线法线 + 主光/点光 + 焦边"]

    CB -.-> P1
    CB -.-> P2
    CB -.-> P3
    P1 --> P2 --> P3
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

## 第三层：URP 14 落地结构、核心代码与避坑清单

### 1. 4 个内联 Pass 的职责与真实执行序（书写序 ≠ 执行序）

核对 [Chapter15-Dissolve.shader](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader)：

| 实际阶段 | Pass 名称（`LightMode`） | 行号 | 核心职责 |
| :---: | --- | --- | --- |
| 阶段 1 | `ShadowCaster`（`ShadowCaster`） | [L209-L284](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L209-L284) | 最先运行，`Cull Off` + `ColorMask 0` + 同步 `clip()`（[L280](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L280)），让地上影子同步破洞 |
| 阶段 2（互斥） | `DepthOnly`（`DepthOnly`） | [L287-L330](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L287-L330) | 仅需 `_CameraDepthTexture` 时运行，`ColorMask R` + 同步 `clip()`（[L325](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L325)），防深度雾残留旧深度 |
| 阶段 2（互斥） | `DepthNormals`（`DepthNormals`） | [L333-L391](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L333-L391) | 开启 SSAO/法线边缘检测时运行并跳过 `DepthOnly`；含 `_GBUFFER_NORMALS_OCT` 八面体编码与同步 `clip()`（[L374](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L374)） |
| 阶段 3 | `ForwardLit`（`UniversalForward`） | [L66-L206](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L66-L206) | 画前台画面：`Cull Off`、切线空间法线转世界空间、主光阴影 + 附加点光源、双色炭火焦边 |

### 2. 核心 HLSL 片段（[L35-L44](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L35-L44) · [L140-L204](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L140-L204) · [L276-L283](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L276-L283)）

```hlsl
// 共享材质常量块（4 个 Pass 布局完全一致，否则退出 SRP Batcher）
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
half burnVal = SAMPLE_TEXTURE2D(_BurnMap, sampler_BurnMap, input.uvBurnMap).r;
clip(burnVal - _BurnAmount);

half3 normalTS = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, input.uvBumpMap));
half3x3 tbn = half3x3(input.tangentWS, input.bitangentWS, input.normalWS);
half3 normalWS = TransformTangentToWorld(normalTS, tbn, true);

half3 albedo = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, input.uvMainTex).rgb;
half3 ambient = SampleSH(normalWS) * albedo;

float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
Light mainLight = GetMainLight(shadowCoord);
half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;
half3 diffuse = mainLight.color * albedo * saturate(dot(normalWS, mainLight.direction)) * atten;

#if defined(_ADDITIONAL_LIGHTS)
    uint pixelLightCount = GetAdditionalLightsCount();
    for (uint lightIndex = 0u; lightIndex < pixelLightCount; ++lightIndex)
    {
        Light addLight = GetAdditionalLight(lightIndex, input.positionWS, half4(1.0h, 1.0h, 1.0h, 1.0h));
        half addAtten = addLight.distanceAttenuation * addLight.shadowAttenuation;
        diffuse += addLight.color * albedo * saturate(dot(normalWS, addLight.direction)) * addAtten;
    }
#endif

half burnLine = 1.0h - smoothstep(0.0h, max(0.001h, _LineWidth), burnVal - _BurnAmount);
half3 burnColor = lerp(_BurnFirstColor.rgb, _BurnSecondColor.rgb, burnLine);
burnColor = pow(max(burnColor, 0.0h), 5.0h);
half burnFactor = burnLine * step(0.0001h, _BurnAmount);
half3 finalColor = lerp(ambient + diffuse, burnColor, burnFactor);
return half4(finalColor, 1.0h);

// [阶段 1 · 后台阴影] ShadowCaster (Tags { "LightMode" = "ShadowCaster" }, Cull Off, ColorMask 0)
half4 ShadowFrag(ShadowVaryings input) : SV_Target
{
    half burnVal = SAMPLE_TEXTURE2D(_BurnMap, sampler_BurnMap, input.uvBurnMap).r;
    clip(burnVal - _BurnAmount);
    return 0;
}
```

### 3. 运行时驱动脚本：[BurnHelper.cs](../Assets/Scripts/Chapter15/BurnHelper.cs)

`Scene_15_1消融.unity` 中的 `Cube` 原本挂有已丢失的驱动脚本（字段为 `material` 与 `burnSpeed = 0.3`）。现补齐 `BurnHelper.cs`：

- 通过 `Shader.PropertyToID("_BurnAmount")` 预哈希属性 ID，在 `Update()` 中用 `Mathf.Repeat(Time.time * burnSpeed, 1.0f)` 循环推进燃烧进度。
- 当面板留空 `material` 时，通过 `GetComponent<Renderer>().material` 获取运行时副本（而非 `.sharedMaterial`），避免 Play 模式改脏磁盘上的 `DissolveMat.mat`，并在 `OnDestroy()` 中仅销毁自己创建的运行时副本。

### 4. URP 14 工程避坑清单（8 条）

1. **队列放到 `AlphaTest`（2450）**：仍在 URP 不透明阶段（`0~2500`）内，但晚于普通 `Geometry`（2000）渲染；让前面实心墙体先写完深度，减少 `clip()` 打断 Early-Z 带来的无效计算。
2. **保 SRP Batcher**：7 个材质属性（含 `*_ST`）统一放进 `HLSLINCLUDE` 的 `CBUFFER_START(UnityPerMaterial)`，4 个 Pass 全部内联共享；`_LightDirection` / `_LightPosition` 放在 CBUFFER 外（[L232-L233](../Assets/Shaders/Chapter15/Chapter15-Dissolve.shader#L232-L233)）。
3. **补全变体宏**：`ForwardLit` 须声明主光阴影（`_MAIN_LIGHT_SHADOWS*`）、软阴影（`_SHADOWS_SOFT*`）、附加光（`_ADDITIONAL_LIGHTS*`）与附加光阴影（`_ADDITIONAL_LIGHT_SHADOWS`），否则收不到阴影或场景里的 `Point light` 不生效。
4. **`ShadowCaster` 同步 `Cull Off` 与 `clip()`**：正面烧穿后背面剩余木板仍需投射真实中空阴影。
5. **同步 `DepthOnly / DepthNormals` 的 `clip()`**：二者互斥二选一；开启 SSAO、深度雾或法线边缘检测（如 Chapter 13.4）时，漏写会让烧穿洞口残留旧深度/旧法线幽灵轮廓。
6. **`_BurnAmount = 0` 漏焦斑**：混合权重必须乘 `step(0.0001h, _BurnAmount)`（切忌写 `step(0, ...)`，因为 `step(0, 0) = 1`）。
7. **`_LineWidth = 0` 除零**：用 `max(0.001h, _LineWidth)` 包住带宽参数。
8. **`pow(c, 5)` 负底数安全**：部分移动端编译器下对可能接近 `0` 的值做 `pow` 须先 `max(x, 0.0h)`，防止生成 `NaN` 黑块。

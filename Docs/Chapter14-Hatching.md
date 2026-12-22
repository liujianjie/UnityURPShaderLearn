# Chapter 14.2：素描风格的渲染（Hatching）原理与 URP 14 迁移

一句话先给结论：**素描风格渲染（Tonal Art Maps, TAM）在顶点阶段把漫反射亮度 `diff × 7` 切成 7 个区间，给从疏到密的 6 张素描纹理（`_Hatch0`~`_Hatch5`）分配相邻两层的线性混合权重（亮部余量补纯白），再在片元阶段按平铺后的 UV 混合并乘以主光阴影衰减；迁移到 URP 14 时，必须内联重写 `Outline` 与 `ShadowCaster / DepthOnly / DepthNormals` Pass 以共享同一个 `UnityPerMaterial` CBUFFER（禁止沿用原书 `UsePass`），把描边挂在 `SRPDefaultUnlit`、主体挂在 `UniversalForward`，同时修复原书 `(5.0, 6.0]` 区间权重反向导致的亮部暗环跳变。**

> 参考说明：本笔记对应本仓库已原地迁移为 **Unity 2022.3 + URP 14.0.12**（`Packages/manifest.json` L8）的 [Chapter14-Hatching.shader](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader)、材质 [HatchingMat.mat](../Assets/Materials/Chapter14/HatchingMat.mat)（`_TileFactor = 8`，`_Outline = 0.005`，已绑定 `hatch_0.jpg`~`hatch_5.jpg`）以及场景 [Scene_14_2素描风格的渲染.unity](../Assets/Scenes/Chapter14/Scene_14_2素描风格的渲染.unity)。

---

## 一、Built-in 原书做法与 URP 14 现行做法：在哪分叉、在哪合流？

- **分叉点（管线与工程层）**：
  1. **轮廓线复用方式**：**【Built-in 原书】**通过 `UsePass "Unity Shaders Book/Chapter 14/Toon Shading/OUTLINE"` 直接借用 14.1 的描边 Pass；**【URP 14 现行】**跨 Shader `UsePass` 会引入不同的 `UnityPerMaterial` 常量块布局，导致整份 Shader 退出 SRP Batcher，因此改为**内联** `Outline` Pass（`LightMode = "SRPDefaultUnlit"`）并补充 `_OutlineColor` 属性（[L54-L103](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L54-L103)）。
  2. **光照与阴影宏**：**【Built-in 原书】**用 `WorldSpaceLightDir` / `TRANSFER_SHADOW` / `UNITY_LIGHT_ATTENUATION`；**【URP 14 现行】**顶点阶段调用零参 `GetMainLight()` 取主光方向常量（[L146-L149](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L146-L149)），片元阶段用 `TransformWorldToShadowCoord` + `GetMainLight(shadowCoord)` 取衰减（[L212-L214](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L212-L214)）。
  3. **辅助 Pass 补齐**：内联实现 `ShadowCaster`、`DepthOnly` 与 `DepthNormals`（含 `_GBUFFER_NORMALS_OCT`），兼容项目已启用的 SSAO 与屏幕边缘检测。
- **合流点（核心算法）**：
  - 观察空间压负 `normalVS.z = -0.5` 外扩描边（原理详见 [Chapter 14.1](Chapter14-ToonShading.md)）。
  - 6 张从疏到密的 TAM 素描纹理按漫反射 `hatchFactor = diff * 7.0` 分段插值混合、最亮段补白纸底、最终乘 `_Color.rgb * atten`。

---

## 二、6 张 TAM 素描纹理与 7 区间权重分配

实测仓库 `Assets/Textures/Chapter14/hatch_0.jpg` ~ `hatch_5.jpg` 的平均亮度（0–255）如下，呈现清晰的单调变暗梯度：

| 纹理属性 | 文件 | 实测均亮（0–255） | 对应分量 | 含义 |
| --- | --- | :---: | --- | --- |
| `_Hatch0` | `hatch_0.jpg` | **`229.5`** | `hatchWeights0.x` | 最疏排线（亮部过渡） |
| `_Hatch1` | `hatch_1.jpg` | **`193.4`** | `hatchWeights0.y` | 较疏排线 |
| `_Hatch2` | `hatch_2.jpg` | **`141.9`** | `hatchWeights0.z` | 中等密度 |
| `_Hatch3` | `hatch_3.jpg` | **`96.1`** | `hatchWeights1.x` | 较密交叉排线 |
| `_Hatch4` | `hatch_4.jpg` | **`61.8`** | `hatchWeights1.y` | 密集排线 |
| `_Hatch5` | `hatch_5.jpg` | **`22.1`** | `hatchWeights1.z` | 最密交叉排线（背光暗部） |

### 7 个区间权重表与原书 `(5.0, 6.0]` 跳变修复

顶点阶段计算 `diff = max(0, dot(lightDirWS, normalWS))` 与 `hatchFactor = diff * 7.0h`（[L149-L154](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L149-L154)）：

| `hatchFactor` 区间 | 亮端主纹理权重 | 暗端补纹理 / 白底权重 | 过渡结果 |
| :---: | --- | --- | --- |
| `(6.0, 7.0]` | 全部为 `0` | `whiteColor = 1.0` | 纯白纸底 |
| **`(5.0, 6.0]`** | **`_Hatch0 = 6.0 - hatchFactor`** | `whiteColor = 1.0 - _Hatch0` | **`5.0+` 接 `100% _Hatch0` → `6.0-` 平滑淡出至纯白** |
| `(4.0, 5.0]` | `_Hatch0 = hatchFactor - 4.0` | `_Hatch1 = 1.0 - _Hatch0` | `_Hatch1` → `_Hatch0` |
| `(3.0, 4.0]` | `_Hatch1 = hatchFactor - 3.0` | `_Hatch2 = 1.0 - _Hatch1` | `_Hatch2` → `_Hatch1` |
| `(2.0, 3.0]` | `_Hatch2 = hatchFactor - 2.0` | `_Hatch3 = 1.0 - _Hatch2` | `_Hatch3` → `_Hatch2` |
| `(1.0, 2.0]` | `_Hatch3 = hatchFactor - 1.0` | `_Hatch4 = 1.0 - _Hatch3` | `_Hatch4` → `_Hatch3` |
| `[0.0, 1.0]` | `_Hatch4 = saturate(hatchFactor)` | `_Hatch5 = 1.0 - _Hatch4` | `_Hatch5` → `_Hatch4` |

> **为什么要把原书 `hatchFactor - 5.0` 改成 `6.0 - hatchFactor`？**
> - 原书写法在 `hatchFactor = 4.99` 时是 `0.99 _Hatch0 + 0.01 _Hatch1`，刚跨过 `5.0` 到 `5.01` 却突变成 `0.01 _Hatch0 + 0.99 纯白`；继续升到 `5.99` 又变成 `0.99 _Hatch0 + 0.01 纯白`，跨过 `6.0` 到 `6.01` 再次骤然跳回 `100% 纯白`——**亮部会出现一圈反向暗环与硬断层**。
> - 改为 `6.0h - hatchFactor`（[L163-L166](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L163-L166)）后，`5.01 → 0.99 _Hatch0`、`5.99 → 0.01 _Hatch0`，整条 `[0, 7]` 曲线处处连续。

片元阶段对 `weightSum` 不足 `1.0` 的余量补白（[L206-L208](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L206-L208)）：

```hlsl
half weightSum = input.hatchWeights0.x + input.hatchWeights0.y + input.hatchWeights0.z
               + input.hatchWeights1.x + input.hatchWeights1.y + input.hatchWeights1.z;
half3 whiteColor = half3(1.0h, 1.0h, 1.0h) * saturate(1.0h - weightSum);
```

例如 `hatchFactor = 5.65` 时，`_Hatch0` 权重为 `0.35`，`weightSum = 0.35`，余量 `0.65` 由纯白纸底补齐，防止亮部因权重和小于 1 而整体发灰。

---

## 三、Built-in → URP 14.0.12 5-Pass 对照与实现要点

仓库文件 [Chapter14-Hatching.shader](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader) 保留了原 Shader 名 `"Unity Shaders Book/Chapter 14/Hatching"`、`.meta` GUID（`c60faad770c205b4cb5bdd2c88317bc4`）与全部原有材质属性名，既有 [HatchingMat.mat](../Assets/Materials/Chapter14/HatchingMat.mat) 无需重绑即可直接渲染。

| Pass | 原书 Built-in | 已落地 URP 14（行号） | 关键变化 |
| --- | --- | --- | --- |
| `Outline` | `UsePass ".../Toon Shading/OUTLINE"` | `SRPDefaultUnlit`（[L54-L103](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L54-L103)） | 内联共享 `UnityPerMaterial`，新增 `_OutlineColor`（默认纯黑） |
| `ForwardLit` | `ForwardBase` + `UNITY_LIGHT_ATTENUATION` | `UniversalForward`（[L106-L219](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L106-L219)） | 移除未用的 `tangent`；顶点零参 `GetMainLight()`；修复 `(5,6]` 连续性；片元采样主光阴影 |
| `ShadowCaster` | `FallBack "Diffuse"` | 内联 `ShadowCaster`（[L222-L285](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L222-L285)） | 共享 `UnityPerMaterial`；`_LightDirection / _LightPosition` 放 CBUFFER 外 |
| `DepthOnly` | 无 | 内联 `DepthOnly`（[L288-L323](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L288-L323)） | 写入 `_CameraDepthTexture`（`ColorMask R`） |
| `DepthNormals` | 无 | 内联 `DepthNormals`（[L326-L375](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L326-L375)） | 兼容 `_GBUFFER_NORMALS_OCT` 八面体编码，供 SSAO 与 Chapter 13.4 读取 |

核心要点索引：
1. **共享常量块与纹理声明（[L27-L49](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L27-L49)）**：`_Hatch0`~`_Hatch5` 标记 `[NoScaleOffset]`（避免冗余 6 个 `_ST`），平铺统一由 `_TileFactor` 控制。
2. **双 Pass 白名单调度（[L54-L109](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L54-L109)）**：`SRPDefaultUnlit` 与 `UniversalForward` 同在 URP 14 `DrawObjectsPass` 默认绘制白名单内，无需额外 C# `RendererFeature`。
3. **连续性修复与防微负（[L159-L191](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader#L159-L191)）**：`(5.0, 6.0]` 改用 `6.0h - hatchFactor`，`else` 分支加 `saturate(hatchFactor)`。

---

## 四、URP 14 工程避坑清单

1. **禁止沿用原书 `UsePass` 借用 `Toon Shading/OUTLINE`**：URP 14 要求同一 Shader 所有 Pass 共享完全一致的 `UnityPerMaterial` CBUFFER 布局；跨 Shader `UsePass`（以及借用 `URP/Lit` 辅助 Pass）都会直接让整份 Shader 退出 SRP Batcher。
2. **`_Hatch0`~`_Hatch5` 的 Wrap Mode 必须是 `Repeat`（`wrapMode: 0`）**：这与 14.1 的 `_Ramp`（必须为 `Clamp`）正好相反。因为 UV 乘以了 `_TileFactor`（仓库 `HatchingMat.mat` L100 实值为 `8`），若误设为 `Clamp`，超过 `1.0` 的部分会被拉成条纹失效。
3. **顶点阶段只能调用零参 `GetMainLight()`**：带 `shadowCoord` 的重载会尝试采样阴影贴图，不能在顶点着色器里调用；阴影采样统一留在片元阶段用 `TransformWorldToShadowCoord` + `GetMainLight(shadowCoord)` 完成。
4. **`ShadowCaster` 的 `_LightDirection / _LightPosition` 不能放进 `UnityPerMaterial`**：它们是由 URP C# 每灯写入的全局变量，放进材质常量块会导致阴影偏移错误或破坏合批。
5. **场景 `paper` 背景与自动组件补齐**：[Scene_14_2素描风格的渲染.unity](../Assets/Scenes/Chapter14/Scene_14_2素描风格的渲染.unity) 中的纸张背景 `paper` 使用默认 `SpriteRenderer` 材质，在 URP 3D 渲染器下可直接显示；在 Unity Editor 中打开并保存该场景时，Unity 会自动为 `Main Camera` 与 `Directional Light` 补齐 `UniversalAdditionalCameraData` 和 `UniversalAdditionalLightData`。
6. **未序列化新属性的兼容行为**：既有 [HatchingMat.mat](../Assets/Materials/Chapter14/HatchingMat.mat) 尚未保存 `_OutlineColor`，URP 会自动使用 Shader 默认值 `(0, 0, 0, 1)`（纯黑描边），与原书视觉完全一致；调整颜色后保存材质即可生效。

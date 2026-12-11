# Chapter 12：边缘检测（Sobel 卷积算子）

当前项目 URP 14 实现：[EdgeDetectionVolume.cs](../Assets/Scripts/Chapter12/EdgeDetectionVolume.cs) · [EdgeDetectionFeature.cs](../Assets/Scripts/Chapter12/EdgeDetectionFeature.cs) · [Chapter12-EdgeDetection.shader](../Assets/Shaders/Chapter12/Chapter12-EdgeDetection.shader)
参考来源：《Unity Shader 入门精要》12.3 节及知乎 URP 移植帖（`zhuanlan.zhihu.com/p/573381831`）。
前置框架：[Chapter 12：URP 自定义后处理框架](Chapter12-PostProcessingFramework.md)（四件套协作流程图与生命周期详解见该文）

## 边缘检测的核心思路是什么？

边缘检测并不是去“识别 3D 物体模型”，而是在屏幕后处理阶段对着刚画好的 2D 画面，**逐个像素检查它和周围 8 个邻居的亮度差大不大**：

- 周围亮度差不多 → 处于平坦区域（如一面纯色墙），**不是边缘**，保留原图（或涂成背景色）。
- 某侧突然变亮或变暗 → 处于轮廓或色块交界，**是边缘**，涂成描边颜色（`_EdgeColor`）。

整个 Shader 只做 4 件事：**取 9 个邻居 UV → 算 9 个亮度 → 用 Sobel 卷积核算亮度变化（梯度） → 按梯度做 `lerp` 上色**。

## `_TexelSize` 是什么？为什么要采样周围 9 个点？

- 贴图采样坐标 `uv` 的范围是 `[0, 1]`，与分辨率无关。
- Unity 自动提供的 `<贴图名>_TexelSize` 是一个 `float4`，其中 `.xy` 存的是 **1 个纹素（texel，纹理里的 1 格像素）在 UV 坐标里占多大**，即 `(1 / 宽, 1 / 高)`。
  - 例如画面宽 `1000`、高 `500` 时，`TexelSize.xy = (0.001, 0.002)`。当前像素 `uv` 加上 `TexelSize.xy * half2(1, 0)`，正好向右挪 1 个像素。
- 从当前像素 `uv` 向四周各偏移 `(-1, -1)` 到 `(1, 1)` 倍的 `TexelSize.xy`，就得到以自己（`uv[4]`）为中心的 `3×3` 九宫格采样点：

| 排位 | 左 (`x = -1`) | 中 (`x = 0`) | 右 (`x = +1`) |
| --- | --- | --- | --- |
| 上排 (`y = +1`) | `uv[6]` | `uv[7]` | `uv[8]` |
| 中排 (`y = 0`) | `uv[3]` | `uv[4]`（自己） | `uv[5]` |
| 下排 (`y = -1`) | `uv[0]` | `uv[1]` | `uv[2]` |

> **为什么原书把 9 个 UV 放在顶点着色器里算？**
> 因为给 UV 加减常量偏移是线性的，放在顶点着色器里只算几个顶点再交给光栅化插值，能减少片元里的加法运算。但 9 个 `half2` 会占掉较多插值寄存器，在 URP 14 搭配 `Blit.hlsl`（复用官方 `Vert`）时，直接在片元里基于 `input.texcoord` 做偏移往往更简洁，现代 GPU 上这几次加法开销极小。

## Sobel 卷积核 `Gx`、`Gy` 和梯度 `edge` 是怎么算出来的？

先把 9 个像素的颜色用与 12.2 相同的亮度公式压成灰度（`0~1`）：

```hlsl
half luminance(half4 color) {
    return 0.2125 * color.r + 0.7154 * color.g + 0.0721 * color.b;
}
```

**卷积核**本质上就是一张 `3×3` 的“权重表”：把九宫格里每格的亮度乘上对应权重，再全部加起来。Sobel 用两张权重表分别测水平和垂直方向的变化：

- **`Gx`（比较右列减左列，专门抓竖直方向的边界）**：
  ```text
  -1   0  +1
  -2   0  +2
  -1   0  +1
  ```
  中间一列权重为 `0`；正左/正右紧挨当前像素，所以权重给 `±2`，四个角远一点给 `±1`。
- **`Gy`（比较上排减下排，专门抓水平方向的边界）**：
  ```text
  +1  +2  +1   ← 对应 uv[6..8]（y = +1）
   0   0   0   ← 对应 uv[3..5]（y =  0）
  -1  -2  -1   ← 对应 uv[0..2]（y = -1）
  ```

### 用 3 组具体数值手算一遍

1. **平坦区**（9 格亮度都是 `0.5`）：
   - `edgeX = (-1 - 2 - 1 + 1 + 2 + 1) × 0.5 = 0`
   - `edgeY = (-1 - 2 - 1 + 1 + 2 + 1) × 0.5 = 0`
   - `edge = 1 - |0| - |0| = 1` → **完全不是边缘**。
2. **柔和竖直边界**（左列 `0.4`，中列和右列 `0.6`）：
   - `edgeX = (-1×0.4 + 1×0.6) + (-2×0.4 + 2×0.6) + (-1×0.4 + 1×0.6) = 0.2 + 0.4 + 0.2 = 0.8`
   - `edgeY = 0`（上排和下排完全一样，正负抵消）
   - `edge = 1 - |0.8| - |0| = 0.2` → **比较明显的边缘**（80% 偏向描边色）。
3. **强烈竖直边界**（左列 `0.2`，中列和右列 `0.8`）：
   - `edgeX = (0.8 - 0.2) × (1 + 2 + 1) = 2.4`，`edgeY = 0`
   - 按原书写法 `1 - 2.4 = -1.4`，出现负数。因此实战建议写成 `saturate(1 - abs(edgeX) - abs(edgeY))` 把结果钳制到 `[0, 1]`，避免后续 `lerp` 外插出异常颜色。

> **为什么是 `abs(edgeX) + abs(edgeY)` 而不是 $\sqrt{G_x^2 + G_y^2}$？**
> 严格梯度长度是 $\sqrt{G_x^2 + G_y^2}$，但开平方开销更高，Shader 里用绝对值相加（曼哈顿距离）近似，便宜且足够识别边缘。
> 同时要记住方向是反着的：**`edge` 越接近 `0` 越像边缘，越接近 `1` 越平坦**。

## 最后那 3 行 `lerp` 在干什么？为什么把 `_EdgeOnly` 调成 `1` 边缘最突出？

```hlsl
half edge = saturate(1.0h - abs(edgeX) - abs(edgeY));
half4 withEdgeColor = lerp(_EdgeColor, centerColor, edge);
half4 onlyEdgeColor = lerp(_EdgeColor, _BackgroundColor, edge);
return lerp(withEdgeColor, onlyEdgeColor, _EdgeOnly);
```

先分清两个名字很像、但含义完全不同的变量：
- **`edge`（Shader 内部算出的局部值）**：方向是**反着的**——`edge = 0` 才是边缘，`edge = 1` 反而是平坦区（非边缘）。
- **`_EdgeOnly`（面板上的混合滑块）**：它**不改变边缘检测结果**，只决定非边缘区域显示“原图”还是“纯色背景”。把它拉到 `1` 时，原图里的彩色细节全被擦成纯白背景，只剩黑色边界线，视觉上边缘自然最突出。

### 用 2 个具体像素代入 3 行 `lerp` 复算

设 `_EdgeColor = 黑 (0,0,0)`，`_BackgroundColor = 白 (1,1,1)`。记住 `lerp(A, B, t)` 在 `t = 0` 取左边 `A`，在 `t = 1` 取右边 `B`：

| 像素位置 | 亮度差 `\|edgeX\|+\|edgeY\|` | 算出的 `edge` | `withEdgeColor` (`lerp(黑, 原图, edge)`) | `onlyEdgeColor` (`lerp(黑, 白, edge)`) |
| --- | --- | --- | --- | --- |
| **像素 P（平坦花瓣内）** | `0` | **`1`** | `t = 1` → **粉色原图** | `t = 1` → **纯白背景** |
| **像素 Q（花瓣与树枝边界）** | `1.2` | **`0`** | `t = 0` → **纯黑描边** | `t = 0` → **纯黑描边** |

再看最后一行 `return lerp(withEdgeColor, onlyEdgeColor, _EdgeOnly)`：
- **`_EdgeOnly = 0`**：整屏取 `withEdgeColor` → 平坦区留原图，边界线涂黑（原图 + 描边）。
- **`_EdgeOnly = 1`**：整屏取 `onlyEdgeColor` → 平坦区全擦成纯白，只留黑线（纯线稿，边缘最突出）。
- **`_EdgeOnly = 0.5`**：边界线仍是 100% 纯黑（黑与黑混合不变），平坦区变成“50% 原图 + 50% 白”，背景变淡来衬托黑边。

> **为什么原书非要把 `edge` 写成反直觉的 `1 - 梯度`？**
> 并没有数学上的必须，纯粹是为了配合 `lerp(_EdgeColor, centerColor, edge)` 把 `_EdgeColor` 放第一个参数的位置。如果你改写成 `half edgeStrength = saturate(abs(edgeX) + abs(edgeY))`（`0 = 平坦，1 = 强边缘`），同时把 `lerp` 的前两个参数对调为 `lerp(centerColor, _EdgeColor, edgeStrength)`，结果完全等价，读起来更符合直觉。

## 知乎旧版 URP 帖在本项目（URP 14.0.12）中的 3 个避坑点

1. **贴图名与顶点函数已换代**：原帖沿用旧版 `_MainTex` + `appdata` + `TransformObjectToHClip`。本项目 URP 14 后处理统一使用 `Blitter.BlitCameraTexture` + `Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl`，输入画面固定是 `_BlitTexture`（采样用 `SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv)`），纹素大小声明 `float4 _BlitTexture_TexelSize;`（**不要**放进 `CBUFFER_START(UnityPerMaterial)`）。
2. **注释对渲染时机的说法有误**：原帖注释称写了 `ZTest Always Cull Off ZWrite Off` 就会在 `AfterRenderingTransparents` 后执行，实际执行时机由 C# `ScriptableRenderPass.renderPassEvent` 决定，这三句只管全屏绘制时不测深度、不剔除、不写深度。
3. **`edge` 未做 `saturate`**：强烈黑白交界处 `1 - abs(edgeX) - abs(edgeY)` 会小于 `0`，直接传给 `lerp` 会外插偏色，实际工程应包一层 `saturate(...)`。

## 本项目 URP 14 落地配置与失效排查清单

1. **挂进 URP 管线**：在 [URP-HighFidelity-Renderer.asset](../Assets/Settings/URP-HighFidelity-Renderer.asset) 底部添加 **`Edge Detection Feature`**，把 `Chapter12-EdgeDetection.shader` 拖入其 `Shader` 槽。
2. **清理相机并开启后处理**：在 `Scene_12.3边缘检测` 选中 `Main Camera`，删掉旧 Built-in 脚本（URP 不调用 `OnRenderImage`），在 `Camera → Rendering` 中勾选 **`Post Processing`**。
3. **场景添加 Volume**：新建 `Global Volume` → 新建 `Profile` → `Add Override → Custom → Chapter12 Edge Detection`，将 **`Is Enable` 左侧覆写框和右侧布尔框同时勾选**，拖动 `Edges Only` 验证效果（`0` 原图描边、`1` 纯线稿）。
4. **代码与编译排查要点**：
   - `Blit.hlsl` 不预声明 `_BlitTexture_TexelSize`，需在 `CBUFFER` 外手动声明 `float4 _BlitTexture_TexelSize;`；顶点入口必须写大写 `#pragma vertex Vert`（见 [Unity 与 Shader 实践](Unity-Shader-Practice.md#blit-texelsize-and-vert-case)）。
   - `EdgeDetectionFeature` 里的 `Shader.PropertyToID("_EdgeOnly")` 必须与 Shader 变量名 `_EdgeOnly`（无 `s`）完全一致。
   - 借助 **Window → Analysis → Frame Debugger** 查看 `Chapter12_EdgeDetection` 分组，可直观核对两步 `Blit` 是否执行。

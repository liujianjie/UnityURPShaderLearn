# Chapter 12：边缘检测（Sobel 卷积算子）

当前项目 URP 14 实现：[EdgeDetectionVolume.cs](../Assets/Scripts/Chapter12/EdgeDetectionVolume.cs) · [EdgeDetectionFeature.cs](../Assets/Scripts/Chapter12/EdgeDetectionFeature.cs) · [Chapter12-EdgeDetection.shader](../Assets/Shaders/Chapter12/Chapter12-EdgeDetection.shader)
交互演示：[3D 卷积可视化实验（HTML + Three.js）](Chapter12-EdgeDetection.html)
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

## 为什么“卷积”能把整张图变成轮廓线？（底层原理与中间过程）

先把一张灰度图想象成一张**地形海拔图**：亮的地方海拔高（比如白墙 `0.9`），暗的地方海拔低（比如黑猫 `0.1`）。
- 白墙内部：到处是平地（海拔全是 `0.9`），**坡度 = 0**；
- 黑猫身体内部：到处也是平地（海拔全是 `0.1`），**坡度 = 0**；
- **只有猫和墙交界的那一圈轮廓**：一边是 `0.1`、紧挨着另一边 `0.9`——这里是一道**陡峭的悬崖**。

**边缘检测的本质，就是找图像海拔图上所有“悬崖（坡度陡的地方）”，把平地全部归零，只留下悬崖。** Sobel 卷积把“面”变成“线”，中间实际发生了 3 件事：

### 1. 为什么权重表一滑过去，“面”全消失、只剩“线”？

测脚下是不是悬崖，最直接的办法是算 **`右邻居海拔 − 左邻居海拔`**。写成 3 格权重表就是 **`[-1, 0, +1]`**（左乘 `-1`、自己乘 `0`、右乘 `+1` 再相加）。

看它在一行像素上从左往右逐格滑过的中间结果（左半边暗猫 `0.1`，右半边白墙 `0.9`）：

```text
原图一行海拔：   0.1   0.1   0.1  |  0.9   0.9   0.9   0.9
                                  ↑
                              猫与墙的交界

用 [-1, 0, +1] 逐格算“右 - 左”：
  猫内部（第2格）： 0.1 - 0.1 =  0     ← 平地正负抵消，归零
  边界左（第3格）： 0.9 - 0.1 = +0.8   ← 跨过悬崖，留下尖峰！
  边界右（第4格）： 0.9 - 0.1 = +0.8   ← 跨过悬崖，留下尖峰！
  墙内部（第5格）： 0.9 - 0.9 =  0     ← 平地正负抵消，归零
```

**关键道理**：卷积核里所有权重之和正好等于 `0`（`-1 + 0 + 1 = 0`）。因此只要落在一片均匀区域里，不管这片区域多亮还是多暗，正权重和负权重必然完全抵消成 `0`；**只有在跨过明暗跳变的交界线那一瞬间，正负抵消不掉，才会留下一个高数值尖峰**——于是大片色块（面）全部抹平，唯独轮廓（线）亮了出来。

### 2. Sobel 那 9 个数字（`-1, 0, 1 / -2, 0, 2 / -1, 0, 1`）是怎么来的？

如果只用单行的 `[-1, 0, +1]`，白墙上哪怕只有 1 颗孤立噪点，左右一减也会炸出假轮廓。
所以 Sobel 把两件朴素的事合二为一——**横着测坡度**，同时**竖着拿相邻 3 行做加权平均来抗噪**（自己这一行最靠近中心给权重 `2`，上下两行各给权重 `1`）：

```text
竖直方向抗噪平均      水平方向测坡度          合体后的 Sobel Gx
     [ 1 ]                                  [ -1   0  +1 ]
     [ 2 ]      ×     [ -1   0  +1 ]   =    [ -2   0  +2 ]
     [ 1 ]                                  [ -1   0  +1 ]
```

这 9 个数字不是拍脑袋凑的魔法数，而是 **“1:2:1 平滑去噪” × “右减左找悬崖”** 的直接乘积。

### 3. 为什么一定要配 `Gx` 和 `Gy` 两张表，还要取绝对值？

- **解决方向盲区**：面对一条**横着的地平线**（上边蓝天 `0.9`、下边深海 `0.2`），同一行里左边和右边亮度完全一样，`Gx` 算出来永远是 `0`——**`Gx` 对横边是瞎的，只认竖边**。把同一套核旋转 90° 得到 `Gy`（上排减下排），就能专门抓横边；斜边则在两个方向上都有高低差，`Gx` 和 `Gy` 会同时响应。
- **为什么要取 `abs(edgeX) + abs(edgeY)`**：从暗到亮算出来是正数（上坡悬崖），从亮到暗算出来是负数（下坡悬崖），**但无论上坡还是下坡都是轮廓**，所以取绝对值只关心“有多陡”。数学上严格的总坡度是 $\sqrt{G_x^2 + G_y^2}$，Shader 用 `abs(edgeX) + abs(edgeY)` 近似，省掉开根号开销。

> **看透本质后的直接推论（颜色边缘检测的天生局限）**：
> Sobel 并不认识“物体”，它只认**亮度悬崖**。因此衣服上的黑白花纹、地面上的阴影边界都会被描出线；反过来，一只灰猫站在同样亮度的灰墙前（没有亮度悬崖），轮廓反而会漏掉。后续第 13 章改用**深度图和法线图**做边缘检测，原理完全相同，只是把“测亮度悬崖”换成了“测距离悬崖和表面朝向悬崖”。

## Sobel 在 Shader 里的具体数值手算

Shader 先把 9 个像素的颜色用与 12.2 相同的亮度公式压成灰度海拔（`0~1`）：

```hlsl
half luminance(half4 color) {
    return 0.2125 * color.r + 0.7154 * color.g + 0.0721 * color.b;
}
```

对应到 `uv[0..8]` 的两张 3×3 权重表：
- **`Gx`**（右列减左列，抓竖直边界）：`{-1, 0, +1 / -2, 0, +2 / -1, 0, +1}`
- **`Gy`**（上排 `uv[6..8]` 减下排 `uv[0..2]`，抓水平边界）：下排 `-1, -2, -1`，中排 `0, 0, 0`，上排 `+1, +2, +1`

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

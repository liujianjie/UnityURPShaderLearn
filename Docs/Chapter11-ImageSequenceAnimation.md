# Chapter 11 · 序列帧动画

跟着同一个点算出 UV，或直接进入 [第 8 节 · 时间换帧](Chapter11-ImageSequenceAnimation.html#row-sign)、[第 9 节 · 格内换点](Chapter11-ImageSequenceAnimation.html#change-uv)、[第 10 节 · 顶排起播](Chapter11-ImageSequenceAnimation.html#top-start)。

## 时间怎么变成图集上的一个取样位置？

场景里的 Quad 使用 ImageSequenceAnimationMat。材质把爆炸的 64 张小图放在同一张 `boom.png` 里，每行 8 格、共 8 行，速度设置为每秒 40 帧。主贴图的 Tiling 为 `(1, 1)`、Offset 为 `(0, 0)`，所以 `i.uv` 沿用 Quad 上从 0 到 1 的坐标。U 从左往右增加，V 从下往上增加。 [序列帧材质](../Assets/Materials/Chapter11/ImageSequenceAnimationMat.mat) · [boom.png 图集](../Assets/Textures/Chapter11/boom.png)

### 怎么从帧号得到行列？

```hlsl
float time = floor(_Time.y * _Speed);
float row = floor(time / _HorizontalAmount);
float column = time - row * _HorizontalAmount;
```

假设 `_Time.y = 0.26` 秒，乘每秒 40 帧得到 `10.4`。`floor` 向下取整，所以变量 `time` 存的是从 0 开始数的帧号 `10`。每 8 帧分成一组，`10` 前面有一整组，再在下一组向右数两格。`row = floor(10 / 8) = 1`，`column = 10 − 1 × 8 = 2`。

```text
帧号分组       列 0   列 1   列 2   …   列 7
row = 0          0      1      2    …      7
row = 1          8      9    [10]   …     15
```

### 行列怎么和片元原本的 UV 合在一起？

```hlsl
half2 uv = i.uv + half2(column, -row);
uv.x /= _HorizontalAmount;
uv.y /= _VerticalAmount;
```

1. **先以一格的宽、高为单位。** 假定当前片元的 `i.uv = (0.25, 0.5)`，它在平面上从左边走四分之一、从底边走一半。把这组比例当成在一个格子里的位置。
2. **把整格移到选中的位置。** 加上 `(2, −1)`，相当于向右挪两格、向下挪一格。以图集左下角为原点，U 往右、V 往上，格中同一点变成 `(2.25, −0.5)`，单位仍是格。
3. **换成整张图的 UV。** 整张图的宽和高分别是 8 格，所以横纵各除以 8，交给采样器的是 `(0.28125, −0.0625)`。这个偏移和缩放会对每个片元各算一次，整个 Quad 由此在同一格内取色。 [Shader 的帧号与 UV 计算](../Assets/Shaders/Chapter11/Chapter11-ImageSequenceAnimation.shader#L56)

### V 是负数时为什么还能读到一格？

以 `Repeat` 采样为例，图集沿纵向重复。低于原图底边一点，等价于采样原图靠顶边的同一位置。`−0.0625 + 1 = 0.9375`，所以实际取到的是图集顶排第 3 格里的点，依旧在那格的四分之一宽、半高处。`row = 0` 读取底排，`row = 1` 越过底边后读取顶排，后续再向下移。行组号每增长 8，采样 V 少 1，`Repeat` 下就回到同一排。若使用 `Clamp`，负 V 会被限制在底边。 [Unity Repeat 采样规则](https://docs.unity3d.com/2022.3/Documentation/ScriptReference/TextureWrapMode.Repeat.html)

### 本章应该用 `row` 还是 `-row`？

按这张 `boom.png` 的美术顺序，换排要减 `row`。左上角是刚亮起的小火点，每一排从左往右播放，下一排在它下面。V 从图集底边向上量，向下一格就要减去一格高。起点要单独定。源码里的 `-row` 和 `+row` 在帧 0 都等于 0，因此两种写法都从底排起播。本项目已导入的 `boom` 纹理，U、V 的 Wrap Mode 均为 Repeat。 [原图](../Assets/Textures/Chapter11/boom.png) · [Shader 的纵向偏移](../Assets/Shaders/Chapter11/Chapter11-ImageSequenceAnimation.shader#L61)

为了分清「时间播到第几帧」和「实际取到哪张小图」，给原图从左上往右、逐排向下编号 0～63。固定同一个片元 `i.uv = (0.25, 0.5)`，每过 0.025 秒，时间帧号加 1。

| 时刻 | 时间帧号 | 源码 `-row` | 改为 `+row` | 顶排起播 `7 - row` |
| --- | ---: | --- | --- | --- |
| 0.000 秒 | 0 | 图 56，左下 | 图 56，左下 | 图 0，左上 |
| 0.175 秒 | 7 | 图 63，右下 | 图 63，右下 | 图 7，右上 |
| 0.200 秒 | 8 | 图 0，越过底边接到顶排 | 图 48，底排往上一排 | 图 8，顶排往下一排 |
| 0.400 秒 | 16 | 图 8，顶排往下一排 | 图 40，再往上一排 | 图 16，再往下一排 |

以帧 8 为例，两边都回到最左列。源码把 V 从 `0.5/8` 减到 `(0.5 − 1)/8 = −0.0625`，Repeat 后是 `0.9375`，所以视觉上会从底排跳到顶排。改用加号，`(0.5 + 1)/8 = 0.1875`，落在从底往上第 2 排。到了下一次换排，源码继续向下，从顶排进入第 2 排。 [逐帧对照](Chapter11-ImageSequenceAnimation.html#row-sign)

如果帧号 0 就要对应图 0，纵向偏移用 `_VerticalAmount - 1.0 - row`。顶排的底边比图集底边高 7 格，所以偏移依次为 7、6、5……0。播完 64 帧，Repeat 接回顶排。 [顶排起播演示](Chapter11-ImageSequenceAnimation.html#top-start)

### 行列确定后，输入 UV 能跑出目标格吗？

如果输入 UV 的两个分量都在 0～1，所有点加上同一个行列偏移，就把整个单位方格平移到目标格。原来的中心还是新格的中心。相对新格左下角量仍是 0～1，从原图原点量则要算上偏移。

第 9 步的滑块让你挑选 Quad 上的一个片元，U、V 分别表示从平面左边和底边起量的比例。Shader 第 42 行从网格读取顶点的 `v.texcoord`，第 53 行用 `TRANSFORM_TEX` 计算 `o.uv = 网格 UV × Tiling + Offset`。GPU 在三角形内插值，第 56 行的 `frag(v2f i)` 因而能在每个片元读到自己的 `i.uv`。本章材质使用单位平铺和零偏移，网格 UV 与 `i.uv` 数值相同。把网格 U 固定在 1，只把材质 Offset U 调到 0.25，同一片元的 `i.uv.x` 就是 1.25。 [顶点输入与变换](../Assets/Shaders/Chapter11/Chapter11-ImageSequenceAnimation.shader#L42) · [片元入口](../Assets/Shaders/Chapter11/Chapter11-ImageSequenceAnimation.shader#L56)

加法这一行先用**格**量位置。固定帧号 10，右边的 `half2(column, -row) = (2, −1)` 是目标格左下角的位置。左边的 `i.uv` 给出从该格角继续走的距离。P 的 `(0.25, 0.5) + (2, −1) = (2.25, −0.5)`。只改 U 到 0.5，结果变成 `(2.5, −0.5)`；再只改 V 到 0.25，结果变成 `(2.5, −0.75)`。三个片元共用同一个格角，各自把不同位置的颜色画回平面。后两行才分别除以整图的列数和行数。 [跟着滑块看逐分量加法](Chapter11-ImageSequenceAnimation.html#change-uv)

固定在 0.26 秒，`row = 1`、`column = 2`。源码选中顶排第 3 格，即图 2。片元 P 的格内 UV 为 `(0.25, 0.5)`，整图取色点 `(0.28125, 0.9375)` 落在透明处。换到片元 Q 的格内 UV `(0.5, 0.25)`，整图取色点变为 `((2 + 0.5)/8, 1 + (0.25 − 1)/8) = (0.3125, 0.90625)`，落在火点的亮部。它们显示的都是图 2，各自从这张小图的不同位置取色。 [固定时间，更换 UV](Chapter11-ImageSequenceAnimation.html#change-uv)

固定输入 V 为 0.5，只沿水平方向看。第 3 格占据整图的 `2/8` 到 `3/8`，而采样 U 等于 `(2 + i.uv.x) / 8`。从左边线出发，输入 U 是 0.25 就走四分之一格，是 1 就到右边线，是 1.25 就穿过右边线、进入第 4 格四分之一格。列号一直是 2。纵向同理，从目标格的底边起算。 [Shader 的 UV 计算](../Assets/Shaders/Chapter11/Chapter11-ImageSequenceAnimation.shader#L61)

本例 Quad 的两个输入分量都在 0～1，所以采样中心落在目标格内部或边上。换用超出这个范围的网格 UV，或通过材质 Tiling、Offset 把 UV 移出范围，就可能取到邻格。即使中心仍在格内，靠近格边时双线性过滤也可能混入邻格纹素的颜色。 [材质的 Tiling 与 Offset](../Assets/Materials/Chapter11/ImageSequenceAnimationMat.mat#L43) · [Unity 的纹理过滤](https://docs.unity3d.com/2022.3/Documentation/Manual/texture-type-default.html)

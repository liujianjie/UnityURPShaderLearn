# Chapter 11 · 水面顶点动画与投影

[打开 HTML 交互教程](Chapter11-VertexAnimationWithShadow.html) · [逐项拆解 offset.x](Chapter11-VertexAnimationWithShadow.html#phase)

## 水面为什么会动起来？

每个顶点每帧都从网格提供的原始位置出发。Shader 用 Unity 的秒数 `_Time.y` 和这个点的模型坐标算出一个角度，再把正弦值换成沿模型 X 轴的位移。位移有正有负，顶点就会左右往返。Y、Z 坐标保持原值。[参考工程的顶点函数](https://github.com/ding-yan-qing/UnityURPShader/blob/1742a1868a1ae68ec8fcb9b5db553088a3e82ec6/Assets/Shaders/Chapter11/Chapter11-VertexAnimationWIthShadow.shader#L59-L69) · [Unity 时间变量](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-UnityShaderVariables.html)

```hlsl
offset.x = sin(_Frequency * _Time.y
    + v.vertex.x * _InvWaveLength
    + v.vertex.y * _InvWaveLength
    + v.vertex.z * _InvWaveLength) * _Magnitude;
```

取网格原点 P = (0, 0, 0)，手算例子让它 4 秒完成一次往返，左右最远各挪 0.5 个模型单位。正弦的输入角转完整一圈是 2π 弧度，所以每秒推进的角度为 `_Frequency = 2π ÷ 4 = π/2` 弧度/秒。正弦值从 −1 到 +1，取 `_Magnitude = 0.5` 就得到想要的摆幅。第 1 秒 P 向右 0.5，第 2 秒回到原点，第 3 秒向左 0.5，第 4 秒回到起点。[逐帧追踪 P](Chapter11-VertexAnimationWithShadow.html#motion)

## 三个坐标都参与计算，为什么只沿 X 动？

网格的顶点原始位置装在 `v.vertex`，本帧的移动量装在 `offset`。源码把 `offset.yzw` 设为 0，计算 `offset.x` 后再将两者相加。因此新位置为 `(原始 x + offset.x, 原始 y, 原始 z)`。右侧读取原始 x、y、z 是为了给 `sin` 提供计算输入，左侧的 `offset.x` 表示把结果用作 X 位移。[交互图对照原位置与新位置](Chapter11-VertexAnimationWithShadow.html#phase)

在教学参数 `_InvWaveLength = π/2`、`_Frequency = π/2`、`_Magnitude = 0.5` 下，固定时间为 0，原点 (0,0,0) 的四项全为 0，所以 `offset.x = 0`。分别换成 (1,0,0)、(0,1,0)、(0,0,1)，各有一个位置项变为 `π/2`，其余项为 0，所以都得到 `sin(π/2) × 0.5 = +0.5`。这些不同坐标的和都等于 1，计算结果相同。原始坐标在这里是选取不同的网格顶点，固定坐标后再改时间，才是在观察同一顶点的往返。本章教学水面是 XZ 平面，所有顶点的 y 都是 0。

继续看 P，固定在第 1 秒。`sin` 括号里有四个加数。第一项用时间，得到 `(π/2) × 1 = π/2`。后三项分别读网格的原始 x、y、z，给出这个顶点在时间为零时的起始角。手算例子选沿 +Z 每走 4 个模型单位重复一个波形，所以空间系数 `_InvWaveLength = 2π ÷ 4 = π/2` 弧度/模型单位。时间速度和空间系数的单位不同，两者可以独立设置。

P 的三个原始坐标都是 0，三个乘积依次为 0、0、0。把四项相加，`π/2 + 0 + 0 + 0 = π/2`。在单位圆上从最右端逆时针转 π/2，点到了顶端，高度为 +1，所以 `sin(π/2) = 1`。乘振幅得到 `offset.x = 1 × 0.5 = +0.5`。源码把 `offset.yzw` 置零，下一行 `v.vertex + offset` 得到本帧位置 `(0 + 0.5, 0, 0)`。

P 解释了一个点的往返。要判断网格能不能弯，得知道别处的点会不会挪同样远。现在才引入 Q，在同一列沿 +Z 取离原点 1 单位的位置 `(0, 0, 1)`，只换原始 Z，继续用第 1 秒和同一组材质参数。

| 按源码顺序代入 | 黄点 P (0, 0, 0) | 蓝点 Q (0, 0, 1) |
| --- | --- | --- |
| 时间项 | (π/2) × 1 = π/2 | (π/2) × 1 = π/2 |
| x 项 | 0 × (π/2) = 0 | 0 × (π/2) = 0 |
| y 项 | 0 × (π/2) = 0 | 0 × (π/2) = 0 |
| z 项 | 0 × (π/2) = 0 | 1 × (π/2) = π/2 |
| 四项相加 | π/2 + 0 + 0 + 0 = π/2 | π/2 + 0 + 0 + π/2 = π |
| 取正弦，再乘振幅 | sin(π/2) × 0.5 = +0.5 | sin(π) × 0.5 = 0 |

P 向右 0.5，Q 留在原位，连着这两个位置的一列网格就弯了。两点的 Z 都保持原值，因为三个坐标参与的是角度计算，算出的位移最终写入了 X。实验中关掉位置项，同一帧所有点都会挪同样远，整片水面一起平移。[同一帧对照源码和图中的两点](Chapter11-VertexAnimationWithShadow.html#phase)

## 为什么加上坐标就能让两个顶点错开？

把 `sin` 想成一条曲线，横轴是送入的角度，纵轴是读出的数。固定同一帧，两个顶点的时间项完全相同。位置项加在时间项上，所以各顶点可以在横轴的不同位置读出正弦值。这些值再乘振幅，就得到各自的 `offset.x`。

沿用 P = (0,0,0)、Q = (0,0,1) 和上面的教学参数。在 0 秒，时间项都为 0，P 的坐标项为 0、Q 的坐标项为 π/2。P 读取 `sin(0) = 0`，Q 读取 `sin(π/2) = 1`。乘 0.5 后，P 的位移为 0，Q 为 +0.5。到了 1 秒，两个时间项一起增加 π/2，P 读取 `sin(π/2) = 1`，Q 读取 `sin(π) = 0`，位移分别变成 +0.5 和 0。位置项让 Q 在同一条曲线上比 P 多走 π/2，两点因此错开达到相同位移。

同一帧关闭坐标项后，P、Q 输入相同，位移也相同。此公式的坐标项等于 `(x+y+z) × _InvWaveLength`，坐标和相同就会得到相同的输入。不同输入也可能因为正弦的对称和周期得到相同的值，所以不同位置在某一帧的位移不一定不同。[对照同一帧的曲线位置和顶点位移](Chapter11-VertexAnimationWithShadow.html#phase)

## 为什么去掉顶点 y 项看起来没有变化？

此处 `v.vertex.y` 来自网格的原始模型坐标。如果所有顶点的模型空间 y 都是 0，那么 `v.vertex.y * _InvWaveLength` 对每个顶点都是 0，去掉这一项不会改变正弦的输入。物体后来在场景里平移或旋转，是对顶点计算之后的坐标变换，不能从场景中的世界高度直接判断这里的 `y`。

学习工程的水面预制体引用 `water_fall.fbx`。直接读取该 FBX 的 164 个原始几何顶点，y 最小值和最大值均为 0，符合这一现象。此结果来自 FBX 原始数据，尚未通过 Unity Editor 再读取导入后的 `Mesh.vertices`。[水面预制体的网格引用](../Assets/Prefabs/Chapter11/Water.prefab#L43) · [FBX 导入设置](../Assets/Models/water_fall.fbx.meta#L38)

若其他网格的模型空间 y 不同，y 项会为不同顶点加入不同的正弦输入，去掉它可能改变运动。若所有顶点的 y 相同但不为 0，这一项给各点加的是同一个常量，去掉后可能改变整体的动画相位。

## 水纹和阴影各跟着什么动？

顶点位移改变水面网格的位置和形状。UV 滚动改变网格上同一点读取纹理的位置，使水纹相对网格流动。这两处计算分别在顶点函数里完成，最后同一片水面会同时呈现两种变化。[参考 Shader](https://github.com/ding-yan-qing/UnityURPShader/blob/1742a1868a1ae68ec8fcb9b5db553088a3e82ec6/Assets/Shaders/Chapter11/Chapter11-VertexAnimationWIthShadow.shader#L62-L68)

| 顶点位移 | UV 滚动 | 随时间观察到的效果 |
| --- | --- | --- |
| 关 | 关 | 网格固定，水纹也固定。 |
| 开 | 关 | 网格摆动，水纹贴在网格上跟着变形。 |
| 关 | 开 | 网格固定，水纹沿网格流动。 |
| 开 | 开 | 网格摆动，同时水纹在其表面流动。 |

交互页用黄点 P 表示跟着网格的点，粉色 R 表示原图上 V = 0.75 的固定参考点。设 P 的基础 UV 为 (0.5, 0.5)，手算速度 `_Speed = 0.25` 时，0 秒 P 读 V = 0.50，1 秒 P 读 V = 0.75。此时 P 读到 R，两者在网格上重合。2 秒 P 读 V = 1.00，Repeat 让它回到原图 V = 0，R 仍在原图 V = 0.75，因而 P 和 R 又分开。关掉 UV 滚动后，R 固定在网格上的相同位置，随网格一起摆动。[对照四种组合](Chapter11-VertexAnimationWithShadow.html#uv)

「顶点位移」和「各处按坐标错开」控制不同部分。关闭前者相当于振幅为 0，网格不动。只关闭后者相当于空间系数为 0，各顶点依然移动，但位移相同，整张网格一起往返平移。

投影由灯光单独绘制。`ShadowCaster` 对原始顶点重算同样的 `offset`，把变形后的位置转到世界空间，施加阴影偏移，再从灯光视角写深度。参考源码的阴影片元未采样贴图或执行 `clip`，因此阴影跟着三角形轮廓变化。实验用竖直平行光，方便对照水面与地面的同一个 X 坐标。[同一帧切换投影用的顶点](Chapter11-VertexAnimationWithShadow.html#shadow) · [参考工程的 ShadowCaster](https://github.com/ding-yan-qing/UnityURPShader/blob/1742a1868a1ae68ec8fcb9b5db553088a3e82ec6/Assets/Shaders/Chapter11/Chapter11-VertexAnimationWIthShadow.shader#L83-L126)

教程右上角可切换参考工程的材质 `WaterMat 2`。它的振幅为 1.24、时间系数为 5.94、空间系数为 5.63、UV 速度为 0.80。图中仍使用同一张教学网格，便于只观察换参数带来的变化。[材质实值](https://github.com/ding-yan-qing/UnityURPShader/blob/1742a1868a1ae68ec8fcb9b5db553088a3e82ec6/Assets/Materials/Chapter11/WaterMat%202.mat#L92-L106)

## 阴影 Pass 写了 `#pragma vertex` 和 `#pragma fragment`，为什么还提示缺少入口？

这次 Unity 首先报 `Unterminated conditional expression`。`ShadowCaster` 根据深度方向选择 `min` 或 `max`，但 `#else` 后漏了 `#endif`。预处理器读到程序末尾时，条件块仍然开着，Unity 随后又报告缺少顶点和片元入口。把 `#endif` 放在 `max(...)` 后面，两条分支就都能走到同一个 `return o;`。

```hlsl
#if UNITY_REVERSED_Z
    o.pos.z = min(o.pos.z, o.pos.w * UNITY_NEAR_CLIP_VALUE);
#else
    o.pos.z = max(o.pos.z, o.pos.w * UNITY_NEAR_CLIP_VALUE);
#endif
return o;
```

单独补上 `#endif` 后，D3D11 编译器接着报 `unrecognized identifier 'appdata_base'`。旧管线在 `UnityCG.cginc` 里定义了这个顶点输入类型。改用本章的 URP 14.0.12 头文件后，两个 Pass 可以共用 `HLSLINCLUDE` 中的 `a2v`。给 `a2v` 增加 `float3 normal : NORMAL;`，再把阴影入口改成 `v2f vert(a2v v)`。这样网格的模型空间法线就会传给 `v.normal`，后面的 `TransformObjectToWorldNormal(v.normal)` 才有数据可读。[Unity 的 URP 顶点输入示例](https://docs.unity3d.com/Packages/com.unity.render-pipelines.universal@14.0/manual/writing-shaders-urp-basic-unlit-structure.html)

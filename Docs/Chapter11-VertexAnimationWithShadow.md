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

以网格原点 P = (0, 0, 0) 为例，位置项为 0。手算取 `_Frequency = π/2` 弧度/秒、`_Magnitude = 0.5` 模型单位。到第 1 秒，角度为 π/2，位移为 `sin(π/2) × 0.5 = +0.5`。第 2 秒重新从原点算，`sin(π) = 0`，P 回到原点。第 3 秒 P 到 −0.5。顶点函数将 `v.vertex + offset` 转到裁剪空间，光栅化按这些新位置连接三角形。[逐帧追踪 P](Chapter11-VertexAnimationWithShadow.html#motion)

## 三个坐标都参与计算，为什么只沿 X 动？

右侧的 `v.vertex.xyz` 是从模型原点量出的网格原始坐标，它们共同决定这个点从正弦曲线的哪个角度开始摆。左侧的 `offset.x` 才决定位移加到哪根轴。源码把 `offset.yzw` 置零，最后用 `v.vertex + offset` 把算出的位移加回去。

沿模型 +Z 从 P 走 1 单位，取同一列的蓝点 Q = (0, 0, 1)。固定在第 1 秒，用教程的手算参数逐项读同一行。

| 在算什么 | 原始坐标代入后的结果 |
| --- | --- |
| 时间给的角度 | `_Frequency × _Time.y = (π/2) × 1 = π/2` 弧度。每秒走过四分之一圈，所有点共用。 |
| Q 的起始角度 | `_InvWaveLength = π/2` 弧度/模型单位。三个坐标依次给出 `0 × (π/2) + 0 × (π/2) + 1 × (π/2) = π/2`。这三项的共同乘数也可以提出来写成 `(x + y + z) × _InvWaveLength`。 |
| 合起来查正弦 | `sin(π/2 + π/2) = sin(π) = 0`。 |
| 从比例换成位移 | `offset.x = 0 × 0.5 = 0`，所以 Q 本帧还在 (0, 0, 1)。 |

同一秒换成 P = (0, 0, 0)，时间项仍是 π/2，位置项成了 0。P 得到 `sin(π/2 + 0) × 0.5 = +0.5`，所以 P 向右、Q 留在原位。到了第 2 秒，Q 才算出 `sin(π + π/2) × 0.5 = −0.5`，向左摆。各点错开到达同一摆幅，就能看到波形沿网格传播。实验中把位置项关掉，所有点的起始角都变成 0，整片水面一起平移。[逐项代入并切换位置项](Chapter11-VertexAnimationWithShadow.html#phase)

## 水纹和阴影各跟着什么动？

水纹还会随取色坐标变化。P 的基础 UV 为 (0.5, 0.5) 时，传入采样器的 V 为 `0.5 + _Time.y × _Speed`。手算取 `_Speed = 0.25`，从 1 秒到 2 秒，V 从 0.75 走到 1.00，Repeat 让 1.00 读回原图底边的 0。关掉顶点位移，仍能看到水纹流动。将速度设为 0，P 始终读同一处水纹，网格仍可摆动。[用章节水纹做取样实验](Chapter11-VertexAnimationWithShadow.html#uv)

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

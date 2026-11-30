# Chapter 11 · 滚动背景

[打开逐步 HTML 教程](Chapter11-ScrollingBackground.html) · [直达回零接缝实验](Chapter11-ScrollingBackground.html#repeat)

## 为什么纹理会动起来？

时间每帧推进取色坐标，Quad 上的同一个点会读到不同的纹理颜色。Shader 用网格顶点计算 `o.pos`，再单独计算两套 UV，供片元分别采样。[顶点与片元源码](../Assets/Shaders/Chapter11/Chapter11-ScrollingBackground.shader#L47)

```hlsl
o.uv.xy = TRANSFORM_TEX(v.texcoord, _MainTex) + frac(float2(_ScrollX, 0.0) * _Time.y);
o.uv.zw = TRANSFORM_TEX(v.texcoord, _DetailTex) + frac(float2(_Scroll2X, 0.0) * _Time.y);
```

1. `TRANSFORM_TEX` 先算 `网格 UV × Tiling + Offset`。本章材质的两套 Tiling 都是 `(1, 1)`，Offset 都是 `(0, 0)`。网格左边为 `U = 0`，向右量到 `U = 1`，V 从底边向上量。[材质的 Tiling 和 Offset](../Assets/Materials/Chapter11/ScrollingBackgroundMat.mat#L39)
2. Unity 提供 `_Time.y`，单位是秒。速度 `s` 乘时间 `t` 得到累计走过多少张图宽。纵向速度为 0，因此只沿 U 移动。`frac(s × t)` 扣掉已走过的整数张图宽，把本圈偏移保持在 `[0, 1)`。[Unity 时间变量](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-UnityShaderVariables.html) · [HLSL frac](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-frac)
3. 每个点的起始 U 都加同一个偏移，整个取色范围向右移动。以原图 `U = 0.50` 的内容为例，它起初在 Quad 的 `U = 0.50` 处。偏移加到 0.25 后，Quad 的 `U = 0.25` 处会读到 `0.25 + 0.25 = 0.50`。所以读图向右移时，画面里的内容看起来向左移。[跟踪 Quad 上的固定点](Chapter11-ScrollingBackground.html#sample)

## `frac` 突然回零，画面为什么还能接着滚？

使用 `Repeat` 时，采样器把同一张图重复铺开。`frac` 作用于时间偏移，加上网格 UV 后结果仍可能超过 1。例如，送入 `U = 1.24` 会从下一份的 `U = 0.24` 取色。任意两个相差整数张图宽的坐标也按这条规则取到同一位置。[Unity Repeat](https://docs.unity3d.com/2022.3/Documentation/ScriptReference/TextureWrapMode.Repeat.html)

用教程的速度 `0.50 UV/s`，固定看 Quad 上的点 `P = (0.25, 0.50)`。只跟踪水平分量便能复算回零附近的三帧。

| 时间 | 累计偏移 `s × t` | `frac` 后的偏移 | 加 `0.25` 后送入的 U | Repeat 后读到的原图 U |
| ---: | ---: | ---: | ---: | ---: |
| 1.98 s | 0.99 | 0.99 | 1.24 | 0.24 |
| 2.00 s | 1.00 | 0.00 | 0.25 | 0.25 |
| 2.02 s | 1.01 | 0.01 | 0.26 | 0.26 |

只看实际取到的坐标，P 仍从 `0.24` 往右走到 `0.25`、`0.26`。回零时少掉的一整圈对 Repeat 取色等价。关掉 `frac` 后，送入的 U 分别为 `1.24`、`1.25`、`1.26`，Repeat 仍会取到同样的位置。切到 `Clamp` 后，超界点都读右边缘。开启 `frac` 时，偏移回零会让画面突然切回。贴图自身的左右边缘若不匹配，Repeat 铺开的拼接处仍可能看出接缝。[Unity Clamp](https://docs.unity3d.com/2022.3/Documentation/ScriptReference/TextureWrapMode.Clamp.html) · [逐帧切换实验](Chapter11-ScrollingBackground.html#repeat)

## 两层怎么合出相对滚动？

`o.uv.xy` 和 `o.uv.zw` 各装一对 U、V，插值后由片元分别读取 `far_background.png` 和 `near_background.png`。`lerp(firstLayer, secondLayer, secondLayer.a)` 按第二层的透明度混合两层颜色，之后用 `_Multiplier` 缩放 RGB。本章材质的速度为 `0.07` 和 `0.05` UV/s，两层各过约 `14.29` 秒和 `20` 秒走完一张图宽。交互页使用仓库原图模拟 UV 取样，最后一步可切换到材质的实际速度。[材质参数](../Assets/Materials/Chapter11/ScrollingBackgroundMat.mat#L74) · [两层叠加实验](Chapter11-ScrollingBackground.html#layers)

# 广告牌怎样朝向相机？

[交互教程：跟着一组数构造坐标轴](Chapter11-Billboard.html) · [Shader 源码](../Assets/Shaders/Chapter11/Chapter11-Billboard.shader)

## 顶点为什么会转向相机？

顶点着色器先把相机位置从世界空间转到物体空间，再从物体空间原点 `center` 指向相机，得到朝向 `normalDir`。以它为新 Z 轴，通过叉积求出新 X 轴 `rightDir` 和新 Y 轴 `upDir`。原顶点相对中心的三个分量分别沿这三条新轴重新摆放，整个网格就围绕中心改变朝向；这发生在顶点着色器中，不会修改物体的 Transform。

```hlsl
float3 centerOffs = v.vertex.xyz - center;
float3 localPos = center + rightDir * centerOffs.x
                 + upDir * centerOffs.y + normalDir * centerOffs.z;
```

例如原来的 Quad 位于物体空间 XY 平面，顶点偏移 `(1, 1, 0)` 重建后是 `center + rightDir + upDir`。它沿新右轴和新上轴各走 1，因而跟随新坐标轴一起转。`center` 在此 Shader 中固定为物体空间原点；网格不以该点为中心时，会绕该原点转。

## `Vertical Restraints` 为何能限制上下转动？

Shader 在归一化之前把相机方向的 Y 分量乘 `_VerticalBillboarding`。取 `1` 时保留方向；取 `0` 时去掉 Y 分量，法线指向相机在物体空间 XZ 平面上的投影，最终的 `upDir` 为物体空间的 `(0, 1, 0)`。因此广告牌绕物体空间 Y 轴转，保持该轴向上。中间值会改变 Y 分量后再归一化，并不是角度的线性插值。

这里的轴都在**物体空间**，物体旋转后 +Y 不一定是世界上方。非均匀缩放也可能使变到世界空间后的轴不再正交，不能保证法线准确指向相机。此 Shader 根据相机位置而非视线方向构造朝向，正交相机也遵循同一计算。

## 为什么接近正上方时换参考轴？

`rightDir = normalize(cross(upDir, normalDir))` 需要两个不平行的向量；若法线接近物体空间 ±Y，参考上方向 `(0, 1, 0)` 与它接近平行，叉积长度接近零，方向不稳定。源码在 `abs(normalDir.y) > 0.999` 时改用 `(0, 0, 1)` 作为参考，再用 `cross(normalDir, rightDir)` 算出真正的上轴。切换参考轴时朝向可能跳变。

这个分支不能修复所有退化：相机与中心重合，或者参数为 0 且相机正处于物体空间 Y 轴时，待归一化的方向为零，结果未定义。

## 纹理和透明度怎样输出？

片元着色器对主纹理采样后只把 RGB 乘 `_Color.rgb`，输出 Alpha 仍是纹理 Alpha，`_Color.a` 不参与计算。Pass 使用 `Blend SrcAlpha OneMinusSrcAlpha`、`ZWrite Off` 和 `Cull Off`，分别进行透明混合、关闭深度写入并绘制正反面；透明物体之间仍可能受绘制顺序影响。这个源码使用 Built-in 风格的 `ForwardBase` Pass，不应仅凭项目位于 URP 就假定它是 URP 专用写法。

# Chapter 11 · 水面顶点动画与投影

[打开 HTML 交互教程](Chapter11-VertexAnimationWithShadow.html) · [看波浪错开演示](Chapter11-VertexAnimationWithShadow.html#wave) · [看水纹配合实验](Chapter11-VertexAnimationWithShadow.html#uv)

整个 Shader 的核心就做了 4 件事：让点左右摇 → 让各处错开摇成波浪 → 让水纹顺着河面流 → 让阴影跟着一起扭。[参考源码](https://github.com/ding-yan-qing/UnityURPShader/blob/1742a1868a1ae68ec8fcb9b5db553088a3e82ec6/Assets/Shaders/Chapter11/Chapter11-VertexAnimationWIthShadow.shader#L59-L126)

## 1. 一个点为什么会左右摇？

因为每一帧都给顶点的 X 坐标加上一个来回变正负的位移 `offset.x`（Y、Z 位移全设为 0）。

```hlsl
float4 offset;
offset.yzw = float3(0.0, 0.0, 0.0);
offset.x = sin(_Frequency * _Time.y + 坐标项) * _Magnitude;
o.pos = TransformObjectToHClip(v.vertex + offset);
```

`_Time.y` 是经过的秒数，`_Frequency` 控制摇得多快，`_Magnitude` 控制最远摇多远。`sin(...)` 随时间在 `-1` 到 `+1` 之间来回晃，乘振幅后加回原坐标 `v.vertex`，点就会在原位左右往返。

## 2. 为什么扭成波浪，而不是整块平移？

因为 `sin(...)` 里加上了顶点的原始模型坐标：

```hlsl
offset.x = sin(_Frequency * _Time.y
    + v.vertex.x * _InvWaveLength
    + v.vertex.y * _InvWaveLength
    + v.vertex.z * _InvWaveLength) * _Magnitude;
```

同一秒里所有点的时间相同；加上原始坐标后，不同位置的点站在同一条 `sin` 曲线的不同位置。比如手算参数（`_Frequency = π/2`，`_InvWaveLength = π/2`，`_Magnitude = 0.5`）在 **t = 1 秒**：

| 顶点（模型原坐标） | 送入 `sin` 的角度 | `sin` 值 | `offset.x` |
| --- | --- | --- | --- |
| A `(0, 0, 0)` | `π/2 + 0 = π/2` | `+1.00` | `+0.50`（最右） |
| B `(0, 0, 1)` | `π/2 + π/2 = π` | `0.00` | `0.00`（原位） |
| C `(0, 0, 2)` | `π/2 + π = 3π/2` | `-1.00` | `-0.50`（最左） |

同一帧三点位置错开，连起来的河面就弯成 S 形。右边的 `v.vertex.xyz` 只决定“站在正弦波的哪一段”，算出的结果写进 `offset.x`，所以所有点依然只沿 X 轴左右移动。

### 为什么去掉 `v.vertex.y * _InvWaveLength` 看起来没变化？

这里的 `v.vertex.y` 是网格**模型空间**里的原始高度。学习工程的水面预制体引用 `water_fall.fbx`，该 FBX 的 164 个原始顶点 `y` 全部为 0，所以 `0 × _InvWaveLength` 恒为 0，去掉当然没变化（结果基于 FBX 原始顶点数据，尚未从 Unity Editor 读取导入后的 `Mesh.vertices`）。换成有高度起伏的立体网格时，y 项才会生效。[水面预制体](../Assets/Prefabs/Chapter11/Water.prefab#L43)

## 3. 水纹里的 V 从哪来？和顶点摆动怎么配合？

**V 是贴图的纵向坐标（底边 0 → 顶边 1）**，网格每个顶点天生自带一对 `(U, V)` 存在 `v.texcoord` 里。

```hlsl
o.uv = TRANSFORM_TEX(v.texcoord, _MainTex);
o.uv += float2(0.0, _Time.y * _Speed);
```

顶点摆动改变**河道形状**，UV 滚动改变**河面从原图哪里取色**。给 V 加上 `_Time.y * _Speed` 后，河面同一点不断往上读原图，贴图开了 `Repeat` 超过 1 自动绕回 0，肉眼看到水花顺着河面不断往下流。

| 顶点摆动 | UV 滚动 | 看到的效果 |
| --- | --- | --- |
| 关 | 关 | 河道静止，水花静止 |
| 开 | 关 | 河道扭动，水花像画在橡皮布上死死粘着一起变形 |
| 关 | 开 | 河道像直尺不动，水花顺着河面流动 |
| 开 | 开 | 河道左右扭动，同时水花在河面里顺着流动 |

## 4. 阴影为什么不会留在原地穿帮？

画水面（`UniversalForward`）和画阴影（`ShadowCaster`）是两次独立的渲染，两次拿到的都是**原始静止网格**。因此 `ShadowCaster` Pass 里必须用同一套公式再算一遍 `offset.x` 并加到 `v.vertex` 上，阴影才会跟着水面一起扭。

Shader 顶部还加了 `"DisableBatching"="True"`，因为批处理会把多个模型合并成一个网格，导致各自的模型空间坐标 `v.vertex` 丢失，顶点动画会算错。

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

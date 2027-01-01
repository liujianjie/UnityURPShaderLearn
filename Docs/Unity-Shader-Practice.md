# Unity 与 Shader 实践

跨章节可复用的 Unity、URP、ShaderLab 和 HLSL 问答。涉及包内实现的例子以本仓库的 [URP 14.0.12](../Packages/manifest.json) 为准。

<a id="numeric-precision"></a>
## `half4`、`float4` 和旧教程的 `fixed3` 怎么选？

后缀数字是分量个数：`half4` 与 `float4` 都有四个分量，`half3` 与 `fixed3` 都有三个。`float` 是 32 位浮点；`half` 可以用 16 位精度，具体取决于平台和 Unity 的着色器编译设置，改成 `half` 不保证变快。实际用 FP16 时，`10000` 和 `10001` 舍入后可能无法区分。

颜色和单位方向通常可以先试 `half`；世界或裁剪空间位置、需要小偏移的纹理坐标和对误差敏感的计算优先用 `float`。`fixed` 是旧版 Unity 着色器常见的低精度类型，在支持这种精度的旧平台上范围约为 `−2` 到 `2`。迁移到 URP 的 `HLSLPROGRAM` 时，通常先把 `fixed3` 改为 `half3`，再根据效果评估。

参考：[Unity 2022.3：精度类型](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-DataTypesAndPrecision.html)。

<a id="camera-position"></a>
## `_WorldSpaceCameraPos` 从哪里拿到值？

在 URP 14.0.12 的普通单眼渲染中，它是 `UnityInput.hlsl` 声明的 `float3` 全局变量。自定义 Shader 通过 `Core.hlsl → Input.hlsl → UnityInput.hlsl` 拿到声明。URP 准备相机时，从 `camera.transform.position` 取得世界坐标，再在 `ScriptableRenderer.cs` 通过 `cmd.SetGlobalVector` 传给 GPU，因此材质不需要声明同名 `Properties`。

在[第 9 章前向渲染示例](../Assets/Shaders/Chapter9/Chapter9-ForwardRendering.shader)中，`normalize(_WorldSpaceCameraPos - i.worldPos)` 得到从表面点指向相机位置的单位向量。这是透视视线方向的常用写法；如果 Shader 同时支持正交相机，用 URP 的 `GetWorldSpaceNormalizeViewDir` 取得与投影类型一致的方向。

<a id="vertex-clip-position"></a>
## 为什么顶点着色器的 `SV_POSITION` 要写入裁剪坐标？

第 11 章的序列帧 Shader 把 `pos` 声明为 `float4 pos : SV_POSITION`，并在 `vert` 中写入 `TransformObjectToHClip(v.vertex)`。`SV_POSITION` 是 GPU 用来识别绘制位置的系统语义。GPU 根据顶点输出的四分量齐次裁剪坐标裁掉三角形越出视野的部分，将保留下来的每个顶点的 `xyz` 除以各自的 `w` 得到归一化设备坐标（NDC），再映射到视口。 [序列帧 Shader](../Assets/Shaders/Chapter11/Chapter11-ImageSequenceAnimation.shader) · [Direct3D 光栅化阶段](https://learn.microsoft.com/en-us/windows-hardware/drivers/display/rasterizer-block)

URP 14.0.12 的 `SpaceTransforms.hlsl` 用内层 `mul` 先把模型坐标变到世界空间，外层 `mul` 再乘包含视图和投影变换的 `UNITY_MATRIX_VP`，从世界空间到达裁剪空间。

```hlsl
return mul(GetWorldToHClipMatrix(), mul(GetObjectToWorldMatrix(), float4(positionOS, 1.0)));
```

例如固定场景里的一个点，向右平移相机并保持朝向，点的世界坐标保持原值，沿相机右轴的坐标却会减小，所以投影向画面左边移。 [URP 14 顶点变换示例](https://docs.unity3d.com/Packages/com.unity.render-pipelines.universal@14.0/manual/writing-shaders-urp-basic-unlit-structure.html) · [裁剪坐标怎样变成屏幕坐标](Graphics-Fundamentals.md#homogeneous-clip-space)

### 到了 `frag`，`i.pos` 和 `i.uv` 各是什么坐标？

`frag` 读到的 `i.pos.xy` 是当前片元在渲染目标上的像素坐标，`i.pos.z` 是用于深度比较的设备深度。两个阶段共用 `v2f` 的字段声明，但 `vert` 写 `o.pos` 时处理的是一个顶点。GPU 用三个顶点的裁剪坐标确定三角形覆盖了哪些像素，再给每个片元提供它自己的 `i.pos`。[HLSL 的 SV_Position 语义](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-semantics#direct3d-9-vpos-and-direct3d-10-sv_position)

例如在 Direct3D 中，视口铺满一张 `5 × 5` 像素的图，左上角是原点，`x` 向右、`y` 向下。三角形盖住正中央时，中心在 NDC 中的 `xy` 是 `(0, 0)`，映射到图上是从左、从上各数 `5 / 2 = 2.5` 个像素，所以这个片元的 `i.pos.xy` 是 `(2.5, 2.5)`。同一个片元的 `i.uv` 由 GPU 在三个顶点的 `o.uv` 之间插值得到，表示这块表面对应的纹理位置。[Direct3D 视口映射](https://learn.microsoft.com/en-us/windows/win32/direct3d11/d3d10-graphics-programming-guide-rasterizer-stage-getting-started)

如果光照等计算需要在片元阶段读取世界坐标，本章示例可以在 `v2f` 中加上 `float3 positionWS : TEXCOORD1`。`TEXCOORD0` 已传 UV，`TEXCOORD1` 用来传三个世界坐标分量。`vert` 中先求世界坐标，再用它求 `SV_POSITION` 所需的裁剪坐标。

```hlsl
o.positionWS = TransformObjectToWorld(v.vertex.xyz);
o.pos = TransformWorldToHClip(o.positionWS);
```

GPU 在三角形的三个顶点之间插值，`frag(v2f i)` 可通过 `i.positionWS` 读取当前片元的世界坐标。

<a id="fragment-color-output"></a>
## `half4 frag(v2f i) : SV_Target` 中的 `SV_Target` 是什么意思？

`: SV_Target` 给 `frag` 的返回值标记用途，告诉 GPU 把它作为当前片元的颜色，送到这次绘制绑定的第 0 个颜色渲染目标。可以把颜色渲染目标理解成一张接收像素颜色的图。`half4` 指定返回四个分量，这里依次是红、绿、蓝和 Alpha。`SV_Target` 等价于 `SV_Target0`。如果同时向两张图输出颜色，第二张对应 `SV_Target1`。[Unity 2022.3 Shader 语义](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderSemantics.html)

第 11 章的滚动背景 Shader 从两张纹理采样，混合后调整 RGB，最后执行 `return c;`。沿用上一节 `5 × 5` 图像的中央像素，输入的 `i.pos.xy` 是 `(2.5, 2.5)`。假设此处算出的 `c` 是 `half4(1, 0, 0, 1)`，这次调用就给第 0 个目标的中央像素输出红色，Alpha 为 1。[滚动背景 Shader](../Assets/Shaders/Chapter11/Chapter11-ScrollingBackground.shader)

<a id="texcoord-channels"></a>
## 网格 UV 和 `TEXCOORD` 插值通道都是八个吗？

Unity 2022.3 的一个 Mesh 最多存八套 UV，每套为各个顶点保存一组坐标。顶点输入 `a2v` 的 `float2 texcoord : TEXCOORD0` 读取第一套 `UV0`，到 `TEXCOORD7` 读取第八套 `UV7`。各套 UV 由网格按需提供。 [Unity 2022.3 网格顶点数据](https://docs.unity3d.com/2022.3/Documentation/Manual/AnatomyofaMesh.html#uvs)

顶点输出 `v2f` 的 `float2 uv : TEXCOORD0` 则传递 `vert` 写进 `o.uv` 的值。这里的数字是顶点到片元的插值通道编号，数据来自顶点着色器的赋值。同一个 `v2f` 里的 `TEXCOORD1` 也可以用来传上一例计算的 `positionWS`。 [本章序列帧 Shader](../Assets/Shaders/Chapter11/Chapter11-ImageSequenceAnimation.shader) · [Unity 2022.3 Shader 语义](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderSemantics.html)

插值器数量受编译目标和 GPU 限制。Unity 2022.3 默认的 `#pragma target 2.5` 按 8 个插值器编写，`target 3.0` 则要求至少 10 个。 [Unity 2022.3 Shader 编译目标](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompileTargets.html#valid-target-values)

<a id="unpack-normal"></a>
## `UnpackNormal` 怎样把贴图通道还原成法线？

使用 0 到 1 的通道存放有符号的方向分量时，存入的值是 `分量 / 2 + 0.5`，读出时用 `2 × 通道值 − 1` 还原。比如 `0.5` 对应分量 `0`，`0.7` 对应分量 `0.4`。

URP 14.0.12 的 `ShaderLibrary/Packing.hlsl` 有多种分支。RG/AG 分支先用 `2 × (R × A, G) − 1` 还原 `x、y`。RG 布局令 `A = 1`，AG 布局令 `R = 1`。两种布局都只存切线空间的前两个分量，再按 `z = sqrt(1 − saturate(x² + y²))` 恢复朝外的分量，源码还对 `z` 设了极小的下限。RGB 分支对三个通道各做一次 `2c−1`。[Unity 2022.3 的 Packing.hlsl](https://github.com/Unity-Technologies/Graphics/blob/2022.3/staging/Packages/com.unity.render-pipelines.core/ShaderLibrary/Packing.hlsl) · [第 10 章的取样和解码算例](Chapter10-GlassRefraction-3D.html#decode)

两通道布局能补出 `z`，靠的是编码时约定法线长 `1` 且朝向表面外侧。设 `P` 是箭尾，`Q` 是箭头尖，`H` 是 `Q` 垂直到表面的落点。沿表面的 `PH² = x² + y²`，再由直角三角形 `PHQ` 得到 `HQ² = 1 − PH²`。开平方给出 `HQ` 的长度，朝外的约定决定沿 `+N` 取正值。[沿两幅图复算](Chapter10-GlassRefraction-3D.html#decode-foot)

<a id="saturate"></a>
## `saturate` 为什么常出现在灯光点积后？

`saturate(x)` 把数值限制在 `[0, 1]`。在 `saturate(dot(N, L))` 里，若 `N` 是单位表面法线、`L` 是从表面指向灯的单位方向，背光面的点积为负，截成 `0` 后不产生这盏灯的漫反射。它只截断结果，不能代替[归一化法线](Graphics-Fundamentals.md#interpolated-normal)。

<a id="usepass-fallback"></a>
## `UsePass` 和 `FallBack` 有什么区别？

- `UsePass "Universal Render Pipeline/Lit/ShadowCaster"` 把 URP Lit 中名为 `ShadowCaster` 的 Pass 借给当前 `SubShader`。最后一个斜线前是 Shader 声明名，后面是 Pass 的 `Name`。该 Pass 的 `LightMode` 让 URP 在生成阴影贴图时选中它。
- `FallBack` 在没有合适的 `SubShader` 时提供备选 Shader。字符串匹配对方的 `Shader "..."` 声明名。比如 URP 14.0.12 的错误 Shader 声明名是 `Hidden/Universal Render Pipeline/FallbackError`，可在装好的 URP 包内打开 `Shaders/Utils/FallbackError.shader` 核对。

借用 `ShadowCaster` 能让物体参与投影；物体自己是否接收实时阴影，由它的前向 Pass 决定。见[第 9 章阴影问答](Chapter09-Shadow-QA.md#35-问题-2getmainlightshadowcoord-与不传参数有什么区别)中的 `GetMainLight(shadowCoord)` 和衰减字段。

## 旧管线的 Bumped Diffuse / Bumped Specular 需要自己重写成 URP Shader 吗？

看目标是迁移材质效果，还是保留旧 Shader 的具体算法。[书里的 Bumped Diffuse](../Assets/Shaders/Common/BumpedDiffuse.shader) 用法线贴图改变每个像素参与光照计算的法线，输出环境光和漫反射；[Bumped Specular](../Assets/Shaders/Common/BumpedSpecular.shader) 还用同一条法线计算 Blinn–Phong 高光：法线越接近灯光方向与视线方向的半角向量，高光越强。两者都用 Built-in 的 `ForwardBase` / `ForwardAdd` Pass 标签，URP 14.0.12 的常规前向绘制不会按这两个标签执行它们。

常规不透明材质可以改用 [URP Simple Lit](https://docs.unity3d.com/Packages/com.unity.render-pipelines.universal@14.0/manual/simple-lit-shader.html)：把主贴图和染色迁到 Base Map，把法线贴图迁到 Normal Map。Bumped Diffuse 关闭 Specular Highlights；Bumped Specular 开启它，再按原来的 `_Specular` 设置高光颜色。旧 Shader 直接用 `_Gloss` 当高光指数；Simple Lit 从 Smoothness 算指数 `exp2(10 * smoothness + 1)`。如果只想对齐指数，用 `(log2(Gloss) - 1) / 10` 作为常量 Smoothness 的起点，再对照场景调整。

光照结果不保证完全一致；这个版本的 Simple Lit 还共用 Base Map 和 Normal Map 的 UV 缩放和偏移，旧 Shader 则可以分别设置。需要保留特定公式或独立 UV 时，再考虑移植自定义实现。

URP 14.0.12 的材质转换器按 Shader 声明名匹配，内置规则会把 `Legacy Shaders/Bumped Diffuse` 和 `Legacy Shaders/Bumped Specular` 转成 Simple Lit，并迁移 `_MainTex` 和 `_Color`。本项目的两个 Shader 使用 `Unity Shaders Book/Common/` 前缀，不会匹配这些规则；切换后要核对贴图、染色、Tiling/Offset 和高光设置。

<a id="texture2d-sampler-transform-tex"></a>
## `TEXTURE2D`、`SAMPLER` 和 `TRANSFORM_TEX` 各起什么作用？

`TEXTURE2D(_MainTex)` 声明贴图数据本身，`SAMPLER(sampler_MainTex)` 声明读图规则（过滤方式和超出 `0~1` 时的平铺/钳制方式），`TRANSFORM_TEX(v.texcoord, _MainTex)` 把网格原始 UV 套上材质面板里的 Tiling 和 Offset。

在 URP 14.0.12 的 `ShaderLibrary/API/D3D11.hlsl`（以及 Vulkan、Metal 等现代图形 API 的对应文件）中，贴图和采样器是分开的宏；在 `GLES2.hlsl` 等旧平台上则由同一组宏自动退化成 `sampler2D`：

```hlsl
#define TEXTURE2D(textureName)          Texture2D textureName
#define SAMPLER(samplerName)            SamplerState samplerName
#define SAMPLE_TEXTURE2D(textureName, samplerName, coord2) \
    textureName.Sample(samplerName, coord2)
```

把采样器命名为 `sampler` + 贴图属性名（如 `sampler_MainTex`）是 Unity 的绑定约定：Unity 会自动把该贴图导入设置中的 Filter Mode 和 Wrap Mode 赋给它。相比 Built-in 常见的 `sampler2D` + `tex2D`，拆开声明既跨平台，也能让多张贴图共用同一个采样器。贴图和采样器是资源对象，不放进 `CBUFFER_START(UnityPerMaterial)`；对应的 `_MainTex_ST` 是 `float4` 数值，需放在 `CBUFFER` 中。

`TRANSFORM_TEX` 定义在 URP Core 14.0.12 的 `ShaderLibrary/Macros.hlsl`：

```hlsl
#define TRANSFORM_TEX(tex, name) ((tex.xy) * name##_ST.xy + name##_ST.zw)
```

`name##_ST` 中，`xy` 对应材质 Inspector 里该贴图的 **Tiling**（Scale），`zw` 对应 **Offset**（Translation）。例如 Quad 右上角原始 UV 为 `(1, 1)`：材质默认 `Tiling = (1, 1)`、`Offset = (0, 0)` 时结果仍为 `(1, 1)`；改成 `Tiling = (2, 2)`、`Offset = (0.5, 0)` 后，结果变为 `(1, 1) * (2, 2) + (0.5, 0) = (2.5, 2)`。片元阶段拿到光栅化插值后的 `i.uv`，再调用 `SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, i.uv)` 按采样规则取出像素颜色；若省略 `TRANSFORM_TEX`，材质面板上修改 Tiling 和 Offset 将不生效。参考：[第 11 章广告牌 Shader](../Assets/Shaders/Chapter11/Chapter11-Billboard.shader)。

<a id="blit-texelsize-and-vert-case"></a>
## 为什么用了 `Blit.hlsl` 还要自己写 `float4 _BlitTexture_TexelSize;`，且 `#pragma vertex Vert` 区分大小写？

- **为什么必须手写 `float4 _BlitTexture_TexelSize;`**：URP 14.0.12 的 `Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl` 只声明了 `TEXTURE2D_X(_BlitTexture);`，没有预声明 `_BlitTexture_TexelSize`。HLSL 编译器要求任何标识符必须先声明才能使用；而只要你声明了 `<贴图名>_TexelSize`，Unity 引擎在绑定该贴图时就会按命名约定自动填入 `(1/宽, 1/高, 宽, 高)`。
- **为什么它要写在 `CBUFFER_START(UnityPerMaterial)` 外面**：`UnityPerMaterial` 缓冲区只存放材质 `Properties` 里按材质球序列化的参数（供 SRP Batcher 使用）。`_BlitTexture` 不是材质面板属性，而是 `Blitter.BlitCameraTexture` 每帧通过 `MaterialPropertyBlock` 临时传进来的屏幕贴图，因此 `_BlitTexture_TexelSize` 需声明在 `CBUFFER` 外面（URP 14.0.12 官方 `PostProcessing/Bloom.shader` 第 15 行也是如此）。
- **为什么 `#pragma vertex Vert` 不能写成 `vert`**：指令格式是 `#pragma <阶段关键字> <入口函数名>`。关键字 `vertex` 固定全小写；后面的 `Vert` 是 HLSL 函数名，**HLSL 严格区分大小写**。借用 `Blit.hlsl` 第 43 行现成的 `Varyings Vert(Attributes input)` 时，函数名首字母就是大写的 `Vert`，写成小写 `vert` 会因找不到同名函数而编译报错。

<a id="stereo-eye-index-and-texture2d-x"></a>
## 后处理 Shader 里的 `UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX` 和 `SAMPLE_TEXTURE2D_X` 是干什么的？

这是一对**专门兼容 VR / XR 单通道立体渲染（Single-Pass Instanced）**的配套宏，在普通 PC / 手机项目里编译后退化为零开销的普通 2D 采样：

- **为什么有 `SAMPLE_TEXTURE2D_X`（带 `_X`）**：在普通屏幕渲染里，相机颜色图是普通 `Texture2D`；但在 VR 单通道立体渲染里，左眼和右眼画面存在同一张 `Texture2DArray` 的第 `0` 层和第 `1` 层。`TEXTURE2D_X` / `SAMPLE_TEXTURE2D_X` 会根据平台编译条件自动展开——普通项目展开成 `SAMPLE_TEXTURE2D`，VR 项目展开成按当前眼睛索引切片采样的 `SAMPLE_TEXTURE2D_ARRAY`。
- **为什么片元开头要写 `UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input)`**：顶点着色器 `Blit.hlsl` 的 `Vert` 把当前正在画哪只眼的索引塞进了 `Varyings input`；片元着色器开头调用这个宏，把眼睛索引恢复到片元阶段的全局宏变量 `unity_StereoEyeIndex` 里，紧随其后的 `SAMPLE_TEXTURE2D_X` 才能采到正确那只眼的画面。非 VR 模式下这行宏会展开为空语句。

<a id="blitter-blit-camera-texture"></a>
## `Blitter.BlitCameraTexture` 是干什么的？怎么和 Shader 联动、谁传给谁？

`Blitter.BlitCameraTexture` 的作用是**向 `CommandBuffer` 录一条全屏绘制指令**：把一张“源贴图”经由指定 Shader 处理后，画到一张“目标贴图”上（不传材质时使用 URP 内置拷贝 Shader，做原样整张复制）。

对照 URP Core 14.0.12 `Runtime/Utilities/Blitter.cs`（L397–L403、L258–L263），调用 `Blitter.BlitCameraTexture(cmd, source, destination, loadAction, storeAction, material, pass)` 时内部固定完成 3 步接线：

1. **绑定输出画布（`destination` → `SV_Target` / `Blend`）**：调用 `CoreUtils.SetRenderTarget(cmd, destination, loadAction, storeAction, ...)`，把第 3 个参数设成 GPU 当前渲染目标。因此 Shader 里片元函数的 `: SV_Target` 返回值和硬件 `Blend` 读取的旧值 `Dst`，全部自动对应到 `destination`。
2. **绑定输入源图（`source` → `_BlitTexture`）**：调用 `s_PropertyBlock.SetTexture("_BlitTexture", source)`，把第 2 个参数强行绑到固定名字 `_BlitTexture`（同时设置 [`_BlitScaleBias`](#blit-scale-bias) 处理视口缩放）。因此 Shader 引入 `Blit.hlsl` 后直接采样 `_BlitTexture` 就能读到 `source`，不需要自己传材质贴图属性。
3. **画全屏三角形触发指定 Pass（`material` + `pass` → `Vert` + `Frag`）**：调用 `DrawTriangle(cmd, material, pass)` 画一个铺满目标画布的大三角形，按 `pass` 下标（从 `0` 开始）选中 Shader 中对应的 `Pass` 块，由 `Blit.hlsl` 的 `Vert` 生成全屏 `0~1` UV，驱动片元着色器跑遍每一个像素。

至于自定义的数值参数（如模糊强度 `_Chapter12MotionBlurAmount`），则由 C# 在调用 `BlitCameraTexture` 前用 `cmd.SetGlobalFloat(...)` 写进命令流，由 Shader 里的同名全局变量接收。

<a id="blit-scale-bias"></a>
## `_BlitScaleBias`（尤其是 `.xy`）是什么？从哪来、为什么会小于 1？

**`_BlitScaleBias` 是 URP `Blit.hlsl` 预声明的一个 `float4(scaleX, scaleY, biasX, biasY)` 缩放偏移向量，用来告诉 Shader“当前有效画面实际占整张 `_BlitTexture` 显存贴图的哪一块”。** 它和 `_BlitTexture` 一样，**不需要你在自己的 Shader 里声明，也不需要在 C# 里手动传值**。

1. **4 个分量分别是什么**：
   - **`.xy`（Scale，缩放比例）**：有效画面在宽、高方向上各占整张 `_BlitTexture` 显存贴图的比例（范围通常在 `(0, 1]`）。没有动态缩放时就是 `(1, 1)`，即整张贴图都画满了。
   - **`.zw`（Bias，起始偏移）**：有效画面左下角/起点的 UV 偏移。调用常规 `Blitter.BlitCameraTexture` 时自动为 `(0, 0)`；只有调用显式传入 `Vector4 scaleBias` 的重载（如裁切子区域）时才可能非零。
2. **谁声明、谁赋值（URP Core 14.0.12 源码）**：
   - **声明与顶点使用**（`Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl` L13、L58）：
     ```hlsl
     uniform float4 _BlitScaleBias;
     // Vert() 内部：
     output.texcoord = uv * _BlitScaleBias.xy + _BlitScaleBias.zw;
     ```
   - **自动赋值**（`Runtime/Utilities/Blitter.cs` L377–383、L258–263）：
     ```csharp
     Vector2 viewportScale = source.useScaling
         ? new Vector2(source.rtHandleProperties.rtHandleScale.x, source.rtHandleProperties.rtHandleScale.y)
         : Vector2.one;
     BlitTexture(cmd, source, viewportScale, material, pass); // Vector2 隐式转 Vector4，.zw 自动补 0
     ```
3. **为什么 `.xy` 会小于 1（为什么显存里有留白）**：
   - URP 的 `RTHandle` 为避免在**拖动 Game 窗口大小、开启 Dynamic Resolution（动态分辨率）、调整 Render Scale 或切换相机尺寸**时反复销毁重建 GPU 显存，采用“**只扩不缩**”策略。
   - 例如显存池先按 `1920×1080` 开了一张贴图，后来窗口缩成 `1498×842`（约 `78%`）：URP 不会重新分配小贴图，而是继续复用 `1920×1080` 的大贴图，只把画面画在 `[0, 0.78] × [0, 0.78]` 内，`u > 0.78` 或 `v > 0.78` 的区域是未使用的留白（可能是黑色 `(0, 0, 0)` 或旧帧残留）。此时 `_BlitScaleBias = (0.78, 0.78, 0, 0)`。
4. **写后处理 Shader 时的两条直接推论**：
   - **速度/偏移向量只乘 `.xy`，不加 `.zw`**：`viewportUV` 与 `velocity` 都在整屏 `[0, 1]` 尺子上，而 `input.texcoord` 已被 `Vert()` 缩进了 `[0, .xy]`。偏移量是“差值向量”，只受缩放影响不受平移影响（例：`.xy = 0.78` 时，全屏速度 `0.10` 对应贴图位移 `0.10 × 0.78 = 0.078`）。
   - **采样越界必须手动 `clamp(..., 0, _BlitScaleBias.xy)`**：采样器 `sampler_LinearClamp` 只知道整张贴图的 `[0, 1]` 外框，不知道 `0.78` 才是有效画面边界；不手动钳制就会踩进留白黑边。

<a id="urp-pass-order-and-depth-normals"></a>
## URP 里多个 Pass 按书写顺序执行吗？`DepthOnly` 和 `DepthNormals` 是干什么的？

- **不是按 `Pass 1 → Pass 5` 或 `Pass 5 → Pass 1` 的书写顺序依次跑。** URP 每一帧按固定的渲染阶段推进，并在每个阶段通过 `LightMode` 标签“点名”执行匹配的 Pass（见 URP 14.0.12 `UniversalRenderer.cs` L236、L244–L245、L283 与 `DrawObjectsPass.cs` L133）：
  1. **`BeforeRenderingShadows`**：点名 `"LightMode" = "ShadowCaster"`，先渲染主光/附加光阴影贴图。
  2. **`BeforeRenderingPrePasses`**：按功能需求在 `DepthNormals` 与 `DepthOnly` 之间**互斥二选一**（`UniversalRenderer.cs` L1036–L1045）；如果本帧既没人要法线也没人要深度预写，两个都不跑。
  3. **`BeforeRenderingOpaques`**：`DrawObjectsPass` 按白名单 `{"SRPDefaultUnlit", "UniversalForward", "UniversalForwardOnly"}` 绘制不透明物体的可见画面。
- **`DepthOnly`（只写深度）**：在没人需要法线图、但有效果需要深度预写（如深度雾、基于深度的运动模糊等需要 `_CameraDepthTexture`）时执行，把深度写入 `_CameraDepthTexture`（`ColorMask R`）。
- **`DepthNormals`（同时写深度与法线）**：当本帧有功能申请了屏幕法线（如项目开启的 SSAO 或 Chapter 13.4 边缘检测）时执行，一次同时填好 `_CameraDepthTexture` 和 `_CameraNormalsTexture`（世界空间法线）。若自定义 Shader 漏写了它们，该物体在对应后处理中就会缺少深度或法线（在法线图里表现为全黑 `(0, 0, 0)`）。

- **同阶段两个前台 Pass（`SRPDefaultUnlit` + `UniversalForward`）的顺序与深度安全**：`DrawObjectsPass` 白名单按 `["SRPDefaultUnlit", "UniversalForward", "UniversalForwardOnly"]` 顺序注册（`DrawObjectsPass.cs` L133），每个 `LightMode` 只取同物体第一个匹配 Pass（所以不能把描边和主体都写成 `UniversalForward`）；且两者均开启 `ZWrite On` + `ZTest LEqual`，即便受合批排序影响先后互换，更近的正面依然会挡住中间黑壳、只在轮廓外圈露出黑边。
- **为何内联 `ShadowCaster / DepthOnly / DepthNormals` 而不用 `UsePass`**：URP 的 **SRP Batcher** 要求同一 Shader 的所有 Pass 共享布局完全一致的 `CBUFFER_START(UnityPerMaterial)`；用 `UsePass` 借用 `URP/Lit` 或其他 Shader 的 Pass 会因 `CBUFFER` 布局不一致导致整份材质退出 SRP Batcher。

以 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader) 和 [Chapter14-Hatching.shader](../Assets/Shaders/Chapter14/Chapter14-Hatching.shader) 为例（两者 5 个 Pass 结构一致），在当前仓库开启 SSAO 的 `URP-HighFidelity-Renderer.asset` 下，一帧内的实际执行顺序都是：**`Pass 3 (ShadowCaster) → Pass 5 (DepthNormals) → Pass 1 (Outline) & Pass 2 (ForwardLit)`**，`Pass 4 (DepthOnly)` 会被跳过。

```csharp
// URP 14.0.12 UniversalRenderer.cs L1005-L1007、L1036-L1045（节选核心分支）
if (requiresDepthPrepass)
{
    if (renderPassInputs.requiresNormalsTexture)
        EnqueuePass(m_DepthNormalPrepass); // 点名 LightMode = "DepthNormals"
    else if (this.renderingModeActual != RenderingMode.Deferred)
        EnqueuePass(m_DepthPrepass);       // 点名 LightMode = "DepthOnly"
}
```

<a id="sample-sh"></a>
## `SampleSH(normalWS)` 是干什么的？和第 9 章直接读 `unity_SHAr.w` 有什么区别？

`SampleSH(normalWS)` 是 URP 14 获取**环境光（天空盒 / 环境颜色 / 附近 Light Probe 漫反射）**的标准函数。Unity 在 CPU 端把四面八方的环境漫反射压成 7 组 `unity_SH*` 球谐系数（Spherical Harmonics，简称 SH）传给 GPU；`SampleSH` 按表面法线 `normalWS` 的朝向对 3 阶球谐（L0 + L1 + L2）完整求值并防负值，让朝上的面偏天色、朝下的面偏地色。

相比之下，[第 9 章前向渲染示例](../Assets/Shaders/Chapter9/Chapter9-ForwardRendering.shader#L63) 里直接读 `half3(unity_SHAr.w, unity_SHAg.w, unity_SHAb.w)` 只取了球谐系数里的常数底色项（近似 L0），所有朝向拿到的是同一个平色，没有天光/地光的方向层次。

```hlsl
// URP 14.0.12 ShaderLibrary/GlobalIllumination.hlsl L21-L34
half3 SampleSH(half3 normalWS)
{
    // LPPV is not supported in Ligthweight Pipeline
    real4 SHCoefficients[7];
    SHCoefficients[0] = unity_SHAr;
    SHCoefficients[1] = unity_SHAg;
    SHCoefficients[2] = unity_SHAb;
    SHCoefficients[3] = unity_SHBr;
    SHCoefficients[4] = unity_SHBg;
    SHCoefficients[5] = unity_SHBb;
    SHCoefficients[6] = unity_SHC;

    return max(half3(0, 0, 0), SampleSH9(SHCoefficients, normalWS));
}
```

使用时通常再乘以物体固有色 `albedo`（如 [Chapter14-ToonShading.shader](../Assets/Shaders/Chapter14/Chapter14-ToonShading.shader#L169) 的 `half3 ambient = SampleSH(normalWS) * albedo;`），把“照到表面的环境光色”滤成物体在该光照下的基础底亮，避免背光面变成死黑。

<a id="pragma-multi-compile-shadows"></a>
## `#pragma multi_compile` 主光阴影与软阴影这两行是干嘛的？为什么漏写就收不到阴影？

```hlsl
#pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
#pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
```

1. **为什么要用 `#pragma multi_compile`**：GPU 不适合在每个像素里跑大量动态分支 `if`。`multi_compile` 让 Unity 在编译期把不同阴影开关提前编成多份 Shader 变体（这两行组合为 `4 × 5 = 20` 个片元变体），运行时按 URP Asset 和灯光设置直接选用对应变体执行。
2. **开头单独的 `_` 是什么**：代表“关闭该组所有宏的默认档”。第 1 行的 `_` 表示无主光阴影，第 2 行的 `_` 表示硬阴影（单次采样、不做软阴影滤波）。
3. **两行各管什么**：
   - 第 1 行（主光阴影模式，4 档）：`_`（关）/ `_MAIN_LIGHT_SHADOWS`（普通阴影贴图）/ `_MAIN_LIGHT_SHADOWS_CASCADE`（级联阴影）/ `_MAIN_LIGHT_SHADOWS_SCREEN`（屏幕空间阴影），决定怎么算阴影坐标、怎么采样。
   - 第 2 行（软阴影滤波，5 档）：`_`（硬阴影）/ `_SHADOWS_SOFT`（旧通用软阴影）/ `_LOW` / `_MEDIUM` / `_HIGH`（各质量档位 PCF 滤波）。因软阴影只影响片元采样、不影响顶点阶段，故加 `_fragment` 后缀避免重复编译顶点着色器。
4. **为什么漏写第 1 行就完全收不到实时阴影（URP 14.0.12 `Shadows.hlsl` L13–L15、L335–L345）**：

```hlsl
// Shadows.hlsl L13-L15：必须命中第 1 行三个宏之一，才会定义 MAIN_LIGHT_CALCULATE_SHADOWS
#if defined(_MAIN_LIGHT_SHADOWS) || defined(_MAIN_LIGHT_SHADOWS_CASCADE) || defined(_MAIN_LIGHT_SHADOWS_SCREEN)
    #define MAIN_LIGHT_CALCULATE_SHADOWS
#endif

// Shadows.hlsl L335-L345：未定义时直接返回 1.0，不采样阴影贴图
half MainLightRealtimeShadow(float4 shadowCoord)
{
    #if !defined(MAIN_LIGHT_CALCULATE_SHADOWS)
        return half(1.0);
    #elif defined(_MAIN_LIGHT_SHADOWS_SCREEN) && !defined(_SURFACE_TYPE_TRANSPARENT)
        return SampleScreenSpaceShadowmap(shadowCoord);
    #else
        ...
        return SampleShadowmap(...);
    #endif
}
```

如果漏写第 1 行，`GetMainLight(shadowCoord)` 调用的 `MainLightRealtimeShadow` 会永远返回 `1.0`（全亮），物体即使写了阴影采样代码也收不到任何实时阴影。

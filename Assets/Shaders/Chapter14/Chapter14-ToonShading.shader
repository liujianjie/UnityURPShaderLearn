Shader "Unity Shaders Book/Chapter 14/Toon Shading"
{
    Properties
    {
        _Color ("Color Tint", Color) = (1, 1, 1, 1)
        _MainTex ("Main Tex", 2D) = "white" {}
        // [NoScaleOffset] 隐藏材质面板的 Tiling/Offset：1D 色卡靠 diff 精确查 0~1，改缩放/偏移会查错色阶。
        [NoScaleOffset] _Ramp ("Ramp Texture", 2D) = "white" {}
        _Outline ("Outline", Range(0, 1)) = 0.1
        _OutlineColor ("Outline Color", Color) = (0, 0, 0, 1)
        _Specular ("Specular", Color) = (1, 1, 1, 1)
        // 高光白片大小；拖到 0 时完全关闭高光。
        _SpecularScale ("Specular Scale", Range(0, 0.1)) = 0.01
    }

    SubShader
    {
        Tags
        {
            "RenderPipeline" = "UniversalPipeline"
            "RenderType" = "Opaque"
            "Queue" = "Geometry"
        }

        // 公共代码段：会被下方 5 个 Pass 的 HLSLPROGRAM 自动拼到开头，避免重复声明。
        HLSLINCLUDE
        // Core.hlsl 提供基础矩阵、空间变换宏与采样宏；Lighting.hlsl 提供 GetMainLight、SampleSH 等光照函数。
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

        // SRP Batcher 硬约束：同一 Shader 的全部 Pass 必须看到布局完全一致的 UnityPerMaterial 常量块。
        // 因此下面手写内联 ShadowCaster / DepthOnly / DepthNormals，而不使用 UsePass "Universal Render Pipeline/Lit/..."
        // （Lit 的 Pass 引入了 LitInput.hlsl 自身的 CBUFFER，混用会直接让整个 Shader 退出 SRP Batcher）。
        CBUFFER_START(UnityPerMaterial)
            half4 _Color;
            // 供 TRANSFORM_TEX 读取主贴图的 Tiling(.xy) 与 Offset(.zw)；_Ramp 用 diff 直接查表，不需要 _ST。
            float4 _MainTex_ST;
            float _Outline;
            half4 _OutlineColor;
            half4 _Specular;
            half _SpecularScale;
        CBUFFER_END

        TEXTURE2D(_MainTex); SAMPLER(sampler_MainTex);
        // _Ramp 的纹理导入设置必须为 Clamp：若误用 Repeat，diff = 1.0 最亮处会绕回 u = 0.0 采到最暗色块。
        TEXTURE2D(_Ramp);    SAMPLER(sampler_Ramp);
        ENDHLSL

        // =========================================================================
        // 5 个 Pass 总览（书写序 ≠ 执行序：把核心画面放前面方便阅读，URP 按 LightMode 分阶段点名）
        // - 为什么是 5 个：前台 2 个画最终画面（黑描边需 Cull Front，卡通主体光照需 Cull Back，无法合并）
        //                  + 后台 3 个给管线供料（阴影图 / 纯深度图 / 深度+法线图，内联共用 UnityPerMaterial 保 SRP Batcher）。
        // - 一帧真实执行顺序：
        //   阶段 1 (BeforeRenderingShadows)   -> ShadowCaster（最先跑，先算阴影贴图供阶段 3 采样）
        //   阶段 2 (BeforeRenderingPrePasses) -> DepthNormals 与 DepthOnly 互斥二选一
        //                                        （开 SSAO/法线边缘检测跑 DepthNormals 并跳过 DepthOnly；只要深度才跑 DepthOnly；都不要则全跳过）
        //   阶段 3 (BeforeRenderingOpaques)   -> Outline (SRPDefaultUnlit) & ForwardLit (UniversalForward)
        //                                        （均开 ZWrite On + ZTest LEqual，谁先画都会由更近的正面挡住中间黑壳、只露外圈黑边）
        // =========================================================================

        // [阶段 3 · 前台画面 1/2] 背面法线外扩轮廓线
        // URP 14 的 DrawObjectsPass 白名单只执行 SRPDefaultUnlit / UniversalForward / UniversalForwardOnly；
        // 不能与下方主体 Pass 同写 UniversalForward，否则第二个会被忽略，故描边挂在 SRPDefaultUnlit 上免写 RendererFeature。
        Pass
        {
            Name "Outline"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            // 只画背面并正常写深度：离相机更近的正面会盖住中间黑壳，只在轮廓外圈露出一圈黑边。
            Cull Front
            ZWrite On
            ZTest LEqual

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex OutlineVert
            #pragma fragment OutlineFrag

            struct OutlineAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
            };

            struct OutlineVaryings
            {
                float4 positionCS : SV_POSITION;
            };

            OutlineVaryings OutlineVert(OutlineAttributes input)
            {
                OutlineVaryings output;
                float3 posWS = TransformObjectToWorld(input.positionOS.xyz);
                // 转到观察空间（以相机为原点、相机恒朝 -Z 看），方便沿屏幕左右外扩并压低 z 值。
                float3 posVS = TransformWorldToView(posWS);

                // TransformObjectToWorldNormal 在非均匀缩放下自动使用逆转置矩阵，防止法线歪斜。
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);
                // 方向向量转观察空间（只旋转不平移）；第 2 参数 true 表示顺便归一化为单位长度。
                float3 normalVS = TransformWorldToViewDir(normalWS, true);

                // 观察空间相机恒朝 -Z 看，强压 normalVS.z = -0.5 再归一化，防止凹槽/平滑法线略微翘向相机的背面外扩后戳破正面
                // （如正面 z = -4.000，背面 z = -4.050、normalVS.z = +0.6、_Outline = 0.20 时，不压 z 会前冲到 -3.930 盖住正面）。
                normalVS.z = -0.5;
                posVS += normalize(normalVS) * _Outline;

                // 从观察空间乘投影矩阵到裁剪空间（等价 Built-in 的 mul(UNITY_MATRIX_P, posVS)）。
                output.positionCS = TransformWViewToHClip(posVS);
                return output;
            }

            half4 OutlineFrag(OutlineVaryings input) : SV_Target
            {
                return half4(_OutlineColor.rgb, 1.0h);
            }
            ENDHLSL
        }

        // [阶段 3 · 前台画面 2/2] 卡通主体光照（半兰伯特 + 1D Ramp 色卡 + 自适应抗锯齿硬边高光）
        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Back
            ZWrite On
            ZTest LEqual

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex ForwardVert
            #pragma fragment ForwardFrag
            // 编译主光阴影与软阴影各档位变体（无阴影 / 普通 / 级联 / 屏幕空间阴影）；
            // 缺少这两行时，GetMainLight(shadowCoord) 里的 shadowAttenuation 恒为 1，物体收不到实时阴影。
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH

            struct ForwardAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float2 uv         : TEXCOORD0;
            };

            struct ForwardVaryings
            {
                float4 positionCS : SV_POSITION;
                float2 uv         : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float3 positionWS : TEXCOORD2;
            };

            ForwardVaryings ForwardVert(ForwardAttributes input)
            {
                ForwardVaryings output;
                // URP 打包工具函数：一次算出世界/观察/裁剪空间位置，避免重复乘矩阵。
                VertexPositionInputs posInputs = GetVertexPositionInputs(input.positionOS.xyz);
                output.positionCS = posInputs.positionCS;
                output.positionWS = posInputs.positionWS;
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.uv = TRANSFORM_TEX(input.uv, _MainTex);
                return output;
            }

            half4 ForwardFrag(ForwardVaryings input) : SV_Target
            {
                // 三角形内插值会让法线长度变短，片元里须重新归一化；
                // URP 封装版通常等价 normalize，特定法线贴图压缩宏下自动换 SafeNormalize 防零向量出 NaN。
                half3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                // 把世界坐标转成主光阴影贴图的采样坐标，再取出含 shadowAttenuation（0 全暗 / 1 全亮）的主光数据。
                float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
                Light mainLight = GetMainLight(shadowCoord);

                half3 lightDirWS = normalize(mainLight.direction);
                // 返回“表面指向相机”的单位视线方向，自动兼容透视相机和正交相机。
                half3 viewDirWS = GetWorldSpaceNormalizeViewDir(input.positionWS);
                half3 halfDirWS = normalize(lightDirWS + viewDirWS);

                half3 albedo = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, input.uv).rgb * _Color.rgb;
                // SampleSH：采样球谐光照（Spherical Harmonics，简称 SH），即 URP 取环境光（天空盒/环境色/Light Probe）的标准函数。
                // Unity 把四面八方的环境光压成 7 组 unity_SH* 系数传给 GPU；SampleSH 按法线朝向插值取出环境光色
                // （朝上偏天色、朝下偏地色，内部已 max(0, ...) 防负值），比只读 unity_SHAr/g/b.w 更有方向层次；乘 albedo 给背光处托底。
                half3 ambient = SampleSH(normalWS) * albedo;

                // atten 为主光距离衰减与阴影遮挡的总系数（平行光距离衰减为 1，受影处 shadowAttenuation 跌向 0）。
                half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;
                // 半兰伯特把 dot(N, L) 从 [-1, 1] 映射到 [0, 1]，再乘衰减查色卡，避免整个背光面挤进 0 变成死黑。
                half diff = (dot(normalWS, lightDirWS) * 0.5h + 0.5h) * atten;
                // 以 diff 为横坐标查 1D 色卡（纵坐标固定取贴图中线 0.5）。
                half3 ramp = SAMPLE_TEXTURE2D(_Ramp, sampler_Ramp, float2(diff, 0.5)).rgb;
                half3 diffuse = mainLight.color * albedo * ramp;

                // spec = dot(N, H)，越接近 1 越靠近高光中心；截取 spec > 1 - _SpecularScale 移项得 spec + _SpecularScale - 1 > 0。
                // fwidth(spec) 是 GPU 在 2x2 相邻像素间算出的变化跨度（|ddx|+|ddy|），用来把柔边宽度锁在约 4 像素，拉近拉远都不锯齿。
                // spec 与 fwidth 升至 float 并用 1e-5 兜底，防止移动端 half 量化导致高光边缘抖动闪烁或平坦区除零。
                // step(0.0001, _SpecularScale) 用于归零保护：当 _SpecularScale = 0 时中心 specOffset 恰好为 0，
                // smoothstep(-w, w, 0) 会返回 0.5 留下一颗关不掉的半亮残点。
                float spec = dot(normalWS, halfDirWS);
                float w = max(fwidth(spec) * 2.0, 1e-5);
                half specMask = (half)(smoothstep(-w, w, spec + _SpecularScale - 1.0) * step(0.0001, _SpecularScale));
                half3 specular = _Specular.rgb * specMask;

                return half4(ambient + diffuse + specular, 1.0h);
            }
            ENDHLSL
        }

        // [阶段 1 · 后台阴影] 主光/附加光实时阴影投射（每帧最先执行，为阶段 3 准备阴影贴图；内联以保 SRP Batcher）
        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            Cull Back
            ZWrite On
            ZTest LEqual
            // 阴影贴图只记录深度，关闭颜色写入省显存带宽。
            ColorMask 0

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex ShadowVert
            #pragma fragment ShadowFrag
            // 区分平行光（用固定方向 _LightDirection）与点光源/聚光灯（用 _LightPosition - positionWS 算光向）。
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW

            // 提供下方 ApplyShadowBias() 与引擎写入的 _ShadowBias。
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

            // URP 在绘制阴影贴图前由 C#（ShadowUtils.SetupShadowCasterConstantBuffer）写入的全局变量，
            // 绝不能放进 UnityPerMaterial CBUFFER，否则会被当成材质常量覆盖或破坏 SRP Batcher。
            float3 _LightDirection;
            float3 _LightPosition;

            struct ShadowAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
            };

            struct ShadowVaryings
            {
                float4 positionCS : SV_POSITION;
            };

            ShadowVaryings ShadowVert(ShadowAttributes input)
            {
                ShadowVaryings output;
                float3 positionWS = TransformObjectToWorld(input.positionOS.xyz);
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);

                #if _CASTING_PUNCTUAL_LIGHT_SHADOW
                    float3 lightDirectionWS = normalize(_LightPosition - positionWS);
                #else
                    float3 lightDirectionWS = _LightDirection;
                #endif

                // 沿光向与法线微调顶点位置（对应灯光 Depth/Normal Bias），防自遮挡产生条纹状阴影暗疮（Shadow Acne）。
                float4 positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, lightDirectionWS));

                // 阴影偏移若把顶点推过近裁剪面会被裁掉导致阴影破洞，因此钳回近平面。
                // DX11/Vulkan/Metal（UNITY_REVERSED_Z）近平面深度更大（1），用 min 钳回；OpenGL 等近平面更小（-1 或 0），用 max。
                #if UNITY_REVERSED_Z
                    positionCS.z = min(positionCS.z, positionCS.w * UNITY_NEAR_CLIP_VALUE);
                #else
                    positionCS.z = max(positionCS.z, positionCS.w * UNITY_NEAR_CLIP_VALUE);
                #endif

                output.positionCS = positionCS;
                return output;
            }

            half4 ShadowFrag(ShadowVaryings input) : SV_Target
            {
                return 0;
            }
            ENDHLSL
        }

        // [阶段 2 · 后台预处理 · 与 DepthNormals 互斥] 深度预写 Pass（仅需 _CameraDepthTexture 时执行；开启 SSAO 等法线需求时被跳过）
        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Back
            ZWrite On
            // 只把深度写进目标贴图 R 通道（同时 ZWrite On 写硬件深度缓冲），屏蔽 GBA 省带宽。
            ColorMask R

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex DepthOnlyVert
            #pragma fragment DepthOnlyFrag

            struct DepthOnlyAttributes
            {
                float4 positionOS : POSITION;
            };

            struct DepthOnlyVaryings
            {
                float4 positionCS : SV_POSITION;
            };

            DepthOnlyVaryings DepthOnlyVert(DepthOnlyAttributes input)
            {
                DepthOnlyVaryings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                return output;
            }

            half DepthOnlyFrag(DepthOnlyVaryings input) : SV_Target
            {
                // 片元阶段 SV_POSITION.z 已是光栅化插值后的硬件设备深度值。
                return input.positionCS.z;
            }
            ENDHLSL
        }

        // [阶段 2 · 后台预处理 · 与 DepthOnly 互斥] 法线与深度 Pass（一次同时写 _CameraDepthTexture 与 _CameraNormalsTexture，供 SSAO 与 Chapter 13.4 边缘检测）
        Pass
        {
            Name "DepthNormals"
            Tags { "LightMode" = "DepthNormals" }
            Cull Back
            ZWrite On

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex DepthNormalsVert
            #pragma fragment DepthNormalsFrag
            // URP 在延迟管线或精简法线存储时启用该变体，要求把 3D 法线做八面体压缩后写入。
            #pragma multi_compile_fragment _ _GBUFFER_NORMALS_OCT

            struct DepthNormalsAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
            };

            struct DepthNormalsVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 normalWS   : TEXCOORD0;
            };

            DepthNormalsVaryings DepthNormalsVert(DepthNormalsAttributes input)
            {
                DepthNormalsVaryings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                return output;
            }

            half4 DepthNormalsFrag(DepthNormalsVaryings input) : SV_Target
            {
                // 与 URP 14 DepthNormalsPass.hlsl 保持一致：延迟管线八面体压缩变体下须先编码再写入，
                // 否则 SampleSceneNormals() 解包后会得到错误的法线方向。
                #if defined(_GBUFFER_NORMALS_OCT)
                    float3 normalWS = normalize(input.normalWS);
                    // 把 3D 单位法线投影到八面体再展开成 2D 坐标 [-1, 1]（3 个分量压成 2 个分量）。
                    float2 octNormalWS = PackNormalOctQuadEncode(normalWS);
                    // 映射到颜色纹理可存的 [0, 1] 区间。
                    float2 remappedOctNormalWS = saturate(octNormalWS * 0.5 + 0.5);
                    // 把两个 12-bit 数拆塞进 3 个 8-bit RGB 通道（高 8 位放 R/G，各自低 4 位拼进 B），供下游高精度还原。
                    half3 packedNormalWS = PackFloat2To888(remappedOctNormalWS);
                    return half4(packedNormalWS, 0.0h);
                #else
                    // 未压缩分支：直接把归一化后的世界空间法线 xyz 写入 RGB。
                    float3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                    return half4(normalWS, 0.0h);
                #endif
            }
            ENDHLSL
        }
    }

    // 所有 SubShader 都不兼容当前平台/管线时，回退到 URP 的粉红报错 Shader。
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}

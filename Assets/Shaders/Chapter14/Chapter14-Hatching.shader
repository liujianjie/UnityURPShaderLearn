Shader "Unity Shaders Book/Chapter 14/Hatching"
{
    Properties
    {
        _Color ("Color Tint", Color) = (1, 1, 1, 1)
        _TileFactor ("Tile Factor", Float) = 1
        _Outline ("Outline", Range(0, 1)) = 0.1
        _OutlineColor ("Outline Color", Color) = (0, 0, 0, 1)
        // 6 张素描纹理（TAM），从最疏（亮部）到最密（暗部）；平铺统一由 _TileFactor 控制。
        [NoScaleOffset] _Hatch0 ("Hatch 0", 2D) = "white" {}
        [NoScaleOffset] _Hatch1 ("Hatch 1", 2D) = "white" {}
        [NoScaleOffset] _Hatch2 ("Hatch 2", 2D) = "white" {}
        [NoScaleOffset] _Hatch3 ("Hatch 3", 2D) = "white" {}
        [NoScaleOffset] _Hatch4 ("Hatch 4", 2D) = "white" {}
        [NoScaleOffset] _Hatch5 ("Hatch 5", 2D) = "white" {}
    }

    SubShader
    {
        Tags
        {
            "RenderPipeline" = "UniversalPipeline"
            "RenderType" = "Opaque"
            "Queue" = "Geometry"
        }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

        // SRP Batcher 硬约束：同一 Shader 的全部 Pass 必须看到布局完全一致的 UnityPerMaterial 常量块。
        // 因此下面手写内联 Outline / ShadowCaster / DepthOnly / DepthNormals，而不使用 UsePass
        // （原书 UsePass 复用 Toon Shading 的 OUTLINE 会因两个 Shader 的 CBUFFER 布局不同而退出 SRP Batcher）。
        CBUFFER_START(UnityPerMaterial)
            half4 _Color;
            float _TileFactor;
            float _Outline;
            half4 _OutlineColor;
        CBUFFER_END

        // _Hatch0..5 的纹理导入设置必须保持 Repeat（wrapMode: 0），与 14.1 的 _Ramp（Clamp）相反：
        // UV 会乘以 _TileFactor（如 HatchingMat 为 8），若误用 Clamp 会在 1.0 外拉丝失效。
        TEXTURE2D(_Hatch0); SAMPLER(sampler_Hatch0);
        TEXTURE2D(_Hatch1); SAMPLER(sampler_Hatch1);
        TEXTURE2D(_Hatch2); SAMPLER(sampler_Hatch2);
        TEXTURE2D(_Hatch3); SAMPLER(sampler_Hatch3);
        TEXTURE2D(_Hatch4); SAMPLER(sampler_Hatch4);
        TEXTURE2D(_Hatch5); SAMPLER(sampler_Hatch5);
        ENDHLSL

        // =========================================================================
        // 5 个 Pass 总览（书写序 ≠ 执行序：把核心画面放前面方便阅读，URP 按 LightMode 分阶段点名）
        // - 为什么是 5 个：前台 2 个画最终画面（黑描边需 Cull Front，素描正面需 Cull Back，无法合并）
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
                float3 posVS = TransformWorldToView(posWS);

                // TransformObjectToWorldNormal 在非均匀缩放下自动使用逆转置矩阵；
                // View 矩阵是刚体正交变换，再转到观察空间可直接用 TransformWorldToViewDir。
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);
                float3 normalVS = TransformWorldToViewDir(normalWS, true);

                // 观察空间相机恒朝 -Z 看，强压 normalVS.z = -0.5 再归一化，防止凹槽/平滑法线略微翘向相机的背面外扩后戳破正面
                // （如正面 z = -4.000，背面 z = -4.050、normalVS.z = +0.6、_Outline = 0.20 时，不压 z 会前冲到 -3.930 盖住正面）。
                normalVS.z = -0.5;
                posVS += normalize(normalVS) * _Outline;

                output.positionCS = TransformWViewToHClip(posVS);
                return output;
            }

            half4 OutlineFrag(OutlineVaryings input) : SV_Target
            {
                return half4(_OutlineColor.rgb, 1.0h);
            }
            ENDHLSL
        }

        // [阶段 3 · 前台画面 2/2] 素描风格主体渲染（顶点阶段按漫反射分配 6 张 TAM 权重，片元阶段混合并叠加实时阴影）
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
            // 编译主光阴影与软阴影各档位变体（开头 _ 表示关/默认档：无阴影 / 普通 / 级联 / 屏幕空间阴影；第 2 行加 _fragment 只对片元裂变省顶点编译）。
            // 漏写第 1 行时，URP 不会定义 MAIN_LIGHT_CALCULATE_SHADOWS，GetMainLight(shadowCoord) 里的 shadowAttenuation 恒为 1，物体收不到实时阴影。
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
                float4 positionCS    : SV_POSITION;
                float2 uv            : TEXCOORD0;
                half3  hatchWeights0 : TEXCOORD1;
                half3  hatchWeights1 : TEXCOORD2;
                float3 positionWS    : TEXCOORD3;
            };

            ForwardVaryings ForwardVert(ForwardAttributes input)
            {
                ForwardVaryings output;
                VertexPositionInputs posInputs = GetVertexPositionInputs(input.positionOS.xyz);
                output.positionCS = posInputs.positionCS;
                output.positionWS = posInputs.positionWS;
                output.uv = input.uv * _TileFactor;

                // 顶点阶段只能调用零参 GetMainLight() 读取主光方向常量，不能采样阴影贴图（阴影留到片元阶段处理）。
                Light mainLight = GetMainLight();
                half3 lightDirWS = SafeNormalize(mainLight.direction);
                half3 normalWS = TransformObjectToWorldNormal(input.normalOS);
                half diff = max(0.0h, dot(lightDirWS, normalWS));

                output.hatchWeights0 = half3(0.0h, 0.0h, 0.0h);
                output.hatchWeights1 = half3(0.0h, 0.0h, 0.0h);

                half hatchFactor = diff * 7.0h;

                // 把 [0, 7] 切成 7 个区间做相邻两层线性淡入淡出：
                // 修复原书 (5.0, 6.0] 写成 hatchFactor - 5.0 的跳变缺陷——原写法在 5.01 得 0.01（99% 纯白，紧接 4.99 的 99% _Hatch0 出现暗环）、
                // 在 5.99 得 0.99（紧接 6.01 的纯白又突兀断开）；改为 6.0 - hatchFactor 后，5.01 得 0.99 _Hatch0、5.99 得 0.01 _Hatch0，全区间连续。
                if (hatchFactor > 6.0h)
                {
                    // 最亮区域，所有纹理权重保持为 0，由片元阶段补满纯白纸底。
                }
                else if (hatchFactor > 5.0h)
                {
                    output.hatchWeights0.x = 6.0h - hatchFactor;
                }
                else if (hatchFactor > 4.0h)
                {
                    output.hatchWeights0.x = hatchFactor - 4.0h;
                    output.hatchWeights0.y = 1.0h - output.hatchWeights0.x;
                }
                else if (hatchFactor > 3.0h)
                {
                    output.hatchWeights0.y = hatchFactor - 3.0h;
                    output.hatchWeights0.z = 1.0h - output.hatchWeights0.y;
                }
                else if (hatchFactor > 2.0h)
                {
                    output.hatchWeights0.z = hatchFactor - 2.0h;
                    output.hatchWeights1.x = 1.0h - output.hatchWeights0.z;
                }
                else if (hatchFactor > 1.0h)
                {
                    output.hatchWeights1.x = hatchFactor - 1.0h;
                    output.hatchWeights1.y = 1.0h - output.hatchWeights1.x;
                }
                else
                {
                    output.hatchWeights1.y = saturate(hatchFactor);
                    output.hatchWeights1.z = 1.0h - output.hatchWeights1.y;
                }

                return output;
            }

            half4 ForwardFrag(ForwardVaryings input) : SV_Target
            {
                half3 hatchTex0 = SAMPLE_TEXTURE2D(_Hatch0, sampler_Hatch0, input.uv).rgb * input.hatchWeights0.x;
                half3 hatchTex1 = SAMPLE_TEXTURE2D(_Hatch1, sampler_Hatch1, input.uv).rgb * input.hatchWeights0.y;
                half3 hatchTex2 = SAMPLE_TEXTURE2D(_Hatch2, sampler_Hatch2, input.uv).rgb * input.hatchWeights0.z;
                half3 hatchTex3 = SAMPLE_TEXTURE2D(_Hatch3, sampler_Hatch3, input.uv).rgb * input.hatchWeights1.x;
                half3 hatchTex4 = SAMPLE_TEXTURE2D(_Hatch4, sampler_Hatch4, input.uv).rgb * input.hatchWeights1.y;
                half3 hatchTex5 = SAMPLE_TEXTURE2D(_Hatch5, sampler_Hatch5, input.uv).rgb * input.hatchWeights1.z;

                // 仅在 (5, 7] 最亮段 6 张纹理权重和不足 1，余量用纯白补齐（例如权重和 0.35 时补 0.65 白纸，避免亮部发灰）。
                half weightSum = input.hatchWeights0.x + input.hatchWeights0.y + input.hatchWeights0.z
                               + input.hatchWeights1.x + input.hatchWeights1.y + input.hatchWeights1.z;
                half3 whiteColor = half3(1.0h, 1.0h, 1.0h) * saturate(1.0h - weightSum);

                half3 hatchColor = hatchTex0 + hatchTex1 + hatchTex2 + hatchTex3 + hatchTex4 + hatchTex5 + whiteColor;

                float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
                Light mainLight = GetMainLight(shadowCoord);
                half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;

                return half4(hatchColor * _Color.rgb * atten, 1.0h);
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
            // 仅对顶点阶段裂变：_ 为平行光（用固定方向 _LightDirection），开启时为点光源/聚光灯（用 _LightPosition - positionWS 算光向）。
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW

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

                // 防止阴影偏移把顶点推过近裁剪面（UNITY_REVERSED_Z 下近平面对应大深度值）。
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
            // 仅对片元阶段裂变：_ 为常规 RGB 存法线；开启时对应延迟管线八面体压缩法线（下方 #if 分支会先编码再写入）。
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
                    float2 octNormalWS = PackNormalOctQuadEncode(normalWS);
                    float2 remappedOctNormalWS = saturate(octNormalWS * 0.5 + 0.5);
                    half3 packedNormalWS = PackFloat2To888(remappedOctNormalWS);
                    return half4(packedNormalWS, 0.0h);
                #else
                    float3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                    return half4(normalWS, 0.0h);
                #endif
            }
            ENDHLSL
        }
    }

    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}

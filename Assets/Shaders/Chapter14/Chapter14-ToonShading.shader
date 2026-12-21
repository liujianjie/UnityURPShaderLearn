Shader "Unity Shaders Book/Chapter 14/Toon Shading"
{
    Properties
    {
        _Color ("Color Tint", Color) = (1, 1, 1, 1)
        _MainTex ("Main Tex", 2D) = "white" {}
        [NoScaleOffset] _Ramp ("Ramp Texture", 2D) = "white" {}
        _Outline ("Outline", Range(0, 1)) = 0.1
        _OutlineColor ("Outline Color", Color) = (0, 0, 0, 1)
        _Specular ("Specular", Color) = (1, 1, 1, 1)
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

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

        // SRP Batcher 硬约束：同一 Shader 的全部 Pass 必须看到布局完全一致的 UnityPerMaterial 常量块。
        // 因此下面手写内联 ShadowCaster / DepthOnly / DepthNormals，而不使用 UsePass "Universal Render Pipeline/Lit/..."
        // （Lit 的 Pass 引入了 LitInput.hlsl 自身的 CBUFFER，混用会直接让整个 Shader 退出 SRP Batcher）。
        CBUFFER_START(UnityPerMaterial)
            half4 _Color;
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

        // Pass 1：背面法线外扩轮廓线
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

        // Pass 2：卡通主体光照（半兰伯特 + 1D Ramp 色卡 + 自适应抗锯齿硬边高光）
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
                VertexPositionInputs posInputs = GetVertexPositionInputs(input.positionOS.xyz);
                output.positionCS = posInputs.positionCS;
                output.positionWS = posInputs.positionWS;
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.uv = TRANSFORM_TEX(input.uv, _MainTex);
                return output;
            }

            half4 ForwardFrag(ForwardVaryings input) : SV_Target
            {
                half3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
                Light mainLight = GetMainLight(shadowCoord);

                half3 lightDirWS = normalize(mainLight.direction);
                half3 viewDirWS = GetWorldSpaceNormalizeViewDir(input.positionWS);
                half3 halfDirWS = normalize(lightDirWS + viewDirWS);

                half3 albedo = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, input.uv).rgb * _Color.rgb;
                half3 ambient = SampleSH(normalWS) * albedo;

                half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;
                // 半兰伯特把 dot(N, L) 从 [-1, 1] 映射到 [0, 1]，再乘衰减查色卡，避免整个背光面挤进 0 变成死黑。
                half diff = (dot(normalWS, lightDirWS) * 0.5h + 0.5h) * atten;
                half3 ramp = SAMPLE_TEXTURE2D(_Ramp, sampler_Ramp, float2(diff, 0.5)).rgb;
                half3 diffuse = mainLight.color * albedo * ramp;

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

        // Pass 3：主光/附加光实时阴影投射（内联实现以共享上方 UnityPerMaterial，保 SRP Batcher）
        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            Cull Back
            ZWrite On
            ZTest LEqual
            ColorMask 0

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex ShadowVert
            #pragma fragment ShadowFrag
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

        // Pass 4：深度预写 Pass（供 _CameraDepthTexture 与依赖深度的后处理使用）
        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Back
            ZWrite On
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
                return input.positionCS.z;
            }
            ENDHLSL
        }

        // Pass 5：法线与深度 Pass（供项目 SSAO 及 Chapter 13.4 屏幕边缘检测读取 _CameraNormalsTexture）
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

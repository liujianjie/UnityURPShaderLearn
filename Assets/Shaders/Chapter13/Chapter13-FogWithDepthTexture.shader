Shader "Unity Shaders Book/Chapter 13/Fog With Depth Texture (URP)"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        // 提供 _CameraDepthTexture 声明与 SampleSceneDepth()，自动适配 XR 与多平台深度图格式。
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
        // 隐式提供 3 顶点全屏三角形 Vert / Varyings（input.texcoord）、_BlitTexture（当前源图）与 _BlitScaleBias。
        // _BlitScaleBias 是 URP 自动填入的四维数 (scaleX, scaleY, biasX, biasY)：
        //   - .xy = 有效画面占整张显存贴图的宽高比例（未缩放为 (1, 1)；缩窗或动态分辨率时 < 1，因 RTHandle 池只扩不缩）
        //   - Vert() 已用它把 input.texcoord 映射到有效画面内框 [0, .xy]。
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        float4x4 _Chapter13FogVPInverse;
        float _Chapter13FogDensity;
        half4 _Chapter13FogColor;
        float _Chapter13FogStart;
        float _Chapter13FogEnd;

        half4 Frag(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);

            half4 finalColor = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord);

            // 采样深度与反推世界坐标必须用严格落在 [0, 1] 的整屏视口 UV，
            // 不能直接用已被 _BlitScaleBias.xy 缩放过的 input.texcoord（否则缩窗或动态分辨率时会算偏位置）。
            float2 viewportUV = input.positionCS.xy / _ScaledScreenParams.xy;
            float rawDepth = SampleSceneDepth(viewportUV);

            // 跳过天空盒/无几何体的最远背景：DX11/Metal/Vulkan 启用 Reversed-Z（近 1 远 0），OpenGL 为常规 Z（近 0 远 1）。
            #if UNITY_REVERSED_Z
                if (rawDepth <= 1e-5)
                {
                    return finalColor;
                }
            #else
                if (rawDepth >= 1.0 - 1e-5)
                {
                    return finalColor;
                }
                // OpenGL 深度纹理存 [0, 1]，ComputeWorldSpacePosition 需要裁剪空间 Z（[-1, 1]），须重映射。
                rawDepth = lerp(UNITY_NEAR_CLIP_VALUE, 1.0, rawDepth);
            #endif

            float3 worldPos = ComputeWorldSpacePosition(viewportUV, rawDepth, _Chapter13FogVPInverse);

            // 例：fogStart = -1.5, fogEnd = 3.0 -> span = 4.5；y = 0.75 时 (3.0 - 0.75) / 4.5 = 0.5（半浓）。
            // max(..., 1e-5) 防止面板把 fogEnd 调等于 fogStart 时除零出现异常像素，也避免设反时雾向倒置。
            float span = max(_Chapter13FogEnd - _Chapter13FogStart, 1e-5);
            float fogFactor = saturate(((_Chapter13FogEnd - worldPos.y) / span) * _Chapter13FogDensity);

            finalColor.rgb = lerp(finalColor.rgb, _Chapter13FogColor.rgb, fogFactor);
            return finalColor;
        }
        ENDHLSL

        Pass
        {
            Name "FOG_WITH_DEPTH_TEXTURE"

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            ENDHLSL
        }
    }

    FallBack Off
}

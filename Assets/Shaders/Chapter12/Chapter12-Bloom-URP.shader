Shader "Unity Shaders Book/Chapter 12/Bloom (URP)"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        float4 _BlitTexture_TexelSize;
        float _Chapter12BloomThreshold;
        float _Chapter12BloomBlurSize;

        half4 ReadColor(float2 uv)
        {
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv);
        }

        half4 FragExtractBright(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            half3 color = ReadColor(input.texcoord).rgb;

            // 线性扣除门槛并按比例缩放原色（保留色相，且在 HDR 下不会平方炸亮）
            half lum = Luminance(color);
            half contribution = max(lum - (half)_Chapter12BloomThreshold, 0.0h) / max(lum, 1e-4h);
            return half4(color * contribution, 1.0h);
        }

        half4 Blur5(float2 uv, float2 delta)
        {
            half4 color = ReadColor(uv) * 0.4026h;
            color += (ReadColor(uv - delta) + ReadColor(uv + delta)) * 0.2442h;
            color += (ReadColor(uv - 2.0 * delta) + ReadColor(uv + 2.0 * delta)) * 0.0545h;
            return color;
        }

        half4 FragBlurVertical(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            return Blur5(input.texcoord, float2(0.0, _BlitTexture_TexelSize.y * _Chapter12BloomBlurSize));
        }

        half4 FragBlurHorizontal(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            return Blur5(input.texcoord, float2(_BlitTexture_TexelSize.x * _Chapter12BloomBlurSize, 0.0));
        }

        half4 FragCombine(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            // 配合下方 Pass 3 的 Blend One One + ColorMask RGB，直接把光晕叠加到 cameraColor.rgb
            return half4(ReadColor(input.texcoord).rgb, 0.0h);
        }
        ENDHLSL

        Pass
        {
            Name "BLOOM_EXTRACT_BRIGHT"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragExtractBright
            ENDHLSL
        }

        Pass
        {
            Name "BLOOM_BLUR_VERTICAL"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragBlurVertical
            ENDHLSL
        }

        Pass
        {
            Name "BLOOM_BLUR_HORIZONTAL"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragBlurHorizontal
            ENDHLSL
        }

        Pass
        {
            Name "BLOOM_COMBINE"
            // 硬件加法混合：直接把模糊光晕叠到原相机画面，保护原 Alpha 通道
            Blend One One
            ColorMask RGB

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragCombine
            ENDHLSL
        }
    }

    FallBack Off
}

// URP 14 自包含 4-Pass Bloom Shader：抠亮 -> 竖模糊 -> 横模糊 -> 硬件加法叠回原图。
Shader "Unity Shaders Book/Chapter 12/Bloom (URP)"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        // 提供全屏顶点着色器 Vert、输出结构 Varyings、_BlitTexture 与 sampler_LinearClamp
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        float4 _BlitTexture_TexelSize;    // (1/宽, 1/高, 宽, 高)
        float _Chapter12BloomThreshold;   // 亮度门槛（由 BloomFeature 每帧写入）
        float _Chapter12BloomBlurSize;    // 当前轮模糊跨度（1 + i * blurSpread）

        half4 ReadColor(float2 uv)
        {
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv);
        }

        // Pass 0：按亮度门槛过滤暗部，只保留高光并维持光源原有色相
        half4 FragExtractBright(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            half3 color = ReadColor(input.texcoord).rgb;

            // 线性扣除门槛并按比例缩放原色（除以 lum 避免 HDR 下平方炸亮，max(..., 1e-4h) 防除零）
            half lum = Luminance(color);
            half contribution = max(lum - (half)_Chapter12BloomThreshold, 0.0h) / max(lum, 1e-4h);
            return half4(color * contribution, 1.0h);
        }

        // 5 点高斯核（0.0545 + 0.2442 + 0.4026 + 0.2442 + 0.0545 = 1.0，总能量守恒）
        half4 Blur5(float2 uv, float2 delta)
        {
            half4 color = ReadColor(uv) * 0.4026h;
            color += (ReadColor(uv - delta) + ReadColor(uv + delta)) * 0.2442h;
            color += (ReadColor(uv - 2.0 * delta) + ReadColor(uv + 2.0 * delta)) * 0.0545h;
            return color;
        }

        // Pass 1：竖向模糊（只沿 Y 轴采样）
        half4 FragBlurVertical(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            return Blur5(input.texcoord, float2(0.0, _BlitTexture_TexelSize.y * _Chapter12BloomBlurSize));
        }

        // Pass 2：横向模糊（只沿 X 轴采样，与 Pass 1 组合等价于 5x5 二维高斯）
        half4 FragBlurHorizontal(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            return Blur5(input.texcoord, float2(_BlitTexture_TexelSize.x * _Chapter12BloomBlurSize, 0.0));
        }

        // Pass 3：输出模糊后的光晕，由下方硬件 Blend One One 直接加到原相机画面
        half4 FragCombine(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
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
            // 硬件加法混合（dst.rgb += src.rgb），ColorMask RGB 保护原图 Alpha 不被改写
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

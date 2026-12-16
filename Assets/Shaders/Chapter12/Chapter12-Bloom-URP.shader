Shader "Unity Shaders Book/Chapter 12/Bloom (URP)"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        // Blitter.BlitCameraTexture 每次调用都会自动把当前源图绑给 _BlitTexture，并更新其单像素尺寸 _BlitTexture_TexelSize：
        // Pass 0 指向全分辨率相机原图；Pass 1/2/3 指向降采样后的 m_BloomA 或 m_BloomB。
        float4 _BlitTexture_TexelSize;
        float _Chapter12BloomThreshold;
        float _Chapter12BloomBlurSize;

        half4 ReadColor(float2 uv)
        {
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv);
        }

        // Pass 0：提取超过门槛的高亮区域（暗部归零，亮部按超出量线性保留并维持自身色相）
        half4 FragExtractBright(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            half3 color = ReadColor(input.texcoord).rgb;

            // 使用 URP 内置 Rec.709 人眼加权亮度（绿 > 红 > 蓝）
            half lum = Luminance(color);

            // 关键：为什么这里要除以 lum，而不是直接写 color * max(lum - T, 0)？
            //   - 若不除以 lum，HDR 像素亮度 10、门槛 1 时会算出 10 * 9 = 90（平方炸亮）；
            //   - 除以 lum 得到保留比例 (10 - 1) / 10 = 0.9，再乘回 color，最终亮度正好是超出门槛的 9，
            //     既在 HDR 下保持线性不炸亮，又保留了光源原本的 RGB 颜色比例（红灯泛红晕、蓝灯泛蓝晕）；
            //   - max(lum, 1e-4h) 防止纯黑像素出现 0 / 0 = NaN。
            half contribution = max(lum - (half)_Chapter12BloomThreshold, 0.0h) / max(lum, 1e-4h);
            return half4(color * contribution, 1.0h);
        }

        // 5 点一维高斯核：权重 0.0545 + 0.2442 + 0.4026 + 0.2442 + 0.0545 = 1.0（总能量守恒，只摊平不凭空增亮）。
        // 完整 5x5 二维高斯需采样 25 次，拆成 Pass 1 竖向 5 点 + Pass 2 横向 5 点数学等价，只需 10 次采样。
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
            // delta = 纵向单像素 UV 跨度 * 当前轮步长，随轮数递增把光晕逐步摊宽
            return Blur5(input.texcoord, float2(0.0, _BlitTexture_TexelSize.y * _Chapter12BloomBlurSize));
        }

        half4 FragBlurHorizontal(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            return Blur5(input.texcoord, float2(_BlitTexture_TexelSize.x * _Chapter12BloomBlurSize, 0.0));
        }

        // Pass 3：读取降采样并模糊好的光晕图（由 sampler_LinearClamp 自动双线性平滑放大到全屏），
        // 配合下方 Pass 3 的 Blend One One 直接加到原相机画面上，无需在 Shader 里再采样一份原图。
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
            // 硬件加法混合：新画面 = 1 * 光晕(Src) + 1 * 原相机画面(Dst)；
            // 暗部光晕为 0 时原画面丝毫不变，亮处把光能量线性叠加到四周；
            // ColorMask RGB 锁住 Alpha 写入，避免把上面返回的 0.0h 写脏相机原有的 Alpha 通道。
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

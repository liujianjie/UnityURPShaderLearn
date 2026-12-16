Shader "Unity Shaders Book/Chapter 12/Motion Blur"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        // Blit.hlsl 隐式提供全屏三角形顶点函数 Vert、Varyings 以及源图 _BlitTexture（由 C# Blitter 自动绑定当前帧）。
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        // 由 MotionBlurFeature 通过 cmd.SetGlobalFloat 写入，值等于 1 - blurAmount（当前帧在混合中的权重 α）。
        float _Chapter12MotionBlurAmount;

        // : SV_Target 表示片元返回值直接写入当前绑定的颜色缓冲（此处为持久底片 m_Accumulation）。
        half4 FragRGB(Varyings input) : SV_Target
        {
            // VR 单通道立体渲染配套宏：按当前片元对应的眼睛索引配合 SAMPLE_TEXTURE2D_X 采样，普通单屏相机零额外开销。
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            half3 color = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord).rgb;

            // 把“当前帧权重”塞进 Alpha，交给下方 Pass 0 的 Blend SrcAlpha OneMinusSrcAlpha 驱动新旧 RGB 融合；
            // 例如 _Chapter12MotionBlurAmount = 0.2 时，输出 RGB = 0.2 * 新帧 + 0.8 * 旧底片。
            return half4(color, _Chapter12MotionBlurAmount);
        }

        half4 FragA(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord);
        }
        ENDHLSL

        Pass
        {
            Name "MOTION_BLUR_RGB"
            // ColorMask RGB 只禁止写入目标贴图的 A 通道，绝不会把参与混合计算的 SrcAlpha 变成 0；
            // 这样既借用了 Alpha 做 RGB 混合系数，又避免把临时权重污染进画布本身的透明通道。
            Blend SrcAlpha OneMinusSrcAlpha
            ColorMask RGB

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragRGB
            ENDHLSL
        }

        Pass
        {
            Name "MOTION_BLUR_A"
            // 锁住 Pass 0 刚混好的 RGB 不动，把当前帧原始 Alpha 按 1 * 新A + 0 * 旧A 原样写回目标，
            // 确保后续若还有读取透明通道的后处理不会拿到过时或失真的 Alpha。
            Blend One Zero
            ColorMask A

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragA
            ENDHLSL
        }
    }

    FallBack Off
}

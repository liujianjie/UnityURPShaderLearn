Shader "Unity Shaders Book/Chapter 12/Motion Blur"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        // 由 MotionBlurFeature 通过 cmd.SetGlobalFloat 设置，值为 1 - blurAmount（当前帧权重 α）。
        float _Chapter12MotionBlurAmount;

        half4 FragRGB(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            half3 color = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord).rgb;
            // 把当前帧权重放入 Alpha，驱动下方 Pass 0 的 Blend SrcAlpha OneMinusSrcAlpha 混合旧底片 RGB。
            return half4(color, _Chapter12MotionBlurAmount);
        }

        half4 FragA(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            // 原样读取当前帧，配合下方 Pass 1 的 ColorMask A 只还原目标贴图的原始 Alpha 通道。
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord);
        }
        ENDHLSL

        Pass
        {
            Name "MOTION_BLUR_RGB"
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

Shader "Unity Shaders Book/Chapter 12/Motion Blur"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        // Blit.hlsl 隐式提供 3 样东西，配合 C# Blitter.BlitCameraTexture 自动联动：
        //   1. Vert + Varyings：接收 Blitter 画出的全屏三角形，生成覆盖整张画布的 0~1 UV（input.texcoord）；
        //   2. _BlitTexture：Blitter 会把传入的第 2 个参数（源图 cameraColor）自动塞进这个变量，所以这里直接采样即可。
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        // 与 C# 中 cmd.SetGlobalFloat("_Chapter12MotionBlurAmount", 1f - blur) 同名对接，接收当前帧权重 α。
        float _Chapter12MotionBlurAmount;

        // : SV_Target 表示返回值会交给当前绑定的画布（即 BlitCameraTexture 第 3 个参数 m_Accumulation），
        // 在 Pass 0 中先经过下方 Blend 硬件与 m_Accumulation 旧值混合，再写入 m_Accumulation。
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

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

        // : SV_Target 表示返回值会交给当前绑定的画布（即 BlitCameraTexture 第 3 个参数 m_Accumulation）。
        // 注意：FragRGB 里故意不读旧底片、也没写“旧+新”加法——它只把“新帧 RGB + 权重 .a”递出去，
        // 真正的加权平均（100 -> 50 -> 25 -> 12.5）由下方 Pass 0 开启的 GPU 固定混合硬件自动算完写回。
        half4 FragRGB(Varyings input) : SV_Target
        {
            // VR 单通道立体渲染配套宏：按当前片元对应的眼睛索引配合 SAMPLE_TEXTURE2D_X 采样，普通单屏相机零额外开销。
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            half3 color = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord).rgb;

            // GPU 的 Blend SrcAlpha OneMinusSrcAlpha 只认第 4 个分量 .a 当混合权重，
            // 因此这里暂时丢掉原图 Alpha，把权重 _Chapter12MotionBlurAmount 塞进 .a 驱动混合。
            return half4(color, _Chapter12MotionBlurAmount);
        }

        half4 FragA(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            // 不再塞假权重，原样读出当前帧真实的 Alpha 通道，交给 Pass 1 还原底片透明度。
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord);
        }
        ENDHLSL

        Pass
        {
            Name "MOTION_BLUR_RGB"
            // 【4 通道算例】设旧底片 Dst=(100,100,100, 1.0)、新帧原图=(0,0,0, 0.9)、权重 α=0.2：
            //   - Blend 硬件算出新 RGB = 0.2*0 + 0.8*100 = 80；若不加遮罩，A 会被误算成 0.2*0.2 + 0.8*1.0 = 0.84（被污染）；
            //   - ColorMask RGB 像美纹纸胶带贴住 A 不准写（绝不会把 SrcAlpha 变 0！）-> 底片变为 (80,80,80, 1.0)。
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
            // 【承接上例】ColorMask A 贴住刚混好的 RGB(80,80,80) 不动，Blend One Zero 按 1*新 + 0*旧 直接覆写 A，
            // 底片最终变为 (80,80,80, 0.9)：既有拖尾颜色又保住当前帧真实 Alpha（不依赖屏幕 Alpha 时可省此 Pass）。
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

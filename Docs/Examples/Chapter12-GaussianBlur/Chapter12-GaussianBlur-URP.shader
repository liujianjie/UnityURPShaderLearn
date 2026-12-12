Shader "Unity Shaders Book/Chapter 12/Gaussian Blur URP"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        // Blit.hlsl 提供 Vert、Varyings 和 _BlitTexture。这里取输入图一个像素的 UV 大小。
        float4 _BlitTexture_TexelSize;
        // 由 cmd.SetGlobalFloat 逐轮设置，保持为全局变量。
        float _Chapter12BlurSize;

        half4 ReadColor(float2 uv)
        {
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv);
        }

        // delta 是从中心到第一个邻居的 UV 偏移。两个方向共用相同的五点权重。
        half4 Blur5(float2 uv, float2 delta)
        {
            half4 color = ReadColor(uv) * 0.4026h;
            color += (ReadColor(uv - delta) + ReadColor(uv + delta)) * 0.2442h;
            color += (ReadColor(uv - 2 * delta) + ReadColor(uv + 2 * delta)) * 0.0545h;
            return color;
        }

        half4 FragVertical(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            float2 delta = float2(0, _BlitTexture_TexelSize.y * _Chapter12BlurSize);
            return Blur5(input.texcoord, delta);
        }

        half4 FragHorizontal(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            float2 delta = float2(_BlitTexture_TexelSize.x * _Chapter12BlurSize, 0);
            return Blur5(input.texcoord, delta);
        }
        ENDHLSL

        Pass
        {
            Name "GAUSSIAN_BLUR_VERTICAL"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragVertical
            ENDHLSL
        }

        Pass
        {
            Name "GAUSSIAN_BLUR_HORIZONTAL"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragHorizontal
            ENDHLSL
        }
    }
    FallBack Off
}

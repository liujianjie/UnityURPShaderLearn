Shader "Unity Shaders Book/Chapter 12/Brightness Saturation And Contrast" {
    Properties
    {
        _Brightness("Brightness", Float) = 1
        _Saturation("Saturation", Float) = 1
        _Contrast("Contrast", Float) = 1
    }
    SubShader
    {
        
        Tags{"RenderPipeline" = "UniversalPipeline"}
        // 全屏后处理标配：不测深度、不背面剔除、不改写场景深度
        ZTest Always Cull Off ZWrite Off
            
        Pass{
            Name "BrightnessSaturationContrast"

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            // URP 14 官方 Blit 头文件：自带全屏顶点函数 Vert、输入画面 _BlitTexture 和 sampler_LinearClamp
            #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half _Brightness;
                half _Saturation;
                half _Contrast;
            CBUFFER_END
                

            half4 Frag(Varyings input) : SV_Target{
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                half4 renderTex = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord);

                // 调整亮度
                half3 finalColor = renderTex.rgb * _Brightness;

                // 调整饱和度
                half luminance = 0.2125 * renderTex.r + 0.7154 * renderTex.g + 0.0721 * renderTex.b;

                half3 luminanceColor = half3(luminance, luminance, luminance);

                finalColor = lerp(luminanceColor, finalColor, _Saturation);

                // 对比度
                half3 avgColor = half3(0.5, 0.5, 0.5);
                finalColor = lerp(avgColor, finalColor, _Contrast);

                return half4(finalColor, renderTex.a);
            }            
            ENDHLSL
        }
    }
}

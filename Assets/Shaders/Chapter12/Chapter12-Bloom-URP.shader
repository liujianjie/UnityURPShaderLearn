Shader "Unity Shaders Book/Chapter 12/Bloom (URP)"
{
    SubShader
    {
        // 声明属于 URP 管线；后处理全屏绘制不需要深度测试、背面剔除和深度写入。
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        // Blit.hlsl 提供全屏三角形顶点着色器 Vert、输出结构 Varyings、
        // 主输入纹理 _BlitTexture，以及内置双线性夹紧采样器 sampler_LinearClamp。
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        // _BlitTexture 单像素 UV 尺寸：(1/宽, 1/高, 宽, 高)，由 Unity 自动填充。
        float4 _BlitTexture_TexelSize;

        // 以下全局变量均由 BloomFeature 通过 cmd.SetGlobal* 录进命令流：
        float _Chapter12BloomThreshold;   // 亮度门槛（低于此值归零）
        float _Chapter12BloomBlurSize;    // 当前轮模糊采样跨度（1 + i * blurSpread）
        float _Chapter12BloomIntensity;   // 光晕叠加强度（1.0 = 原书纯加法）
        float4 _Chapter12BloomUvScale;    // 光晕图与原图备份之间的 RTHandle UV 缩放校正（取 .xy）

        // Pass 3 合成时用到的模糊光晕图（清晰原图由 Blitter 自动绑在 _BlitTexture）。
        TEXTURE2D_X(_Chapter12BloomTex);

        // 按 Rec.709 人眼视觉敏感度计算像素亮度（绿 71.5% > 红 21.3% > 蓝 7.2%，三权重之和为 1）。
        half Luminance709(half3 color)
        {
            return dot(color, half3(0.2125h, 0.7154h, 0.0721h));
        }

        // 读取 Blitter 当前传入的源贴图（不同 Pass 对应的 _BlitTexture 不同：
        // Pass 0 是相机原图，Pass 1/2 是缩小的亮部图，Pass 3 是原图备份 m_SourceCopy）。
        half4 ReadBlitColor(float2 uv)
        {
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv);
        }

        // =====================================================================
        // Pass 0：按亮度门槛提取亮部（暗部归零，亮部保留自身色相）
        // =====================================================================
        half4 FragExtractBright(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            half4 color = ReadBlitColor(input.texcoord);

            // 与原书 Built-in 的 clamp(lum - threshold, 0, 1) 相比：
            // 在 LDR(0~1) 画面上两者完全等价；但用 max(..., 0) 不强行封顶在 1.0，
            // 开启 HDR 后亮度 > 1 的太阳/自发光材质也能保留真实更强的光晕能量。
            half lum = Luminance709(color.rgb);
            half val = max(lum - (half)_Chapter12BloomThreshold, 0.0h);

            // 乘回原色 color.rgb 而不是只输出标量 val，保证红灯泛红晕、蓝灯泛蓝晕。
            return half4(color.rgb * val, 1.0h);
        }

        // =====================================================================
        // Pass 1 & Pass 2：可分离 5 点高斯模糊（先竖后横，共 5 + 5 = 10 次采样）
        // 说明：不通过旧版 UsePass 跨文件引用 Gaussian Blur，避免与独立模糊 Feature
        //       的全局变量名或管线标签耦合，全部自包含在同一个 URP Shader 中更稳妥。
        // =====================================================================
        half4 Blur5(float2 uv, float2 delta)
        {
            // 与 Chapter12-GaussianBlur.shader 相同的 5 点高斯权重（总和 = 1.0，能量守恒）：
            // 0.0545 + 0.2442 + 0.4026 + 0.2442 + 0.0545 = 1.0000
            half4 color = ReadBlitColor(uv) * 0.4026h;
            color += (ReadBlitColor(uv - delta) + ReadBlitColor(uv + delta)) * 0.2442h;
            color += (ReadBlitColor(uv - 2.0 * delta) + ReadBlitColor(uv + 2.0 * delta)) * 0.0545h;
            return color;
        }

        half4 FragBlurVertical(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            float2 delta = float2(0.0, _BlitTexture_TexelSize.y * _Chapter12BloomBlurSize);
            return Blur5(input.texcoord, delta);
        }

        half4 FragBlurHorizontal(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            float2 delta = float2(_BlitTexture_TexelSize.x * _Chapter12BloomBlurSize, 0.0);
            return Blur5(input.texcoord, delta);
        }

        // =====================================================================
        // Pass 3：把模糊光晕按加法叠回全分辨率清晰原图
        // =====================================================================
        half4 FragCombine(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);

            // _BlitTexture 是全分辨率清晰原图备份（m_SourceCopy），
            // _Chapter12BloomTex 是缩图并多轮模糊后的光晕图（m_BloomA），
            // 经 sampler_LinearClamp 采样时自动做双线性平滑放大。
            half4 sourceColor = ReadBlitColor(input.texcoord);
            float2 bloomUV = input.texcoord * _Chapter12BloomUvScale.xy;
            half3 bloomColor = SAMPLE_TEXTURE2D_X(_Chapter12BloomTex, sampler_LinearClamp, bloomUV).rgb;

            // 光能量线性叠加：暗部光晕为 0 保持原貌不发灰，亮处向四周自然溢光；保留原图 Alpha。
            return half4(sourceColor.rgb + bloomColor * (half)_Chapter12BloomIntensity, sourceColor.a);
        }
        ENDHLSL

        // Pass 0：提取亮部
        Pass
        {
            Name "BLOOM_EXTRACT_BRIGHT"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragExtractBright
            ENDHLSL
        }

        // Pass 1：竖向高斯模糊
        Pass
        {
            Name "BLOOM_BLUR_VERTICAL"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragBlurVertical
            ENDHLSL
        }

        // Pass 2：横向高斯模糊
        Pass
        {
            Name "BLOOM_BLUR_HORIZONTAL"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragBlurHorizontal
            ENDHLSL
        }

        // Pass 3：光晕叠回原图
        Pass
        {
            Name "BLOOM_COMBINE"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragCombine
            ENDHLSL
        }
    }

    FallBack Off
}

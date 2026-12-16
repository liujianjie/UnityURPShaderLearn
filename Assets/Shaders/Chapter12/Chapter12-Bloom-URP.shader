Shader "Unity Shaders Book/Chapter 12/Bloom (URP)"
{
    SubShader
    {
        // 只在 URP 管线生效；全屏后处理是在镜头前盖一张大三角形，不需要深度遮挡测试、不做背面剔除，也不能改写场景深度缓冲。
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        // Blit.hlsl 内部已帮你写好以下隐式符号（本文件里看不到定义，但下面直接用）：
        //   - Vert / Varyings     : 全屏三角形顶点着色器与输出结构（input.texcoord 即屏幕 UV）
        //   - _BlitTexture        : 当前 Blit 的源贴图（声明为 TEXTURE2D_X）
        //   - sampler_LinearClamp : 双线性插值 + 边缘钳制采样器（防采样越界，顺带实现缩图平滑放大）
        //   - Luminance()         : 来自 Color.hlsl 的 Rec.709 人眼亮度函数
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        // Unity 按命名约定自动填充：(1/宽, 1/高, 宽, 高)，所以 .x/.y 就是相邻 1 个像素的 UV 间距。
        // 每次 Blitter.BlitCameraTexture(cmd, src, dst, ...) 都会把 src 绑到 _BlitTexture 并更新此尺寸：
        // Pass 0 指向全分辨率相机原图；Pass 1/2/3 指向降采样后的 m_BloomA 或 m_BloomB。
        float4 _BlitTexture_TexelSize;
        float _Chapter12BloomThreshold;
        float _Chapter12BloomBlurSize;

        // 为什么用 SAMPLE_TEXTURE2D_X（带 _X）而不是普通 SAMPLE_TEXTURE2D / tex2D？
        // 在 VR/XR 单通道立体渲染中，屏幕贴图是存着“左眼+右眼”两层的 Texture2DArray；普通屏幕则是 Texture2D。
        // _X 宏会在 VR 时自动按当前眼睛索引取对应层，在普通 PC/手机上退化为普通 2D 采样（零额外开销）。
        // 颜色计算用 half（16 位半精度，移动端省带宽）；UV 坐标保持 float2（32 位，防止高分辨率下像素对不齐）。
        half4 ReadColor(float2 uv)
        {
            return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv);
        }

        // Pass 0：提取超过门槛的高亮区域（暗部归零，亮部按超出量线性保留并维持自身色相）
        // `: SV_Target` 语义告诉 GPU：把返回的 RGBA 颜色写进当前绑定的目标贴图（RenderTarget）。
        half4 FragExtractBright(Varyings input) : SV_Target
        {
            // 与上面的 SAMPLE_TEXTURE2D_X 配套使用：把顶点阶段传来的 VR 左/右眼索引写入当前片元全局状态，
            // 让紧随其后的 SAMPLE_TEXTURE2D_X 知道该采哪只眼的贴图层；非 VR 项目中该宏编译为空（零开销）。
            // （下方 Pass 1/2/3 片元函数开头的同一句作用相同，不再重复注释）
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
            half3 color = ReadColor(input.texcoord).rgb;

            // Rec.709 人眼加权亮度（绿 71.5% > 红 21.3% > 蓝 7.2%）；字面量加 h 后缀表示 half 精度，避免隐式转换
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
            // 借用 Blit.hlsl 里的全屏顶点函数 Vert（注意 HLSL 区分大小写，首字母必须大写）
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

    // 后处理 Shader 不需要降级回退到默认漫反射 Shader
    FallBack Off
}

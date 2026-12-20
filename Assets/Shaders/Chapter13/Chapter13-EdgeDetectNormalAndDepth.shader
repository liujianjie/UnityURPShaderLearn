Shader "Unity Shaders Book/Chapter 13/Edge Detection Normals And Depth (URP)"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        // 提供 _CameraDepthTexture 声明与 SampleSceneDepth()，自动适配 XR 与多平台深度格式。
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
        // 提供 _CameraNormalsTexture 声明与 SampleSceneNormals()，自动解包八面体编码并返回世界空间 3D 法线。
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareNormalsTexture.hlsl"
        // 隐式提供 3 顶点全屏三角形 Vert / Varyings（input.texcoord）、_BlitTexture（当前源图）与 _BlitScaleBias。
        // _BlitScaleBias 是 URP 自动填入的四维数 (scaleX, scaleY, biasX, biasY)：
        //   - .xy = 有效画面占整张显存贴图的宽高比例（未缩放为 (1, 1)；缩窗或动态分辨率时 < 1，因 RTHandle 池只扩不缩）
        //   - Vert() 已用它把 input.texcoord 映射到有效画面内框 [0, .xy]。
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        half _Chapter13EdgeOnly;
        half4 _Chapter13EdgeColor;
        half4 _Chapter13BackgroundColor;
        float _Chapter13SampleDistance;
        half4 _Chapter13Sensitivity; // .x = 法线灵敏度, .y = 深度灵敏度

        half CheckSame(float d1, float3 n1, float d2, float3 n2)
        {
            // URP 的 SampleSceneNormals 返回世界空间完整 3D 法线，必须比较全部 3 个分量（.xyz）；
            // 若照搬原书 Built-in 只比 .xy，会在 Z 轴朝向翻折的棱边处漏描。
            // 例：顶面 (0,1,0) 与正面 (0,0,-1) 的绝对差为 (0,1,1)，三项之和 2.0 >= 0.1 -> isSameNormal = 0（触发描边）。
            float3 diffNormal = abs(n1 - n2) * _Chapter13Sensitivity.x;
            int isSameNormal = (diffNormal.x + diffNormal.y + diffNormal.z) < 0.1;

            // 深度差与相对阈值 0.1 * d1 比对，而不是与固定常数比对：
            // 远处的斜墙相邻两像素间距按扇形视线等比放大，乘以 d1 可防止远处平墙被误判成边缘噪点。
            float diffDepth = abs(d1 - d2) * _Chapter13Sensitivity.y;
            int isSameDepth = diffDepth < 0.1 * d1;

            // 乘法实现“一票否决”：深度与法线都相似才返回 1.0（保留原画），任一项突变即返回 0.0（描边）。
            return (isSameDepth * isSameNormal) ? 1.0h : 0.0h;
        }

        half4 Frag(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);

            half4 srcColor = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord);

            // 采深度与法线必须用严格落在 [0, 1] 的整屏视口 UV，不能用已被 _BlitScaleBias.xy 缩放过的 input.texcoord（见 L15-L17）；
            // _ScaledScreenParams = (宽, 高, 1 + 1/宽, 1 + 1/高)，故 .zw - 1.0 恒为 1 像素步长，避免误用显存大贴图的 _BlitTexture_TexelSize。
            float2 viewportUV = input.positionCS.xy / _ScaledScreenParams.xy;
            float2 texelSize = _ScaledScreenParams.zw - 1.0;

            // Roberts 交叉算子只采 4 个斜角点（对角线 uv1<->uv2 与 uv3<->uv4），比 3x3 Sobel 省 56% 纹理采样且无横竖/斜边死角。
            float2 uv1 = viewportUV + texelSize * float2( 1.0,  1.0) * _Chapter13SampleDistance;
            float2 uv2 = viewportUV + texelSize * float2(-1.0, -1.0) * _Chapter13SampleDistance;
            float2 uv3 = viewportUV + texelSize * float2(-1.0,  1.0) * _Chapter13SampleDistance;
            float2 uv4 = viewportUV + texelSize * float2( 1.0, -1.0) * _Chapter13SampleDistance;

            // 硬件深度是非线性 1/z 且各平台方向不同（DX11 Reversed-Z 近 1 远 0，OpenGL 近 0 远 1）；
            // 必须先经 Linear01Depth 统一拉直为 [0, 1] 线性比例 z / far，否则远处隔 30m 差值被压扁导致远景漏描。
            float d1 = Linear01Depth(SampleSceneDepth(uv1), _ZBufferParams);
            float d2 = Linear01Depth(SampleSceneDepth(uv2), _ZBufferParams);
            float d3 = Linear01Depth(SampleSceneDepth(uv3), _ZBufferParams);
            float d4 = Linear01Depth(SampleSceneDepth(uv4), _ZBufferParams);

            float3 n1 = SampleSceneNormals(uv1);
            float3 n2 = SampleSceneNormals(uv2);
            float3 n3 = SampleSceneNormals(uv3);
            float3 n4 = SampleSceneNormals(uv4);

            half edge = 1.0h;
            edge *= CheckSame(d1, n1, d2, n2);
            edge *= CheckSame(d3, n3, d4, n4);

            half4 withEdgeColor = lerp(_Chapter13EdgeColor, srcColor, edge);
            half4 onlyEdgeColor = lerp(_Chapter13EdgeColor, _Chapter13BackgroundColor, edge);
            return lerp(withEdgeColor, onlyEdgeColor, _Chapter13EdgeOnly);
        }
        ENDHLSL

        Pass
        {
            Name "EDGE_DETECT_NORMALS_AND_DEPTH"

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            ENDHLSL
        }
    }

    FallBack Off
}

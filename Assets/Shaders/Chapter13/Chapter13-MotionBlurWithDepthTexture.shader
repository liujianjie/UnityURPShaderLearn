Shader "Unity Shaders Book/Chapter 13/Motion Blur With Depth Texture (URP)"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        ZTest Always Cull Off ZWrite Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        // 提供 _CameraDepthTexture 声明与 SampleSceneDepth()，自动适配 XR/多平台深度纹理格式。
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
        // Blit.hlsl 隐式提供全屏三角形 Vert / Varyings（input.texcoord）、_BlitTexture（当前源图）与 _BlitScaleBias。
        // _BlitScaleBias 是 URP 自动填好的 float4(scaleX, scaleY, biasX, biasY)，无需自己声明或传值：
        //   - .xy = 当前有效画面占整张显存贴图的宽/高比例（未缩放时为 (1, 1)；缩窗到 78% 时为 (0.78, 0.78)）
        //   - .zw = 有效画面的起点偏移（调用 Blitter.BlitCameraTexture 时自动补 (0, 0)）
        //   - 为什么会 < 1：URP 的 RTHandle 显存池只扩不缩，窗口变小或开动态分辨率时只画 [0, .xy] 一角，外侧留白。
        //   - Vert() 内部已按 uv * .xy + .zw 算好 input.texcoord（起点已在有效内框里）。
        #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

        float4x4 _Chapter13CurrentVPInverse;
        float4x4 _Chapter13PreviousVP;
        float _Chapter13BlurSize;
        int _Chapter13SampleCount;
        float _Chapter13MaxVelocity;

        half4 Frag(Varyings input) : SV_Target
        {
            UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);

            // viewportUV 严格落在 [0, 1] 整屏视口尺子，供深度采样与世界坐标反推使用；
            // input.texcoord 已被 Vert() 乘过 _BlitScaleBias.xy（落在 [0, .xy] 贴图尺子），当 .xy < 1 时直接拿它反推会算偏屏幕位置。
            float2 viewportUV = input.positionCS.xy / _ScaledScreenParams.xy;

            float depth = SampleSceneDepth(viewportUV);
            #if !UNITY_REVERSED_Z
                // OpenGL 深度纹理存 [0, 1]，但 ComputeClipSpacePosition 需要裁剪空间 Z（[-1, 1]），须重映射；
                // DX11/Metal/Vulkan 启用 Reversed-Z 时采样值本身就是裁剪空间 Z（近 1 远 0），直接原样传入即可。
                depth = lerp(UNITY_NEAR_CLIP_VALUE, 1.0, depth);
            #endif

            // 与下方 ComputeNormalizedDeviceCoordinates 成对互逆（均自动处理 DX/OpenGL 的 Y 翻转与透视除法）：
            //   1. 先用当前帧 VP 逆矩阵把 (viewportUV, depth) 还原回 3D 世界坐标（内部已执行 D / D.w 消去 1/w_c）；
            //   2. 再假定该世界点静止，用上一帧 VP 矩阵重投回上一帧屏幕，直接得到 [0, 1] 空间的上一帧 UV（内部已做 /2 + 0.5）。
            float3 worldPos = ComputeWorldSpacePosition(viewportUV, depth, _Chapter13CurrentVPInverse);
            float2 prevViewportUV = ComputeNormalizedDeviceCoordinates(worldPos, _Chapter13PreviousVP);

            // 当前 UV - 上一帧 UV = 该像素一帧内滑过的视口偏移量（近景大、远景小；相机未动则恒为 0）。
            float2 velocity = viewportUV - prevViewportUV;

            // 限制单帧最大速度模长，防止镜头瞬移或快速甩头时单步跨过半个屏幕。
            float speed = length(velocity);
            if (speed > _Chapter13MaxVelocity)
            {
                velocity *= _Chapter13MaxVelocity / speed;
            }

            // 尺子换算：_BlitScaleBias.xy 是有效画面占整张显存贴图的比例（未缩放为 (1,1)，详解见 L13）；
            // velocity 是 [0, 1] 视口位移，sampleUV 在 [0, .xy] 贴图内框里，须乘 .xy 折算（方向向量只缩放不加 .zw；
            // 例：.xy = 0.78 时，全屏 0.10 对应贴图 0.078）。
            // 总拖尾跨度固定为 2 * velocity * blurSize 并按 (N - 1) 等分：
            //   - 例：N=3 时 3 个落点为 0、+1*v*s、+2*v*s，与《入门精要》原书一致；
            //   - 拉高 N 到 7 时总长度不变、步距缩为 1/3，可将 3 点离散重影融成平滑拖尾。
            int count = max(_Chapter13SampleCount, 2);
            float2 texVelocity = velocity * _BlitScaleBias.xy;
            float2 stepUV = (2.0 * texVelocity * _Chapter13BlurSize) / (count - 1);

            float2 sampleUV = input.texcoord;
            half3 sum = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, sampleUV).rgb;
            for (int it = 1; it < count; it++)
            {
                sampleUV += stepUV;
                // 钳制在 _BlitScaleBias.xy 内：sampler_LinearClamp 只拦到 1.0，拦不住 u > .x 或 v > .y 的 RTHandle 留白黑边。
                float2 clampedUV = clamp(sampleUV, float2(0.0, 0.0), _BlitScaleBias.xy);
                sum += SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, clampedUV).rgb;
            }

            return half4(sum / count, 1.0);
        }
        ENDHLSL

        Pass
        {
            Name "DEPTH_MOTION_BLUR"

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            ENDHLSL
        }
    }

    FallBack Off
}

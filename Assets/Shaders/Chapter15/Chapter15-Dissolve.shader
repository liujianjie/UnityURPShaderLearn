Shader "Unity Shaders Book/Chapter 15/Dissolve"
{
    Properties
    {
        _BurnAmount ("Burn Amount", Range(0.0, 1.0)) = 0.0             // 燃烧水位线（0 = 完整，1 = 全部烧光）
        _LineWidth ("Burn Line Width", Range(0.0, 0.2)) = 0.1          // 洞口上方焦痕带的宽度
        _MainTex ("Base (RGB)", 2D) = "white" {}                       // 主贴图（木箱颜色）
        _BumpMap ("Normal Map", 2D) = "bump" {}                        // 切线空间法线贴图（凹凸细节）
        _BurnFirstColor ("Burn First Color", Color) = (1, 0, 0, 1)     // 焦痕外沿色（偏暖黄/浅焦）
        _BurnSecondColor ("Burn Second Color", Color) = (1, 1, 0, 1)   // 洞口内沿色（偏炭火红/深焦）
        _BurnMap ("Burn Map", 2D) = "white" {}                         // 燃点海拔图（越黑越先烧穿，越白越后烧穿）
    }

    SubShader
    {
        Tags
        {
            "RenderPipeline" = "UniversalPipeline"
            // RenderType 供后处理/管线按“镂空物体”归类。
            "RenderType" = "TransparentCutout"
            // AlphaTest 队列编号 2450，仍在 URP 不透明阶段（0~2500）内，但晚于普通实心物体（Geometry = 2000）绘制：
            // 片元里的 clip() 会打断移动端 GPU 的 Early-Z（提前深度剔除），放后面让前面实心墙先写完深度，就能少算被遮住的消融像素。
            "Queue" = "AlphaTest"
        }

        // 公共代码段：会被下方 4 个 Pass 的 HLSLPROGRAM 自动拼到开头，避免重复写引用和材质参数。
        HLSLINCLUDE
        // Core.hlsl 提供坐标变换、贴图采样宏与基础数学函数；Lighting.hlsl 提供主光、附加光与环境光函数。
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

        // SRP Batcher（URP 降低 DrawCall CPU 开销的批处理机制）硬约束：
        // 同一个 Shader 的全部 Pass 必须看到布局完全一致的 UnityPerMaterial 常量块。
        // 因此下面 3 个后台 Pass 全部手写内联，不借用其他 Shader 的 UsePass。
        CBUFFER_START(UnityPerMaterial)
            half _BurnAmount;
            half _LineWidth;
            half4 _BurnFirstColor;
            half4 _BurnSecondColor;
            // *_ST 存储材质面板里贴图的 Tiling(.xy) 和 Offset(.zw)，供 TRANSFORM_TEX 计算 UV 缩放与偏移。
            float4 _MainTex_ST;
            float4 _BumpMap_ST;
            float4 _BurnMap_ST;
        CBUFFER_END

        // URP 标准贴图与采样器分开声明，方便跨图形 API（DX11/Metal/Vulkan）复用同一套采样状态。
        TEXTURE2D(_MainTex); SAMPLER(sampler_MainTex);
        TEXTURE2D(_BumpMap); SAMPLER(sampler_BumpMap);
        TEXTURE2D(_BurnMap); SAMPLER(sampler_BurnMap);
        ENDHLSL

        // =========================================================================
        // 4 个 Pass 总览（书写序 ≠ 执行序：把核心画面放前面方便阅读，URP 按 LightMode 分阶段点名）
        // - 为什么是 4 个：1 个前台画面（ForwardLit 画最终受光木箱与焦边）
        //                  + 3 个后台供料（ShadowCaster 阴影图 / DepthOnly 纯深度图 / DepthNormals 深度+法线图）。
        //                  因为消融是逐像素挖洞，3 个后台 Pass 必须内联共享 UnityPerMaterial，并同步执行 clip(burnVal - _BurnAmount)，
        //                  否则影子、深度或法线会残留完整方块，导致地面实心假影、深度雾幽灵或边缘检测描出假框。
        // - 一帧真实执行顺序：
        //   阶段 1 (BeforeRenderingShadows)   -> ShadowCaster（最先跑，先算破洞阴影贴图供阶段 3 采样）
        //   阶段 2 (BeforeRenderingPrePasses) -> DepthNormals 与 DepthOnly 互斥二选一
        //                                        （开 SSAO/法线边缘检测跑 DepthNormals 并跳过 DepthOnly；只要深度才跑 DepthOnly；都不要则全跳过）
        //   阶段 3 (BeforeRenderingOpaques)   -> ForwardLit (UniversalForward)（画到屏幕颜色缓冲）
        // =========================================================================

        // [阶段 3 · 前台画面] 消融主体光照（clip 挖洞 + 切线空间法线凹凸 + 主光/附加光 + 双色炭火焦边）
        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            // 关闭背面剔除（默认 Cull Back 会丢掉背对相机的三角形）：正面木板烧穿后，必须画背面内壁，
            // 才能透过破洞看见木箱阴暗内部，而不是一片透明空心。
            Cull Off
            ZWrite On
            ZTest LEqual

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex ForwardVert
            #pragma fragment ForwardFrag

            // 变体宏说明（开头单独的 _ 代表“关闭该组宏的默认档”；加 _fragment 表示只裂变片元着色器，省顶点编译量与变体数）：
            // 1. 主光阴影 4 档：关 / 普通单张 / 级联多张 / 屏幕空间阴影。漏写时 URP 不会定义 MAIN_LIGHT_CALCULATE_SHADOWS，
            //    GetMainLight(shadowCoord) 里的 shadowAttenuation 会恒等于 1，物体收不到实时阴影。
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            // 2. 软阴影 4 档：硬阴影 / 低 / 中 / 高质量滤波。漏写时即使灯光开了软阴影，边缘也会一直是硬锯齿。
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            // 3. 附加光 3 档：关 / 逐顶点 / 逐像素。Scene_15_1 里有一盏 Point light，漏写则点光源完全照不到木箱。
            #pragma multi_compile _ _ADDITIONAL_LIGHTS_VERTEX _ADDITIONAL_LIGHTS
            // 4. 附加光阴影 2 档：关 / 开。仅对片元裂变；漏写时即使点光源/聚光灯打开投射阴影，其遮挡也不会生效。
            #pragma multi_compile_fragment _ _ADDITIONAL_LIGHT_SHADOWS

            struct ForwardAttributes
            {
                float4 positionOS : POSITION;   // 模型空间顶点位置（以木箱自身中心为原点）
                float3 normalOS   : NORMAL;     // 模型空间顶点法线（垂直于表面朝外）
                float4 tangentOS  : TANGENT;    // 模型空间切线（xyz 为贴图 U 轴方向，w 为 +1/-1 用于镜像 UV 修正副切线朝向）
                float2 uv         : TEXCOORD0;  // 原始贴图坐标（0~1）
            };

            struct ForwardVaryings
            {
                // 裁剪空间齐次坐标：GPU 光栅化时自动做透视除法（xyz ÷ w）映射到屏幕；共占 7 个 TEXCOORD（0~6），未超 target 2.0 的 8 个上限。
                float4 positionCS  : SV_POSITION;
                float2 uvMainTex   : TEXCOORD0;
                float2 uvBumpMap   : TEXCOORD1;
                float2 uvBurnMap   : TEXCOORD2;
                float3 positionWS  : TEXCOORD3; // 世界空间位置（以整个场景原点为准）
                float3 normalWS    : TEXCOORD4; // 世界空间法线（TBN 的第 3 根轴）
                float3 tangentWS   : TEXCOORD5; // 世界空间切线（TBN 的第 1 根轴）
                float3 bitangentWS : TEXCOORD6; // 世界空间副切线（TBN 的第 2 根轴）
            };

            ForwardVaryings ForwardVert(ForwardAttributes input)
            {
                ForwardVaryings output;
                // URP 打包函数：一次把模型空间位置算成世界坐标（positionWS）与裁剪坐标（positionCS），避免手写重复矩阵乘法。
                VertexPositionInputs posInputs = GetVertexPositionInputs(input.positionOS.xyz);
                output.positionCS = posInputs.positionCS;
                output.positionWS = posInputs.positionWS;

                // URP 打包函数：把法线、切线转到世界空间（非均匀缩放下自动修正法线不歪斜），
                // 并用叉乘 cross(normalWS, tangentWS) * (tangentOS.w * GetOddNegativeScale()) 算出垂直于前两者的副切线，
                // 这样物体即使做负缩放镜像（如 scale.x = -1），法线凹凸方向也不会反向。
                VertexNormalInputs normalInputs = GetVertexNormalInputs(input.normalOS, input.tangentOS);
                output.normalWS = normalInputs.normalWS;
                output.tangentWS = normalInputs.tangentWS;
                output.bitangentWS = normalInputs.bitangentWS;

                output.uvMainTex = TRANSFORM_TEX(input.uv, _MainTex);
                output.uvBumpMap = TRANSFORM_TEX(input.uv, _BumpMap);
                output.uvBurnMap = TRANSFORM_TEX(input.uv, _BurnMap);
                return output;
            }

            // : SV_Target 表示返回值会直接写进当前渲染目标贴图（即屏幕上的颜色缓冲）。
            half4 ForwardFrag(ForwardVaryings input) : SV_Target
            {
                // 1) 最先查燃点海拔图并挖洞：越黑越靠近 0，越先满足 burnVal - _BurnAmount < 0 被 clip 扔掉。
                // 放最前面可让已烧穿的像素直接退出，省掉后面的法线采样、阴影查询和光照计算。
                half burnVal = SAMPLE_TEXTURE2D(_BurnMap, sampler_BurnMap, input.uvBurnMap).r;
                clip(burnVal - _BurnAmount);

                // 2) 解码法线贴图并从“切线空间”转到“世界空间”：
                // - 贴图颜色字节进 Shader 后先 ÷255 变成 0~1，存不下负数，所以存盘前先做了 v * 0.5 + 0.5；
                //   UnpackNormal 做逆运算还原成 -1~1 的方向向量（例如 RGB(191,128,238) → (0.749,0.502,0.933) → (0.498,0.004,0.867)）。
                // - 切线空间是以“每个像素所在三角形表面”为平地的局部坐标系（X=切线沿 U，Y=副切线沿 V，Z=朝外法线）。
                // - TBN 矩阵把局部 3 轴（tangentWS/bitangentWS/normalWS）按行排好，URP 的 TransformTangentToWorld 内部按行主序左乘
                //   mul(normalTS, tbn) 把表面凸起方向翻译回整个场景统一的世界坐标，第 3 参 true 会自动 SafeNormalize 防止插值缩短或零向量出 NaN。
                // - 注意：配合 Cull Off 画木箱内壁时故意不翻转背面法线，让朝外法线自然背光，呈现阴暗的箱内遮蔽感。
                half3 normalTS = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, input.uvBumpMap));
                half3x3 tbn = half3x3(input.tangentWS, input.bitangentWS, input.normalWS);
                half3 normalWS = TransformTangentToWorld(normalTS, tbn, true);

                half3 albedo = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, input.uvMainTex).rgb;

                // 3) 环境光：SampleSH 采样球谐光照（Unity 把天空/环境色/Light Probe 压成 7 组系数传给 GPU），
                // 按当前像素的世界法线朝向取对应方向的环境底色（朝上偏天色、朝下偏地色，内部已防负值）。
                half3 ambient = SampleSH(normalWS) * albedo;

                // 4) 主光与实时阴影：
                // TransformWorldToShadowCoord 把世界位置换算成太阳阴影贴图上的查询坐标；
                // GetMainLight(shadowCoord) 取出主光方向、颜色、距离衰减（平行光为 1）与阴影遮挡（0 全暗 / 1 全亮）。
                float4 shadowCoord = TransformWorldToShadowCoord(input.positionWS);
                Light mainLight = GetMainLight(shadowCoord);
                half atten = mainLight.distanceAttenuation * mainLight.shadowAttenuation;

                // dot(a, b) 对两个单位向量等于它们夹角的余弦 cosθ（0°=+1 正对光、90°=0 擦边、120°=-0.5 背光）。
                // 用 saturate 夹到 [0, 1] 拦住负数，否则背光面会算出负亮度去倒扣环境光变成死黑。
                // atten 只乘漫反射不乘 ambient，避免掉进阴影里时连四周反射过来的环境底光也被乘没。
                half3 diffuse = mainLight.color * albedo * saturate(dot(normalWS, mainLight.direction)) * atten;

                // 5) 附加光循环（如 Scene_15_1 里的 Point light）：
                // 若当前物体未开启逐像素附加光变体，这段会被编译掉，零额外开销。
                #if defined(_ADDITIONAL_LIGHTS)
                    uint pixelLightCount = GetAdditionalLightsCount();
                    for (uint lightIndex = 0u; lightIndex < pixelLightCount; ++lightIndex)
                    {
                        // 第 3 参传 (1,1,1,1) 表示不使用烘焙 ShadowMask，按实时距离衰减与附加光阴影（若开启）计算。
                        Light addLight = GetAdditionalLight(lightIndex, input.positionWS, half4(1.0h, 1.0h, 1.0h, 1.0h));
                        half addAtten = addLight.distanceAttenuation * addLight.shadowAttenuation;
                        diffuse += addLight.color * albedo * saturate(dot(normalWS, addLight.direction)) * addAtten;
                    }
                #endif

                // 6) 洞口岸边焦痕带（3 处关键保护）：
                // - 为什么要 1 - smoothstep：紧贴洞口时 burnVal - _BurnAmount = 0，smoothstep 返回 0；
                //   但我们需要洞口处焦化权重 = 1（全焦火色）、远离岸上 = 0（全木纹），方向恰好相反。
                // - 为什么要 max(0.001h, _LineWidth)：当面板把 _LineWidth 拖到 0 时，smoothstep 内部会除以宽度触发除零。
                half burnLine = 1.0h - smoothstep(0.0h, max(0.001h, _LineWidth), burnVal - _BurnAmount);

                // 先在浅焦色与深炭色之间按 burnLine 混合，再做 5 次方把中间值压暗并拉大红绿比，做出余烬炭化感
                // （例：(0.65, 0.39, 0.33)^5 ≈ (0.12, 0.01, 0.004)，红绿比从约 1.66:1 拉大到约 12.6:1）。
                // 外层 max(..., 0.0h) 防止部分移动端编译器下接近 0 或微负底数做 pow 产生 NaN 黑块。
                half3 burnColor = lerp(_BurnFirstColor.rgb, _BurnSecondColor.rgb, burnLine);
                burnColor = pow(max(burnColor, 0.0h), 5.0h);

                // 0 进度防漏焦斑保护：实测 burn_noise.png 最暗点约 0.094（< 0.20）。
                // 若 _BurnAmount = 0 且 _LineWidth = 0.2，不乘开关时暗斑会算出 burnLine ≈ 0.35 提前发焦。
                // 注意不能写 step(0.0h, _BurnAmount)，因为 step(edge, x) 在 x >= edge 时返回 1，step(0, 0) 等于 1 会失效。
                half burnFactor = burnLine * step(0.0001h, _BurnAmount);

                half3 finalColor = lerp(ambient + diffuse, burnColor, burnFactor);
                return half4(finalColor, 1.0h);
            }
            ENDHLSL
        }

        // [阶段 1 · 后台阴影] 主光/附加光实时阴影投射（每帧最先跑，与前台同步挖洞让地上影子跟着破洞）
        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            // 正面烧穿后，背面对着太阳的剩余木板仍要往地上投射真实的中空阴影，因此同样关闭背面剔除。
            Cull Off
            ZWrite On
            ZTest LEqual
            // 阴影贴图只记录深度，关闭颜色通道写入可省显存带宽。
            ColorMask 0

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex ShadowVert
            #pragma fragment ShadowFrag
            // 仅对顶点阶段裂变：_ 为平行光（用固定方向 _LightDirection）；开启时为点光源/聚光灯（用 _LightPosition - positionWS 算光向）。
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW

            // 提供下方 ApplyShadowBias() 函数及引擎写入的阴影偏移量。
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

            // URP 在画阴影贴图前从 C# 传进来的全局变量（分别是平行光照射方向、点光/聚光灯世界位置）。
            // 绝不能放进 UnityPerMaterial CBUFFER，否则会被材质数据覆盖并破坏 SRP Batcher。
            float3 _LightDirection;
            float3 _LightPosition;

            struct ShadowAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float2 uv         : TEXCOORD0;
            };

            struct ShadowVaryings
            {
                float4 positionCS : SV_POSITION;
                float2 uvBurnMap  : TEXCOORD0;
            };

            ShadowVaryings ShadowVert(ShadowAttributes input)
            {
                ShadowVaryings output;
                float3 positionWS = TransformObjectToWorld(input.positionOS.xyz);
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);

                #if _CASTING_PUNCTUAL_LIGHT_SHADOW
                    float3 lightDirectionWS = normalize(_LightPosition - positionWS);
                #else
                    float3 lightDirectionWS = _LightDirection;
                #endif

                // ApplyShadowBias 沿光向与法线把顶点稍微推离表面一点，防止物体自己遮自己产生条纹状阴影暗疮（Shadow Acne）。
                float4 positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, lightDirectionWS));

                // 防止偏移把顶点推过灯光近裁剪面被裁掉造成漏光破洞：
                // DX11/Metal/Vulkan 使用反转深度（UNITY_REVERSED_Z，近处深度大、远处小），用 min 钳回；OpenGL 等近处小，用 max 钳回。
                #if UNITY_REVERSED_Z
                    positionCS.z = min(positionCS.z, positionCS.w * UNITY_NEAR_CLIP_VALUE);
                #else
                    positionCS.z = max(positionCS.z, positionCS.w * UNITY_NEAR_CLIP_VALUE);
                #endif

                output.positionCS = positionCS;
                output.uvBurnMap = TRANSFORM_TEX(input.uv, _BurnMap);
                return output;
            }

            half4 ShadowFrag(ShadowVaryings input) : SV_Target
            {
                // 与 ForwardLit 完全一致的挖洞判断：被烧穿处不写入阴影深度，阳光就能透过破洞照亮地面。
                half burnVal = SAMPLE_TEXTURE2D(_BurnMap, sampler_BurnMap, input.uvBurnMap).r;
                clip(burnVal - _BurnAmount);
                return 0;
            }
            ENDHLSL
        }

        // [阶段 2 · 后台预处理 · 与 DepthNormals 互斥] 深度预写 Pass（供只需 _CameraDepthTexture 的深度雾/运动模糊等后处理）
        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Off
            ZWrite On
            // 只把深度写进目标贴图的 R 通道（ZWrite On 同时写硬件深度缓冲），屏蔽 GBA 省显存带宽。
            ColorMask R

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex DepthOnlyVert
            #pragma fragment DepthOnlyFrag

            struct DepthOnlyAttributes
            {
                float4 positionOS : POSITION;
                float2 uv         : TEXCOORD0;
            };

            struct DepthOnlyVaryings
            {
                float4 positionCS : SV_POSITION;
                float2 uvBurnMap  : TEXCOORD0;
            };

            DepthOnlyVaryings DepthOnlyVert(DepthOnlyAttributes input)
            {
                DepthOnlyVaryings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.uvBurnMap = TRANSFORM_TEX(input.uv, _BurnMap);
                return output;
            }

            half DepthOnlyFrag(DepthOnlyVaryings input) : SV_Target
            {
                // 必须同步挖洞：漏写会导致烧穿洞口残留旧深度，污染深度雾、景深或基于深度的运动模糊。
                half burnVal = SAMPLE_TEXTURE2D(_BurnMap, sampler_BurnMap, input.uvBurnMap).r;
                clip(burnVal - _BurnAmount);
                // 片元阶段的 SV_POSITION.z 是硬件插值后的当前像素屏幕深度值（通常为 0~1）。
                return input.positionCS.z;
            }
            ENDHLSL
        }

        // [阶段 2 · 后台预处理 · 与 DepthOnly 互斥] 法线与深度 Pass（同时写 _CameraDepthTexture 与 _CameraNormalsTexture，供 SSAO 与法线边缘检测）
        Pass
        {
            Name "DepthNormals"
            Tags { "LightMode" = "DepthNormals" }
            Cull Off
            ZWrite On

            HLSLPROGRAM
            #pragma target 2.0
            #pragma vertex DepthNormalsVert
            #pragma fragment DepthNormalsFrag
            // 仅对片元阶段裂变：_ 为常规 RGB 直接存法线；开启时对应延迟管线或精简格式的八面体压缩法线存储。
            #pragma multi_compile_fragment _ _GBUFFER_NORMALS_OCT

            struct DepthNormalsAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float2 uv         : TEXCOORD0;
            };

            struct DepthNormalsVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 normalWS   : TEXCOORD0;
                float2 uvBurnMap  : TEXCOORD1;
            };

            DepthNormalsVaryings DepthNormalsVert(DepthNormalsAttributes input)
            {
                DepthNormalsVaryings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.uvBurnMap = TRANSFORM_TEX(input.uv, _BurnMap);
                return output;
            }

            half4 DepthNormalsFrag(DepthNormalsVaryings input) : SV_Target
            {
                // 必须同步挖洞：漏写会在 SSAO 与 Chapter 13.4 边缘检测里留下烧穿洞口的“幽灵方块轮廓”。
                half burnVal = SAMPLE_TEXTURE2D(_BurnMap, sampler_BurnMap, input.uvBurnMap).r;
                clip(burnVal - _BurnAmount);

                #if defined(_GBUFFER_NORMALS_OCT)
                    float3 normalWS = normalize(input.normalWS);
                    // 把 3D 单位法线投影到八面体再展开成 2D 坐标 [-1, 1]（3 个分量压成 2 个分量省空间）。
                    float2 octNormalWS = PackNormalOctQuadEncode(normalWS);
                    // 映射到颜色贴图可存放的 [0, 1] 区间。
                    float2 remappedOctNormalWS = saturate(octNormalWS * 0.5 + 0.5);
                    // 把两个高精度小数拆存进 3 个 8 位 RGB 通道（高 8 位进 R/G，各自低 4 位拼进 B），供后续准确还原。
                    half3 packedNormalWS = PackFloat2To888(remappedOctNormalWS);
                    return half4(packedNormalWS, 0.0h);
                #else
                    float3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                    return half4(normalWS, 0.0h);
                #endif
            }
            ENDHLSL
        }
    }

    // 所有 SubShader 都不兼容当前管线时，回退到 URP 的粉红报错 Shader。
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}

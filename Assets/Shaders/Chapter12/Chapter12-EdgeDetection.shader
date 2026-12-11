
Shader "Unity Shaders Book/Chapter 12/Edge Detection" {
    Properties
    {
        _EdgeOnly("Edge Only", Float) = 1
        _EdgeColor("Edge Color", Color) = (0, 0, 0, 1)
        _BackgroundColor("Background Color", Color) = (1, 1, 1, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        // 全屏后处理标配：不测深度、不背面剔除、不改写场景深度
        // 注意：这三句不决定执行时机，真正控制执行时机的是 EdgeDetectionFeature 里的 passEvent
        ZTest Always Cull Off ZWrite Off
        Pass{
            
			HLSLPROGRAM 
			#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
			// URP 14 官方 Blit 头文件：自带全屏顶点函数 Vert、输入画面 _BlitTexture 和 sampler_LinearClamp
			#include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"
			
			#pragma vertex Vert  
			#pragma fragment FragSobel
            
			// 放 CBUFFER 外面：当 EdgeDetectionFeature 调用 Blitter.BlitCameraTexture 时，
			// Unity 会自动把 m_TempRT 绑定到 _BlitTexture，并把 (1/宽, 1/高, 宽, 高) 填进这里
			float4 _BlitTexture_TexelSize;
			
			// 这 3 个变量的值由 EdgeDetectionFeature.CustomPass.Execute 里的 m_Material.SetFloat/SetColor 每帧传入
            CBUFFER_START(UnityPerMaterial)
                half _EdgeOnly;
                half4 _EdgeColor;
                half4 _BackgroundColor;
			CBUFFER_END

            half luminance(half4 color){
                return 0.2125h * color.r + 0.7154h * color.g + 0.0721h * color.b;
            }
			
            half4 FragSobel(Varyings input) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);

                float2 uv = input.texcoord;
                float2 texel = _BlitTexture_TexelSize.xy;

                // 以当前像素为中心的 3x3 九宫格偏移（单位：纹素）
                const half2 offsets[9] = {
                    half2(-1, -1), half2(0, -1), half2(1, -1),
                    half2(-1,  0), half2(0,  0), half2(1,  0),
                    half2(-1,  1), half2(0,  1), half2(1,  1)
                };

                // Sobel 水平/垂直卷积核
                const half Gx[9] = {
                    -1, 0, 1,
                    -2, 0, 2,
                    -1, 0, 1
                };
                const half Gy[9] = {
                    -1, -2, -1,
                     0,  0,  0,
                     1,  2,  1
                };

                half edgeX = 0;
                half edgeY = 0;
                half4 centerColor = 0;

                for (int it = 0; it < 9; it++)
                {
                    half4 sampleColor = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv + texel * offsets[it]);
                    if (it == 4)
                    {
                        centerColor = sampleColor;
                    }

                    half lum = luminance(sampleColor);
                    edgeX += lum * Gx[it];
                    edgeY += lum * Gy[it];
                }

                // edge 越接近 0 越像边缘，越接近 1 越平坦；saturate 防止强边界算出负数
                half edge = saturate(1.0h - abs(edgeX) - abs(edgeY));

                half4 withEdgeColor = lerp(_EdgeColor, centerColor, edge);
                half4 onlyEdgeColor = lerp(_EdgeColor, _BackgroundColor, edge);
                return lerp(withEdgeColor, onlyEdgeColor, _EdgeOnly);
            }
            ENDHLSL
        }
    }
    FallBack Off
}

/*
让我详细解释一下 `_MainTex_TexelSize` 这个变量的含义和用途。

`_MainTex_TexelSize` 是Unity内置的一个非常有用的变量，它包含了主纹理的像素相关信息。这是一个四维向量(half4/float4)，其中包含的信息如下：

```
_MainTex_TexelSize = (1/width, 1/height, width, height)
```

具体解释：
1. x分量 = 1/纹理宽度（texel的宽度）
2. y分量 = 1/纹理高度（texel的高度）
3. z分量 = 纹理宽度（像素单位）
4. w分量 = 纹理高度（像素单位）

### 实际应用示例：

1. **采样相邻像素**
```hlsl
fixed4 frag(v2f i) : SV_Target
{
    // 获取相邻像素的UV坐标
    float2 uv_up = i.uv + float2(0, _MainTex_TexelSize.y);    // 上方像素
    float2 uv_down = i.uv + float2(0, -_MainTex_TexelSize.y); // 下方像素
    float2 uv_right = i.uv + float2(_MainTex_TexelSize.x, 0); // 右方像素
    float2 uv_left = i.uv + float2(-_MainTex_TexelSize.x, 0); // 左方像素
    
    // 采样这些位置的颜色
    fixed4 color_up = tex2D(_MainTex, uv_up);
    fixed4 color_down = tex2D(_MainTex, uv_down);
    fixed4 color_right = tex2D(_MainTex, uv_right);
    fixed4 color_left = tex2D(_MainTex, uv_left);
}
```

2. **实现模糊效果**
```hlsl
fixed4 frag(v2f i) : SV_Target
{
    float2 texelSize = _MainTex_TexelSize.xy;
    fixed4 color = tex2D(_MainTex, i.uv) * 0.4;
    
    // 简单的5点模糊
    color += tex2D(_MainTex, i.uv + texelSize * float2(1, 0)) * 0.15;
    color += tex2D(_MainTex, i.uv + texelSize * float2(-1, 0)) * 0.15;
    color += tex2D(_MainTex, i.uv + texelSize * float2(0, 1)) * 0.15;
    color += tex2D(_MainTex, i.uv + texelSize * float2(0, -1)) * 0.15;
    
    return color;
}
```

### 使用场景：

1. **图像处理效果**：如模糊、锐化、边缘检测等
2. **后处理效果**：需要访问相邻像素时
3. **UV坐标计算**：需要精确的像素级操作时

### 注意事项：

1. `uniform` 关键字表示这是一个全局变量，Unity会自动设置其值
2. `half4` 是精度较低的浮点数类型，在移动平台上性能更好
3. 这个变量会随着纹理的分辨率变化而自动更新

这个变量在编写自定义shader时非常有用，特别是在需要进行像素级操作或者需要知道纹理分辨率的情况下。
*/

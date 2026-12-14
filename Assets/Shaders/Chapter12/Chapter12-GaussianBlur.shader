
Shader "Unity Shaders Book/Chapter 12/Gaussian Blur" {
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
        
        // delta是从中心到第一个邻居的UV偏移。两个方向共用相同的五点权重
        half4 Blur5(float2 uv, float2 delta)
        {
            half4 color = ReadColor(uv) * 0.4026h;
            color += (ReadColor(uv - delta) + ReadColor(uv + delta)) * 0.2442h;
            color += (ReadColor(uv - 2 * delta) + ReadColor(uv + 2 * delta)) * 0.2442h;
            return color;
        }
    
        half4 FragVertical(Varyings input) :SV_Target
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
            
        Pass{
            Name "GAUSSIAN_BLUR_VERTICAL"       // 为了 其它效果在高斯模糊的基础上实现，需要用名字来引用
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragVertical
            ENDHLSL
        }

        Pass{
            Name "GAUSSIAN_BLUR_HORIZONTAL"       // 为了 其它效果在高斯模糊的基础上实现，需要用名字来引用

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment FragHorizontal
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

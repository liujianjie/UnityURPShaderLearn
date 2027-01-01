# Shader 学习笔记

这里记录学习 Unity URP Shader 过程中提出的问题、推导过程和最终结论。

## 组织方式

Codex 在本仓库回答学习问题时，会依据 [自动整理规则](../.agents/skills/shader-principle-explainer/references/study-notes-archiving.md) 判断结论是否值得留档。能复用的机制、容易混淆的区别和可验证的实验写进对应笔记；没有新结论的重复追问和一次性的操作不单独记录。后续追问补到原条目。

## 通用专题

- [计算机图形学基础](Graphics-Fundamentals.md)：坐标系、视图矩阵、NDC 与齐次坐标、插值与法线。
- [Unity 与 Shader 实践](Unity-Shader-Practice.md)：精度、相机变量、HLSL 函数、ShaderLab 写法。

## 章节索引

- [Chapter 9：前向渲染、光照方向与材质常量缓冲区](Chapter09-ForwardRendering.md)
- [Chapter 9：URP 阴影 Shader 问答](Chapter09-Shadow-QA.md) · [灯光矩阵第一行推导](Chapter09-Shadow-QA.md#view-first-row)
- [Chapter 10：环境反射与折射](Chapter10-Reflection-Refraction.md) · [玻璃三维演示](Chapter10-GlassRefraction-3D.html)
- [Chapter 11：序列帧动画怎样按时间选择 UV](Chapter11-ImageSequenceAnimation.md) · [逐步教程（HTML）](Chapter11-ImageSequenceAnimation.html)
- [Chapter 11：滚动背景为什么能循环](Chapter11-ScrollingBackground.md) · [逐步教程（HTML）](Chapter11-ScrollingBackground.html)
- [Chapter 11：水面顶点为什么会摆动，阴影怎样跟上](Chapter11-VertexAnimationWithShadow.md) · [顶点动画实验（HTML）](Chapter11-VertexAnimationWithShadow.html)
- [Chapter 11：广告牌怎样朝向相机](Chapter11-Billboard.md) · [坐标轴与顶点实验（HTML）](Chapter11-Billboard.html)
- [Chapter 12：URP 自定义后处理框架（VolumeComponent + RendererFeature + RenderPass）](Chapter12-PostProcessingFramework.md)
- [Chapter 12：边缘检测（Sobel 卷积算子）](Chapter12-EdgeDetection.md) · [3D 卷积可视化实验（HTML）](Chapter12-EdgeDetection.html)
- [Chapter 12.4：从边缘检测改到全屏高斯模糊](Chapter12-GaussianBlur.md) · [调用链与双图倒手可视化（HTML）](Chapter12-GaussianBlur.html) · [URP 14 完整示例](Examples/Chapter12-GaussianBlur/)
- [Chapter 12.5：Bloom（泛光 / 辉光）底层原理与 URP 14 避坑](Chapter12-Bloom.md) · [前后效果交互对比（HTML）](Chapter12-Bloom.html)
- [Chapter 12.6：运动模糊（帧累积法）原理与 URP 14 避坑](Chapter12-MotionBlur.md) · [前后对比与 1D 切片实验（HTML）](Chapter12-MotionBlur.html) · [URP 14 完整示例](Examples/Chapter12-MotionBlur/)
- [Chapter 13.2：使用深度纹理实现运动模糊原理与 URP 14 避坑](Chapter13-MotionBlurWithDepthTexture.md) · [2D 前后对比实验（HTML）](Chapter13-MotionBlurWithDepthTexture.html) · [Frag() 3D 原理实验（Three.js）](Chapter13-MotionBlurWithDepthTexture-3D.html)
- [Chapter 13.3：使用深度纹理实现全局雾效原理与 URP 14 避坑](Chapter13-FogWithDepthTexture.md) · [原理与交互实验（HTML）](Chapter13-FogWithDepthTexture.html)
- [Chapter 13.4：基于法线和深度纹理的边缘检测原理与 URP 14 实现](Chapter13-EdgeDetectNormalsAndDepth.md) · [原理、3D 视口与交互实验（HTML）](Chapter13-EdgeDetectNormalsAndDepth.html)
- [Chapter 14.1：卡通风格的渲染（Toon Shading）原理与 URP 14 实现](Chapter14-ToonShading.md) · [原理与交互实验（HTML）](Chapter14-ToonShading.html)
- [Chapter 14.2：素描风格的渲染（Hatching）原理与 URP 14 实现](Chapter14-Hatching.md) · [原理与交互实验（HTML）](Chapter14-Hatching.html)
- [Chapter 14.2：素描风格的渲染（Hatching）原理与 URP 14 迁移](Chapter14-Hatching.md)
- [Chapter 15.1：消融效果（Dissolve）原理与 URP 14 迁移](Chapter15-Dissolve.md) · [原理与 3D 交互实验（HTML）](Chapter15-Dissolve.html)

## 我的理解

- [我对 Shader 的理解](My-Shader-Notes.md)：保留我用自己话说清楚的总结。

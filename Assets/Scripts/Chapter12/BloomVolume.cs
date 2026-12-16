using System;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// Bloom 参数配置单：挂在场景 Global Volume Profile 中，由 BloomFeature 每帧读取。
[Serializable, VolumeComponentMenu("Custom/Chapter12 Bloom")]
public class BloomVolume : VolumeComponent, IPostProcessComponent
{
    // 后处理总开关（需同时勾选左侧覆写框与右侧复选框）
    public BoolParameter isEnable = new BoolParameter(false);

    // 亮度门槛：低于该值的像素归零；上限 4.0 兼顾 LDR(0~1) 与 HDR(>1) 场景
    public ClampedFloatParameter luminanceThreshold = new ClampedFloatParameter(0.6f, 0f, 4f);

    // 模糊轮数（每轮 = 1 次竖向 + 1 次横向）；设为 0 可跳过模糊，只看抠亮叠加结果
    public ClampedIntParameter iterations = new ClampedIntParameter(3, 0, 4);

    // 模糊步长增量：第 i 轮取样跨度 = 1 + i * blurSpread，拉得过大会跳格出重影
    public ClampedFloatParameter blurSpread = new ClampedFloatParameter(0.6f, 0.1f, 3f);

    // 降采样倍数：先把亮部图缩小再模糊，既省算力又扩大光晕范围
    public ClampedIntParameter downSample = new ClampedIntParameter(2, 1, 8);

    // 返回 false 时本帧直接跳过渲染，零 GPU 开销
    public bool IsActive() => isEnable.value;

    // 高斯模糊需要读取周围邻居像素，不支持移动端 Tile 原地合并
    public bool IsTileCompatible() => false;
}

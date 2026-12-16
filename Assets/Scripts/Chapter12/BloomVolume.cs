using System;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter12 Bloom")]
public class BloomVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);

    // 亮度门槛：低于该值的像素归零；上限 4.0 同时兼容 LDR(0~1) 与 HDR(>1) 场景
    public ClampedFloatParameter luminanceThreshold = new ClampedFloatParameter(0.6f, 0f, 4f);

    // 模糊轮数（每轮 = 竖向 + 横向各 1 次）；设为 0 可直接看未模糊的亮部叠加效果
    public ClampedIntParameter iterations = new ClampedIntParameter(3, 0, 4);

    // 第 i 轮采样跨度 = 1 + i * blurSpread；过大会跳格出重影
    public ClampedFloatParameter blurSpread = new ClampedFloatParameter(0.6f, 0.1f, 3f);

    // 降采样倍数：缩小亮部图再模糊，省算力且扩大光晕半径
    public ClampedIntParameter downSample = new ClampedIntParameter(2, 1, 8);

    public bool IsActive() => isEnable.value;

    // 高斯模糊存在跨像素采样，不能 Tile 原地合并
    public bool IsTileCompatible() => false;
}

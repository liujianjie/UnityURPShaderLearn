using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter12 Gaussian Blur")]
public class GaussianBlurVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);

    // 模糊迭代次数
    public ClampedIntParameter iterations = new ClampedIntParameter(3, 1, 4);

    // 每轮增加的采样间距
    public ClampedFloatParameter blurSpread = new ClampedFloatParameter(0.5f, 0.1f, 3f);

    // 降采样倍数
    public ClampedIntParameter downSample = new ClampedIntParameter(2, 1, 8);

    public bool IsActive() => isEnable.value;
    public bool IsTileCompatible() => false;
}
using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter12 Gaussian Blur")]
public class GaussianBlurVolume : VolumeComponent, IPostProcessComponent
{
    // 其他场景没有开启这个 Override 时，Feature 不会安排模糊。
    public BoolParameter isEnable = new BoolParameter(false);

    [Tooltip("一轮包含一次竖向和一次横向模糊")]
    public ClampedIntParameter iterations = new ClampedIntParameter(3, 1, 4);

    [Tooltip("从第二轮起，每轮增加多少个小图像素的采样间距")]
    public ClampedFloatParameter blurSpread = new ClampedFloatParameter(0.5f, 0.1f, 3f);

    [Tooltip("宽和高各除以这个数。设为 2 时，小图只有原图四分之一的像素")]
    public ClampedIntParameter downSample = new ClampedIntParameter(2, 1, 8);

    public bool IsActive() => isEnable.value;
    public bool IsTileCompatible() => false;
}

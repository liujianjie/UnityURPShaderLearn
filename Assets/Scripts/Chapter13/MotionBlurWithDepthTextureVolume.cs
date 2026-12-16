using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter13 Motion Blur With Depth Texture")]
public class MotionBlurWithDepthTextureVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);

    // 沿像素速度箭头迈出的步长倍率（0 直接跳过）；
    // 调大拖尾变长，但 sampleCount=3 时拉过头（如 >1.0）会因采样跨度大于物体宽度而裂成 3 个离散重影。
    public ClampedFloatParameter blurSize = new ClampedFloatParameter(0.5f, 0f, 2f);

    // 默认 3 严格对照《入门精要》13.2；总拖尾跨度固定为 2 * velocity * blurSize，
    // 调高到 5~9 只增加采样密度而不拉长拖尾，可直观验证“加采样数消除重影”。
    public ClampedIntParameter sampleCount = new ClampedIntParameter(3, 3, 9);

    // 单帧 UV 速度模长上限（0.05 = 最多跨屏幕宽度的 5%），
    // 防止镜头瞬移、切视角或快速甩头时单步跨过半个屏幕造成满屏撕裂。
    public ClampedFloatParameter maxVelocity = new ClampedFloatParameter(0.05f, 0.01f, 0.25f);

    public bool IsActive() => isEnable.value && blurSize.value > 0f;

    // 需沿屏幕任意方向跨像素采样，无法在 Tile-Based 阶段原地合并。
    public bool IsTileCompatible() => false;
}

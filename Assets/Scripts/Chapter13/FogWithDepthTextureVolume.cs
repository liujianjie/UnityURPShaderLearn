using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter13 Fog With Depth Texture")]
public class FogWithDepthTextureVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);

    // 整体雾浓度倍率；0 时直接跳过本 Pass。调大（如 2.0）会让原本半透明的腰部提前变成纯雾色。
    public ClampedFloatParameter fogDensity = new ClampedFloatParameter(1.0f, 0f, 3.0f);

    // 默认色与 Scene_13_3 原场景一致；关闭 HDR 与 Alpha 通道（雾只混 RGB），保留取色器。
    public ColorParameter fogColor = new ColorParameter(new Color(0.698f, 0.706f, 0.694f, 1f), false, false, true);

    // 必须用 FloatParameter 而非 MinFloatParameter(..., 0f)：Scene_13_3 地面在 y = -1.5，下限锁 0 会调不到原场景雾底。
    // 要求 fogEnd > fogStart；两者间距越窄，雾面边界越像一刀切的云海。
    public FloatParameter fogStart = new FloatParameter(-1.5f);
    public FloatParameter fogEnd = new FloatParameter(3.0f);

    public bool IsActive() => isEnable.value && fogDensity.value > 0f;

    public bool IsTileCompatible() => false;
}

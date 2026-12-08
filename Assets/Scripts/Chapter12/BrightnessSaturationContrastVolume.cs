using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter12 Brightness Saturation Contrast")]
public class BrightnessSaturationContrastVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);
    public ClampedFloatParameter brightness = new ClampedFloatParameter(1.0f, 0.0f, 3.0f);
    public ClampedFloatParameter saturation = new ClampedFloatParameter(1.0f, 0.0f, 3.0f);
    public ClampedFloatParameter contrast = new ClampedFloatParameter(1.0f, 0.0f, 3.0f);
    
    public bool IsActive() => isEnable.value;
    public bool IsTileCompatible() => false;   
}

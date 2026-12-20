using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter13 Edge Detect Normals And Depth")]
public class EdgeDetectNormalsAndDepthVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);

    // 0 = 描边叠加在原画上；1 = 抽掉原画，只剩纯背景色上的线稿。
    public ClampedFloatParameter edgesOnly = new ClampedFloatParameter(0.0f, 0f, 1f);

    // 默认黑边白底，与 Scene_13_42 原场景一致；关闭 HDR 与 Alpha（描边只混 RGB），保留取色器。
    public ColorParameter edgeColor = new ColorParameter(Color.black, false, false, true);
    public ColorParameter backgroundColor = new ColorParameter(Color.white, false, false, true);

    // Roberts 斜角探针向外跨的像素格数；调大后边界两侧多圈像素同时跨界触发，描边变粗。
    public ClampedFloatParameter sampleDistance = new ClampedFloatParameter(1.0f, 0.5f, 4.0f);

    // 灵敏度倍率：任一项调 0 即关闭对应通道（depth=0 丢前后平行遮挡外轮廓，normals=0 丢物体内部折棱）；
    // 两者同时为 0 时 IsActive() 返回 false，直接跳过整条 Pass。
    public ClampedFloatParameter sensitivityDepth = new ClampedFloatParameter(1.0f, 0f, 5.0f);
    public ClampedFloatParameter sensitivityNormals = new ClampedFloatParameter(1.0f, 0f, 5.0f);

    public bool IsActive() => isEnable.value && (sensitivityDepth.value > 0f || sensitivityNormals.value > 0f);

    public bool IsTileCompatible() => false;
}

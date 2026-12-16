using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

[Serializable, VolumeComponentMenu("Custom/Chapter12 Motion Blur")]
public class MotionBlurVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);

    // 每帧保留“旧底片”的比例（传给 Shader 的当前帧权重会反转为 1 - blurAmount）。
    // 0 = 完全无拖尾直接跳过；上限卡在 0.9 是因为设成 1.0 时新帧权重归零，画面会彻底定格不再更新。
    public ClampedFloatParameter blurAmount = new ClampedFloatParameter(0.5f, 0f, 0.9f);

    // 默认关闭以严格对照书本固定比例；开启后按 60 FPS 基准做幂次折算，
    // 避免 120 FPS 下单位时间覆盖次数翻倍导致拖尾长度缩水一半。
    public BoolParameter frameRateIndependent = new BoolParameter(false);

    public bool IsActive() => isEnable.value && blurAmount.value > 0f;

    // 必须跨帧读取持久化历史底片，无法在移动端 Tile-Based 阶段逐像素原地合并。
    public bool IsTileCompatible() => false;
}

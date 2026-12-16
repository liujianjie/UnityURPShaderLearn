using System;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// Bloom 参数配置单（挂在场景 Global Volume Profile 中，由 BloomFeature 每帧读取）
[Serializable, VolumeComponentMenu("Custom/Chapter12 Bloom")]
public class BloomVolume : VolumeComponent, IPostProcessComponent
{
    public BoolParameter isEnable = new BoolParameter(false);

    // 亮度门槛：低于此值的像素在 Pass 0 归零，不参与发光。
    // 调太低会让普通墙面/天空也进入模糊，导致整屏发灰起雾；
    // LDR 场景（0~1）一般取 0.55~0.75，开启 HDR 后可设到 1.0 以上只让真正的高光/自发光出光晕。
    public ClampedFloatParameter luminanceThreshold = new ClampedFloatParameter(0.6f, 0f, 4f);

    // 模糊轮数（每轮 = 1 次竖向 + 1 次横向）：轮数越多光晕越宽越柔，GPU Blit 次数也线性增加。
    // 设为 0 可跳过模糊，只看抠亮后直接叠加的效果。
    public ClampedIntParameter iterations = new ClampedIntParameter(3, 0, 4);

    // 步长增量：第 i 轮（从 0 起）传给 Shader 的采样跨度是 1 + i * blurSpread。
    // 注意：当 iterations = 1 时只有 i = 0，跨度恒为 1.0，改此项不会生效；
    // 跨度拉得过大会跳格漏采样，光晕外圈会出现一圈圈重影。
    public ClampedFloatParameter blurSpread = new ClampedFloatParameter(0.6f, 0.1f, 3f);

    // 降采样倍数：先把亮部图按 1/downSample 缩小再模糊（如 2 表示像素量降为 1/4）。
    // 光晕本身不需要高清细节，缩图既大幅省算力，又让同样的 5 点模糊核覆盖更大的屏幕范围。
    public ClampedIntParameter downSample = new ClampedIntParameter(2, 1, 8);

    public bool IsActive() => isEnable.value;

    // 跨像素模糊不能在移动端 Tile 内存中原地完成，必须返回 false
    public bool IsTileCompatible() => false;
}

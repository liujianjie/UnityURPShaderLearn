using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// 【角色定位】Bloom（泛光 / 辉光）的“参数配置单”（纯数据载体，不主动执行渲染）。
// 挂在场景的 Global Volume -> Profile 里；URP 每帧会自动把当前生效的 Volume 混合进 VolumeManager.instance.stack，
// 再由 BloomFeature.AddRenderPasses() 读取这里的参数并交给 BloomPass 执行。
//
// VolumeComponentMenu 决定了在 Inspector 里点 Add Override 时看到的菜单路径。
[Serializable, VolumeComponentMenu("Custom/Chapter12 Bloom")]
public class BloomVolume : VolumeComponent, IPostProcessComponent
{
    // 必须使用 URP 提供的 *Parameter 包装类型（而不是普通 bool/int/float）：
    // 1. Inspector 左侧才会出现“覆写勾选框（Override）”；
    // 2. 多个局部 Volume 重叠时，URP 才能按权重自动插值混合。读取真实数值时用 .value。

    // 后处理总开关：勾选左侧覆写框后，再勾选右侧复选框才会真正启用 Bloom。
    public BoolParameter isEnable = new BoolParameter(false);

    // 亮度门槛（默认 0.6，范围 0 ~ 4）：
    // 像素亮度低于该值会被压成 0（不产生光晕），高于该值才会保留超出部分进入模糊通道。
    // 上限给到 4.0，既兼容普通 LDR 场景（0~1，如 Scene_12.5 的樱花图，建议 0.55~0.75），
    // 也兼容开启 HDR 的高亮度自发光物体（亮度 > 1.0 时把门槛设到 1.0 以上，避免普通白墙误发光）。
    public ClampedFloatParameter luminanceThreshold = new ClampedFloatParameter(0.6f, 0f, 4f);

    // 模糊迭代轮数（默认 3，范围 0 ~ 4）：
    // 每 1 轮包含“1 次竖向模糊 + 1 次横向模糊”；轮数越多光晕扩得越宽越柔和，GPU Blit 次数也越多。
    // 设为 0 时跳过模糊，只把抠出的亮部直接叠回原图，便于观察第一步提取结果。
    public ClampedIntParameter iterations = new ClampedIntParameter(3, 0, 4);

    // 每轮增加的采样间距（默认 0.6，范围 0.1 ~ 3.0）：
    // 第 i 轮（i 从 0 开始）传给 Shader 的间距是 1 + i * blurSpread。
    // 适当加大能迅速撑宽光晕；跨得过大会跳格漏采样，边缘可能出现一圈圈重影。
    public ClampedFloatParameter blurSpread = new ClampedFloatParameter(0.6f, 0.1f, 3f);

    // 降采样倍数（默认 2，范围 1 ~ 8）：
    // 把抠出来的亮部图先按 1/downSample 缩小宽高再模糊（如 2 表示像素量减为 1/4），
    // 光晕本身不需要高清细节，缩图既大幅省算力，又能用同样步长摊出更大一圈柔光。
    public ClampedIntParameter downSample = new ClampedIntParameter(2, 1, 8);

    // 光晕叠加强度（默认 1.0，范围 0 ~ 3）：
    // 设为 1.0 时严格等价于原书的 `原图 + 光晕图`；调大可增强辉光存在感，调为 0 等价于不叠加。
    public ClampedFloatParameter bloomIntensity = new ClampedFloatParameter(1f, 0f, 3f);

    // 调试开关：勾选后直接把中间产物（抠亮 + 模糊后的光晕图）输出到屏幕，不与原图叠加。
    // 对应旧版 Bloom.cs 里注释掉的“显示提取亮度的图像”，方便在 Game 窗口直观检查门槛和模糊范围。
    public BoolParameter debugShowGlowOnly = new BoolParameter(false);

    // 供 BloomFeature 查询：返回 false 时本帧直接跳过，零 GPU 开销。
    public bool IsActive() => isEnable.value;

    // 是否支持移动端 Tile-Based 合并优化：
    // Bloom 包含多轮高斯模糊，需要读取周围邻居像素（跨像素依赖），必须返回 false。
    public bool IsTileCompatible() => false;
}

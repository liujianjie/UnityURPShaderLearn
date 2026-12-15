using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// 【角色定位】高斯模糊的“参数配置单”（纯数据载体，不主动执行渲染）。
// 挂在场景的 Global Volume -> Profile 里；URP 每帧会自动把当前生效的 Volume 混合进 VolumeManager.instance.stack，
// 再由 GaussianBlurFeature.AddRenderPasses() 读取这里的参数并交给 RenderPass 执行。
//
// VolumeComponentMenu 决定了在 Inspector 里点 Add Override 时看到的菜单路径。
[Serializable, VolumeComponentMenu("Custom/Chapter12 Gaussian Blur")]
public class GaussianBlurVolume : VolumeComponent, IPostProcessComponent
{
    // 必须使用 URP 提供的 *Parameter 包装类型（而不是普通 bool/int/float）：
    // 1. Inspector 左侧才会出现“覆写勾选框（Override）”；
    // 2. 多个局部 Volume 重叠时，URP 才能按权重自动插值混合。读取真实数值时用 .value。

    // 后处理总开关：勾选左侧覆写框后，再勾选右侧复选框才会真正启用模糊。
    public BoolParameter isEnable = new BoolParameter(false);

    // 模糊迭代轮数（默认 3，范围 1~4）：
    // 每 1 轮包含“1 次竖向模糊 + 1 次横向模糊”；轮数越多越糊，GPU Blit 次数也越多。
    public ClampedIntParameter iterations = new ClampedIntParameter(3, 1, 4);

    // 每轮增加的采样间距（默认 0.5，范围 0.1~3.0）：
    // 第 i 轮（i 从 0 开始）传给 Shader 的间距是 1 + i * blurSpread。
    // 注意：只跑 1 轮（i = 0）时，改这个值不会生效。
    public ClampedFloatParameter blurSpread = new ClampedFloatParameter(0.5f, 0.1f, 3f);

    // 降采样倍数（默认 2，范围 1~8）：
    // 先把原图宽、高各除以该数缩小再模糊（如 2 表示像素量降为 1/4），既省性能又让模糊范围更大。
    public ClampedIntParameter downSample = new ClampedIntParameter(2, 1, 8);

    // 供 GaussianBlurFeature 查询：返回 false 时本帧直接跳过，零 GPU 开销。
    public bool IsActive() => isEnable.value;

    // 是否支持移动端 Tile-Based 合并优化：
    // 高斯模糊需要读取周围多个邻居像素（跨像素依赖），不能逐像素原地完成，必须返回 false。
    public bool IsTileCompatible() => false;
}
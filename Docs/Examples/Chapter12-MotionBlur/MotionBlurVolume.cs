using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// 【角色定位】运动模糊的“参数配置单”（纯数据载体，不主动执行渲染）。
// 挂在场景的 Global Volume -> Profile 里，由 URP 每帧自动混合进 VolumeManager.instance.stack，
// 再由 MotionBlurFeature.AddRenderPasses() 读取并传递给 RenderPass。
[Serializable, VolumeComponentMenu("Custom/Chapter12 Motion Blur")]
public class MotionBlurVolume : VolumeComponent, IPostProcessComponent
{
    // 后处理总开关：勾选左侧覆写框后再勾选右侧复选框，才真正启用运动模糊。
    public BoolParameter isEnable = new BoolParameter(false);

    // 模糊拖尾强度（默认 0.5，范围 0 ~ 0.9）：
    // 代表每帧保留“旧底片”的比例；传给 Shader 的当前帧权重为 1 - blurAmount。
    // 上限卡在 0.9 是为了防止设成 1.0 时完全不再写入新画面导致定格。
    public ClampedFloatParameter blurAmount = new ClampedFloatParameter(0.5f, 0f, 0.9f);

    // 是否按帧耗时换算保留率（默认关闭，严格对应原书 1 - blurAmount 公式）：
    // 开启后按 60 FPS 为基准做指数折算，使高/低帧率下拖尾持续时间接近一致。
    public BoolParameter frameRateIndependent = new BoolParameter(false);

    // 只有总开关打开且强度大于 0 时才执行；为 false 时零 GPU 开销并重置历史底片。
    public bool IsActive() => isEnable.value && blurAmount.value > 0f;

    // 需要跨帧读取持久化累积贴图，不能走移动端 Tile-Based 合并优化。
    public bool IsTileCompatible() => false;
}

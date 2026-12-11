using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

/// <summary>
/// 【URP 后处理角色 1/3：参数配置单（数据层）】
///
/// 作用：
/// 1. 它继承自 VolumeComponent（底层是 ScriptableObject），不是 MonoBehaviour，所以【不能挂在物体/相机上】。
/// 2. 它本身不执行任何渲染代码，只负责把可调参数暴露给场景中的 Global/Local Volume 面板。
/// 3. 每一帧 URP 会自动把场景中所有影响当前相机的 Volume 按优先级和距离权重混合，
///    结果存进全局栈 VolumeManager.instance.stack，供 EdgeDetectionFeature 读取。
/// </summary>
// [Serializable]：让这些参数能被序列化保存到 Volume Profile (.asset) 文件里
// [VolumeComponentMenu(...)]：决定点 Add Override 时在菜单里显示的分组路径
[Serializable, VolumeComponentMenu("Custom/Chapter12 Edge Detection")]
public class EdgeDetectionVolume : VolumeComponent, IPostProcessComponent
{
    // 为什么不用普通 bool / float / Color？
    // 因为普通字段只能存一个数，既没法在面板显示左侧的“覆写勾选框（Override）”，
    // 也无法在相机走进局部 Volume 时自动做平滑插值。
    // 使用 URP 的 VolumeParameter 包装类型后，面板就有覆写框和混合能力；读取真值时用 .value。

    [Tooltip("总开关：勾选覆写且打开为 true 时，EdgeDetectionFeature 才会执行边缘检测")]
    public BoolParameter isEnable = new BoolParameter(false);

    [Tooltip("0 = 原图叠加描边；1 = 纯背景色 + 描边（线稿模式）；中间值在两者间过渡")]
    public ClampedFloatParameter edgesOnly = new ClampedFloatParameter(0.0f, 0.0f, 1.0f);

    [Tooltip("检测出来的边缘线条颜色")]
    public ColorParameter edgeColor = new ColorParameter(Color.black);

    [Tooltip("纯线稿模式（edgesOnly > 0）下，非边缘区域显示的背景颜色")]
    public ColorParameter backgroundColor = new ColorParameter(Color.white);

    // 供 EdgeDetectionFeature.AddRenderPasses 查询：返回 false 时本帧直接跳过后处理，零 GPU 开销
    public bool IsActive() => isEnable.value;

    // 告诉 URP 是否支持移动端 Tile-Based 合并渲染。
    // 边缘检测需要采样周围 3x3 共 9 个像素（跨像素依赖），无法逐像素独立合并，必须返回 false。
    public bool IsTileCompatible() => false;
}

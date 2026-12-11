using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

/// <summary>
/// 【URP 后处理角色 2/3：管线插头 / 调度员（ScriptableRendererFeature）】
///
/// 挂在哪里：URP Renderer 资产（如 URP-HighFidelity-Renderer.asset）的 Renderer Features 列表里。
/// 作用：
/// - 启动/重新加载时：创建临时材质和真正干活的 RenderPass（Create）
/// - 每帧每个相机：检查条件并从 Volume 栈取参数，决定要不要把 Pass 塞进本帧渲染队列（AddRenderPasses）
/// - 销毁时：释放材质和临时 RT，防止内存/显存泄漏（Dispose）
/// </summary>
public class EdgeDetectionFeature : ScriptableRendererFeature
{
    // 真正决定“后处理在什么时候执行”的开关（不是 Shader 里的 ZTest Always）。
    // BeforeRenderingPostProcessing = 场景不透明和透明物体都画完之后、Unity 内置 Bloom/调色之前。
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    // 在 Renderer Feature 面板拖入 Chapter12-EdgeDetection.shader
    public Shader shader;

    private Material m_Material; // 运行时根据 shader 动态创建的内存材质（不生成 .mat 磁盘文件）
    private CustomPass m_Pass;   // 真正录制 GPU 渲染指令的“施工队”

    // 生命周期 ①【初始化：只执行一次（管线加载、脚本重编译或修改面板参数时触发）】
    public override void Create()
    {
        if (shader == null)
        {
            Debug.LogError("EdgeDetectionFeature: Shader is null.");
            return;
        }

        // CoreUtils.CreateEngineMaterial 会标记 HideAndDontSave，避免在场景里留下脏资源
        m_Material = CoreUtils.CreateEngineMaterial(shader);
        m_Pass = new CustomPass(m_Material)
        {
            renderPassEvent = passEvent
        };
    }

    // 生命周期 ②【每帧每相机执行一次：只负责“判断 + 入队”，不在这里画东西】
    // 注意：URP 14 禁止在此阶段访问 renderer.cameraColorTargetHandle（此时管线尚未开始执行，访问会报错）。
    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        if (m_Pass == null || m_Material == null) return;

        // 1. 只对 Game 视图和 Scene 视图生效，避免材质预览球、反射探针等辅助相机也跑边缘检测
        var cameraType = renderingData.cameraData.cameraType;
        if (cameraType != CameraType.Game && cameraType != CameraType.SceneView) return;

        // 2. 尊重相机组件上的 Rendering -> Post Processing 勾选框
        if (!renderingData.cameraData.postProcessEnabled) return;

        // 3. 从 URP 全局 Volume 栈取出【已经按权重混合好的】当前帧参数
        var volume = VolumeManager.instance.stack.GetComponent<EdgeDetectionVolume>();
        // 如果场景没配该 Volume 或没勾选 isEnable，直接 return：本帧不入队，零 GPU 开销
        if (volume == null || !volume.IsActive()) return;

        // 4. 把参数交给施工队，并把施工队排进本帧渲染管线队列
        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    // 生命周期 ⑤【清理：切换管线、删除 Feature 或关闭编辑器时释放非托管显存/材质】
    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        CoreUtils.Destroy(m_Material);
    }

    // =========================================================================
    // 【URP 后处理角色 3/3：真正干活的施工队（ScriptableRenderPass）】
    // 只有上面 AddRenderPasses 执行了 renderer.EnqueuePass(m_Pass) 后，
    // URP 才会按 passEvent 指定的时间点依次回调 OnCameraSetup -> Execute。
    // =========================================================================
    private class CustomPass : ScriptableRenderPass
    {
        // 预先把 Shader 属性名转为整数 ID（必须与 Chapter12-EdgeDetection.shader 里的变量名一字不差），
        // 避免每帧传字符串做哈希计算。
        private static readonly int EdgeOnlyId = Shader.PropertyToID("_EdgeOnly");
        private static readonly int EdgeColorId = Shader.PropertyToID("_EdgeColor");
        private static readonly int BackgroundColorId = Shader.PropertyToID("_BackgroundColor");

        private readonly Material m_Material;
        // 性能分析标签：在 Unity Frame Debugger / Profiler 中会显示为 "Chapter12_EdgeDetection" 分组
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter12_EdgeDetection");

        private EdgeDetectionVolume m_Volume;
        // URP 14 临时渲染纹理句柄（替代旧版 RenderTargetHandle）：充当“草稿纸”避免读写同一张画面冲突
        private RTHandle m_TempRT;

        public CustomPass(Material material)
        {
            m_Material = material;
        }

        public void SetVolume(EdgeDetectionVolume volume)
        {
            m_Volume = volume;
        }

        // 生命周期 ③【本帧开始画这个 Pass 前：准备一张与屏幕同分辨率的临时草稿纸】
        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            // 拷贝当前相机颜色缓冲的规格（宽、高、HDR 颜色格式等）
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0; // 后处理只存颜色，不需要深度缓冲，省显存
            desc.msaaSamples = 1;     // 关闭抗锯齿以便片元着色器直接按像素采样

            // 按需分配或复用临时 RT：只要屏幕分辨率没变就不会重新分配显存，避免每帧卡顿
            RenderingUtils.ReAllocateIfNeeded(ref m_TempRT, desc, name: "_TempEdgeDetection");
        }

        // 生命周期 ④【真正录制 GPU 渲染指令的地方（替代 Built-in 的 OnRenderImage）】
        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            if (m_Material == null || m_Volume == null) return;

            // 拿到相机刚画好的整张屏幕颜色图（在 Execute 阶段管线已启动，可以安全获取）
            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            if (cameraColor == null || cameraColor.rt == null) return;

            // C# 不直接画像素，而是从对象池借一张“GPU 命令清单（CommandBuffer）”把命令写进去
            CommandBuffer cmd = CommandBufferPool.Get();

            using (new ProfilingScope(cmd, m_Sampler))
            {
                // 为什么要倒手两次，而不能直接读 cameraColor 再写回 cameraColor？
                // 因为 GPU 禁止对同一张贴图同时读（采样原画面）和写（作为渲染目标输出），否则会花屏或报错。

                // 第 1 步（备份）：把相机当前画面原样拷到草稿纸 m_TempRT
                Blitter.BlitCameraTexture(cmd, cameraColor, m_TempRT);

                // 第 2 步（传参）：把 Volume 面板里混合好的最新参数塞进 Shader 的 UnityPerMaterial
                m_Material.SetFloat(EdgeOnlyId, m_Volume.edgesOnly.value);
                m_Material.SetColor(EdgeColorId, m_Volume.edgeColor.value);
                m_Material.SetColor(BackgroundColorId, m_Volume.backgroundColor.value);

                // 第 3 步（加工并写回）：
                // 底层会把 m_TempRT 自动绑定给 Shader 里的 _BlitTexture（同时引擎自动填充 _BlitTexture_TexelSize），
                // 用 Blit.hlsl 的 Vert 画一个铺满屏幕的全屏三角形，逐像素跑 FragSobel，结果写回 cameraColor。
                Blitter.BlitCameraTexture(cmd, m_TempRT, cameraColor, m_Material, 0);
            }

            // 把录好的命令清单提交给渲染管线执行，清空并归还对象池
            context.ExecuteCommandBuffer(cmd);
            cmd.Clear();
            CommandBufferPool.Release(cmd);
        }

        // 释放临时 RT 占用的显存
        public void Dispose()
        {
            m_TempRT?.Release();
        }
    }
}

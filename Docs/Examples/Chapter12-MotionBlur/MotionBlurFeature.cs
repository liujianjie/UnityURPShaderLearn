using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// 【角色定位】URP 14 运动模糊（帧累积法）Renderer Feature。
// 挂在 URP-HighFidelity-Renderer.asset 的 Renderer Features 列表里，无需挂到 Camera。
public class MotionBlurFeature : ScriptableRendererFeature
{
    // 在 Renderer 资产的 Inspector 面板中拖入 Chapter12-MotionBlur-URP.shader。
    public Shader shader;

    // 插在场景不透明/透明物体画完之后、URP 官方后处理（Bloom/Tonemapping）之前。
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    private MotionBlurPass m_Pass;

    public override void Create()
    {
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new MotionBlurPass(shader, passEvent);
    }

    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        if (m_Pass == null) return;

        var camera = renderingData.cameraData;

        // 仅对 Game 相机生效：避免 SceneView 相机与 Game 相机共用同一张历史底片，导致画面串台或每帧重建失效。
        if (camera.cameraType != CameraType.Game) return;

        // 检查相机后处理开关和 Volume 开关；未启用时标记重置底片，防止下次重新开启时闪出旧残影。
        var volume = VolumeManager.instance.stack.GetComponent<MotionBlurVolume>();
        if (!camera.postProcessEnabled || volume == null || !volume.IsActive())
        {
            m_Pass.ResetHistory();
            return;
        }

        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    private class MotionBlurPass : ScriptableRenderPass
    {
        private static readonly int BlurAmountId = Shader.PropertyToID("_Chapter12MotionBlurAmount");

        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter12_MotionBlur");

        private MotionBlurVolume m_Volume;

        // 跨帧持久化“历史底片”（不能用每帧释放的临时 RT，否则留不住上一帧画面）。
        private RTHandle m_Accumulation;

        // 首帧、分辨率改变或开关重新打开时，先无混合拷贝一帧初始化底片，防止混入黑屏/旧残影。
        private bool m_ResetHistory = true;

        public MotionBlurPass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;
        }

        public void SetVolume(MotionBlurVolume volume)
        {
            m_Volume = volume;
        }

        public void ResetHistory()
        {
            m_ResetHistory = true;
        }

        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            // 分辨率/格式不变时复用显存（返回 false）；首次创建或改变尺寸时重新分配（返回 true）并标记初始化。
            if (RenderingUtils.ReAllocateIfNeeded(
                ref m_Accumulation,
                desc,
                FilterMode.Bilinear,
                name: "_Chapter12MotionBlurAccumulation"))
            {
                m_ResetHistory = true;
            }
        }

        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            var cmd = CommandBufferPool.Get();

            using (new ProfilingScope(cmd, m_Sampler))
            {
                if (m_ResetHistory)
                {
                    // 首帧：把当前清晰画面直接印到历史底片上；屏幕本身就是当前帧，无需再拷回。
                    Blitter.BlitCameraTexture(cmd, cameraColor, m_Accumulation);
                    m_ResetHistory = false;
                }
                else
                {
                    float blur = m_Volume.blurAmount.value;
                    if (m_Volume.frameRateIndependent.value && Time.deltaTime > 0f)
                    {
                        blur = Mathf.Pow(blur, Time.deltaTime * 60f);
                    }

                    // 传给 Shader 的是当前帧权重 α = 1 - blur；旧底片保留权重为 1 - α = blur。
                    cmd.SetGlobalFloat(BlurAmountId, 1f - blur);

                    // 关键：必须显式使用 Load + Store（等价于旧版 MarkRestoreExpected），
                    // 告知 GPU 保留 m_Accumulation 里的上一帧旧底片参与混合，不要丢弃。
                    Blitter.BlitCameraTexture(
                        cmd,
                        cameraColor,
                        m_Accumulation,
                        RenderBufferLoadAction.Load,
                        RenderBufferStoreAction.Store,
                        m_Material,
                        0); // Pass 0：混合 RGB，ColorMask RGB 保护 A 通道

                    Blitter.BlitCameraTexture(
                        cmd,
                        cameraColor,
                        m_Accumulation,
                        RenderBufferLoadAction.Load,
                        RenderBufferStoreAction.Store,
                        m_Material,
                        1); // Pass 1：还原 A，ColorMask A 保护刚算好的 RGB

                    // 将更新后的底片写回相机画面
                    Blitter.BlitCameraTexture(cmd, m_Accumulation, cameraColor);
                }
            }

            context.ExecuteCommandBuffer(cmd);
            CommandBufferPool.Release(cmd);
        }

        public void Dispose()
        {
            m_Accumulation?.Release();
            m_Accumulation = null;
            CoreUtils.Destroy(m_Material);
        }
    }
}

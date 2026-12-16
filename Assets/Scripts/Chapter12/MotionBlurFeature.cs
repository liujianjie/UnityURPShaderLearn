using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public class MotionBlurFeature : ScriptableRendererFeature
{
    public Shader shader;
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

        // 仅放行 Game 相机：编辑器里 SceneView 和 Game 分辨率不同且视角独立，
        // 若共用同一张持久底片 m_Accumulation，会互相叠出串台重影或每帧触发重建导致拖尾失效。
        if (camera.cameraType != CameraType.Game) return;

        var volume = VolumeManager.instance.stack.GetComponent<MotionBlurVolume>();
        if (!camera.postProcessEnabled || volume == null || !volume.IsActive())
        {
            // 停用期间必须标记重置历史，否则几秒后重新开启时会把关闭前的旧画面闪现出来。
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

        // 跨帧持久化“历史底片”：不能用每帧 GetTemporaryRT / ReleaseTemporaryRT 释放的临时贴图，
        // 否则归还 RT 池后下一帧不保证留着旧画面（会闪烁、失效或混入脏显存）。
        private RTHandle m_Accumulation;
        private bool m_ResetHistory = true;

        public MotionBlurPass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;
        }

        public void SetVolume(MotionBlurVolume volume) => m_Volume = volume;
        public void ResetHistory() => m_ResetHistory = true;

        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            // 分辨率与格式不变时直接复用显存（返回 false）；仅首次创建或改尺寸时重分配（返回 true）并重刷首帧。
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
                    // 首帧无历史可叠：直接无混合拷入底片初始化，防止把未初始化的黑屏/脏数据混进来；
                    // 屏幕本身已是清晰第 1 帧，无需再拷回 cameraColor。
                    Blitter.BlitCameraTexture(cmd, cameraColor, m_Accumulation);
                    m_ResetHistory = false;
                }
                else
                {
                    float blur = m_Volume.blurAmount.value;
                    if (m_Volume.frameRateIndependent.value && Time.deltaTime > 0f)
                    {
                        // 60 FPS 在 1/60 秒内乘 1 次 blur，120 FPS 会连乘 2 次；
                        // 改为 blur^(dt * 60) 后，120 FPS 连乘 2 次等于 (blur^0.5)^2 = blur，拖尾时长与帧率无关。
                        blur = Mathf.Pow(blur, Time.deltaTime * 60f);
                    }

                    // GPU 透明混合公式为 SrcAlpha * 新帧 + (1 - SrcAlpha) * 旧底片，
                    // 而 blur 是“旧底片保留比例”，故传给 Shader 的当前帧权重必须反转为 1 - blur（例：blur=0.8 -> 新帧 0.2）。
                    // 用 cmd.SetGlobalFloat 录进命令流，确保 GPU 执行到本次 Blit 时读到对应值。
                    cmd.SetGlobalFloat(BlurAmountId, 1f - blur);

                    // 必须显式指定 Load + Store（URP 14 中等价于旧版 MarkRestoreExpected）：
                    // 普通 BlitCameraTexture 重载不保证加载目标原有像素，Tile-Based GPU 可能直接丢弃旧底片导致混合失效；
                    // Pass 0 需要读旧底片 RGB，Pass 1 需要保住 Pass 0 刚算好的新 RGB，因此两次都必须 Load + Store。
                    Blitter.BlitCameraTexture(
                        cmd,
                        cameraColor,
                        m_Accumulation,
                        RenderBufferLoadAction.Load,
                        RenderBufferStoreAction.Store,
                        m_Material,
                        0);

                    Blitter.BlitCameraTexture(
                        cmd,
                        cameraColor,
                        m_Accumulation,
                        RenderBufferLoadAction.Load,
                        RenderBufferStoreAction.Store,
                        m_Material,
                        1);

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

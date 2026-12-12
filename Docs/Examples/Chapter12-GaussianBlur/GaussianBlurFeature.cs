using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public class GaussianBlurFeature : ScriptableRendererFeature
{
    // 在 Renderer 的面板里指定 Chapter12-GaussianBlur-URP.shader。
    public Shader shader;
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    private GaussianBlurPass m_Pass;

    public override void Create()
    {
        // 在面板里重新指定 Shader 时，Unity 也可能再次调用 Create。
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new GaussianBlurPass(shader, passEvent);
    }

    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        var camera = renderingData.cameraData;
        if (m_Pass == null || !camera.postProcessEnabled) return;
        if (camera.cameraType != CameraType.Game && camera.cameraType != CameraType.SceneView) return;

        var volume = VolumeManager.instance.stack.GetComponent<GaussianBlurVolume>();
        if (volume == null || !volume.IsActive()) return;

        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    // URP 只入队这一个 RenderPass。里面的两次带材质的 Blit 分别选 Shader 的 Pass 0 和 1。
    private class GaussianBlurPass : ScriptableRenderPass
    {
        private static readonly int BlurSizeId = Shader.PropertyToID("_Chapter12BlurSize");
        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter12_GaussianBlur");
        private GaussianBlurVolume m_Volume;
        private RTHandle m_A;
        private RTHandle m_B;

        public GaussianBlurPass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;
        }

        public void SetVolume(GaussianBlurVolume volume)
        {
            m_Volume = volume;
        }

        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;
            int divisor = m_Volume.downSample.value;
            desc.width = Mathf.Max(1, desc.width / divisor);
            desc.height = Mathf.Max(1, desc.height / divisor);

            // 两张同大小的颜色图，所有轮次都复用它们。
            RenderingUtils.ReAllocateIfNeeded(ref m_A, desc, FilterMode.Bilinear, name: "_GaussianBlurA");
            RenderingUtils.ReAllocateIfNeeded(ref m_B, desc, FilterMode.Bilinear, name: "_GaussianBlurB");
        }

        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            var cmd = CommandBufferPool.Get();
            using (new ProfilingScope(cmd, m_Sampler))
            {
                Blitter.BlitCameraTexture(cmd, cameraColor, m_A, bilinear: true);
                for (int i = 0; i < m_Volume.iterations.value; i++)
                {
                    // 把每一轮的间距也录进命令，保证两次绘制都用这一轮的值。
                    float size = 1f + i * m_Volume.blurSpread.value;
                    cmd.SetGlobalFloat(BlurSizeId, size);
                    Blitter.BlitCameraTexture(cmd, m_A, m_B, m_Material, 0); // 竖向
                    Blitter.BlitCameraTexture(cmd, m_B, m_A, m_Material, 1); // 横向
                }
                // 每轮结束时，完整结果都在 A。
                Blitter.BlitCameraTexture(cmd, m_A, cameraColor, bilinear: true);
            }
            context.ExecuteCommandBuffer(cmd);
            CommandBufferPool.Release(cmd);
        }

        public void Dispose()
        {
            m_A?.Release();
            m_B?.Release();
            CoreUtils.Destroy(m_Material);
        }
    }
}

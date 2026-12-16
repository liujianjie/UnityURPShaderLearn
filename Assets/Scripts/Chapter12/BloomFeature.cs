using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public class BloomFeature : ScriptableRendererFeature
{
    public Shader shader;
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    private BloomPass m_Pass;

    public override void Create()
    {
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new BloomPass(shader, passEvent);
    }

    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        var camera = renderingData.cameraData;
        if (m_Pass == null || !camera.postProcessEnabled) return;
        if (camera.cameraType != CameraType.Game && camera.cameraType != CameraType.SceneView) return;

        var volume = VolumeManager.instance.stack.GetComponent<BloomVolume>();
        if (volume == null || !volume.IsActive()) return;

        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    private class BloomPass : ScriptableRenderPass
    {
        private static readonly int ThresholdId = Shader.PropertyToID("_Chapter12BloomThreshold");
        private static readonly int BlurSizeId = Shader.PropertyToID("_Chapter12BloomBlurSize");

        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter12_Bloom");

        private BloomVolume m_Volume;
        private RTHandle m_BloomA;
        private RTHandle m_BloomB;

        public BloomPass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;
        }

        public void SetVolume(BloomVolume volume) => m_Volume = volume;

        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            // 沿用相机原格式保留 HDR 浮点精度，避免亮部一进缩图就被 1.0 截断
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            int divisor = m_Volume.downSample.value;
            desc.width = Mathf.Max(1, desc.width / divisor);
            desc.height = Mathf.Max(1, desc.height / divisor);

            RenderingUtils.ReAllocateIfNeeded(ref m_BloomA, desc, FilterMode.Bilinear, name: "_Chapter12BloomA");
            RenderingUtils.ReAllocateIfNeeded(ref m_BloomB, desc, FilterMode.Bilinear, name: "_Chapter12BloomB");
        }

        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            var cmd = CommandBufferPool.Get();

            using (new ProfilingScope(cmd, m_Sampler))
            {
                cmd.SetGlobalFloat(ThresholdId, m_Volume.luminanceThreshold.value);

                // 1. 提取亮部并降采样到 m_BloomA
                Blitter.BlitCameraTexture(cmd, cameraColor, m_BloomA, m_Material, 0);

                // 2. 多轮分离高斯模糊（竖向 A -> B，横向 B -> A）
                int iterations = m_Volume.iterations.value;
                float spread = m_Volume.blurSpread.value;
                for (int i = 0; i < iterations; i++)
                {
                    // 用 cmd 录进命令流，避免 material.SetFloat 在循环后只剩最后一轮的值
                    cmd.SetGlobalFloat(BlurSizeId, 1f + i * spread);
                    Blitter.BlitCameraTexture(cmd, m_BloomA, m_BloomB, m_Material, 1);
                    Blitter.BlitCameraTexture(cmd, m_BloomB, m_BloomA, m_Material, 2);
                }

                // 3. 硬件加法混合（Pass 3: Blend One One）把光晕直接叠到 cameraColor，无需额外备份原图；
                //    必须显式 Load + Store 保留 cameraColor 原有画面。
                Blitter.BlitCameraTexture(
                    cmd,
                    m_BloomA,
                    cameraColor,
                    RenderBufferLoadAction.Load,
                    RenderBufferStoreAction.Store,
                    m_Material,
                    3);
            }

            context.ExecuteCommandBuffer(cmd);
            CommandBufferPool.Release(cmd);
        }

        public void Dispose()
        {
            m_BloomA?.Release();
            m_BloomB?.Release();
            m_BloomA = null;
            m_BloomB = null;
            CoreUtils.Destroy(m_Material);
        }
    }
}

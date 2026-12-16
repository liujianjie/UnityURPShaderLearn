using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// URP 14 Bloom Renderer Feature：配置在 Renderer 资产中，驱动 4-Pass Bloom（抠亮 -> 竖/横模糊 -> 硬件加法叠回）。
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
        // 只对游戏画面和场景视图生效，避免反射探针、预览相机误跑后处理
        if (camera.cameraType != CameraType.Game && camera.cameraType != CameraType.SceneView) return;

        var volume = VolumeManager.instance.stack.GetComponent<BloomVolume>();
        if (volume == null || !volume.IsActive()) return;

        // URP 14 禁止在此阶段取 cameraColorTargetHandle（目标尚未就绪），留到 Execute() 中再获取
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

        // GPU 不能同时读写同一张贴图，因此准备两张同尺寸降采样小图交替倒手（Ping-Pong）：
        // Pass 0 写入 m_BloomA，随后每轮模糊 A -> B（竖向）-> A（横向），最终光晕固定留在 m_BloomA。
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
            // 直接拷贝相机描述以保留原本的 HDR 浮点格式（若硬改成 8 位 LDR，超过 1.0 的高亮一进缩图就被截断）；
            // 2D 屏幕后处理不需要深度缓冲与 MSAA，关闭以省显存。
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            int divisor = m_Volume.downSample.value;
            desc.width = Mathf.Max(1, desc.width / divisor);
            desc.height = Mathf.Max(1, desc.height / divisor);

            // 开启 Bilinear：既让 Pass 0 降采样更平滑，也让 Pass 3 把小图放大叠回全屏时过渡柔和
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

                // 1. 抠亮 + 降采样（Pass 0）：读全分辨率 cameraColor，过滤暗部后直接缩小写入 m_BloomA
                Blitter.BlitCameraTexture(cmd, cameraColor, m_BloomA, m_Material, 0);

                // 2. 多轮分离高斯模糊：每轮拆成 竖向(Pass 1: A -> B) + 横向(Pass 2: B -> A)
                int iterations = m_Volume.iterations.value;
                float spread = m_Volume.blurSpread.value;
                for (int i = 0; i < iterations; i++)
                {
                    // 关键：CommandBuffer 是先录完所有指令再由 GPU 统一回放。
                    // 如果写成 m_Material.SetFloat，循环结束后材质里只会剩下最后一轮的步长，前面几轮全会读错；
                    // 必须用 cmd.SetGlobalFloat 录进命令流，GPU 跑到第 i 轮时才会读到当轮的 1 + i * spread。
                    cmd.SetGlobalFloat(BlurSizeId, 1f + i * spread);
                    Blitter.BlitCameraTexture(cmd, m_BloomA, m_BloomB, m_Material, 1);
                    Blitter.BlitCameraTexture(cmd, m_BloomB, m_BloomA, m_Material, 2);
                }

                // 3. 加法叠回原图（Pass 3）：
                //    这里不额外申请全分辨率原图备份，而是让 Pass 3 用硬件混合 Blend One One 直接把 m_BloomA 叠到 cameraColor 上。
                //    关键：必须用带 Load + Store 的重载（不能用普通 5 参重载），否则在 Tile GPU 等路径下不会先加载
                //    cameraColor 原有画面，导致清晰原图被丢弃、只剩黑底光晕。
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

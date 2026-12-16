using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// URP 14 Bloom Renderer Feature：挂在 Renderer 资产的 Renderer Features 列表里，无需挂到 Camera。
public class BloomFeature : ScriptableRendererFeature
{
    // 拖入 Chapter12-Bloom-URP.shader
    public Shader shader;

    // 默认插在场景绘制之后、URP 官方后处理之前
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    private BloomPass m_Pass;

    // 初始化：用 Shader 创建内存材质与渲染 Pass
    public override void Create()
    {
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new BloomPass(shader, passEvent);
    }

    // 每帧门禁检查：Shader、相机后处理、相机类型、Volume 开关全通过才入队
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

    // 销毁或切换管线时释放临时贴图与材质
    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    // 实际执行 4-Pass Bloom 的渲染单元：Pass 0 抠亮 -> Pass 1/2 竖横模糊 -> Pass 3 硬件加法叠回原图
    private class BloomPass : ScriptableRenderPass
    {
        private static readonly int ThresholdId = Shader.PropertyToID("_Chapter12BloomThreshold");
        private static readonly int BlurSizeId = Shader.PropertyToID("_Chapter12BloomBlurSize");

        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter12_Bloom");

        private BloomVolume m_Volume;

        // 两张降采样小图，用于竖向/横向模糊交替倒手（Ping-Pong）
        private RTHandle m_BloomA;
        private RTHandle m_BloomB;

        public BloomPass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;
        }

        public void SetVolume(BloomVolume volume) => m_Volume = volume;

        // 绘制前按 downSample 申请/复用两张缩图：保留相机 HDR 格式，关闭深度与 MSAA
        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            int divisor = m_Volume.downSample.value;
            desc.width = Mathf.Max(1, desc.width / divisor);
            desc.height = Mathf.Max(1, desc.height / divisor);

            RenderingUtils.ReAllocateIfNeeded(ref m_BloomA, desc, FilterMode.Bilinear, name: "_Chapter12BloomA");
            RenderingUtils.ReAllocateIfNeeded(ref m_BloomB, desc, FilterMode.Bilinear, name: "_Chapter12BloomB");
        }

        // 录制本帧 GPU 命令单：抠亮缩图 -> 多轮模糊 -> 叠回相机画面
        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            var cmd = CommandBufferPool.Get();

            using (new ProfilingScope(cmd, m_Sampler))
            {
                cmd.SetGlobalFloat(ThresholdId, m_Volume.luminanceThreshold.value);

                // 1. 提取亮部并直接降采样写入 m_BloomA（Pass 0）
                Blitter.BlitCameraTexture(cmd, cameraColor, m_BloomA, m_Material, 0);

                // 2. 多轮分离高斯模糊：每轮先竖向（A -> B），再横向（B -> A）
                int iterations = m_Volume.iterations.value;
                float spread = m_Volume.blurSpread.value;
                for (int i = 0; i < iterations; i++)
                {
                    // 必须用 cmd 录进命令流，否则循环跑完只会剩下最后一轮的步长
                    cmd.SetGlobalFloat(BlurSizeId, 1f + i * spread);
                    Blitter.BlitCameraTexture(cmd, m_BloomA, m_BloomB, m_Material, 1);
                    Blitter.BlitCameraTexture(cmd, m_BloomB, m_BloomA, m_Material, 2);
                }

                // 3. 硬件加法混合（Pass 3: Blend One One）把光晕直接叠到 cameraColor，省掉全分辨率原图备份；
                //    必须显式 Load + Store 告知 GPU 保留 cameraColor 原有画面。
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

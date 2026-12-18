using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public class MotionBlurWithDepthTextureFeature : ScriptableRendererFeature
{
    public Shader shader;
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    private MotionBlurWithDepthTexturePass m_Pass;

    public override void Create()
    {
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new MotionBlurWithDepthTexturePass(shader, passEvent);
    }

    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        if (m_Pass == null) return;

        var camera = renderingData.cameraData;

        // 仅放行 Game 相机：编辑器下 SceneView 与 Game 相机每帧交替渲染，
        // 若共用同一份 m_PreviousVP，两台相机的上一帧矩阵会互相覆盖导致画面剧烈抖动。
        if (camera.cameraType != CameraType.Game) return;

        var volume = VolumeManager.instance.stack.GetComponent<MotionBlurWithDepthTextureVolume>();
        if (!camera.postProcessEnabled || volume == null || !volume.IsActive())
        {
            // 停用期间必须清掉历史矩阵标记，否则相机移动后再重新开启，首帧会拿很久以前的旧矩阵拉出满屏撕裂。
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

    private class MotionBlurWithDepthTexturePass : ScriptableRenderPass
    {
        private static readonly int CurrentVPInverseId = Shader.PropertyToID("_Chapter13CurrentVPInverse");
        private static readonly int PreviousVPId = Shader.PropertyToID("_Chapter13PreviousVP");
        private static readonly int BlurSizeId = Shader.PropertyToID("_Chapter13BlurSize");
        private static readonly int SampleCountId = Shader.PropertyToID("_Chapter13SampleCount");
        private static readonly int MaxVelocityId = Shader.PropertyToID("_Chapter13MaxVelocity");

        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter13_MotionBlurWithDepthTexture");

        private MotionBlurWithDepthTextureVolume m_Volume;

        // GPU 禁止在同一 Pass 中同时读写 cameraColor，因此需要一张同尺寸临时图做中转：cameraColor -> m_Temp -> cameraColor。
        private RTHandle m_Temp;

        // 跨帧只保存上一帧相机的 GPU 视图投影矩阵（4x4），不保存上一帧画面颜色——这是与 12.6 章帧累积法的根本区别。
        private Matrix4x4 m_PreviousVP;
        private bool m_HasPreviousVP;

        public MotionBlurWithDepthTexturePass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;

            // 显式声明本 Pass 读取深度图，URP 14 会自动安排前置 Depth Prepass 生成 _CameraDepthTexture
            //（即使 URP Asset 上未手动勾选 Depth Texture 也能保证拿到深度）。
            ConfigureInput(ScriptableRenderPassInput.Depth);
        }

        public void SetVolume(MotionBlurWithDepthTextureVolume volume) => m_Volume = volume;
        public void ResetHistory() => m_HasPreviousVP = false;

        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            RenderingUtils.ReAllocateIfNeeded(
                ref m_Temp,
                desc,
                FilterMode.Bilinear,
                name: "_Chapter13DepthMotionBlurTemp");
        }

        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            // 【资源与跨帧状态分工】
            //   - cameraColor          ：本帧刚渲染好的清晰画面（作为源图读入，最后接收模糊结果上屏）
            //   - _CameraDepthTexture  ：本帧场景深度（由 ConfigureInput(Depth) 自动准备好，在 Shader 中用 SampleSceneDepth 读取）
            //   - m_PreviousVP         ：跨帧缓存的上一帧相机 VP 矩阵（仅 64 字节，首帧初始化为 currentVP 使速度归零防爆闪）
            //   - m_Temp               ：单帧临时输出画布，避免对 cameraColor 同读同写
            var cameraData = renderingData.cameraData;
            RTHandle cameraColor = cameraData.renderer.cameraColorTargetHandle;

            // 必须用 GL.GetGPUProjectionMatrix(..., renderIntoTexture: true) 而非裸 camera.projectionMatrix：
            // 裸矩阵是 OpenGL 约定（Z 在 [-1,1]、Y 朝上），而 DX11/Metal/Vulkan 渲染到 RT 时启用了 Reversed-Z 与 Y 翻转；
            // 只有传 GPU 实际使用的投影矩阵，才与 Shader 中 ComputeWorldSpacePosition / ComputeNormalizedDeviceCoordinates 严丝合缝。
            Matrix4x4 gpuProj = GL.GetGPUProjectionMatrix(cameraData.GetProjectionMatrix(), true);
            Matrix4x4 currentVP = gpuProj * cameraData.GetViewMatrix();
            Matrix4x4 previousVP = m_HasPreviousVP ? m_PreviousVP : currentVP;

            var cmd = CommandBufferPool.Get();
            using (new ProfilingScope(cmd, m_Sampler))
            {
                cmd.SetGlobalMatrix(CurrentVPInverseId, currentVP.inverse);
                cmd.SetGlobalMatrix(PreviousVPId, previousVP);
                cmd.SetGlobalFloat(BlurSizeId, m_Volume.blurSize.value);
                cmd.SetGlobalInt(SampleCountId, m_Volume.sampleCount.value);
                cmd.SetGlobalFloat(MaxVelocityId, m_Volume.maxVelocity.value);

                // BlitCameraTexture 自动完成三项隐式接线：
                //   cameraColor -> _BlitTexture，source 的 rtHandleScale.xy -> _BlitScaleBias.xy（.zw 补 0，未缩放时为 (1,1,0,0)），
                //   m_Temp -> SV_Target 画布；Pass 0 读取深度反推速度，沿速度方向多次采样求平均写入 m_Temp。
                Blitter.BlitCameraTexture(cmd, cameraColor, m_Temp, m_Material, 0);

                // 不传材质 = URP 内置纯拷贝，将模糊结果写回 cameraColor 上屏。
                Blitter.BlitCameraTexture(cmd, m_Temp, cameraColor);
            }

            // 当前帧矩阵留给下一帧当“上一帧视角”
            m_PreviousVP = currentVP;
            m_HasPreviousVP = true;

            context.ExecuteCommandBuffer(cmd);
            CommandBufferPool.Release(cmd);
        }

        public void Dispose()
        {
            m_Temp?.Release();
            m_Temp = null;
            CoreUtils.Destroy(m_Material);
        }
    }
}

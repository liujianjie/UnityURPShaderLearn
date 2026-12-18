using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public class FogWithDepthTextureFeature : ScriptableRendererFeature
{
    public Shader shader;
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    private FogWithDepthTexturePass m_Pass;

    public override void Create()
    {
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new FogWithDepthTexturePass(shader, passEvent);
    }

    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        if (m_Pass == null) return;

        // 与 13.2 运动模糊不同，深度雾是纯单帧计算、无跨帧历史矩阵，因此放行 SceneView 不会抖动，
        // 也方便在 Scene 视图拖动角度观察雾线是否稳稳钉在世界海拔上。
        var cameraData = renderingData.cameraData;
        if (cameraData.cameraType != CameraType.Game && cameraData.cameraType != CameraType.SceneView) return;

        var volume = VolumeManager.instance.stack.GetComponent<FogWithDepthTextureVolume>();
        if (!cameraData.postProcessEnabled || volume == null || !volume.IsActive()) return;

        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    private class FogWithDepthTexturePass : ScriptableRenderPass
    {
        private static readonly int VPInverseId = Shader.PropertyToID("_Chapter13FogVPInverse");
        private static readonly int FogDensityId = Shader.PropertyToID("_Chapter13FogDensity");
        private static readonly int FogColorId = Shader.PropertyToID("_Chapter13FogColor");
        private static readonly int FogStartId = Shader.PropertyToID("_Chapter13FogStart");
        private static readonly int FogEndId = Shader.PropertyToID("_Chapter13FogEnd");

        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter13_FogWithDepthTexture");

        private FogWithDepthTextureVolume m_Volume;
        private RTHandle m_Temp;

        public FogWithDepthTexturePass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;

            // 显式声明读取深度图，即使 URP Asset 上未手动勾选 Depth Texture，URP 14 也会自动生成 _CameraDepthTexture。
            ConfigureInput(ScriptableRenderPassInput.Depth);
        }

        public void SetVolume(FogWithDepthTextureVolume volume) => m_Volume = volume;

        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            RenderingUtils.ReAllocateIfNeeded(
                ref m_Temp,
                desc,
                FilterMode.Bilinear,
                name: "_Chapter13FogWithDepthTextureTemp");
        }

        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            if (m_Material == null || m_Volume == null) return;

            var cameraData = renderingData.cameraData;
            RTHandle cameraColor = cameraData.renderer.cameraColorTargetHandle;
            if (cameraColor == null || cameraColor.rt == null) return;

            // 【单帧 RT 分工】
            //   - cameraColor         ：本帧已画好的场景原画（先读入，最后接收混雾结果上屏）
            //   - _CameraDepthTexture ：本帧场景深度（由 ConfigureInput(Depth) 自动准备，Shader 用 SampleSceneDepth 读取）
            //   - m_Temp              ：单帧中转画布，避免 GPU 在同一 Pass 中对 cameraColor 同时读写

            // 不直接依赖 Shader 里的 UNITY_MATRIX_I_VP，也不手算 4 角射线：
            // 1. 显式经 GL.GetGPUProjectionMatrix(..., renderIntoTexture: true) 补齐 DX11/Metal/Vulkan 的 Reversed-Z 与 Y 翻转，
            //    避免后处理阶段内置 VP 矩阵与中间 RT 约定不一致；
            // 2. URP 14 的 Blitter 画的是 3 顶点全屏大三角形，直接照搬旧书 4 顶点四边形判角会丢掉第 4 个角。
            Matrix4x4 gpuProj = GL.GetGPUProjectionMatrix(cameraData.GetProjectionMatrix(), true);
            Matrix4x4 vpInverse = (gpuProj * cameraData.GetViewMatrix()).inverse;

            var cmd = CommandBufferPool.Get();
            using (new ProfilingScope(cmd, m_Sampler))
            {
                // 用 cmd.SetGlobal* 录进命令流而非 material.Set*，保证 Game 与 SceneView 同帧交替执行时互不覆盖。
                cmd.SetGlobalMatrix(VPInverseId, vpInverse);
                cmd.SetGlobalFloat(FogDensityId, m_Volume.fogDensity.value);
                cmd.SetGlobalColor(FogColorId, m_Volume.fogColor.value);
                cmd.SetGlobalFloat(FogStartId, m_Volume.fogStart.value);
                cmd.SetGlobalFloat(FogEndId, m_Volume.fogEnd.value);

                // BlitCameraTexture 隐式接线：cameraColor -> _BlitTexture，m_Temp -> SV_Target 画布，Pass 0 执行混雾。
                Blitter.BlitCameraTexture(cmd, cameraColor, m_Temp, m_Material, 0);
                // 不传材质即 URP 内置纯拷贝，把混雾结果写回 cameraColor。
                Blitter.BlitCameraTexture(cmd, m_Temp, cameraColor);
            }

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

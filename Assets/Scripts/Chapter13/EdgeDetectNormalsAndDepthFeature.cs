using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public class EdgeDetectNormalsAndDepthFeature : ScriptableRendererFeature
{
    public Shader shader;

    // 默认插在不透明物体画完后、半透明物体之前（对齐 Built-in 的 [ImageEffectOpaque]）：
    // 玻璃、水面等半透明物体通常不写深度/法线，若延后到 BeforeRenderingPostProcessing，背后箱子的黑边会穿透玻璃表面。
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingTransparents;

    private EdgeDetectPass m_Pass;

    public override void Create()
    {
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new EdgeDetectPass(shader, passEvent);
    }

    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        if (m_Pass == null) return;

        // 纯单帧计算、无跨帧历史状态，放行 SceneView 方便在场景窗口拖动角度实时观察折棱与遮挡边。
        var cameraData = renderingData.cameraData;
        if (cameraData.cameraType != CameraType.Game && cameraData.cameraType != CameraType.SceneView) return;

        var volume = VolumeManager.instance.stack.GetComponent<EdgeDetectNormalsAndDepthVolume>();
        if (!cameraData.postProcessEnabled || volume == null || !volume.IsActive()) return;

        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    private class EdgeDetectPass : ScriptableRenderPass
    {
        private static readonly int EdgeOnlyId = Shader.PropertyToID("_Chapter13EdgeOnly");
        private static readonly int EdgeColorId = Shader.PropertyToID("_Chapter13EdgeColor");
        private static readonly int BackgroundColorId = Shader.PropertyToID("_Chapter13BackgroundColor");
        private static readonly int SampleDistanceId = Shader.PropertyToID("_Chapter13SampleDistance");
        private static readonly int SensitivityId = Shader.PropertyToID("_Chapter13Sensitivity");

        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter13_EdgeDetectNormalsAndDepth");

        private EdgeDetectNormalsAndDepthVolume m_Volume;
        private RTHandle m_Temp;

        public EdgeDetectPass(Shader shader, RenderPassEvent passEvent)
        {
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;

            // 显式声明读取深度与法线纹理：URP 14 会自动调度前置 DepthNormalOnlyPass 与 CopyDepthPass，
            // 在本 Pass 执行前准备好 _CameraDepthTexture 和 _CameraNormalsTexture，无需手写额外渲染 Pass。
            // 注意：只有带 "LightMode"="DepthNormals" Pass 的不透明材质（如 URP Lit/SimpleLit）才会写入法线图。
            ConfigureInput(ScriptableRenderPassInput.Depth | ScriptableRenderPassInput.Normal);
        }

        public void SetVolume(EdgeDetectNormalsAndDepthVolume volume) => m_Volume = volume;

        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            RenderingUtils.ReAllocateIfNeeded(
                ref m_Temp,
                desc,
                FilterMode.Bilinear,
                name: "_Chapter13EdgeDetectNormalsAndDepthTemp");
        }

        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            if (m_Material == null || m_Volume == null) return;

            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            if (cameraColor == null || cameraColor.rt == null) return;

            // 【单帧 RT 分工】
            //   - cameraColor           ：本帧已画好的不透明场景与天空盒原画（先读入，最后接收描边成品）
            //   - _CameraDepthTexture   ：本帧场景深度（由 ConfigureInput(Depth | Normal) 自动准备）
            //   - _CameraNormalsTexture ：本帧世界空间法线（同上，由 DepthNormalOnlyPass 写入）
            //   - m_Temp                ：单帧中转画布，避免 GPU 在同一 Pass 中对 cameraColor 同时读写
            var cmd = CommandBufferPool.Get();
            using (new ProfilingScope(cmd, m_Sampler))
            {
                // 用 cmd.SetGlobal* 录进命令流而非 material.Set*，防止 Game 与 SceneView 同帧交替执行时互写参数。
                cmd.SetGlobalFloat(EdgeOnlyId, m_Volume.edgesOnly.value);
                cmd.SetGlobalColor(EdgeColorId, m_Volume.edgeColor.value);
                cmd.SetGlobalColor(BackgroundColorId, m_Volume.backgroundColor.value);
                cmd.SetGlobalFloat(SampleDistanceId, m_Volume.sampleDistance.value);
                cmd.SetGlobalVector(SensitivityId, new Vector4(
                    m_Volume.sensitivityNormals.value,
                    m_Volume.sensitivityDepth.value,
                    0f,
                    0f));

                // BlitCameraTexture 隐式接线：cameraColor -> _BlitTexture，m_Temp -> SV_Target 画布，Pass 0 执行 Roberts 描边。
                Blitter.BlitCameraTexture(cmd, cameraColor, m_Temp, m_Material, 0);
                // 不传材质即 URP 内置纯拷贝，把描边结果写回 cameraColor。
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

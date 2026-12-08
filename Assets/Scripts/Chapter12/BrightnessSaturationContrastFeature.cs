using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public class BrightnessSaturationContrastFeature : ScriptableRendererFeature
{
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;
    
    public Shader shader;
    
    private Material m_Material;
    private CustomPass m_Pass;

    // 1. 初始化：只跑一次，创建材质和 Pass
    public override void Create()
    {
        if (shader == null)
        {
            Debug.LogError("Shader is null.");
            return;
        }

        m_Material = CoreUtils.CreateEngineMaterial(shader);
        m_Pass = new CustomPass(m_Material)
        {
            renderPassEvent = passEvent
        };
    }
    // 2. 每帧每相机跑一次：决定要不要把 Pass 放进本帧渲染队列
    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        if (m_Pass == null || m_Material == null)
        {
            return;
        }
        // 只在 Game 和 Scene 视图生效，避免影响材质预览窗口
        var cameraType = renderingData.cameraData.cameraType;
        if (cameraType != CameraType.Game && cameraType != CameraType.SceneView) return;
        
        if(!renderingData.cameraData.postProcessEnabled) return;

        // 从全局 Volume 栈取出当前帧混合后的参数；没开启就直接跳过
        var volume = VolumeManager.instance.stack.GetComponent<BrightnessSaturationContrastVolume>();
        if (volume == null || !volume.IsActive()) return;
        
        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        CoreUtils.Destroy(m_Material);
    }

    // ---------------- 真正干活的施工队：ScriptableRenderPass ----------------
    private class CustomPass : ScriptableRenderPass
    {
        private static readonly int BrightnessId = Shader.PropertyToID("_Brightness");
        private static readonly int SaturationId = Shader.PropertyToID("_Saturation");
        private static readonly int ContrastId = Shader.PropertyToID("_Contrast");
        
        private readonly Material m_Material;
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter12_BSC");
        
        private BrightnessSaturationContrastVolume m_Volume;
        private RTHandle m_TempRT;// 临时贴图
        
        public CustomPass(Material material)
        {
            m_Material = material;
        }
        
        public void SetVolume(BrightnessSaturationContrastVolume volume)
        {
            m_Volume = volume;
        }
        // 每帧执行前：按当前相机分辨率申请/复用临时草稿纸 m_TempRT
        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            desc.depthBufferBits = 0;   // 调色图不需要深度缓冲
            desc.msaaSamples = 1;       // 关抗锯齿以便直接采样
            
            RenderingUtils.ReAllocateIfNeeded(ref m_TempRT, desc, name: "_TempBSC");
        }
        
        // 真正录制GPU命令的地方
        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            if (m_Material == null || m_Volume == null) return;
            
            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            if(cameraColor == null || cameraColor.rt == null) return;
            
            CommandBuffer cmd = CommandBufferPool.Get();
            
            using(new ProfilingScope(cmd, m_Sampler))
            {
                // 1. 把当前相机颜色 RT 拷贝到临时 RT（与 Blit.hlsl 配套必须用 Blitter）
                Blitter.BlitCameraTexture(cmd, cameraColor, m_TempRT);
                
                // 2. 设置材质参数
                m_Material.SetFloat(BrightnessId, m_Volume.brightness.value);
                m_Material.SetFloat(SaturationId, m_Volume.saturation.value);
                m_Material.SetFloat(ContrastId, m_Volume.contrast.value);
                
                // 3. 把临时 RT 渲染回相机颜色 RT
                Blitter.BlitCameraTexture(cmd, m_TempRT, cameraColor, m_Material, 0);
            }
            context.ExecuteCommandBuffer(cmd);
            cmd.Clear();
            CommandBufferPool.Release(cmd);
        }
        public void Dispose()
        {
            m_TempRT?.Release();
        }
    }

}

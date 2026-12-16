using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// 【角色定位】URP 14 Bloom（泛光 / 辉光）后处理 Renderer Feature。
// 配置在 URP-HighFidelity-Renderer.asset 的 Renderer Features 列表里，不需要挂到 Camera 上。
//
// 完整生命周期调用顺序：
//   1. Create()          : 加载 Renderer 资产 / 面板拖入 Shader 时跑 1 次，创建内存材质与 BloomPass。
//   2. AddRenderPasses() : 每帧每个相机跑 1 次，检查 3 道门禁（Shader、相机后处理、Volume 开关），通过才入队。
//   3. OnCameraSetup()   : Pass 入队后、绘制前跑 1 次，按需申请/复用 3 张临时贴图（原图备份 + 两张缩图 Ping-Pong）。
//   4. Execute()         : 渲染推进到 passEvent 时机时跑 1 次，录命令单：抠亮缩图 -> 多轮竖横模糊 -> 叠回清晰原图。
//   5. Dispose()         : 切换管线 / 删除 Feature / 退出编辑器时跑 1 次，释放所有 RTHandle 显存和内存材质。
public class BloomFeature : ScriptableRendererFeature
{
    // 在 Renderer 资产的 Inspector 面板中拖入 Chapter12-Bloom-URP.shader。
    public Shader shader;

    // 决定这段后处理插在 URP 渲染流程的哪一步执行。
    // BeforeRenderingPostProcessing = 场景物体画完之后、URP 官方内置后处理（Bloom/Tonemapping）之前。
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    private BloomPass m_Pass;

    // 【阶段 1：初始化】
    public override void Create()
    {
        // 若此前已创建过 Pass，先释放旧材质和旧 RT，防止显存/内存泄漏。
        m_Pass?.Dispose();
        m_Pass = shader == null ? null : new BloomPass(shader, passEvent);
    }

    // 【阶段 2：每帧门禁与入队】
    // 注意：URP 14 中禁止在此阶段访问 renderer.cameraColorTargetHandle（此时目标尚未就绪），只能做判断和入队。
    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        var camera = renderingData.cameraData;

        // 门禁 ① & ②：已绑定 Shader，且当前相机勾选了 Rendering -> Post Processing。
        if (m_Pass == null || !camera.postProcessEnabled) return;

        // 过滤掉预览相机、反射探针等，只对游戏画面（Game）和场景编辑视图（SceneView）生效。
        if (camera.cameraType != CameraType.Game && camera.cameraType != CameraType.SceneView) return;

        // 门禁 ③：从 URP 全局 Volume 混合栈中取出当前生效的 BloomVolume，未开启则跳过（零 GPU 开销）。
        var volume = VolumeManager.instance.stack.GetComponent<BloomVolume>();
        if (volume == null || !volume.IsActive()) return;

        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    // 【阶段 5：销毁清理】
    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    // 【内部类：真正的渲染执行单元】
    // 每帧只入队这 1 个 ScriptableRenderPass，在 Execute() 内按顺序触发 Shader 的 4 个 Pass：
    //   Pass 0 (BLOOM_EXTRACT_BRIGHT)    : 按亮度门槛抠出亮部并同时降采样缩小
    //   Pass 1 (BLOOM_BLUR_VERTICAL)     : 竖向 5 点高斯模糊
    //   Pass 2 (BLOOM_BLUR_HORIZONTAL)   : 横向 5 点高斯模糊
    //   Pass 3 (BLOOM_COMBINE)           : 把模糊光晕按加法叠回全分辨率清晰原图
    private class BloomPass : ScriptableRenderPass
    {
        // 提前把 Shader 全局变量名转为整数 ID，避免每帧字符串哈希查找。
        // 与 Chapter12-Bloom-URP.shader 里的全局变量一一对应，并加 Bloom 前缀防止与其它 Feature 撞名。
        private static readonly int LuminanceThresholdId = Shader.PropertyToID("_Chapter12BloomThreshold");
        private static readonly int BlurSizeId = Shader.PropertyToID("_Chapter12BloomBlurSize");
        private static readonly int BloomIntensityId = Shader.PropertyToID("_Chapter12BloomIntensity");
        private static readonly int BloomTexId = Shader.PropertyToID("_Chapter12BloomTex");
        private static readonly int BloomUvScaleId = Shader.PropertyToID("_Chapter12BloomUvScale");

        private readonly Material m_Material;

        // 供 Window -> Analysis -> Frame Debugger 显示的分组名称，方便逐次查看 4 个阶段贴图。
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter12_Bloom");

        private BloomVolume m_Volume;

        // 全分辨率原图备份：
        // Pass 3 合成时需要“读清晰原图 + 读光晕图 -> 写入相机颜色图”，
        // GPU 禁止同时读写同一张 cameraColor（否则部分平台花屏），因此先拷一份到 m_SourceCopy 再合成写回。
        private RTHandle m_SourceCopy;

        // 两张降采样后的小图（Ping-Pong 交替倒手）：
        // Pass 0 把提取的亮部写入 m_BloomA，随后每轮模糊 A -> B（竖向）-> A（横向），最终光晕留在 m_BloomA。
        private RTHandle m_BloomA;
        private RTHandle m_BloomB;

        public BloomPass(Shader shader, RenderPassEvent passEvent)
        {
            // CoreUtils.CreateEngineMaterial 会自动打上 HideAndDontSave 标记，专用于代码动态创建的临时材质。
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;
        }

        public void SetVolume(BloomVolume volume)
        {
            m_Volume = volume;
        }

        // 【阶段 3：准备临时贴图】Pass 入队后、Execute 执行前由 URP 自动调用。
        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            // 直接复制当前相机画面的规格（保留原本的 HDR 浮点颜色格式，不强行降成 8 位 LDR 截断高亮）。
            var fullDesc = renderingData.cameraData.cameraTargetDescriptor;
            // 后处理是 2D 图像处理，不需要深度缓冲和多重采样抗锯齿（MSAA），关闭以省显存。
            fullDesc.depthBufferBits = 0;
            fullDesc.msaaSamples = 1;

            // 1. 全分辨率原图备份（供 Pass 3 安全读取原图）
            RenderingUtils.ReAllocateIfNeeded(
                ref m_SourceCopy,
                fullDesc,
                FilterMode.Bilinear,
                name: "_Chapter12BloomSourceCopy");

            // 2. 按 Volume 里的 downSample 缩小宽高（如 1920x1080 / 2 -> 960x540）；Mathf.Max(1, ...) 防止缩成 0。
            var blurDesc = fullDesc;
            int divisor = m_Volume.downSample.value;
            blurDesc.width = Mathf.Max(1, blurDesc.width / divisor);
            blurDesc.height = Mathf.Max(1, blurDesc.height / divisor);

            // 分辨率和格式不变时 ReAllocateIfNeeded 会直接复用显存，不会每帧重复申请/销毁。
            // FilterMode.Bilinear 开启双线性过滤，让降采样与小数步长偏移更平滑。
            RenderingUtils.ReAllocateIfNeeded(
                ref m_BloomA,
                blurDesc,
                FilterMode.Bilinear,
                name: "_Chapter12BloomA");

            RenderingUtils.ReAllocateIfNeeded(
                ref m_BloomB,
                blurDesc,
                FilterMode.Bilinear,
                name: "_Chapter12BloomB");
        }

        // 【阶段 4：录制并提交 GPU 命令】
        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            // 获取当前相机已画好的屏幕颜色图（URP 14 标准写法）。
            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;
            var cmd = CommandBufferPool.Get();

            using (new ProfilingScope(cmd, m_Sampler))
            {
                // 把本帧参数录进 CommandBuffer（注意用 cmd.SetGlobalFloat，而不是 m_Material.SetFloat）。
                cmd.SetGlobalFloat(LuminanceThresholdId, m_Volume.luminanceThreshold.value);
                cmd.SetGlobalFloat(BloomIntensityId, m_Volume.bloomIntensity.value);

                // 第 1 步（抠亮 + 降采样）：
                // 从全分辨率 cameraColor 读取画面，经过 Pass 0 按亮度门槛过滤暗部，直接缩小写入 m_BloomA。
                Blitter.BlitCameraTexture(cmd, cameraColor, m_BloomA, m_Material, 0);

                // 第 2 步（多轮分离高斯模糊）：
                // 每轮先竖向（Pass 1: A -> B）再横向（Pass 2: B -> A），每轮结束时结果都回到 m_BloomA。
                int iterations = m_Volume.iterations.value;
                float spread = m_Volume.blurSpread.value;
                for (int i = 0; i < iterations; i++)
                {
                    // 第 i 轮采样跨度：第 0 轮 = 1.0，第 1 轮 = 1.0 + blurSpread，以此类推。
                    // 必须用 cmd.SetGlobalFloat 录进命令流，否则循环跑完只会剩下最后一轮的值。
                    cmd.SetGlobalFloat(BlurSizeId, 1f + i * spread);

                    // 竖向 5 点模糊：m_BloomA -> m_BloomB
                    Blitter.BlitCameraTexture(cmd, m_BloomA, m_BloomB, m_Material, 1);

                    // 横向 5 点模糊：m_BloomB -> m_BloomA
                    Blitter.BlitCameraTexture(cmd, m_BloomB, m_BloomA, m_Material, 2);
                }

                // 第 3 步（输出或加法合成）：
                if (m_Volume.debugShowGlowOnly.value)
                {
                    // 调试模式：直接把中间光晕图放大铺到屏幕，方便观察亮度门槛是否把暗部过滤干净。
                    Blitter.BlitCameraTexture(cmd, m_BloomA, cameraColor, bilinear: true);
                }
                else
                {
                    // 先把清晰原图备份到 m_SourceCopy，避免 Pass 3 对 cameraColor 同时读写。
                    Blitter.BlitCameraTexture(cmd, cameraColor, m_SourceCopy);

                    // 绑定模糊好的光晕图，并同步计算两张 RTHandle 的有效 UV 缩放比（防止窗口缩放时错位）。
                    Vector2 srcScale = m_SourceCopy.useScaling
                        ? new Vector2(m_SourceCopy.rtHandleProperties.rtHandleScale.x, m_SourceCopy.rtHandleProperties.rtHandleScale.y)
                        : Vector2.one;
                    Vector2 bloomScale = m_BloomA.useScaling
                        ? new Vector2(m_BloomA.rtHandleProperties.rtHandleScale.x, m_BloomA.rtHandleProperties.rtHandleScale.y)
                        : Vector2.one;
                    Vector4 uvScale = new Vector4(
                        srcScale.x > 0f ? bloomScale.x / srcScale.x : 1f,
                        srcScale.y > 0f ? bloomScale.y / srcScale.y : 1f,
                        0f,
                        0f);

                    cmd.SetGlobalVector(BloomUvScaleId, uvScale);
                    cmd.SetGlobalTexture(BloomTexId, m_BloomA);

                    // Pass 3 合成：Blitter 把 m_SourceCopy 绑到 _BlitTexture，与 _Chapter12BloomTex 相加后写回 cameraColor。
                    Blitter.BlitCameraTexture(cmd, m_SourceCopy, cameraColor, m_Material, 3);
                }
            }

            context.ExecuteCommandBuffer(cmd);
            CommandBufferPool.Release(cmd);
        }

        // 释放临时贴图显存和内存材质。
        public void Dispose()
        {
            m_SourceCopy?.Release();
            m_BloomA?.Release();
            m_BloomB?.Release();
            m_SourceCopy = null;
            m_BloomA = null;
            m_BloomB = null;
            CoreUtils.Destroy(m_Material);
        }
    }
}

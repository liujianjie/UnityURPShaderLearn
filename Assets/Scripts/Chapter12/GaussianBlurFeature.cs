using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// 【角色定位】URP 渲染管线的“外挂插头”，配置在 URP-HighFidelity-Renderer.asset 的 Renderer Features 列表里。
// 它不挂在 Camera 上，而是由 URP 管线按固定生命周期自动回调，完整调用顺序如下：
//   1. Create()          : 加载 Renderer 资产 / 修改面板时跑 1 次，用 Shader 在内存里创建材质与 Pass。
//   2. AddRenderPasses() : 每帧每个相机跑 1 次，检查 3 道门禁（Shader、相机后处理、Volume 开关），通过才把 Pass 排进队列。
//   3. OnCameraSetup()   : Pass 入队后、绘制前跑 1 次，按 downSample 申请/复用两张临时小图 m_A 和 m_B。
//   4. Execute()         : 渲染推进到 passEvent 时机时跑 1 次，往命令单录制缩图、交替模糊、写回命令，交给 GPU 触发 Shader。
//   5. Dispose()         : 切换管线 / 删除 Feature / 退出编辑器时跑 1 次，释放临时贴图显存和内存材质。
public class GaussianBlurFeature : ScriptableRendererFeature
{
    // 在 Renderer 资产的 Inspector 面板中拖入 Chapter12-GaussianBlur.shader。
    public Shader shader;

    // 决定这段后处理插在 URP 渲染流程的哪一步执行。
    // BeforeRenderingPostProcessing = 场景不透明/透明物体都画完之后、URP 官方后处理（Bloom/Tonemapping）之前。
    public RenderPassEvent passEvent = RenderPassEvent.BeforeRenderingPostProcessing;

    // 真正排进 URP 队列干活的“施工队”（下面定义的内部类）。
    private GaussianBlurPass m_Pass;

    // 【阶段 1：初始化】URP 加载该 Feature、代码重编译或在面板重新拖入 Shader 时自动调用。
    public override void Create()
    {
        // 如果之前已经创建过 Pass，先释放旧材质和旧 RT，防止内存/显存泄漏。
        m_Pass?.Dispose();
        // 没绑定 Shader 就把 m_Pass 置空，后续 AddRenderPasses 会直接跳过。
        m_Pass = shader == null ? null : new GaussianBlurPass(shader, passEvent);
    }

    // 【阶段 2：每帧门禁与入队】每帧渲染每个相机前由 URP 自动调用。
    // 注意：在 URP 14 中，此阶段禁止访问 renderer.cameraColorTargetHandle（此时目标尚未准备好），只能做判断和入队。
    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        var camera = renderingData.cameraData;

        // 门禁 ① & ②：必须已绑定 Shader 创建出 Pass，且当前相机勾选了 Rendering -> Post Processing。
        if (m_Pass == null || !camera.postProcessEnabled) return;

        // 过滤掉预览相机、反射探针相机等，只对游戏画面（Game）和场景编辑视图（SceneView）生效。
        if (camera.cameraType != CameraType.Game && camera.cameraType != CameraType.SceneView) return;

        // 门禁 ③：从 URP 全局混合栈中取出当前生效的 GaussianBlurVolume 参数，未开启则直接 return（零 GPU 开销）。
        var volume = VolumeManager.instance.stack.GetComponent<GaussianBlurVolume>();
        if (volume == null || !volume.IsActive()) return;

        // 三道门禁全部通过：把本帧参数传给 Pass，并把 Pass 排进本帧渲染队列。
        m_Pass.SetVolume(volume);
        renderer.EnqueuePass(m_Pass);
    }

    // 【阶段 5：销毁清理】切换管线、移除 Feature 或退出时由 URP 自动调用。
    protected override void Dispose(bool disposing)
    {
        m_Pass?.Dispose();
        m_Pass = null;
    }

    // 【内部类：真正的渲染执行单元】
    // URP 每帧只入队这 1 个 ScriptableRenderPass；
    // 在它的 Execute() 里可以录制多次 Blit，分别调用同一个 Shader 里的 Pass 0（竖向）和 Pass 1（横向）。
    private class GaussianBlurPass : ScriptableRenderPass
    {
        // 把 Shader 全局变量名提前转为整数 ID，避免每帧字符串哈希查找开销。
        // 对应 Chapter12-GaussianBlur.shader 里的 `float _Chapter12BlurSize;`。
        private static readonly int BlurSizeId = Shader.PropertyToID("_Chapter12BlurSize");

        // 用 Shader 在内存中动态生成的材质（不保存为磁盘 .mat 文件），用于传给 Blitter 驱动 Shader。
        private readonly Material m_Material;

        // 供 Window -> Analysis -> Frame Debugger 显示的分组名称，方便逐帧排查每次 Blit 的贴图结果。
        private readonly ProfilingSampler m_Sampler = new ProfilingSampler("Chapter12_GaussianBlur");

        // 暂存本帧从 VolumeManager 读出来的模糊参数。
        private GaussianBlurVolume m_Volume;

        // 两张同尺寸的临时颜色贴图（RTHandle 是 URP 14 管理 RenderTexture 的标准句柄）。
        // GPU 不能同时读写同一张贴图，所以必须用 m_A 和 m_B 交替倒手（Ping-Pong）：A -> B -> A。
        private RTHandle m_A;
        private RTHandle m_B;

        public GaussianBlurPass(Shader shader, RenderPassEvent passEvent)
        {
            // CoreUtils.CreateEngineMaterial 会自动打上 HideAndDontSave 标记，专门用于代码创建的临时材质。
            m_Material = CoreUtils.CreateEngineMaterial(shader);
            renderPassEvent = passEvent;
        }

        public void SetVolume(GaussianBlurVolume volume)
        {
            m_Volume = volume;
        }

        // 【阶段 3：准备临时贴图】Pass 入队后、Execute 执行前由 URP 自动调用。
        public override void OnCameraSetup(CommandBuffer cmd, ref RenderingData renderingData)
        {
            // 复制一份当前相机画面的贴图规格（宽高、颜色格式等）作为模板。
            var desc = renderingData.cameraData.cameraTargetDescriptor;
            // 后处理只是 2D 图像处理，不需要深度缓冲，也不需要多重采样抗锯齿（MSAA），关掉以省显存。
            desc.depthBufferBits = 0;
            desc.msaaSamples = 1;

            // 按 Volume 里的 downSample 缩小宽高（例如 960x540 除以 2 变成 480x270）；Mathf.Max(1, ...) 防止变成 0。
            int divisor = m_Volume.downSample.value;
            desc.width = Mathf.Max(1, desc.width / divisor);
            desc.height = Mathf.Max(1, desc.height / divisor);

            // 按需分配或复用显存：只要分辨率和格式没变，下一帧会直接复用原有贴图，不会每帧重复申请/销毁。
            // FilterMode.Bilinear 开启双线性过滤，让缩放和小数像素偏移采样更平滑。
            RenderingUtils.ReAllocateIfNeeded(ref m_A, desc, FilterMode.Bilinear, name: "_GaussianBlurA");
            RenderingUtils.ReAllocateIfNeeded(ref m_B, desc, FilterMode.Bilinear, name: "_GaussianBlurB");
        }

        // 【阶段 4：录制并提交 GPU 命令】渲染推进到 passEvent 时机时由 URP 自动调用。
        // 注意：C# 在这里并不是亲自算像素，而是把“画图步骤”录进 CommandBuffer，最后一次交由 GPU 执行。
        public override void Execute(ScriptableRenderContext context, ref RenderingData renderingData)
        {
            // 获取当前相机已经画好的整张屏幕颜色图（URP 14 标准写法）。
            RTHandle cameraColor = renderingData.cameraData.renderer.cameraColorTargetHandle;

            // 从对象池借一张空白的 GPU 命令单。
            var cmd = CommandBufferPool.Get();

            // 用 ProfilingScope 包起来，在 Frame Debugger 里就能看到名为 Chapter12_GaussianBlur 的折叠组。
            using (new ProfilingScope(cmd, m_Sampler))
            {
                // 第 1 步（缩图）：把原分辨率相机画面双线性缩小拷贝到 m_A。
                // 这里没传 m_Material，用的是 URP 内置拷贝，不会触发我们的模糊 Shader。
                Blitter.BlitCameraTexture(cmd, cameraColor, m_A, bilinear: true);

                // 第 2 步（多轮交替模糊）：每轮先竖向再横向。
                for (int i = 0; i < m_Volume.iterations.value; i++)
                {
                    // 计算本轮采样间距（第 0 轮 = 1.0，第 1 轮 = 1.0 + blurSpread，以此类推）。
                    float size = 1f + i * m_Volume.blurSpread.value;

                    // 必须用 cmd.SetGlobalFloat 把数值“录进命令流”，而不能用 m_Material.SetFloat：
                    // 因为 CommandBuffer 是先全部录完再由 GPU 统一执行，如果改材质属性，循环结束后只会剩下最后一轮的值；
                    // 录进 cmd 才能保证 GPU 跑到第 i 轮时，Shader 读到的正好是第 i 轮的 size。
                    cmd.SetGlobalFloat(BlurSizeId, size);

                    // 竖向模糊：Blitter 自动把源图 m_A 绑给 Shader 的 _BlitTexture，调用 Pass 0，结果写入 m_B。
                    Blitter.BlitCameraTexture(cmd, m_A, m_B, m_Material, 0);

                    // 横向模糊：Blitter 自动把刚算完的竖向结果 m_B 绑给 _BlitTexture，调用 Pass 1，结果写回 m_A。
                    Blitter.BlitCameraTexture(cmd, m_B, m_A, m_Material, 1);
                }

                // 第 3 步（写回）：每轮结束时完整模糊图都存在 m_A 里，最后把它双线性放大写回相机画面。
                Blitter.BlitCameraTexture(cmd, m_A, cameraColor, bilinear: true);
            }

            // 把录好的命令单提交给 URP 渲染上下文执行，然后归还对象池。
            context.ExecuteCommandBuffer(cmd);
            CommandBufferPool.Release(cmd);
        }

        // 释放临时贴图显存和内存材质。
        public void Dispose()
        {
            m_A?.Release();
            m_B?.Release();
            CoreUtils.Destroy(m_Material);
        }
    }
}

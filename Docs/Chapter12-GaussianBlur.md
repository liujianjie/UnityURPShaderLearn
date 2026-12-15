# 12.4 怎样把边缘检测的框架改成高斯模糊？

沿用 12.3 的 [Volume 和 Renderer Feature](Chapter12-PostProcessingFramework.md)，把“检测亮度差”换成“取五个颜色做加权平均”。每轮先竖着算，再横着算，横向一定要读刚才竖向算出的图。

本节对应[知乎原文《Chapter 12.4 高斯模糊》](https://zhuanlan.zhihu.com/p/573505361)，示例按本项目 Unity 2022.3.62f3、URP 14.0.12 编写。[原脚本](../Assets/Scripts/Chapter12/GaussianBlur.cs#L73) 已有迭代逻辑，但 [URP 不调用 `OnRenderImage`](https://docs.unity3d.com/2022.3/Documentation/ScriptReference/MonoBehaviour.OnRenderImage.html)。把这段逻辑移进 `Execute`，再让 Shader 读取 `Blitter` 传来的图，就能接上现有管线。

## 先跑起来，要加哪些文件、点哪些开关？

将[示例目录](Examples/Chapter12-GaussianBlur/) 里的三个文件复制到下表对应的位置，等 Unity 编译结束。如果已经导入配套的 `.unitypackage`，直接从清理相机开始。

| 完整文件 | 复制到 | 对照 12.3 看哪里 |
| --- | --- | --- |
| [GaussianBlurVolume.cs](Examples/Chapter12-GaussianBlur/GaussianBlurVolume.cs) | `Assets/Scripts/Chapter12/` | 保留 `isEnable`，把描边颜色等参数换成轮数、间距增量、缩小倍数 |
| [GaussianBlurFeature.cs](Examples/Chapter12-GaussianBlur/GaussianBlurFeature.cs) | `Assets/Scripts/Chapter12/` | 仍然只入队一个 C# 渲染任务，里面用两张小图交替读写 |
| [Chapter12-GaussianBlur-URP.shader](Examples/Chapter12-GaussianBlur/Chapter12-GaussianBlur-URP.shader) | `Assets/Shaders/Chapter12/` | 复用 `Vert`、`_BlitTexture`，用竖向和横向两个 Shader Pass 替换 Sobel |

1. **清理旧组件。** 打开 [Scene_12.4高斯模糊](../Assets/Scenes/Chapter12/Scene_12.4高斯模糊.unity#L399)，从 `Main Camera` 移除旧 `Gaussian Blur` 和旧调色组件。后者的脚本现在是 [BrightnessSaturationContrastVolume](../Assets/Scripts/Chapter12/BrightnessSaturationContrastVolume.cs#L7)，可能显示为 `Missing (Mono Script)` 或报 `does not derive from MonoBehaviour`。移除残留组件后保存、重开场景确认。保留 Camera、Audio Listener 和 URP 的相机数据。
2. **接上 Shader。** 当前 High Fidelity 画质用 [URP-HighFidelity-Renderer.asset](../Assets/Settings/URP-HighFidelity-Renderer.asset)。选中它，点 `Add Renderer Feature`，搜索 `Gaussian`，添加 `GaussianBlurFeature`。把新的 `Chapter12-GaussianBlur-URP.shader` 拖进 `Shader` 槽。保留默认的 `Before Rendering Post Processing`。如已切换画质或相机单独指定了 Renderer，要加到实际使用的那一份。
3. **开启相机后处理。** 选中 `Main Camera`，勾选 `Rendering → Post Processing`，确认 `Environment → Volumes → Volume Mask` 包含 `Default`。
4. **新建本场景的参数。** 用 `GameObject → Volume → Global Volume` 创建全局 Volume，放在 `Default` 层。点 `New` 创建独立 Profile，再点 `Add Override → Custom → Chapter12 Gaussian Blur`。勾上各行左侧的覆写框，再勾上 `Is Enable` 右侧的值。左边表示允许本场景改这个值，右边才是开关。保存场景。

不用把新脚本挂到相机，也不用手建材质。保留旧的 `Chapter12-GaussianBlur.shader`，因为 [12.5 Bloom](../Assets/Shaders/Chapter12/Chapter12-Bloom.shader#L83) 通过 `UsePass` 引用了它的两个 Pass。

## 看 Game 窗口，怎样确认改对了？

盯住樱花照片里花瓣和树枝相接的细边，切换 `Is Enable` 的右侧开关。下图是用 12.4 场景副本在 Unity 中渲染的同一区域，左侧关闭模糊，右侧使用文章默认值。

![同一处樱花和树枝，左边是原图，右边是三轮模糊](assets/chapter12-gaussian-blur.png)

建议依次试下面三组，先把模糊和缩图的影响分开。

| 用途 | Iterations | Blur Spread | Down Sample | 每轮采样间距（小图像素） |
| --- | ---: | ---: | ---: | --- |
| 只看一轮，保持原分辨率 | 1 | 1 | 1 | 1 |
| [12.4 场景原来保存的数值](../Assets/Scenes/Chapter12/Scene_12.4高斯模糊.unity#L428) | 2 | 1 | 2 | 1、2 |
| 文章的默认值 | 3 | 0.5 | 2 | 1、1.5、2 |

**只跑一轮时，改 `Blur Spread` 本来就不会变化。** 每轮间距是 `1 + i × Blur Spread`，第一轮的 `i = 0`。想看出增量的作用，把 `Iterations` 调成 3，再试着把 `Blur Spread` 从 0.1 拖到 1。

## 配置、C#、Shader 之间谁调用谁？

> 交互式可视化演示：[高斯模糊调用链与双图倒手实验（HTML）](Chapter12-GaussianBlur.html)（支持按步播放单帧、开关 3 道门禁、拖动 `Iterations / Blur Spread / Down Sample` 实时看贴图，以及一键复现外圈权重 `0.2442h` 过曝笔误）。

整个流程的**总驱动者是 URP 渲染管线**，配置资产、C# 脚本和 Shader 各自不直接互相启动，而是按下面这条链被 URP 串起来：

```mermaid
flowchart TD
    subgraph CFG["1. 配置资产与场景（只存数据与引用，不执行代码）"]
        QS["QualitySettings → URP-HighFidelity.asset"] --> RDR["URP-HighFidelity-Renderer.asset\n挂载 GaussianBlurFeature + Shader 引用"]
        CAM["Main Camera\n勾选 Post Processing + Volume Mask"]
        GV["Global Volume → Global Volume Profile.asset\n存 isEnable / iterations / blurSpread / downSample"]
    end

    subgraph CS["2. C# 代码层（由 URP 在各阶段回调）"]
        VM["URP VolumeManager\n每帧混合到 instance.stack"]
        F_C["GaussianBlurFeature.Create()\n初始化时用 Shader 内存建 m_Material"]
        F_A["GaussianBlurFeature.AddRenderPasses()\n每帧查门禁 + 读 stack → SetVolume + EnqueuePass"]
        P_S["GaussianBlurPass.OnCameraSetup()\n按 downSample 申请/复用 m_A、m_B"]
        P_E["GaussianBlurPass.Execute()\n录命令单：缩图 → 循环设全局参数并 Blit → 放大写回"]
    end

    subgraph SH["3. Shader 层（GPU 执行 Blitter 命令时触发）"]
        P0["Pass 0：GAUSSIAN_BLUR_VERTICAL\nVert → FragVertical → Blur5"]
        P1["Pass 1：GAUSSIAN_BLUR_HORIZONTAL\nVert → FragHorizontal → Blur5"]
    end

    RDR -->|"加载/改面板时回调"| F_C
    GV -->|"URP 扫描场景"| VM
    RDR -->|"每帧遍历 Feature"| F_A
    CAM -.->|"决定 postProcessEnabled"| F_A
    VM -->|"stack.GetComponent()"| F_A
    F_A -->|"EnqueuePass"| P_S
    P_S -->|"到达 BeforeRenderingPostProcessing"| P_E
    P_E -->|"Blit(..., m_Material, 0)\n自动绑定 m_A → _BlitTexture"| P0
    P_E -->|"Blit(..., m_Material, 1)\n自动绑定 m_B → _BlitTexture"| P1
```

按时间线拆成 4 个阶段，就能把每个文件的位置对上号：

1. **初始化（跑 1 次）**：Unity 加载 [URP-HighFidelity-Renderer.asset](../Assets/Settings/URP-HighFidelity-Renderer.asset) 时，URP 回调 [GaussianBlurFeature.Create](../Assets/Scripts/Chapter12/GaussianBlurFeature.cs#L13)，调用 `new GaussianBlurPass(shader, passEvent)`，内部用 `CoreUtils.CreateEngineMaterial(shader)` 在内存中生成 `m_Material`（因此不需要手动创建 `.mat`）。
2. **每帧入队前（CPU 门禁与取参）**：
   - URP 的 `VolumeManager` 先汇总场景 `Global Volume` 指向的 [Global Volume Profile.asset](../Assets/Scenes/Chapter12/Scene_12.4高斯模糊/Global%20Volume%20Profile.asset)，写入 `VolumeManager.instance.stack`；[GaussianBlurVolume.cs](../Assets/Scripts/Chapter12/GaussianBlurVolume.cs) 只是被读取的数据结构，不主动调用任何代码。
   - URP 遍历 Renderer 上的所有 Feature，回调 [AddRenderPasses](../Assets/Scripts/Chapter12/GaussianBlurFeature.cs#L20)。它依次检查三道门禁：Pass 有效且相机开了 `Post Processing` → 相机是 Game/SceneView → `stack` 里存在 `GaussianBlurVolume` 且 `IsActive()` 为真。全通过才 `SetVolume(volume)` 并 `renderer.EnqueuePass(m_Pass)`。
3. **每帧执行 Pass（CPU 录命令 → GPU 调 Shader）**：
   - 入队后 URP 先回调 [OnCameraSetup](../Assets/Scripts/Chapter12/GaussianBlurFeature.cs#L60)，读取 `downSample` 计算小图尺寸，用 `RenderingUtils.ReAllocateIfNeeded` 准备 `m_A` 和 `m_B`。
   - 渲染推进到 `BeforeRenderingPostProcessing` 时，URP 回调 [Execute](../Assets/Scripts/Chapter12/GaussianBlurFeature.cs#L74)，向 `CommandBuffer` 依次录制：缩图拷贝（`cameraColor → m_A`）→ 按 `iterations` 循环调用 `cmd.SetGlobalFloat("_Chapter12BlurSize", size)` 与两次 `Blitter.BlitCameraTexture`（分别指定 `m_Material` 的 Pass `0` 和 Pass `1`）→ 放大写回（`m_A → cameraColor`），最后 `context.ExecuteCommandBuffer(cmd)` 提交给 GPU。
   - GPU 只有执行到带 `m_Material` 的 `Blitter.BlitCameraTexture` 时，才真正调用 [Chapter12-GaussianBlur.shader](../Assets/Shaders/Chapter12/Chapter12-GaussianBlur.shader)：`Blitter` 自动把源 RT 绑给 `_BlitTexture`、把源图尺寸填给 `_BlitTexture_TexelSize`，`Vert` 生成全屏三角形，再按 Pass 索引进 `FragVertical`（Pass 0）或 `FragHorizontal`（Pass 1）→ `Blur5` → `ReadColor`。
4. **销毁清理**：切换管线、删除 Feature 或退出时，URP 回调 [Dispose](../Assets/Scripts/Chapter12/GaussianBlurFeature.cs#L33)，释放 `m_A`、`m_B` 显存并销毁内存材质 `m_Material`。

## 两张小图各存什么？为什么只入队一次？

`A` 和 `B` 是两张临时颜色图。以 960 × 540 的相机画面、`Down Sample = 2` 为例，[OnCameraSetup](Examples/Chapter12-GaussianBlur/GaussianBlurFeature.cs#L60) 把宽高分别除以 2，两张图都是 480 × 270。

```text
开始     相机画面 ──缩小──→ A
每轮     A ──Pass 0 上下取样──→ B ──Pass 1 左右取样──→ A
结束     A ──放大──→ 相机画面
```

[Execute 中的这两行](Examples/Chapter12-GaussianBlur/GaussianBlurFeature.cs#L86) 决定了图的去向。`cmd` 后面依次是输入图和输出图。

```csharp
Blitter.BlitCameraTexture(cmd, m_A, m_B, m_Material, 0); // A → B，上下
Blitter.BlitCameraTexture(cmd, m_B, m_A, m_Material, 1); // B → A，左右
```

一个 C# `ScriptableRenderPass` 可以录制多次绘制。末尾的 `0` 和 `1` 选择同一个 Shader 中按顺序声明的两个 Pass。每次绘制的输入都会绑定到 `_BlitTexture`，所以第二次取到的是 B 中的竖向结果。逐轮的间距也用 `cmd.SetGlobalFloat` 录在对应的绘制之前，Shader 用同名的全局量 `_Chapter12BlurSize` 接收。

回到 480 × 270 的小图。UV 是用 0 到 1 表示整张图宽高的坐标，向右一格要加 `1/480`，沿竖向一格要加或减 `1/270`。因此第一轮的[竖向偏移](Examples/Chapter12-GaussianBlur/Chapter12-GaussianBlur-URP.shader#L34)是 `(0, 1/270)`，[横向偏移](Examples/Chapter12-GaussianBlur/Chapter12-GaussianBlur-URP.shader#L41)是 `(1/480, 0)`。两次都从当前像素往正反两侧各取一倍和两倍偏移处的颜色。

打开 `Window → Analysis → Frame Debugger`，在 `Chapter12_GaussianBlur` 下看输出。两轮应有 6 次 Blit，分别是缩图 1 次、模糊 4 次、放大写回 1 次。找不到分组时，先对照 [AddRenderPasses](Examples/Chapter12-GaussianBlur/GaussianBlurFeature.cs#L20) 检查 Renderer 和 Shader、相机后处理、Volume 开关。

## 五次采样为什么能让硬边变柔？

把亮度想成一排沙堆的高度。12.3 的 Sobel 在找哪里有陡坡，模糊则让每一格和附近几格分摊高度。离得越近影响越大，同时要让一整片同色区域保持原色。

取一张左黑右白、每行都一样的图。黑记作 0，白记作 1。先用间距 1，观察中间这一行的七个像素，画面两侧继续延伸相同的黑或白。

| 从左数 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 输入 A | 0 | 0 | 0 | 1 | 1 | 1 | 1 |
| 上下取样后 B | 0 | 0 | 0 | 1 | 1 | 1 | 1 |
| 左右取样后 A | 0 | 0.0545 | 0.2987 | 0.7013 | 0.9455 | 1 | 1 |

竖直边界两侧各自从上到下都是同色，只做第一遍，边界一点都没变。第二遍横着跨过边界，第 3 格看到的是 `[0, 0, 0, 1, 1]`，两个白邻居贡献 `0.2442 + 0.0545 = 0.2987`。第 4 格看到 `[0, 0, 1, 1, 1]`，多出中心的 `0.4026`，得到 `0.7013`。一刀切的黑白交界就有了灰色过渡。换成水平边界，起作用的方向会对调。

[Blur5 的三个系数](Examples/Chapter12-GaussianBlur/Chapter12-GaussianBlur-URP.shader#L23) 来自两步。先在宽度参数 σ 为 1 的高斯钟形曲线上取距离 0、1、2 的相对高度 `1、0.6065、0.1353`。再把左右对称的五份高度除以总和，得到 `[0.0545, 0.2442, 0.4026, 0.2442, 0.0545]`，和为 1，所以纯白仍是白色。实际 Shader 对各颜色通道分别做这个计算。

两遍组合后，横向读到的五个点各自已经混入五个上下邻域样本，相当于覆盖 5 × 5 的采样位置。它会把清晰的前景和背景一起模糊。只想让背景失焦时，还需要深度或遮罩来区分哪些位置该模糊。

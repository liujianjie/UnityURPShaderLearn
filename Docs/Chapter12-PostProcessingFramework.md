# Chapter 12：URP 自定义后处理框架（VolumeComponent + RendererFeature + RenderPass）

当前项目 URP 14 实现：[BrightnessSaturationContrastVolume.cs](../Assets/Scripts/Chapter12/BrightnessSaturationContrastVolume.cs) · [BrightnessSaturationContrastFeature.cs](../Assets/Scripts/Chapter12/BrightnessSaturationContrastFeature.cs) · [Chapter12-BrightnessSaturationAndContrast.shader](../Assets/Shaders/Chapter12/Chapter12-BrightnessSaturationAndContrast.shader)

> 版本说明：本文针对本项目当前环境 **Unity 2022.3.62f3 + URP 14.0.12** 核实。

## 为什么 Built-in 只要 1 个脚本，URP 自定义后处理要拆成 4 块？

屏幕后处理的本质在两种管线里完全一样：**拿到相机刚画好的画面（一张 RenderTexture，简称 RT）→ 用后处理 Shader 算一遍写入临时 RT → 再写回相机画面**。

差异在于“谁管参数、谁决定何时执行”：

- **Built-in 管线**：把参数、执行时机和绘制命令全塞在挂在 Camera 上的一个脚本里，Unity 在场景渲染完后自动回调 `OnRenderImage(src, dest)`，脚本里调一次 `Graphics.Blit(src, dest, material)` 即可。
- **URP 管线**：取消了 `OnRenderImage`，把这几件事拆给 4 个各司其职的模块：

| 模块 | 职责 | 挂在哪里 | 对应 Built-in 中的部分 |
| --- | --- | --- | --- |
| `VolumeComponent` | 存参数（如亮度、饱和度、对比度）和开关，支持多区域权重混合 | 场景的 `Volume` → `Add Override` | 脚本里的 `public float brightness` 等字段 |
| `ScriptableRendererFeature` | 管线“插头”：初始化时创建 Pass、每帧把 Pass 塞进队列、销毁时清理材质 | URP Renderer 资产（如 `URP-Balanced-Renderer.asset`）的 `Renderer Features` | 把脚本挂到 Camera 上 |
| `ScriptableRenderPass` | 真正干活的“施工队”：指定插入时机（`renderPassEvent`），每帧读 Volume 参数、借临时 RT、发 `Blit` 命令 | 由 `RendererFeature` 创建并入队 | `OnRenderImage` 函数体 |
| `Shader`（HLSL） | 全屏像素加工厂：采样原画面，按参数输出新颜色 | 赋给 `RendererFeature` 生成的 `Material` | 后处理 Shader（CG 改为 URP HLSL） |

## 为什么 `VolumeComponent` 里不能直接写 `public float`？

普通 `float` 只能存一个数，既无法表达“在当前 Volume 里是否勾选覆写（Override）”，也无法在相机走进局部 Volume 时自动按权重插值。

继承 `VolumeComponent` 并实现 `IPostProcessComponent` 后，字段必须使用 URP 提供的 `VolumeParameter` 包装类型（如 `BoolParameter`、`MinFloatParameter`、`ClampedFloatParameter`），面板才会显示覆写勾选框并参与混合；读取实际数值时用 `.value`。

运行时的每帧，URP 会把场景中影响当前相机的所有 `Volume` 按优先级（`Priority`）和权重（`Weight`）混合成一个结果栈 `VolumeManager.instance.stack`。Pass 在渲染前通过 `stack.GetComponent<T>()` 拿到的就是混合后的最终参数，并由 `IsActive()` 决定本帧是否跳过该 Pass。

## 为什么 `Blit` 要借一张临时 RT 倒手两次，而不能直接原地覆写？

GPU 不允许对同一张贴图同时读（在片元着色器里采样原画面）和写（作为渲染目标输出新像素），否则会产生读写冲突、花屏或平台相关的未定义结果。

因此单次后处理通常需要两步（或借助 URP 内置的双缓冲交换）：
1. **读相机图 → 写临时图**：把相机当前颜色缓冲当输入，跑后处理材质，结果写入临时 RT。
2. **读临时图 → 写回相机图**：把临时 RT 原样拷回相机颜色缓冲。

执行渲染命令时，C# 并不直接画像素，而是向 `CommandBuffer`（GPU 命令录制单）写入 `Blit` 等指令，最后通过 `context.ExecuteCommandBuffer(cmd)` 提交给渲染管线，再把 `cmd` 归还给 `CommandBufferPool`。

## `ZTest Always Cull Off ZWrite Off` 真正起什么作用？

这三句渲染状态**不决定**后处理在“透明物体之前还是之后”执行（执行顺序由 C# 里 `ScriptableRenderPass.renderPassEvent` 决定，例如 `RenderPassEvent.AfterRenderingTransparents`）。

后处理本质上是在屏幕前方画一块铺满视口的四边形（或全屏三角形）：
- `ZTest Always`：不做深度剔除，保证整张屏每个像素都能画上去。
- `Cull Off`：关闭背面剔除，防止不同平台/网格绕序导致整块屏幕被裁掉。
- `ZWrite Off`：不改写场景已有的深度缓冲，避免破坏后续依赖深度的效果（如深度雾、描边等）。

## 旧版 URP 教程在 URP 14.0.12（Unity 2022.3）中的主要差异

早期 URP 10/11 教程（如知乎专栏常见的 `RenderTargetIdentifier` + `RenderTargetHandle` 模板）在 URP 14.0.12 中已废弃或报错，写代码前需注意：

1. **禁止在 `AddRenderPasses` 里取相机颜色目标**：在 URP 14.0.12 源码中，`ScriptableRenderer.cameraColorTarget` 已标记 `[Obsolete("Use cameraColorTargetHandle")]`，且 `cameraColorTarget` 与 `cameraColorTargetHandle` 都在 getter 里检查 `m_IsPipelineExecuting`，在 `AddRenderPasses` 阶段调用会直接输出 `Debug.LogError`（见本地 URP 源码 `ScriptableRenderer.cs` 第 397–428 行）。应在 `ScriptableRendererFeature.SetupRenderPasses` 或 Pass 的 `OnCameraSetup` / `Execute` 中通过 `renderingData.cameraData.renderer.cameraColorTargetHandle` 获取。
2. **临时 RT 改用 `RTHandle`**：旧的 `RenderTargetHandle`、`cmd.GetTemporaryRT`、`FrameCleanup` 已被 `RTHandle` + `RenderingUtils.ReAllocateIfNeeded` + `Dispose` 释放（`RTHandle?.Release()`）取代。
3. **`ScriptableRenderPass.Blit` 新重载**：URP 14 中 `Blit(cmd, RTHandle, RTHandle, mat, pass)` 底层走 `Blitter.BlitCameraTexture`（对应 Shader 的源贴图名固定为 `_BlitTexture`，顶点使用 `Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl` 的 `Vert`）；也可以直接使用 `Blit(cmd, ref renderingData, material, 0)`，内部通过 `SwapColorBuffer` 利用 URP 自带前后双缓冲完成倒手。
4. **生命周期防泄漏**：用 `CoreUtils.CreateEngineMaterial(shader)` 动态创建的材质，必须在 `ScriptableRendererFeature.Dispose(bool disposing)` 中调用 `CoreUtils.Destroy(material)` 释放。

## 所谓的后处理是不是对整个屏幕做处理？

**是，执行层面默认是对相机已画完的整张画面（2D 纹理）逐像素处理；但效果层面既可以是全屏的，也可以只让局部像素或局部空间生效。**

- **为什么本质上是全屏操作**：到了后处理阶段（例如 `BeforeRenderingPostProcessing`），3D 场景已经渲染成了一张 2D 颜色贴图（`cameraColorTargetHandle`，传给 `Blitter` 后在 Shader 里对应 `_BlitTexture`）。`Blitter.BlitCameraTexture` 通过 `Blit.hlsl` 中的 `Vert` 绘制一个铺满视口的全屏三角形，让屏幕上的每个像素都执行一次片元着色器 `Frag`——相当于把刚拍好的整张画面送进“图像滤镜”修图，而不再针对单个 3D 网格绘制。
- **如何只影响“局部像素”**：虽然 `Frag` 会扫过全屏像素，但可以在 Shader 里通过掩码或条件决定哪些像素变、哪些保持原样：
  - 按屏幕 UV：如暗角（Vignette）只压暗边缘、受伤血边只影响四周；
  - 按像素亮度：如 Bloom 只提取高亮区域做模糊叠加；
  - 按深度/模板/自定义 Mask：如景深、深度雾只影响特定距离的像素，角色描边只影响被标记的物体。
- **注意区分 `Volume` 的 `Local` 模式**：把场景里的 `Volume` 设为 `Local`（配合 Collider）并不是“只处理盒子里那块屏幕像素”，而是**当相机进入该空间范围时，按距离权重把整块屏幕的后处理参数平滑切换成该区域的预设**（如进山洞整屏变暗、进水下整屏变蓝）。


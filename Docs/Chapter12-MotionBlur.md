# Chapter 12.6：运动模糊（帧累积法）原理与 URP 14 避坑

> 对应知乎参考文章：[《Unity Shader 入门精要》Chapter 12 运动模糊（屏幕后处理）](https://zhuanlan.zhihu.com/p/574118904)（注：原书为 12.6 节，文章标题误写为 12.4）。

一句话先给结论：**帧累积运动模糊并不是“把物体边缘算模糊”，而是把过去几帧的画面留在同一块“历史底片”上，每来一帧新画面只按一小部分比例往上覆盖——静止像素每帧盖同色不变，移动物体在身后留下逐帧变淡的拖尾。**

```mermaid
flowchart LR
    Curr["1. 当前清晰帧<br/>(占剩余比例)"] --> Mix["3. 按比例揉合颜色<br/>(锁住透明通道)"]
    Prev["2. 跨帧旧底片<br/>(按保留比例衰减)"] --> Mix
    Mix --> Alpha["4. 还原当前帧透明通道<br/>(锁住刚算好的颜色)"]
    Alpha --> Out["最终画面<br/>(静物锐利 + 动体拖尾)"]
    Alpha -.->|"继续留给下一帧"| Prev
```

---

## 第一层：纯直觉与例子（零公式、零代码）

![运动模糊加之前、中间产物与加上后三联对比](assets/chapter12-motion-blur-compare.png)

> 交互式前后对比演示：[运动模糊前后效果与 1D 切片交互实验（HTML）](Chapter12-MotionBlur.html)（零外链离线可开，支持一键切换正常拖尾 / 手算教学值 `0.50` / 高速分身重影反例 / 封顶定格反例 `1.0` / 关闭对比，并同步复算下方 7 格切片数值）。

### 1. 物理心智模型：把画面想成一块“半干的底片”

相机拍快速运动的车灯时，快门开着的那一小段时间里，车灯在不同位置留下的光全叠在同一张底片上，于是拉出一条光带。

游戏画面是一帧一帧独立拍出来的瞬时清晰照片。要模拟这种拉丝感，最省事的办法就是**专门准备一张跨帧保留的“旧底片”**：每渲染完一帧新画面，不直接擦掉旧底片重画，而是**把旧底片留下一部分，再把新画面按剩余比例盖上去**，最后把这块混合后的底片显示到屏幕上。

### 2. 最小 1D 切片：看一个白块怎样拉出尾巴

把画面简化成一排 7 个像素格，黑色背景亮度记为 `0`，白色物体亮度记为 `100`。
设混合规则为：**每帧保留旧底片的一半（50%），叠入新画面的一半（50%）**。

假设一个宽 3 格的白块，每帧向右挪 1 格：

- **第 1 帧（初始化）**：还没有历史画面，直接把白块印到底片上。
  - 底片：`100, 100, 100,   0,   0,   0,   0`
- **第 2 帧（白块挪到第 2~4 格）**：
  - 新画面：`  0, 100, 100, 100,   0,   0,   0`
  - 逐格算“旧底片一半 + 新画面一半”：
    - 格 1：旧 `100` 的一半（`50`）+ 新 `0` 的一半（`0`）= **`50`**（白块走了，留下半透明残影）
    - 格 2、3：旧 `100` 的一半（`50`）+ 新 `100` 的一半（`50`）= **`100`**（物体内部稳稳满亮）
    - 格 4：旧 `0` 的一半（`0`）+ 新 `100` 的一半（`50`）= **`50`**（刚踏入的前沿变柔和）
  - 底片：` 50, 100, 100,  50,   0,   0,   0`
- **第 3 帧（白块挪到第 3~5 格）**：
  - 新画面：`  0,   0, 100, 100, 100,   0,   0`
  - 底片：` 25,  50, 100,  75,  50,   0,   0`
- **第 4 帧（白块挪到第 4~6 格）**：
  - 新画面：`  0,   0,   0, 100, 100, 100,   0`
  - 底片：`12.5, 25,  50, 87.5,  75,  50,   0`

直接看这组数字就能明白核心机制：

| 区域 | 数值变化 | 视觉结果 |
| --- | --- | --- |
| 物体身后（格 1→3） | `12.5 → 25 → 50` | 离物体越远越淡的拖尾 |
| 物体前沿（格 4→6） | `87.5 → 75 → 50` | 边缘柔和淡入，不再死硬 |
| 静止背景（格 7） | 始终 `0`（若静止白块则始终 `100`） | 旧一半 + 新一半凑满 100%，丝毫不变 |

### 3. 反例与完整结构：为什么必须留底片、且要分两步写？

- **反例 1：不留跨帧底片行不行？** 不行。单看当前一帧静态图，系统根本不知道像素上一帧在哪里；没有跨帧保存的底片，就没有时间记忆。
- **反例 2：只涂一遍会弄坏什么？** 让红绿蓝按比例混合时，通常会借用“透明度通道”来告诉画笔“新画面盖多厚”。如果直接整张图覆盖写入，画布原本保存的透明信息会被这个临时混合比例污染。因此完整流程分两步：
  1. **第一步只改颜色**：按比例把新旧红绿蓝揉在一起，锁住透明通道不准动。
  2. **第二步还原透明**：把当前帧原始的透明通道原样抄回来，锁住刚算好的红绿蓝不准动。
- **面板参数（拖尾强度，范围 `0 ~ 0.9`）的大白话含义**：它决定**每帧保留旧底片的比例**。
  - 调成 `0`：旧底片全丢，100% 盖新图 → 完全清晰无拖尾。
  - 调大（如 `0.8`）：每帧留 80% 旧底片、只盖 20% 新图 → 残影消散很慢、尾巴拉得很长。
  - 上限卡在 `0.9` 而不给 `1.0`：设成 `1.0` 意味着 100% 保留旧底片、0% 写入新画面，整个屏幕会直接定格卡死。

### 4. 天然局限与演进方向

顺着“旧底片叠新画”的模型，能一眼看出它的 3 个短板：

1. **高速运动出现“分身重影”**：如果小点一帧跳过 10 个像素，底片上留下的不是连续拉丝，而是隔着空隙的一串离散残影。
2. **拖尾长度受帧率影响**：帧率翻倍时，同样时间里新图覆盖次数翻倍，残影洗淡得快一倍，高帧率设备上拖尾会明显变短。
3. **分不清真运动与闪烁**：原地忽亮忽暗的灯光也会被拖出慢淡出效果。

**演进解法（速度缓冲 / Velocity Buffer）**：现代引擎（包括 URP 内置 Motion Blur 和《入门精要》第 13 章）不再跨帧叠底片，而是利用上一帧与当前帧的变换算出每个像素的“运动速度向量”，在**当前单帧**里沿着速度方向拉一条线段多次采样平均。这样高速移动也能拉出平滑连续的模糊，且与帧率解耦。

---

## 第二层：数学与常数身世

### 1. 为什么脚本传给 Shader 的是 `1 - blurAmount`？

GPU 标准的 Alpha 混合公式把混合系数 $\alpha$ 乘在**当前新绘制的片元（Src）**上：

$$\text{Dst}_{\text{new}} = \alpha \cdot \text{Src} + (1 - \alpha) \cdot \text{Dst}_{\text{old}}$$

但面板参数 `blurAmount`（记为 $b \in [0, 0.9]$）代表“模糊越强、旧画面留得越多”，即 $b$ 应该乘在 $\text{Dst}_{\text{old}}$ 上。因此：

$$\alpha = 1 - b, \quad 1 - \alpha = b$$

代入后得到递推式：

$$C_t = (1 - b) \cdot I_t + b \cdot C_{t-1}$$

其中 $I_t$ 是第 $t$ 帧渲染的新画面，$C_t$ 是第 $t$ 帧更新后的累积底片。

### 2. 展开递推：指数衰减与亮度守恒

不断把 $C_{t-1}$ 往前展开：

$$C_t = (1 - b) I_t + (1 - b) b I_{t-1} + (1 - b) b^2 I_{t-2} + \dots + (1 - b) b^k I_{t-k} + \dots$$

这就是时间轴上的**指数移动平均（EMA）**：
- **越早的帧权重按 $b^k$ 指数衰减**，天然形成平滑渐隐的拖尾。
- **所有历史帧权重总和恒为 1**（等比数列求和）：

$$\sum_{k=0}^{\infty} (1 - b) b^k = (1 - b) \cdot \frac{1}{1 - b} = 1$$

因此当像素静止（$I_t = I_{t-1} = \dots = I$）时，$C_t = I$，画面既不会越叠越亮爆白，也不会发灰变暗。

### 3. 为什么 Shader 要分两个 Pass？（4 通道数值算例）

画布上的每个像素都有 4 个通道 `(R, G, B, A)`。因为 `Blend SrcAlpha OneMinusSrcAlpha` 只认片元输出的第 4 个数 `.a` 当权重，Pass 0 不得不把原图真正的 Alpha 扔掉，把混合权重（例如 `0.2`）塞进 `.a`；而硬件 `Blend` 会**同时对 R、G、B、A 四个通道一起算**，不隔离就会把底片原本的 Alpha 污染掉。

以单像素具体数值为例（设旧底片 `Dst = (100, 100, 100, 1.0)`、当前新帧 `Src原图 = (0, 0, 0, 0.9)`、当前帧权重 `α = 0.2`）：
- **若不加 `ColorMask` 只跑 1 个 Pass**：`A` 会被误算成 `0.2×0.2 + 0.8×1.0 = 0.84`，原图的 `0.9` 被假权重污染。
- **拆成两趟并用 `ColorMask` 当“通道遮蔽胶带”**：
  - **Pass 0（`Blend SrcAlpha OneMinusSrcAlpha` + `ColorMask RGB`）**：用 `.a = 0.2` 算出新颜色 `RGB = (80, 80, 80)`，`ColorMask RGB` 贴住 `A` 不准改写 → 底片变为 `(80, 80, 80, 1.0)`（颜色已混好，但 `A` 还是上一帧旧的 `1.0`）。
  - **Pass 1（`Blend One Zero` + `ColorMask A`）**：原样读取当前帧 `(0, 0, 0, 0.9)`，`ColorMask A` 贴住 `RGB` 不准改写、只覆写 `A` → 底片变为 `(80, 80, 80, 0.9)`。

**有什么用 / 能否省略？** 它的作用是守住后处理管线的通道契约：确保后续若还有依赖屏幕 Alpha 通道的效果（如 FXAA 亮度存 Alpha、透明背景截屏、相机叠层混合）不会读到被假权重污染的透明值。如果项目后续完全不用相机颜色图的 Alpha，删掉 Pass 1 肉眼看 RGB 画面不变且省一次 Blit。

---

## 第三层：源码对照与工程避坑（URP 14）

### 1. 关键代码映射

- **持久累积缓冲（Built-in 参考）**：见本项目 [MotionBlur.cs](../Assets/Scripts/Chapter12/MotionBlur.cs#L21-L45)。
  - `accumulationTexture` 作为成员变量跨帧常驻；仅在首帧或分辨率变化时重建并 `Graphics.Blit(src, accumulationTexture)` 初始化，随后每帧通过 `material.SetFloat("_BlurAmount", 1.0f - blurAmount)` 将当前帧混入同一张 `accumulationTexture`，再拷到屏幕。
- **双 Pass 混合（Shader）**：
  - Pass 0 返回 `half4(color.rgb, _BlurAmount)`，配合 `Blend SrcAlpha OneMinusSrcAlpha` + `ColorMask RGB` 完成旧底片与新画面的 RGB 融合。
  - Pass 1 直接返回原贴图采样结果，配合 `Blend One Zero` + `ColorMask A` 还原 A 通道。

### 为什么 Shader 里没写加法，每格像素却能算成 `100 → 50 → 25 → 12.5`？

原理里的“每一个格子”对应的就是屏幕上的 **1 个像素坐标 `(x, y)`**；Shader 函数体里确实没有手写 `旧底片 * 0.5 + 新画面 * 0.5`，真正做乘法和加法的是 **Shader 返回之后的 GPU 固定混合硬件（由 `Blend SrcAlpha OneMinusSrcAlpha` 开启）**：

1. **C# 准备两张同尺寸图**：当前清晰帧 `cameraColor`（绑给 `_BlitTexture`）和跨帧常驻底片 `m_Accumulation`。在 [MotionBlurFeature.cs](../Assets/Scripts/Chapter12/MotionBlurFeature.cs#L113-L125) 中先通过 `cmd.SetGlobalFloat` 传入当前帧权重 `1 - blur`（如 `0.5`），再用 `RenderBufferLoadAction.Load` 保住 `m_Accumulation` 原先存着的旧数值（如格 1 的 `100`）不被清空。
2. **Shader 只读新图并贴上权重标签**：在 [Chapter12-MotionBlur.shader](../Assets/Shaders/Chapter12/Chapter12-MotionBlur.shader#L17-L26) 中，`FragRGB` 不采样旧底片，只从 `_BlitTexture` 读出当前帧格 1 的新颜色（如 `0`），把权重 `0.5` 装进 `.a`，返回 `half4(0, 0, 0, 0.5)`。
3. **GPU 硬件混合器算出最终值并写回**：收到 `FragRGB` 返回值后，[Pass 0 的 `Blend SrcAlpha OneMinusSrcAlpha`](../Assets/Shaders/Chapter12/Chapter12-MotionBlur.shader#L40-L41) 触发硬件自动去目标 `m_Accumulation` 格 1 取出旧值 `100`，算出 `0.5 × 0 + (1 - 0.5) × 100 = 50` 写回 `m_Accumulation`（`ColorMask RGB` 只写颜色不覆盖 A）。第 3 帧重复同样流程，`50` 又自动变成 `25 → 12.5`。

### 2. 知乎原文代码与注释中的 4 个典型坑位

1. **【最致命】原文 URP 脚本每帧创建并释放临时 RT，根本存不住上一帧**
   - 原文在 `Execute` 里调用 `cmd.GetTemporaryRT(tempTexture.id, ...)`，又在 `FrameCleanup` 里调用 `cmd.ReleaseTemporaryRT(tempTexture.id)`。
   - **后果**：临时 RT 生命周期只在当前单帧内，每帧都被归还给渲染器 RT 池，跨帧并不保证保留上一帧画面（可能闪烁、黑屏，或在多相机/切分辨率时混进别的贴图脏数据）。
   - **URP 14 正确改法**：把累积贴图作为 Pass 的持久 `RTHandle` 成员，在 `OnCameraSetup` 中通过 `RenderingUtils.ReAllocateIfNeeded` 分配（分辨率不变时直接复用显存）；当 `ReAllocateIfNeeded` 返回 `true`（首次创建或分辨率改变）时标记需要先做一次无混合拷贝初始化；**不要在 `FrameCleanup` 里释放**，只在 `ScriptableRendererFeature.Dispose()` 中调用 `m_AccumulationRT?.Release()`。
2. **【注释概念错误】原文误称 `ColorMask RGB` 会把 `SrcAlpha` 变成 `0`**
   - 原文注释写道：`屏蔽alpha，即src的alpha = 0` 与 `DstColornew = SrcAlpha(=0) * SrcColor + ...`。
   - **事实**：`ColorMask RGB` 只屏蔽**写入阶段**对目标缓冲 A 通道的写操作，**不会修改**混合阶段读取的 `SrcAlpha`！实际计算仍是 `SrcAlpha(= _BlurAmount) * SrcRGB + (1 - _BlurAmount) * DstOldRGB`。
3. **【URP 14 兼容与空引用坑】**
   - 原文使用的 `RenderTargetHandle` 和 `renderer.cameraColorTarget` 在本项目 Unity 2022.3 / URP 14.0.12 中已过时；参考本项目 [GaussianBlurFeature.cs](../Assets/Scripts/Chapter12/GaussianBlurFeature.cs#L35-L120)，应改用 `RTHandle` 并在 `Execute` 中获取 `renderingData.cameraData.renderer.cameraColorTargetHandle`。
   - 若改用 URP 14 推荐的 `Blitter.BlitCameraTexture`，Shader 需采样 `_BlitTexture`（而非 `_MainTex`）并使用全屏三角形 `Vert`（与 [Chapter12-GaussianBlur.shader](../Assets/Shaders/Chapter12/Chapter12-GaussianBlur.shader) 一致）。
   - 原文 `Create()` 中 `if (volume == null) CoreUtils.Destroy(m_ScriptablePass.material);` 存在空引用隐患（此时 `m_ScriptablePass` 尚未构造）；并且 `VolumeManager.instance.stack.GetComponent<T>()` 应在每帧 `AddRenderPasses` 读取，而不是只在 `Create()` 读一次。
4. **【帧率无关修正（可选）】**
   - 若希望 60 FPS 与 120 FPS 下拖尾时长一致，可将每帧保留率换算为：`float frameBlur = Mathf.Pow(volume.BlurAmount.value, Time.deltaTime * 60f);`，再传入 `1.0f - frameBlur`。
5. **【URP 14 实战补充】显式 `LoadAction.Load` 与仅限 `Game` 相机**
   - `Blitter.BlitCameraTexture` 的普通重载不保证保留目标缓冲的上一帧内容；做帧累积混合时，应使用带 `RenderBufferLoadAction.Load, RenderBufferStoreAction.Store` 的重载（等价于旧版 `MarkRestoreExpected()`）。
   - `AddRenderPasses` 只放行 `CameraType.Game`，避免编辑器里 `SceneView` 相机和 `Game` 相机抢用同一张持久化 `m_Accumulation`，造成画面串台或每帧分辨率不一致反复重建。

---

## URP 14 完整更改步骤（对接本项目 Scene_12_6运动模糊）

可直接复制的完整示例文件位于 [Examples/Chapter12-MotionBlur/](Examples/Chapter12-MotionBlur/)：

| 示例文件 | 复制到项目位置 | 职责 |
| --- | --- | --- |
| [MotionBlurVolume.cs](Examples/Chapter12-MotionBlur/MotionBlurVolume.cs) | `Assets/Scripts/Chapter12/` | Volume 参数面板（`isEnable`、`blurAmount`、`frameRateIndependent`） |
| [MotionBlurFeature.cs](Examples/Chapter12-MotionBlur/MotionBlurFeature.cs) | `Assets/Scripts/Chapter12/` | 跨帧持久化 `RTHandle` 累积底片 + `Load/Store` 双 Pass Blit |
| [Chapter12-MotionBlur-URP.shader](Examples/Chapter12-MotionBlur/Chapter12-MotionBlur-URP.shader) | `Assets/Shaders/Chapter12/` | 基于 `Blit.hlsl` 的双 Pass Shader（`MOTION_BLUR_RGB` + `MOTION_BLUR_A`） |

1. **放好 3 个文件并等 Unity 编译**：将上表 3 个文件放入对应目录；原有的 Built-in 脚本 [MotionBlur.cs](../Assets/Scripts/Chapter12/MotionBlur.cs) 可保留作对照，不要再挂在相机上。
2. **清理旧场景相机并开后处理**：打开 [Scene_12_6运动模糊.unity](../Assets/Scenes/Chapter12/Scene_12_6运动模糊.unity#L841)，选中 `Main Camera`：
   - **保留**负责相机左右往复运动的脚本（参数含 `speed: 5 / startPoint / endPoint / pingpong`）；
   - **移除**挂在相机上的旧 Built-in 运动模糊后处理组件（带 `motionBlurShader` / `blurSize` 或显示 Missing 的脚本）；
   - 在 `Camera` 组件里勾选 `Rendering → Post Processing`，确认 `Environment → Volumes → Volume Mask` 包含 `Default`。
3. **把 Feature 接到 URP Renderer**：选中当前画质使用的 [URP-HighFidelity-Renderer.asset](../Assets/Settings/URP-HighFidelity-Renderer.asset)，点 `Add Renderer Feature` 添加 `Motion Blur Feature`，把 `Chapter12-MotionBlur-URP.shader` 拖进 `Shader` 槽，保持 `Pass Event` 为 `Before Rendering Post Processing`。
4. **添加场景 Volume 参数**：在场景中创建 `GameObject → Volume → Global Volume`（放在 `Default` 层），点 `New` 创建独立 Profile，点 `Add Override → Custom → Chapter12 Motion Blur`。勾上左侧覆写框，勾上 `Is Enable`，将 `Blur Amount` 调为 `0.5 ~ 0.8`，保存场景。
5. **运行验证**：点击 Unity 顶部 **Play**（注意该 Feature 仅对 `Game` 相机生效），观察移动镜头下四个立方体边缘拖出平滑残影；将 `Blur Amount` 从 `0` 拖到 `0.85` 对比拖尾长度；打开 `Window → Analysis → Frame Debugger`，在 `Chapter12_MotionBlur` 分组下应能看到第 2 帧起稳定的 3 次 Blit（Pass 0 混 RGB → Pass 1 还原 A → 写回相机颜色图）。

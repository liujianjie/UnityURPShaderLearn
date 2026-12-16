# Chapter 12.5：Bloom（泛光 / 辉光）底层原理与 URP 14 避坑

一句话先给结论：**Bloom 并不是把发光物体本身画得更亮，而是把画面里超过门槛的高亮区域单独抠出来、模糊摊成一圈光晕，再直接加回清晰原图上——让暗处保持锐利，让亮处看起来像镜头过曝一样“光溢出来了”。**

```mermaid
flowchart LR
    Src["清晰原图"] --> Extract["1. 按亮度门槛抠出亮部<br/>(暗处全部涂黑归零)"]
    Extract --> Blur["2. 缩图并多轮模糊<br/>(把亮块摊开成光晕)"]
    Src --> Add["3. 直接相加汇合"]
    Blur --> Add
    Add --> Out["最终画面<br/>(主体清晰 + 亮处带柔光)"]
```

---

## 第一层：纯直觉与例子（零公式、零代码）

![Bloom 加之前、中间产物与加上后三联对比](assets/chapter12-bloom-compare.png)

> 交互式前后对比演示：[Bloom 前后效果与 1D 切片交互实验（HTML）](Chapter12-Bloom.html)（零外链离线可开，支持一键切换正常 Bloom / 低门槛整图起雾 / 仅糊 1 轮 / 关闭对比，并同步重算下方 7 格切片数值）。

### 1. 物理心智模型：屏幕亮到头了，靠“溢出周围”骗过眼睛

夜晚用手机拍路灯或车大灯时，光线会在相机镜片和空气微粒里散射，在发光体周围溢出一圈柔和的“光晕”。

电脑显示器有个死限制：每个像素最亮也就只能亮到纯白（100%），太阳是纯白，一张白纸也是纯白。如果只把灯画成纯白，人眼只会觉得那是贴在画面上的一块白色纸片，完全没有刺眼感。想让大脑产生“它亮得睁不开眼”的错觉，就要模仿镜头散射——**把发光体多出来的光摊糊成一团柔光，洒到旁边暗处的像素身上**。

整个制作过程就像分两条线做手工，再拼回一起：
1. **挑灯**：拿一张新纸，只把原图里超过亮度门槛的高亮部分留下来，其余不够亮的地方全部涂成纯黑。
2. **晕染**：把这张只有亮块的图拿去反复模糊，让尖锐的亮点向四周摊开，变成一团边缘渐隐的柔光。
3. **叠回**：把这团柔光直接加回到**原来的清晰画面**上。

### 2. 最小 1D 切片：看一盏路灯怎样长出光晕

把画面简化成一排 7 个像素格：正中间第 4 格是明亮的路灯（亮度 `100`），左右两侧是较暗的墙面（亮度 `20`）。

- **原图**：`20, 20, 20, 100, 20, 20, 20`

下面严格按三步推演一遍（设定**亮度门槛 = 60**，低于 60 的全部淘汰，高于 60 的只留下超出门槛的那部分能量）：

#### 第 1 步：挑出亮部
- 格 1、2、3、5、6、7 亮度都是 `20`，没过 `60` 门槛 → 全部归零成纯黑 `0`。
- 格 4 亮度 `100`，高出门槛 `40` → 留下 `40`。
- **亮部图**：`0, 0, 0, 40, 0, 0, 0`

#### 第 2 步：把亮部图摊糊成光晕
用最简单的平滑规则来模拟模糊：**每格自己留 50%，把左右邻居各 25% 揉进来**（总比例加起来正好 100%，总光量不变）。

- **第 1 轮摊糊**：
  - 格 3：`0` 的 25% + `0` 的 50% + `40` 的 25% = **`10`**
  - 格 4：`0` 的 25% + `40` 的 50% + `0` 的 25% = **`20`**
  - 格 5：`40` 的 25% + `0` 的 50% + `0` 的 25% = **`10`**
  - 其余格子全是 `0`。
  - **1 轮光晕图**：`0, 0, 10, 20, 10, 0, 0`
- **第 2 轮摊糊**（把上一轮的结果再摊一遍）：
  - 格 2：分到格 3（`10`）的 25% = **`2.5`**
  - 格 3：`10` 的 50% + `20` 的 25% = **`10`**
  - 格 4：`10` 的 25% + `20` 的 50% + `10` 的 25% = **`15`**
  - 格 5：`20` 的 25% + `10` 的 50% = **`10`**
  - 格 6：分到格 5（`10`）的 25% = **`2.5`**
  - **2 轮光晕图**：`0, 2.5, 10, 15, 10, 2.5, 0`

注意看：摊糊前后总光量一直是 `40`（`2.5 + 10 + 15 + 10 + 2.5 = 40`），它没有凭空变出新能量，只是把集中在中间一格的高光像沙堆一样向两边摊平。

#### 第 3 步：把光晕图直接加回清晰原图

| 位置 | 格 1（远墙） | 格 2（中墙） | 格 3（灯旁） | 格 4（路灯） | 格 5（灯旁） | 格 6（中墙） | 格 7（远墙） |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 清晰原图 | `20` | `20` | `20` | `100` | `20` | `20` | `20` |
| 模糊光晕图 | `0` | `2.5` | `10` | `15` | `10` | `2.5` | `0` |
| **最终画面（相加）** | **`20`** | **`22.5`** | **`30`** | **`115`（屏幕封顶 `100`）** | **`30`** | **`22.5`** | **`20`** |

只看最后一行就能吃透 Bloom 的全部秘密：
- **远处墙面（格 1、7）纹丝不动**：因为第一步把暗部压成了 `0`，光晕传不到那里，画面依然锐利干净。
- **路灯周围的暗墙（格 2、3、5、6）被柔和照亮**：亮度从 `20` 渐变到 `22.5 → 30`，形成由内向外自然消散的辉光。
- **路灯主体（格 4）清晰不糊**：因为加的是“清晰原图 + 模糊光晕”，路灯边缘轮廓依然清楚，不会像全屏模糊那样糊成一团白雾。

### 3. 顺着例子看反例与面板参数

- **反例 1：省掉第一步（不设门槛，直接整张图模糊再加回原图）会怎样？**
  - 墙面的 `20` 不会被清零，模糊后依然是 `20`，加回原图变成 `20 + 20 = 40`——整张画面无论明暗全都发白起雾，像镜头沾了一层油，层次感全毁。所以**必须先按门槛筛掉暗部**。
- **反例 2：省掉“保留清晰原图再相加”，直接输出模糊图会怎样？**
  - 屏幕上只剩中间一团孤零零的雾球，连原本清晰的路灯形状和墙面纹理都没了。所以必须**两条线并行，最后用加法汇合**。
- **反例 3：只模糊 1 轮行不行？**
  - 刚算完 1 轮摊糊时，光晕只往外扩了 1 格，看起来只是给灯描了条细边。要做出又大又柔还不拖垮帧率的大光晕，工程上通常配合三件事：**先缩图再糊** + **拆成先竖后横多轮反复糊** + **每轮稍微拉大一点取样跨度**。

对应到常见的 4 个面板参数（大白话版）：
- **亮度门槛**：控制“多亮才算高光”。调低了普通白墙和天空都泛白起雾；调高了只有太阳、灯牌等极亮区域才出光晕。
- **降采样倍数**：把抠出来的亮部图先缩小几倍再模糊。光晕本来就是糊的，不需要高清细节；宽高各缩小一半，像素量直接减成四分之一，既大幅省算力，又能用同样步子摊出更大一圈光晕。
- **模糊迭代次数**：来回多糊几轮。次数越多，光晕扩得越宽、边缘越柔滑，代价是显卡多跑几趟。
- **模糊扩散幅度**：每多糊一轮时，向邻居取样的步子跨多大。适当加大能迅速撑宽光晕；跨得太猛会漏掉中间像素，光晕边缘出现一圈圈重影。

### 4. 天然局限与演进方向

顺着“挑亮 → 模糊 → 叠回”的模型，一眼能看出基础版 Bloom 的 3 个天生短板：

1. **普通亮度封顶（LDR）下分不清“白纸”和“太阳”**：如果所有像素亮度都卡死在 100 封顶，阳光下的白墙和发光太阳都是 100，门槛根本拆不开——调低了白墙跟着发光，调高了太阳也不发光。
   - **演进**：配合**高动态范围渲染（HDR）**，让真正发光的材质和灯光亮度突破 1（例如 3、5、10），把门槛设在 1 以上，普通物体再白也不会误触发辉光。
2. **硬门槛边缘会闪烁**：像素亮度刚好卡在门槛附近轻微抖动时（比如 59 与 61 之间来回跳），远处高光点会一帧冒光晕、一帧消失，画面像满屏噪点在闪。
   - **演进**：引入**软膝平滑过渡（Soft Knee）**和提取前抗闪烁过滤，在门槛附近给一段柔和斜坡，不再一刀切。
3. **固定尺寸反复高斯模糊既费算力又缺层次**：原地糊很多轮很耗时，拉大步子又容易出重影，而且真实镜头光晕往往是“贴近光源很紧很亮 + 远处还有一层极大很淡的柔雾”，单一模糊尺寸很难兼顾。
   - **演进**：**多级金字塔降采样再逐级升采样叠回（Mipmap Pyramid / Dual Kawase）**——一路缩小图做大范围柔光，再逐级放大与上一层相加，自然兼具近处紧实与远处宽散的层次感，这也是 URP 官方内置 Bloom 的核心做法。

---

## 第二层：数学与常数身世

### 1. 亮度权重 `0.2125 / 0.7154 / 0.0721` 怎么来的？

计算像素明暗不能简单取三通道平均 $\frac{R+G+B}{3}$，而是采用 Rec.709 人眼亮度加权公式：

$$L = 0.2125 R + 0.7154 G + 0.0721 B$$

这组常数来自**人眼视锥细胞对红、绿、蓝三色光的生理敏感度**：
- 人眼对绿光最敏感（约占 71.5%），红光次之（约 21.3%），蓝光最迟钝（约 7.2%）；
- 三个权重相加恰好等于 `1.0`（纯白 `(1, 1, 1)` 算出的亮度仍是 `1.0`）。

这样一来，同样数值 `1.0` 的纯绿灯比纯蓝灯更容易触发泛光，符合人眼真实观感。

### 2. 提取亮部为什么是 `c * clamp(L - T, 0, 1)`，而不是 `if (L > T) return c`？

这个式子由两个朴素动机拼成：

$$\text{val} = \text{clamp}(L - T,\; 0,\; 1), \qquad C_{\text{bright}} = C \cdot \text{val}$$

1. **归零且平滑起坡**：当 $L \le T$ 时，$L - T \le 0$，经 `clamp` 压成 `0`，暗部彻底变黑；当 $L$ 刚超过门槛 $T$ 时，`val` 从 `0` 线性爬升，而不是像 `if (L > T)` 那样在边界处从 `0` 突跳到满值，能避免亮部边缘出现生硬锯齿。
2. **保留光源自身色相**：把系数 `val` 乘回原色向量 $C = (R, G, B)$，而不是直接输出灰度 `val`，这样红霓虹灯泛出红晕、青激光泛出青晕，而不是所有光源都泛惨白光。

> **HDR 下的局限**：经典入门写法里的 `clamp(..., 0.0, 1.0)` 会把大于 `1.0` 的 HDR 超亮贡献截断在 `1.0`。在 HDR 管线中应去掉上限截断，改用 `max(L - T, 0.0)` 或软膝曲线（Soft Knee），让亮度 `5.0` 的太阳比亮度 `1.5` 的小灯散出更强的光晕。

### 3. 为什么是“可分离高斯模糊”+“加法合成”？

- **高斯核可分离性（降本）**：二维 5×5 高斯卷积每像素需要 $5 \times 5 = 25$ 次贴图采样；利用二维高斯函数可分解为 $G(x, y) = G(x) \cdot G(y)$ 的性质，拆成“1×5 竖向 + 5×1 横向”两次 Pass，采样次数降为 $5 + 5 = 10$ 次，数学结果等价。本项目复用第 12.4 节的 5 点权重 `[0.0545, 0.2442, 0.4026, 0.2442, 0.0545]`，总和为 `1.0`（保证平地和总能量守恒）。
- **为什么最后用加法 $C_{\text{out}} = C_{\text{src}} + C_{\text{bloom}}$ 而不用 `lerp`？** 光学散射属于**能量叠加**，光晕只能把原像素叠得更亮或维持不变；若改用 `lerp(C_src, C_bloom, k)`，暗部区域会混入光晕图里的黑色 `0`，导致整个画面变暗、对比度被压灰。

---

## 第三层：源码对照与工程避坑（URP 14）

### 1. 本项目源码逐行映射

本项目当前的 Chapter 12.5 仍是书本的 Built-in 参考版本，4 个 Pass 与第一层的三步一一对应：

- **Pass 0｜提取亮部**：[Chapter12-Bloom.shader](../Assets/Shaders/Chapter12/Chapter12-Bloom.shader#L36-L45)
  ```hlsl
  fixed luminance(fixed4 color){
      return 0.2125 * color.r + 0.7154 * color.g + 0.0721 * color.b;
  }
  fixed4 fragExtractBright(v2f i) : SV_Target{
      fixed4 c = tex2D(_MainTex, i.uv);
      fixed val = clamp(luminance(c) - _LuminanceThreshold, 0.0, 1.0);
      return c * val;
  }
  ```
- **Pass 1 & 2｜竖向与横向高斯模糊**：[Chapter12-Bloom.shader](../Assets/Shaders/Chapter12/Chapter12-Bloom.shader#L83-L85) 通过 `UsePass` 复用高斯模糊的两个命名 Pass。
- **Pass 3｜加法叠加回原图**：[Chapter12-Bloom.shader](../Assets/Shaders/Chapter12/Chapter12-Bloom.shader#L68-L70) 直接 `tex2D(_MainTex, i.uv.xy) + tex2D(_Bloom, i.uv.zw)`（并在 [L59-L63](../Assets/Shaders/Chapter12/Chapter12-Bloom.shader#L59-L63) 处理不同图形 API 的贴图上下翻转）。
- **C# 调度流程（Built-in 参考）**：[Bloom.cs](../Assets/Scripts/Chapter12/Bloom.cs#L39-L69) 按 `downSample` 缩图提取亮部到 `buffer0` → 循环 `iterations` 轮交替执行 Pass 1 / Pass 2，每轮加大 `_BlurSize = 1.0f + i * blurSpread` → 将最终模糊图赋给 `_Bloom` 后用 Pass 3 叠回 `src` 输出到 `dest`。

### 2. 移植到本项目 URP 14（Unity 2022.3 / URP 14.0.12）的 5 个典型避坑

1. **`UsePass` 跨管线/变量名不匹配（本项目现存差异）**
   - 本项目的 [Chapter12-GaussianBlur.shader](../Assets/Shaders/Chapter12/Chapter12-GaussianBlur.shader#L1-L62) 已改造成 URP 14 + `Blit.hlsl`（采样 `_BlitTexture`、读全局 `_Chapter12BlurSize`），而 [Chapter12-Bloom.shader](../Assets/Shaders/Chapter12/Chapter12-Bloom.shader) 仍是 Built-in `CGPROGRAM`（采样 `_MainTex`、读 `_BlurSize`）。
   - **URP 14 正确写法**：将 Bloom 的 4 个 Pass 统一写进带 `Tags { "RenderPipeline" = "UniversalPipeline" }` 的 `HLSLINCLUDE` + `Blit.hlsl` 中（或让 `UsePass` 两侧统一使用 `_BlitTexture` 与 `_Chapter12BlurSize`）。
2. **Pass 3 叠加时禁止对 `cameraColor` 同时读写（推荐用硬件加法混合省掉原图备份）**
   - 在 `ScriptableRenderPass.Execute` 里不能把 `cameraColor` 同时当作 `Blitter.BlitCameraTexture` 的源和目标，否则在部分平台会出现花屏。
   - **更省的做法**：Pass 3 直接配置硬件混合 `Blend One One` + `ColorMask RGB`，并调用带 `RenderBufferLoadAction.Load, RenderBufferStoreAction.Store` 的 `Blitter.BlitCameraTexture(cmd, m_BloomA, cameraColor, Load, Store, m_Material, 3)`，直接把光晕叠到 `cameraColor` 上，既避免读写冲突，又省掉一整张全分辨率原图备份和 1 次全屏拷贝。
3. **多轮循环中设置模糊跨度必须用 `cmd.SetGlobalFloat`**
   - `CommandBuffer` 是先录完所有指令再统一交 GPU 执行；若在 `for` 循环里用 `material.SetFloat`，所有轮次都会读到最后一轮覆盖后的值。参考本项目 [GaussianBlurFeature.cs](../Assets/Scripts/Chapter12/GaussianBlurFeature.cs#L139-L142)，应使用 `cmd.SetGlobalFloat` 录进命令流。
4. **不要把临时贴图格式降成 8 位 LDR**
   - 在 `OnCameraSetup` 中分配亮部图和模糊图时，直接从 `renderingData.cameraData.cameraTargetDescriptor` 拷贝规格（仅改 `depthBufferBits = 0`、`msaaSamples = 1` 及缩放后的宽高），保留相机原本的 HDR 浮点格式（如 `R16G16B16A16_SFloat`），防止高亮信息一进亮部图就被 `1.0` 截断。
5. **学习 vs 实战的分界**
   - 手写 4-Pass Bloom 非常适合练手理解后处理链路；实际项目建议直接使用 URP 内置 `Volume → Bloom`（多级金字塔降采样/升采样 + Soft Knee + 高光抗闪烁 + Scatter 控制光晕范围），性能与画质都更优。

---

## URP 14 落地文件与手动配置步骤（对接本项目 Scene_12.5Bloom效果）

已直接落盘到项目工程的 3 个 URP 14 文件（原有 Built-in 参考文件 `Bloom.cs` 与 `Chapter12-Bloom.shader` 保持不动，方便对照）：

| 文件 | 路径 | 职责 |
| --- | --- | --- |
| [BloomVolume.cs](../Assets/Scripts/Chapter12/BloomVolume.cs) | `Assets/Scripts/Chapter12/` | Volume 参数面板（开关、亮度门槛、迭代轮数、扩散步长、降采样） |
| [BloomFeature.cs](../Assets/Scripts/Chapter12/BloomFeature.cs) | `Assets/Scripts/Chapter12/` | 3 道门禁 + 两张降采样 `RTHandle` Ping-Pong + 4-Pass Blit 调度（Pass 3 走硬件 `Blend One One` 直接叠回） |
| [Chapter12-Bloom-URP.shader](../Assets/Shaders/Chapter12/Chapter12-Bloom-URP.shader) | `Assets/Shaders/Chapter12/` | 基于 `Blit.hlsl` 的自包含 4-Pass URP Shader（线性抠亮 → 竖模糊 → 横模糊 → 硬件加法合成） |

Unity 编辑器中的手动配置步骤：

1. **回到 Unity 等待编译完成**：确认 Console 无报错（首次打开若无 `.meta`，Unity 会自动生成）。
2. **清理旧场景相机并开启后处理**：打开 [Scene_12.5Bloom效果.unity](../Assets/Scenes/Chapter12/Scene_12.5Bloom效果.unity)，选中 `Main Camera`：
   - 移除挂在相机上的两个旧 Built-in 后处理组件（旧调色脚本/Missing 组件，以及旧 `Bloom` 组件）；
   - 在 `Camera` 组件里勾选 `Rendering → Post Processing`，确认 `Environment → Volumes → Volume Mask` 包含 `Default`。
3. **把 Feature 接到 URP Renderer**：选中当前画质使用的 [URP-HighFidelity-Renderer.asset](../Assets/Settings/URP-HighFidelity-Renderer.asset)，点 `Add Renderer Feature` 添加 `Bloom Feature`，把 `Chapter12-Bloom-URP.shader` 拖进 `Shader` 槽，保持 `Pass Event` 为 `Before Rendering Post Processing`。
4. **添加场景 Volume 参数**：在场景中创建 `GameObject → Volume → Global Volume`（放在 `Default` 层），点 `New` 新建 Profile，点 `Add Override → Custom → Chapter12 Bloom`：
   - 勾上 `Is Enable` 左侧覆写框和右侧勾选框；
   - 可参考原场景默认值设置：`Luminance Threshold = 0.59`、`Iterations = 3`、`Blur Spread = 0.6`、`Down Sample = 2`，保存场景。
5. **运行与调试验证**：
   - 在 `Game` 窗口盯住樱花受光发白的花瓣与亮空边缘，反复切换 `Is Enable` 对比前后效果；
   - 打开 `Window → Analysis → Frame Debugger`，在 `Chapter12_Bloom` 分组下可逐次查看 `Pass 0（抠亮缩图） → 3 轮竖/横模糊 → Pass 3（硬件加法叠回）` 每一步的中间贴图。


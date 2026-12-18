# Chapter 13.2：使用深度纹理实现运动模糊原理与 URP 14 避坑

一句话先给结论：**深度纹理运动模糊不保存上一帧画面，而是用“当前像素的深度”还原出它在 3D 世界里钉死的位置，再倒带回上一帧相机视角看它上一帧落在屏幕哪一格，算出每个像素的屏幕滑动速度（近快远慢），最后顺着速度方向在当前单帧上多抓几个点求平均。**

```mermaid
flowchart LR
    Color["1. 当前清晰帧<br/>(颜色图)"] --> Sample["5. 沿速度方向<br/>连续抓 N 点求平均"]
    Depth["2. 当前深度纹理<br/>(每像素离镜头几米)"] --> World["3. 还原 3D 世界坐标<br/>(假设场景静止)"]
    World --> Reproj["4. 倒带回上一帧相机<br/>算出每像素屏幕速度"]
    Reproj --> Sample
    Sample --> Out["最终画面<br/>(近景大拖尾 · 远山仍锐利)"]
```

---

## 第一层：纯直觉与例子（零公式、零代码）

![深度纹理运动模糊加之前、中间产物与加上后三联对比](assets/chapter13-motion-blur-depth-compare.png)

> 交互式前后对比演示：[2D 前后效果与 7 格切片实验（HTML）](Chapter13-MotionBlurWithDepthTexture.html) · **[Frag() 逐行 3D 矩阵与双视锥可视化实验（Three.js）](Chapter13-MotionBlurWithDepthTexture-3D.html)**（均零外链离线可开）。

### 1. 物理心智模型：带“激光测距仪”的窗户 + 相机倒带

回想上一节 [第 12.6 章帧累积法](Chapter12-MotionBlur.md)：它靠留一块“跨帧旧底片”反复叠新画，高速运动容易断成重影，还会受帧率影响。

深度纹理运动模糊换了一条完全不同的路——**彻底扔掉旧画面，只看当前这一张照片**，把屏幕想成一扇附带**激光测距仪（深度纹理）**的窗户：

1. **先定位钉子**：当前这一帧画面上每个像素，除了颜色之外，深度纹理还记录着“这个点离镜头有几米远”。有了屏幕方向和距离，就能在 3D 空间里找到它实际钉在哪一个位置。
2. **把相机倒带回上一帧**：假定这个 3D 钉子本身没动，把相机瞬间挪回上一帧的位置和朝向，再往同一个 3D 钉子看一眼——立刻就知道上一帧它落在屏幕上的哪一格。
3. **当前格 − 上一帧格 = 滑行速度箭头**：坐高铁看窗外，近处的电线杆一帧划过半个屏幕（箭头很长），远处的雪山一帧几乎没动（箭头极短）。深度纹理让每个像素自动分出“近快远慢”。
4. **顺着箭头就地涂抹**：知道了每个像素这一帧在屏幕上往哪边滑、滑多快，直接在**当前清晰图**里顺着箭头方向连续抓 3 把颜色求平均，近处就拉出柔和的运动拖尾，远处依然锐利清晰。

观察上方三联对比图时，盯住底部**近景反光柱**与上部**远景雪山**：中图速度场里近景亮橙（长箭头）、远山深蓝（极短箭头），因此右图里近景栏杆和灯柱被横向拉糊，而远山几乎一动不动。

### 2. 最小 1D 切片：先看“近快远慢”怎么算，再看“只用单帧”怎么糊

#### 第一步：同一帧相机右移，为什么近处速度是远处的 4 倍？

把视野压成一条 7 格宽的 1D 屏幕（编号 `格 1 ~ 格 7`，正中央是 `格 4`）。假设相机上一帧在 `0 米` 处，当前帧水平向右平移了 **`2 米`**，场景里有两个静止不动的物体，这一帧都正好落在相机正前方的 **`格 4`**：

- **近处柱子（离镜头 `1 米`）**：倒推它在世界里钉在 `2 米` 处。把相机倒带回上一帧 `0 米` 位置回头看它，柱子偏在相机右边 `2 米`、又只隔了 `1 米` 远，视角张得很开，所以上一帧它落在 **`格 6`**（偏右 2 格）。
  - 屏幕位移 = 当前 `格 4` − 上一帧 `格 6` = **向左滑 2 格**（速度很大）。
- **远处路牌（离镜头 `4 米`）**：同样钉在世界 `2 米` 处。倒带回上一帧 `0 米` 看它，虽然也偏右 `2 米`，但离镜头足足 `4 米` 远，按近大远小缩小为 1/4，上一帧它只在 **`格 4.5`**（只偏右半格）。
  - 屏幕位移 = 当前 `格 4` − 上一帧 `格 4.5` = **向左滑 0.5 格**（几乎没动）。

#### 第二步：有了速度，怎么只靠当前一张静帧把画面涂糊？

设当前这一帧的 7 格亮度是一条静止不动的硬边白块（背景 `0`，白块占 `格 3 ~ 4` 为 `100`）：

- **当前帧输入亮度**：`0, 0, 100, 100, 0, 0, 0`

现在让每个格子按自己的速度步长，往右连抓 3 格（自己、+1 步、+2 步）取平均：

- **近景区域（设每步跨 `1 格`）**：
  - 格 1：抓格 `1, 2, 3` → `(0 + 0 + 100) / 3 = 33`
  - 格 2：抓格 `2, 3, 4` → `(0 + 100 + 100) / 3 = 67`
  - 格 3：抓格 `3, 4, 5` → `(100 + 100 + 0) / 3 = 67`
  - 格 4：抓格 `4, 5, 6` → `(100 + 0 + 0) / 3 = 33`
  - 格 5~7：全抓到 `0` → `0`
  - **近景输出**：`33, 67, 67, 33, 0, 0, 0` —— 硬边瞬间化开成柔和拖尾！
- **远景区域（步长接近 `0 格`）**：
  - 每个格子 3 次都抓在自己原地（如格 3 抓 `(100+100+100)/3 = 100`）。
  - **远景输出**：`0, 0, 100, 100, 0, 0, 0` —— 丝毫不糊，完全锐利！

| 区域 | 格 1 | 格 2 | 格 3 | 格 4 | 格 5 | 格 6 | 格 7 | 视觉效果 |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| 当前帧静图输入 | `0` | `0` | `100` | `100` | `0` | `0` | `0` | 边缘死硬 |
| 近景输出（步长 `1 格`，采 3 次） | **`33`** | **`67`** | **`67`** | **`33`** | `0` | `0` | `0` | 边缘顺滑拉丝 |
| 远景输出（步长 `0 格`，采 3 次） | `0` | `0` | `100` | `100` | `0` | `0` | `0` | 保持完全锐利 |

### 3. 反例与完整结构：缺了哪一步会怎样？参数在控什么？

- **反例 1：不要深度纹理，假定全屏都在同一距离行不行？**
  - 不行。没有深度就分不清电线杆和远山，相机平移时全屏所有物体会被糊成一样长，完全违背“近快远慢”的空间透视直觉。
- **反例 2：采样次数只写死 3 次，但把步长拉得很大行不行？**
  - 当单步跨度超过物体自身宽度时，3 个采样点彼此脱节、中间漏空，原本连贯的拖尾会**裂成 3 个隔开的离散重影**（可在配套 HTML 页面点「步长拉满（3点重影反例）」直接观察，再把采样次数从 `3` 拉到 `7~9` 就会立刻重新连成丝滑拖尾）。
- **面板参数（模糊步长 `_BlurSize`）的大白话含义**：
  - 它不是第 12.6 章的“旧底片保留比例”，而是**沿着速度箭头每一步迈多远的倍率**。
  - 调为 `0`：每一步都迈 `0` 距离，3 次全踩在原地 → 完全清晰；
  - 适中（如 `0.2 ~ 0.5`）：采样点彼此衔接 → 拖尾平滑自然；
  - 过大（如 `> 1.0` 且采样数仅 3 次）：步子迈太开 → 露出明显的分身重影。

### 4. 天然局限与演进方向

顺着“假设世界里的钉子没动、只是相机在动”这个核心前提，它的两个天然盲区立刻浮出水面：

1. **只认相机动，完全看不见物体自己动**：
   - 如果**相机站着不动**，一辆赛车贴着镜头飞驰而过，因为上一帧和当前帧的相机位置一模一样，算出来的速度全屏都是 `0` → 疾驰的赛车**一丝不糊**！（在配套 HTML 点「相机不动+赛车飞驰（盲区）」即可实测。）
   - 反过来，如果相机匀速跟着赛车追拍，赛车在画面里其实纹丝不动，但算法误以为赛车钉在原地，反而会把赛车抹糊。
2. **前景与背景交界渗色 + 透明物体无深度**：
   - 因为采样直接在当前一张颜色图上滑行，速度线跨过物体轮廓时可能一脚踩到不同深度的颜色上造成边缘串色；且透明玻璃/粒子通常不写深度，无法得到准确速度。

**演进解法（逐物体运动向量 / Motion Vector Pass）**：现代引擎（包括 URP 内置 `MotionBlur` 的 `CameraAndObjects` 模式）不再只靠深度猜速度，而是为每个会动的网格额外记录“上一帧的模型矩阵”，在专门的运动向量通道里把**相机运动 + 物体自身运动**合算成每像素真实速度贴图，并结合深度分块限制前景背景互相串色。

---

## 第二层：数学与常数身世（进阶选读）

本节交代完整坐标系约定并拆解两个初学者最容易卡壳的问题：**为什么逆矩阵乘完还要除以 `D.w`？** 以及 **速度为什么要除以 `2.0`？**

### 1. 坐标系约定与反推世界坐标（为什么必须除以 `D.w`？）

先明确各套坐标范围：
- **屏幕纹理坐标 `uv`**：$(u, v) \in [0, 1]^2$。
- **NDC（标准化设备坐标）**：在 OpenGL 约定下 $(x_{\text{ndc}}, y_{\text{ndc}}, z_{\text{ndc}}) \in [-1, 1]^3$；给它补上第四分量 `1` 得到齐次表示 $H = (2u - 1,\ 2v - 1,\ 2d - 1,\ 1)$（NDC、齐次坐标及为何补 `w = 1` 的直观拆解见 [计算机图形学基础](Graphics-Fundamentals.md#ndc-and-homogeneous-coordinates)；DirectX / URP 的 Reversed-Z 差异见第三层）。
- **世界坐标 $W$**：$(W_x, W_y, W_z, 1)$，由当前帧视图投影矩阵 $M_{\text{VP}} = P \cdot V$ 变到裁剪空间。

回顾正向渲染流水线，一个世界点 $W$ 怎样变成屏幕上的 NDC 点 $H$：

$$C = M_{\text{VP}} \cdot W = (x_c, y_c, z_c, w_c) \quad \xrightarrow{\text{透视除法 }\div w_c} \quad H = \frac{1}{w_c} C = \left(\frac{x_c}{w_c}, \frac{y_c}{w_c}, \frac{z_c}{w_c}, 1\right)$$

> **代入同源数值**（与配套 3D 实验页默认近处方块同一点：$W = (+0.28, +1.32, +2.35, 1)$，距当前镜头 $w_c = 2.85\text{ m}$）：
> $$C = (-1.38,\; -0.07,\; +0.84,\; \mathbf{2.85}) \xrightarrow{\div 2.85} H = (-0.483,\; -0.024,\; +0.296,\; 1)$$
> （对应屏幕坐标 $\text{viewportUV} = H.xy \times 0.5 + 0.5 = (0.258,\; 0.488)$。）

现在我们要从 $H$ **倒推** $W$。关键在于：手头只有 $H$，并不知道当初除以的那个 $w_c$ 是多少！但因为矩阵乘法满足数乘结合律，直接用当前 VP 的逆矩阵 $M_{\text{VP}}^{-1}$ 去乘 $H$：

$$D = M_{\text{VP}}^{-1} \cdot H = M_{\text{VP}}^{-1} \cdot \left(\frac{1}{w_c} C\right) = \frac{1}{w_c} \left(M_{\text{VP}}^{-1} C\right) = \frac{1}{w_c} W = \left(\frac{W_x}{w_c}, \frac{W_y}{w_c}, \frac{W_z}{w_c}, \frac{1}{w_c}\right)$$

> **代入同源数值**：
> $$D = \frac{1}{\mathbf{2.85}}(+0.28,\; +1.32,\; +2.35,\; 1) = (+0.10,\; +0.46,\; +0.82,\; \mathbf{0.351})$$

看第四分量！**为什么 $D.w$ 恰好就等于 $\frac{1}{w_c}$？** 因为两点结合：
1. 任何 3D 世界点写成齐次坐标，**第 4 格永远固定是 `1`**（相当于随身带了一把“标准 1 米尺子”），所以如果喂给 $M_{\text{VP}}^{-1}$ 的是完整裁剪坐标 $C$，输出的第 4 格一定是 `1`。
2. 矩阵乘法满足“提公因数”（线性性质）：我们实际喂进去的是被透视除法缩小了 $w_c$ 倍的 $H = C / w_c$，因此输出 $D$ 的**全部 4 个分量都会一视同仁除以 $w_c$**——前 3 格变成 $W_x / w_c,\ W_y / w_c,\ W_z / w_c$，而原本是 **`1`** 的第 4 格跟着变成 **`1 / w_c = 0.351`**！

| 分量 | 真实 `worldPos`（原版） | `D = VP⁻¹ × (C ÷ 2.85)`（4 格同除以 2.85） | `D ÷ D.w`（4 格同除以 0.351） |
| --- | :---: | :---: | :---: |
| `x` | `+0.28` | `+0.28 ÷ 2.85 = +0.10` | `+0.10 ÷ 0.351 = +0.28` |
| `y` | `+1.32` | `+1.32 ÷ 2.85 = +0.46` | `+0.46 ÷ 0.351 = +1.32` |
| `z` | `+2.35` | `+2.35 ÷ 2.85 = +0.82` | `+0.82 ÷ 0.351 = +2.35` |
| **`w`（标尺）** | **`1.00`** | **`1.00 ÷ 2.85 = 0.351`**（标尺暴露缩放比） | **`0.351 ÷ 0.351 = 1.00`** |

因此把 $D$ 整体除以自己的第四分量 $D.w$：

$$W = \frac{D}{D.w} = (W_x, W_y, W_z, 1)$$

> **代入同源数值**：
> $$W = \frac{(+0.10,\; +0.46,\; +0.82,\; 0.351)}{\mathbf{0.351}} = (\mathbf{+0.28},\; \mathbf{+1.32},\; \mathbf{+2.35},\; 1)$$

那个事先未知的缩放因子 $1/w_c$ 被精准抵消，真实的 3D 世界坐标 $W$ 完整复原。随后把同一个 $W$ 乘以上一帧相机的视图投影矩阵 $M_{\text{VP,prev}}$ 并做透视除法，再换算到 $[0, 1]$ 视口坐标：

$$P_{\text{prev}} = M_{\text{VP,prev}} \cdot W, \qquad H_{\text{prev}} = \frac{P_{\text{prev}}.xy}{P_{\text{prev}}.w}, \qquad \text{prevUV} = H_{\text{prev}} \times 0.5 + 0.5$$

> **代入同源数值**（当前相机相对上一帧横移 $\Delta X = +1.20\text{ m}$，该点距上一帧镜头同样为 $w_p = 2.85\text{ m}$）：
> $$P_{\text{prev}} = (+0.42,\; -0.07,\; +0.84,\; \mathbf{2.85}) \;\longrightarrow\; H_{\text{prev}} = \frac{(+0.42,\; -0.07)}{2.85} = (+0.147,\; -0.024)$$
> $$\text{prevUV} = (+0.147,\; -0.024) \times 0.5 + 0.5 = (\mathbf{0.574},\; \mathbf{0.488})$$

### 2. 速度换算（为何旧书 `/ 2.0`，URP 直接相减）与限速

- **旧书 Built-in 写法**（在 $[-1, 1]$ 的 NDC 空间相减，尺子宽为 `2`，因此须除以 `2.0` 换算到宽为 `1` 的 UV 空间）：
  $$\vec{v} = \frac{H.xy - H_{\text{prev}}.xy}{2.0} = \frac{(-0.483,\; -0.024) - (+0.147,\; -0.024)}{2.0} = (-0.315,\; 0.000)$$
- **URP 写法**（`viewportUV` 与 `prevUV` 均已在 $[0, 1]$ 尺子，直接相减等价，再用 `_MaxVelocity` 钳制模长防甩头撕裂）：
  $$\vec{v}_{\text{raw}} = \text{viewportUV} - \text{prevUV} = (0.258,\; 0.488) - (0.574,\; 0.488) = (-0.315,\; 0.000)$$
  $$\text{speed} = 0.3152 > 0.12 \implies \vec{v} = (-0.315,\; 0.000) \times \frac{0.12}{0.3152} = (\mathbf{-0.120},\; \mathbf{0.000})$$

### 3. `_BlitScaleBias.xy` 折算、等分步距与 `clamp` 防黑边

> **先交代前提：`_BlitScaleBias` 是什么？** 它是 `Blit.hlsl` 预声明的 `float4(scaleX, scaleY, biasX, biasY)`，调用 `Blitter.BlitCameraTexture` 时由 URP 自动填入，无需自己声明或传值。其中 **`.xy` 是当前有效画面占整张 `_BlitTexture` 显存贴图的宽/高比例**（未缩放时为 `(1, 1)`），**`.zw` 是起点偏移**（`BlitCameraTexture` 自动补 `(0, 0)`）。URP 的 `RTHandle` 显存池采用“只扩不缩”策略（如先开 `1920×1080`，缩窗或开动态分辨率到 `78%` 时，有效画面只画在 `[0, 0.78]` 内，外侧留白），而 `Vert()` 已经把 `input.texcoord` 算成了 `uv × .xy + .zw`（源码细节见 [Unity 与 Shader 实践：`_BlitScaleBias` 详解](Unity-Shader-Practice.md#blit-scale-bias)）。

记 $S_{\text{bias}} = \text{\_BlitScaleBias.xy}$（例：$(0.78, 0.78)$）。起点 `input.texcoord` 已经在贴图内框 $[0, S_{\text{bias}}]$ 里，但上面算出的速度 $\vec{v}$ 还在整屏 $[0, 1]$ 尺子上——因此采样前先把 $\vec{v}$ 乘以 $S_{\text{bias}}$ 换算到同一把尺子（速度是偏移向量，只缩放不加 `.zw`），再把总跨度固定为 $2 \cdot \vec{v}_{\text{tex}} \cdot \text{BlurSize}$ 按 $(N - 1)$ 等分（加 `N` 只插密、不拉长拖尾），每步用 `clamp` 拦住越界点防止采到 `u > .x` 或 `v > .y` 的黑边留白 `(0,0,0)`：

$$\vec{v}_{\text{tex}} = \vec{v} \cdot S_{\text{bias}}, \qquad \Delta\text{uv} = \frac{2 \cdot \vec{v}_{\text{tex}} \cdot \text{BlurSize}}{N - 1}, \qquad \text{uv}_k^{\text{safe}} = \operatorname{clamp}(\text{uv}_0 + k \cdot \Delta\text{uv},\; 0,\; S_{\text{bias}})$$

> **代入同源数值**（$N = 3,\; \text{BlurSize} = 0.50,\; S_{\text{bias}} = 0.78$）：
> $$\text{uv}_0 = (0.258,\; 0.488) \times 0.78 = (0.201,\; 0.381), \quad \vec{v}_{\text{tex}} = (-0.120,\; 0) \times 0.78 = (-0.094,\; 0)$$
> $$\Delta\text{uv} = \frac{2 \times (-0.094,\; 0) \times 0.50}{3 - 1} = (\mathbf{-0.047},\; 0)$$
> 3 次采样点依次落在 `(0.201, 0.381)`、`(0.155, 0.381)`、`(0.108, 0.381)`，最后 $C_{\text{out}} = \frac{1}{N}\sum \text{Tex}(\text{uv}_k^{\text{safe}})$ 权重和恒为 `1`，静止区域原色不变。

---

## 第三层：源码对照与工程避坑（URP 14）

### 1. 本项目 Built-in 源码映射

1. **C# 端记录跨帧相机矩阵**：见 [MotionBlurWithDepthTexture.cs](../Assets/Scripts/Chapter13/MotionBlurWithDepthTexture.cs#L33-L52)
   - `OnEnable` 中设置 `camera.depthTextureMode |= DepthTextureMode.Depth` 请求生成深度纹理，并用当前 `P * V` 初始化 `previousViewProjectionMatrix`。
   - 每帧 `OnRenderImage` 先把上一帧存好的 `previousViewProjectionMatrix` 传给 Shader，再算当前帧 `currentViewProjectionMatrix` 及其 `.inverse` 传给 `_CurrentViewProjectionInverseMatrix`，最后用当前矩阵覆盖 `previousViewProjectionMatrix` 留给下一帧。
2. **Shader 端“深度 → 世界 → 上一帧 → 速度 → 采样”**：见 [Chapter13-MotionBlurWithDepthTexture.shader](../Assets/Shaders/Chapter13/Chapter13-MotionBlurWithDepthTexture.shader#L60-L98)
   - 第 63~67 行：采样 `_CameraDepthTexture` 并拼出 `H = float4(i.uv.x * 2 - 1, i.uv.y * 2 - 1, d * 2 - 1, 1)`。
   - 第 70~73 行：乘 `_CurrentViewProjectionInverseMatrix` 后 `D / D.w` 还原 `worldPos`。
   - 第 79~85 行：乘 `_PreviousViewProjectionMatrix` 并除以 `.w`，再 `(currentPos.xy - previousPos.xy) / 2.0f` 得到 UV 速度 `velocity`。
   - 第 89~95 行：沿 `uv += velocity * _BlurSize` 连续采样 3 次求平均输出。

### 2. 工程与 URP 14 实战的 4 个核心避坑

1. **【最容易踩的平台大坑】`d * 2 - 1` 与 Reversed-Z / 投影矩阵约定不匹配**
   - 本项目旧 Built-in Shader 第 67 行硬写了 `d * 2 - 1`，这是 **OpenGL 深度范围 `[-1, 1]`** 的假设。但在 Windows Direct3D 11/12、Metal、Vulkan 等平台上，Unity 默认启用 **Reversed-Z**（深度纹理近平面是 `1`、远平面是 `0`，且裁剪空间 Z 范围是 `[0, 1]` 而不是 `[-1, 1]`），同时渲染到 RenderTexture 时 Y 轴还可能翻转。
   - **URP 14 正确改法**：
     - 在 `ScriptableRenderPass` 构造函数调用 `ConfigureInput(ScriptableRenderPassInput.Depth)`（并在 URP Asset 勾选 `Depth Texture`）。
     - Shader 引入 `Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl`，直接用 `float depth = SampleSceneDepth(uv);` 采样，并用 URP 内置 **`ComputeWorldSpacePosition(uv, depth, UNITY_MATRIX_I_VP)`** 一步重建世界坐标——它自动兼容了 `UNITY_REVERSED_Z`、各图形 API 的 Z 范围与 Y 翻转。
     - C# 侧缓存上一帧 VP 矩阵时，用 `GL.GetGPUProjectionMatrix(cameraData.GetProjectionMatrix(), true) * cameraData.GetViewMatrix()`，保证上一帧矩阵和 `UNITY_MATRIX_VP` 使用完全相同的 GPU 投影与 Y 轴约定。
2. **【原代码注释勘误】顺手纠正两处容易误导的注释**
   - [Chapter13-MotionBlurWithDepthTexture.shader](../Assets/Shaders/Chapter13/Chapter13-MotionBlurWithDepthTexture.shader#L66) 将 `H` 注释为“齐次裁剪空间”，严格来说此时已完成透视除法（`w = 1`、分量在 `[-1, 1]`），准确名称是 **NDC 空间的齐次表示**。
   - 同文件第 78、81 行注释写成了“将世界坐标转换到世界坐标”，实为**将世界坐标转换到上一帧裁剪空间，再经透视除法变到上一帧 NDC 空间**。
3. **【URP 14 多相机串台与首帧爆闪坑】**
   - 如果 RendererFeature 里只用一个字段存 `m_PreviousVP`，在 Unity 编辑器里 **Scene 视图相机**和 **Game 相机**每帧交替渲染，会互相覆盖对方的上一帧矩阵，导致画面剧烈抖动或撕裂。
   - **正确改法**：在 `AddRenderPasses` 里只放行 `CameraType.Game`（或用 `Dictionary<int, Matrix4x4>` 按 `camera.GetInstanceID()` 分开缓存）；在每个相机**首次渲染**或切换镜头时，把 `previousVP` 初始化成 `currentVP`（速度归零），避免首帧出现满屏拉丝。
4. **【采样质量与边界优化】**
   - 原书固定采 3 次且只往 `velocity` 正方向拉（拖尾偏一侧）；实战中建议改为**以当前像素为中心对称采样**（如从 `-0.5` 到 `+0.5` 均匀采 5~7 次），并对 `velocity` 长度做上限钳制（如限制单帧最大偏移不超过屏幕宽度的 5%），同时使用 `sampler_LinearClamp` 防止采样越出屏幕边界后卷回另一侧。

---

## URP 14 落地文件与手动配置步骤（对接本项目 Scene_13_2）

本仓库已落地可直接运行的 URP 14 完整代码（保留原有 Built-in 脚本和 Shader 作对照）：

| 文件 | 职责 |
| --- | --- |
| [MotionBlurWithDepthTextureVolume.cs](../Assets/Scripts/Chapter13/MotionBlurWithDepthTextureVolume.cs) | Volume 参数面板（`isEnable`、`blurSize`、`sampleCount`、`maxVelocity`） |
| [MotionBlurWithDepthTextureFeature.cs](../Assets/Scripts/Chapter13/MotionBlurWithDepthTextureFeature.cs) | `ConfigureInput(Depth)` 请求深度图 + 跨帧缓存 `m_PreviousVP` + `m_Temp` 中转 Blit |
| [Chapter13-MotionBlurWithDepthTexture-URP.shader](../Assets/Shaders/Chapter13/Chapter13-MotionBlurWithDepthTexture-URP.shader) | 基于 `Blit.hlsl` + `DeclareDepthTexture.hlsl` 的跨平台世界坐标反推与可调采样数模糊 |

手动配置步骤：

1. **回到 Unity 等编译完成**：确认 Console 无报错（首次生成 `.meta` 文件属正常现象）。
2. **把 Feature 挂到 URP Renderer**：选中当前画质使用的 [URP-HighFidelity-Renderer.asset](../Assets/Settings/URP-HighFidelity-Renderer.asset)（若使用 Balanced / Performant 同步添加），点 `Add Renderer Feature` 添加 **`Motion Blur With Depth Texture Feature`**，把 `Chapter13-MotionBlurWithDepthTexture-URP.shader` 拖进 `Shader` 槽，`Pass Event` 保持 `Before Rendering Post Processing`。
   - 注：Pass 构造里已调用 `ConfigureInput(ScriptableRenderPassInput.Depth)`，URP 会按需自动生成深度纹理，无需强制在 URP Asset 全局开启 `Depth Texture`（如想在其他 Shader 也全局读取深度再按需勾选）。
3. **清理旧场景相机并开后处理**：打开 [Scene_13_2通过深度来实现运动模糊.unity](../Assets/Scenes/Chapter13/Scene_13_2通过深度来实现运动模糊.unity#L841)，选中 `Main Camera`：
   - **保留**负责相机左右往复运动的脚本（`speed: 5 / startPoint: (-5,1,-8) / endPoint: (5,1,-8) / pingpong`）；
   - **移除或取消勾选**挂在相机上的旧 Built-in 组件 `MotionBlurWithDepthTexture`（防止报兼容或无效调用）；
   - 在 `Camera` 组件勾选 `Rendering → Post Processing`，确认 `Environment → Volumes → Volume Mask` 包含 `Default`。
4. **添加场景 Volume 参数**：创建 `GameObject → Volume → Global Volume`（Layer 为 `Default`），点 `New` 新建 Profile，点 `Add Override → Custom → Chapter13 Motion Blur With Depth Texture`；勾选左侧覆写框并打开 `Is Enable`，保持默认 `Blur Size = 0.5`、`Sample Count = 3`、`Max Velocity = 0.05`，保存场景。
5. **运行验证**：点击 **Play**（仅对 `Game` 相机生效），观察相机横向摆动时**近处立方体拖尾明显、远处墙面/背景相对清晰**；把 `Blur Size` 拖到 `1.5` 观察 `Sample Count = 3` 下的离散重影，再把 `Sample Count` 拖到 `7` 验证重影消融；打开 `Window → Analysis → Frame Debugger`，在 `Chapter13_MotionBlurWithDepthTexture` 分组下应看到 2 次 Blit（`cameraColor → m_Temp` 模糊 + `m_Temp → cameraColor` 拷回）。

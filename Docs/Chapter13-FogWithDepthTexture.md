# Chapter 13.3：使用深度纹理实现全局雾效原理与 URP 14 避坑

一句话先给结论：**深度纹理雾效不给每个物体单独写雾，而是先读深度图把屏幕像素“拉回”3D 世界拿到真实海拔（高度雾）或距镜头距离（距离雾），再按 `0~100%` 的雾浓度把原画颜色与雾颜色混在一起。**

```mermaid
flowchart LR
    Depth["1. 深度纹理<br/>(每像素非线性深度)"] -->|LinearEyeDepth| Lin["2. 垂直深度<br/>(沿镜头正前方几米)"]
    Lin -->|乘 4 角插值射线| World["3. 还原 3D 世界坐标<br/>(拿到真实海拔 / 距离)"]
    World -->|映射并截断到 0~1| Factor["4. 雾浓度系数<br/>(越低/越远越接近 1)"]
    Color["原画颜色图"] -->|按系数混合| Out["5. 最终带雾画面"]
    Factor -->|lerp| Out
```

---

## 第一层：纯直觉与例子（零公式、零代码）

![深度纹理雾效加之前、中间产物与加上后三联对比](assets/chapter13-fog-depth-compare.png)

> 交互式前后对比演示：[深度纹理雾效原理与交互实验（HTML）](Chapter13-FogWithDepthTexture.html)（零外链离线可开，含三联实时对比、7 格切片、4 角射线几何图、逐行代码对照与源码 Bug 演示）。

### 1. 物理心智模型：带“激光测距仪”的窗户 + 山谷里的冷雾

传统做法是给场景里每一块石头、每一栋房子、每一棵树的材质都加上“算雾”的逻辑；只要漏改一个材质，那个物体就会在浓雾里显得格格不入。

深度纹理雾效改在**整幅画面画完之后**统一处理，像把屏幕当成一扇附带“测距仪”的窗户：

1. **先读距离，还原真位置**：屏幕上的每个像素原本只是平面的一个色点，但深度纹理记着“这个点离镜头所在竖直平面有几米”。沿着相机看向该像素的视线方向走出对应米数，就能在 3D 世界里找到它真正的落点——比如“塔底海拔 1 米”“塔尖海拔 6 米”。
2. **把海拔（或距离）翻译成雾浓度**：像山谷里沉在底部的冷雾一样，约定一个**雾底**（这里及以下全是雾，100%）和一个**雾顶**（这里及以上彻底散尽，0%）。落点海拔越靠近雾底，雾浓度越高；越靠近雾顶，雾浓度越低。
3. **只做一次颜料混合**：拿到雾浓度后，把原画颜色和雾颜色按比例调匀。浓度 0% 原样保留，浓度 100% 完全变成雾色，浓度 50% 各占一半。

观察上方三联对比图时，盯住**两座塔的底部与塔尖**：中图雾浓度遮罩里，谷底与塔底发白（浓度高）、塔尖与天空纯黑（浓度为 0）；因此右图里只有塔底泡在雾里，塔尖依然清晰锐利。

### 2. 最小 1D 切片：竖直方向 7 个海拔格子怎么变白？

假设整座塔身原色都是同一块橙色，设定**雾底 = `0.8 m`**（最浓）、**雾顶 = `4.2 m`**（散尽）、**雾浓度倍率 = `1.0`**（跨度 `3.4 m`）。从塔底到塔尖取 7 个海拔格子，看看“离雾顶有多深”如何变成最终混合比例（与配套 HTML 默认参数完全一致）：

| 格子海拔 | 相对雾顶的深度比例（原始值） | 截断到 `0% ~ 100%` | 最终画面表现 |
| :---: | :---: | :---: | --- |
| `0 m` | `124%`（低于雾底，超标） | **`100%`** | 纯雾色，完全被淹没 |
| `1 m` | `94%` | **`94%`** | 几乎全白，极淡轮廓 |
| `2 m` | `65%` | **`65%`** | 明显发白，塔身仍可辨 |
| `3 m` | `35%` | **`35%`** | 笼罩一层柔和薄雾 |
| `4 m` | `6%` | **`6%`** | 几乎完全清晰 |
| `5 m` | `-24%`（高于雾顶，为负） | **`0%`** | 丝毫无雾，保持原色 |
| `6 m` | `-53%`（高于雾顶，为负） | **`0%`** | 丝毫无雾，保持原色 |

### 3. 反例与完整结构：缺了哪一步会穿帮？参数在控什么？

- **反例 1：不读深度，直接“画面越靠下越雾”行不行？**
  - 不行。如果不还原 3D 世界海拔，而是拿屏幕上下位置当雾的依据，当你**抬头或低头**时，雾线会像贴在眼镜片上的磨砂膜一样跟着镜头在塔身上乱滑。真实高度雾无论怎么抬头，雾线始终钉在塔腰对应的世界海拔上。
- **反例 2：只看深度，不把斜角视线拉长行不行？**
  - 想象拿一把手电筒照向前方一堵竖直平墙：正中央的光线垂直打过去（走直角边），画面四角的光线斜着打过去（走斜边），**斜边天然比直角边长**。而深度图只记录“垂直距离”（直角边长度）。如果不把边角射线按比例拉长，就会把屏幕四角的像素算得离镜头太近、更贴近相机高度，结果整片雾面在画面边缘弯成一只弧形碗。
- **反例 3：不做 `0% ~ 100%` 截断行不行？**
  - 不行。高于雾顶（如 `5 m`）算出的 `-24%` 会把雾色从原色里“倒扣”出去，让塔尖反色压暗；低于雾底（如 `0 m`）算出的 `124%` 会把颜色推超雾色本身，导致谷底过曝失真。
- **高度雾 vs 距离雾**：如果只按“离镜头有多远”来混雾、不看海拔，就是**距离雾**——近塔整座清晰，远塔和远山整体变白，适合大雾天或藏起远处的加载边界；**高度雾**则适合山谷云海、水面晨雾、沼泽毒气。两者也常叠加使用。
- **面板 4 个参数的大白话含义**：
  - **雾底（`fogStart`）**：海拔降到这里及以下时，雾达到最浓（100%）。
  - **雾顶（`fogEnd`）**：海拔升到这里及以上时，雾彻底散尽（0%）。两者距离越窄，雾的边界越像一刀切的云海；越宽，过渡越柔和。
  - **雾浓度倍率（`fogDensity`）**：整体加浓或冲淡的旋钮。调 `0` 全屏无雾；调大（如 `2.0`）会让原本半透明的腰部也提前变纯白。
  - **雾颜色（`fogColor`）**：最终混进去的颜料颜色（晨雾偏淡蓝白、黄昏偏暖橙、地牢偏暗灰绿）。

### 4. 天然局限与演进方向

顺着“全屏后处理只看深度图记录的表面终点”这一前提，它的 3 个天然短板很直观：

1. **半透明物体穿帮**：玻璃、水面、烟雾粒子通常不会把自己的位置写进深度图。后处理雾效“看不见”它们，只能拿到它们背后墙面的深度，导致近处玻璃错误地吃进远山浓雾，或水面与雾交界异常。
2. **天空盒容易被糊死**：天空没有真实几何体，深度永远停在最远平面。若高度雾或距离雾不做判断，仰头或远眺时整片天空会被直接盖成死白，工程上通常要跳过最远深度。
3. **只有“终点”、没有“路径”与动态层次**：它只关心视线撞到的那个点有多高/多远，不管中间穿过了几朵飘动的云或一束穿过树林的阳光，因此无法做出翻滚的浓雾团和丁达尔光束。

**演进方向**：想让雾有流动感，可在第 15.3 章引入**噪声纹理扰动高度雾**；想做出真实受光与丁达尔光束，现代管线会使用**体积雾（Volumetric Fog / Froxel）**，把视锥切成一个个 3D 小体素格逐层累积散射光。

---

## 第二层：数学与常数身世（进阶选读）

> 如果你看到 `fov`、`aspect`、`near`、`forward`、`linearDepth`、`tan` 这些英文词觉得发懵，**先花 2 分钟展开下面这段扩展阅读**（[HTML 版第 2 层顶部](Chapter13-FogWithDepthTexture.html#layer2)还为每个词配了小图），认全之后再往下看公式。

<details>
<summary><strong>扩展阅读：读公式前先认全 8 个基础名词（零基础白话版，点此展开）</strong></summary>

1. **`C` 与 `forward / up / right`**：`C` 是相机站的位置；后面三个是相机自带的**三根 1 米长指南针箭头**——镜头正前方、头顶上方、右手边。相机转身或抬头时，三根箭头跟着一起转。
2. **`near`（近平面）与 `far`（远平面）**：太贴近镜片的东西会被切掉不画，那块最近开始画画的透明“玻璃框”离镜头的距离就是 `near`（Unity 默认 `0.3 m`，本节为了好算设 `1.0 m`）；太远切掉的地方叫 `far`。
3. **`fov`（竖直视野角，Field of View）**：像手机拍照的广角/长焦，表示镜头**上下能张开看多宽的角度**（`90°` 像广角，`30°` 像望远镜）。`fov / 2` 是从正中往上抬的一半角度。
4. **`aspect`（画面宽高比）**：就是屏幕有多“扁”（宽度 ÷ 高度）。例如 `1920 × 1080` 的屏幕 `aspect ≈ 1.78`，正方形屏幕 `aspect = 1.0`。算出半高后，乘以 `aspect` 就立刻得到半宽。
5. **`tan(角度)`（正切）与 `halfHeight`（半高）**：从相机正侧面看，整片视野是一个顶角为 `fov` 的等腰三角形；沿正前方中轴线把它**劈成上下对称两半**，上半边才是一个直角三角形（顶角只剩 `fov / 2`）。`tan` 就是直角三角形里**“对边 ÷ 邻边”的坡度倍数**，即 `tan(fov / 2) = halfHeight ÷ near`，两边同乘 `near` 移项就得到 `halfHeight = near × tan(fov / 2)`（详细 3 步推导见下文第 2 节）。
6. **`linearDepth`（线性垂直深度）**：深度图原始存的数字 `d` 像被压扁的弹簧（近密远疏），`LinearEyeDepth(d)` 把它拉直成米数。**最关键**：它是物体到相机所在竖直平面的**垂直距离（直角边）**，不是斜着拉卷尺的斜线距离！
7. **`|v|`（模长）与 `Normalize()`（归一化）**：`|corner|` 就是用勾股定理量这根箭头的**实际长度**；`Normalize()` 是**方向不变、把长度强行剪成刚好 1 米**（把每个分量都除以原长）。
8. **`W`、`v` 与 `saturate()`**：`W` 是待求的 3D 世界坐标点，`W.y` 是它的海拔高度；`v` 是像素在屏幕上的上下位置（`0` = 底边，`1` = 顶边）；`saturate()` 是上下限夹子，小于 `0` 夹成 `0`，大于 `1` 夹成 `1`。

</details>

本节先完成 4 角射线的**构造**，再用极简数值**试算**，集中拆解三个容易卡壳的问题：**`scale` 从哪来？为什么 4 角插值能覆盖全屏？高度雾与距离雾的曲线区别是什么？**

### 1. 先定坐标系与构造目标

- **世界坐标 $C$**：相机在 3D 世界里的位置（`_WorldSpaceCameraPos`，单位米）。
- **垂直线性深度 $z$（`linearDepth`）**：像素对应 3D 点到**相机所在竖直平面**的距离（沿相机正前方 `forward` 轴量，单位米），**不是**到相机的斜线距离。
- **构造目标**：已知近平面距离 $n$（`near`）、竖直视野角 $\text{fov}$、宽高比 $\text{aspect}$，为屏幕四个角各构造一条向量 $\vec{r}$（`interpolatedRay`），使得对任意深度 $z$，只要算一次乘加就能得到真实世界坐标：

$$W = C + z \cdot \vec{r}$$

### 2. 先算 `halfHeight`，再算为什么角射线必须乘 `scale = |corner| / near`

#### 2.1 `halfHeight = near × tan(fov / 2)` 是怎么来的？（3 步）

想算近平面四个角的坐标，必须先知道近平面从正中心到上边缘有多高（`halfHeight`）。站到相机**正侧面**看过去：

```text
                T（近平面上边缘）
              ／|
            ／  |  对边 = halfHeight（待求）
          ／    |
        ／fov/2 |
C（相机）───────M（近平面中心，直角 90°）  ← 沿 forward 劈成上下两半
        ＼      :
          ＼    :  下半视野（对称，同样是 fov/2）
            ＼  :
              ＼:
                B（近平面下边缘）
```

1. **为什么劈一半？** 整片上下视野是一个顶角为 `fov` 的**等腰三角形**（不是直角三角形，不能直接套 `tan`）。沿相机正前方中轴线 `forward` 把它劈成上下对称两半，上半边就是**直角三角形 `C-M-T`**（因为近平面垂直于 `forward`，所以直角在 `M` 处）。
2. **数清已知与待求**：
   - `C` 处的夹角只剩一半：`fov / 2`（已知）；
   - 挨着这个角的水平边（**邻边**）：`C → M = near`（已知，相机到近平面中心的距离）；
   - 正对着这个角的竖直边（**对边**）：`M → T = halfHeight`（待求）。
3. **套 `tan` 定义并移项**：

$$\tan\!\left(\frac{\text{fov}}{2}\right) = \frac{\text{对边}}{\text{邻边}} = \frac{\text{halfHeight}}{\text{near}} \xrightarrow{\text{两边同乘 near}} \text{halfHeight} = \text{near} \cdot \tan\!\left(\frac{\text{fov}}{2}\right)$$

> **快速验算**：① `near = 1 m, fov = 90°` → 劈半得 `45°`（等腰直角三角形，`tan(45°) = 1`）→ `halfHeight = 1 × 1 = 1 m`；② `near = 1 m, fov = 60°` → 劈半得 `30°`（`tan(30°) ≈ 0.577`）→ `halfHeight ≈ 0.577 m`。
> **代码对应**：[FogWithDepthTexture.cs](../Assets/Scripts/Chapter13/FogWithDepthTexture.cs#L65) 写成 `near * Mathf.Tan(fov * 0.5f * Mathf.Deg2Rad)`，其中 `fov * 0.5f` 就是 `fov / 2`，多乘一个 `Mathf.Deg2Rad`（即 $\pi / 180$）是因为 Unity 面板的 `fov` 是**角度制**，而 `Mathf.Tan` 只认**弧度制**。

#### 2.2 `interpolatedRay = (corner / |corner|) × (|corner| / near) = corner / near` 是怎么来的？

有了 `halfHeight`，乘以宽高比 `aspect` 得半宽，就能拼出从相机出发、指向近平面角点的向量 `corner`（如右上角 $\vec{v}_{\text{TR}}$）：

$$\vec{v}_{\text{TR}} = n \cdot \text{forward} + \text{halfHeight} \cdot \text{up} + (\text{halfHeight} \cdot \text{aspect}) \cdot \text{right}$$

为什么不能直接用它，而要先除模长再乘 `scale`？分 4 步：

1. **先定目标**：`corner` 指向的是**近平面**（`z = near`）。我们需要造一根同方向的“基准步子” `interpolatedRay`，要求它**往前跨出的水平深度 `z` 刚好等于 `1 m`**，这样后面才能直接乘深度图给的米数 `linearDepth`。
2. **用相似三角形求目标长度 `scale`**：
   - 小直角三角形（相机 → `corner`）：底边 = `near`，斜边 = `|corner|`；
   - 基准直角三角形（相机 → `z = 1` 平面上的点）：底边 = `1`，斜边 = 待求 `scale`。
   - 两者共享相机处的夹角，且都有 `90°` 直角，因此相似、对应边成比例：
     $$\frac{\text{scale}}{1} = \frac{|\text{corner}|}{\text{near}} \implies \text{scale} = \frac{|\text{corner}|}{\text{near}}$$
3. **拆成「方向 × 长度」**：
   - `corner / |corner|`：把箭头长度强行剪成 `1`（只保留方向，对应代码 `topLeft.Normalize()`）；
   - 再乘上目标长度 `scale = |corner| / near`（对应代码 `topLeft *= scale;`），就得到原书写法：
     $$\text{interpolatedRay} = \frac{\text{corner}}{|\text{corner}|} \times \frac{|\text{corner}|}{\text{near}}$$
4. **分子分母约分**：前一项分母的 `|corner|` 与后一项分子的 `|corner|` 直接相消：
   $$\frac{\text{corner}}{\cancel{|\text{corner}|}} \times \frac{\cancel{|\text{corner}|}}{\text{near}} = \frac{\text{corner}}{\text{near}}$$

> **点破冗余写法**：原书 C# 代码先 `Normalize()` 再乘 `scale`，**数学上完全等价于直接 `topLeft / near`**。它的本质只有一句话：**把向量的前向 `z` 分量缩放成刚好 `1 m`**（例：`near = 2`、`corner = (0, -2, 2)`，直接除以 `2` 得 `(0, -1, 1)`）。

#### 2.3 `W = C + linearDepth × interpolatedRay` 是怎么来的？

1. **算要走几步**：经过上一步，每走 `1` 步 `interpolatedRay`，前向深度 `z` 刚好增加 `1 m`。目标墙在前方 `linearDepth` 米处，所以一共要连走 `linearDepth ÷ 1 = linearDepth` 步。
2. **写总位移（相似放大）**：从相机 `C` 指向目标点 `W` 的总位移向量记作 `W - C`。大三角形（底边 `linearDepth`）是基准步子（底边 `1`）的 `linearDepth` 倍且方向相同，因此：
   $$W - C = \text{linearDepth} \times \text{interpolatedRay}$$
3. **移项加上起点 `C`**：两边同时加上 `C`，把相对位移变回世界坐标：
   $$W = C + \text{linearDepth} \times \text{interpolatedRay}$$
   - *如果不加 `C`*，算出来的海拔永远是以**相机眼睛**为 `0 m`，而不是以世界地面为 `0 m`。

**极简数值验算**（设 $C = (0, 0, 0)$，$n = 1\text{ m}$，$\text{fov} = 90^\circ$，$\text{aspect} = 1$，则 $\tan 45^\circ = 1$）：
- 右上角近平面向量：$\vec{v}_{\text{TR}} = (1, 1, 1)$，模长 $|\vec{v}_{\text{TR}}| = \sqrt{1^2 + 1^2 + 1^2} = \sqrt{3} \approx 1.732$。
- 拉伸系数：$\text{scale} = 1.732 / 1 = 1.732$，得到 $\vec{r}_{\text{TR}} = (1, 1, 1)$（前向 $z = 1$）。
- **代入试算点**（垂直深度 $z = 2\text{ m}$）：
  - **正确（乘 `scale`）**：$W = 2 \times (1, 1, 1) = (\mathbf{2, 2, 2})$，前向深度恰好等于 `2 m`，真实斜线距离 $2\sqrt{3} \approx 3.46\text{ m}$。
  - **反例（漏乘 `scale`，错用单位向量）**：$W_{\text{错}} = 2 \times \frac{(1, 1, 1)}{1.732} = (\mathbf{1.15, 1.15, 1.15})$，前向深度凭空缩水到 `1.15 m`——原本在 `z = 2 m` 平墙上的四个角被拉弯成半径 `2 m` 的球壳。

### 3. 为什么 4 个角线性插值对中间所有像素都成立？

因为 4 条角射线（左下、右下、右上、左上）都已经被除以 $n$，它们的终点**全部落在 `z = 1` 这同一张竖直平面上**，构成一个完整矩形。全屏四边形在光栅化时对 4 个顶点做线性插值：

$$\vec{r}(u, v) = (1-u)(1-v)\vec{r}_{\text{BL}} + u(1-v)\vec{r}_{\text{BR}} + uv\,\vec{r}_{\text{TR}} + (1-u)v\,\vec{r}_{\text{TL}}$$

由于四个权重之和恒为 `1`，而 4 条角射线的 `z` 分量也全都是 `1`，因此屏幕内任意像素插值出的 $\vec{r}(u, v)$，其 `z` 分量恒为 `1`；再乘以该像素的 `linearDepth`，终点永远精准落在该像素对应的真实 3D 表面上。

### 4. 高度雾公式 `f = saturate((_FogEnd − W.y) ÷ (_FogEnd − _FogStart))` 与距离雾曲线

- **线性高度雾是怎么来的（3 步，把雾层当尺子算“淹进去了几成”）**：
  1. **分母 = 雾层总厚度**：`fogEnd` 是雾顶（散尽 = `0%`），`fogStart` 是雾底（纯雾 = `100%`），整层雾的厚度是 `fogEnd − fogStart`（例：`4.2 − 0.8 = 3.4 m`）。
  2. **分子 = 从雾顶往下沉了多少米**：因为要**越低越浓**，所以用 `fogEnd − W.y`（若写反成 `W.y − fogStart`，会变成越高越浓）。两者相除就是淹没百分比：
     $$\text{比例} = \frac{\text{从雾顶下沉深度}}{\text{雾层总厚度}} = \frac{\text{fogEnd} - W_y}{\text{fogEnd} - \text{fogStart}}$$
     - 例：`fogEnd = 4.2, fogStart = 0.8, W_y = 1.00` → `(4.2 − 1.00) ÷ (4.2 − 0.8) = 3.20 ÷ 3.40 ≈ 0.94`（94% 浓雾）。
  3. **套 `saturate(...)` 夹子**：点高出雾顶时分子为负（`< 0`），点低于雾底时分子大于分母（`> 1`）；`saturate()` 把小于 `0` 的硬夹成 `0`，大于 `1` 的硬夹成 `1`（再乘总强度 `fogDensity`）：
     $$f = \operatorname{saturate}\!\left(\frac{\text{fogEnd} - W_y}{\text{fogEnd} - \text{fogStart}} \cdot \text{fogDensity}\right)$$
  - 当 `fogDensity = 1` 时验算：$W_y = \text{fogEnd} \implies f = 0$（雾顶散尽）；$W_y = \text{fogStart} \implies f = 1$（雾底纯白）；中点 $W_y = \frac{\text{fogStart} + \text{fogEnd}}{2} \implies f = 0.5$。
- **三种经典距离雾曲线**（记距镜头距离为 $d_z$，密度为 $k$）：
  - **Linear（线性）**：$f = \operatorname{saturate}\!\left(\frac{d_z - d_{\text{start}}}{d_{\text{end}} - d_{\text{start}}}\right)$，匀速变白，边界直观易控。
  - **Exp（指数）**：$f = 1 - e^{-k d_z}$。朴素动机来自物理光学的**比尔-朗伯定律**：光线每多穿过 1 米均匀雾气，剩下的原色光就按固定比例打折（如剩 90%），穿过越远衰减越平滑，永远不会出现生硬的“雾墙截断线”。
  - **Exp2（指数平方）**：$f = 1 - e^{-(k d_z)^2}$，近处比 `Exp` 更通透，远处骤然变浓，是 Unity 内置雾效的默认曲线。

### 5. 射线插值法 vs 上一章 `VP⁻¹` 逆矩阵法

| 方案 | 每像素核心开销 | 适用场景与特点 |
| --- | --- | --- |
| **13.3 4 角射线插值法** | 1 次乘法 + 1 次加法 | 省去 4×4 矩阵乘与透视除法 `D / D.w`；但依赖 4 顶点全屏四边形，URP 改用 3 顶点大三角形后不能直接照搬 `vert` 判角。 |
| **13.2 `VP⁻¹` 逆矩阵法** | 1 次 4×4 矩阵乘 + 1 次除 `D.w` | 不依赖网格顶点数；但手写 `d * 2 - 1` 在 DX11 Reversed-Z 下会算错深度。 |
| **URP 14 内置封装（推荐）** | 同逆矩阵法（现代 GPU 极轻量） | 直接调 `SampleSceneDepth` + `ComputeWorldSpacePosition`，自动处理全平台深度范围与 Y 翻转。 |

---

## 第三层：源码对照与工程避坑（URP 14.0.12）

> 参考来源：《Unity Shader 入门精要》13.3 节及知乎 URP 移植帖（[`zhuanlan.zhihu.com/p/575265708`](https://zhuanlan.zhihu.com/p/575265708)）。本项目已落地 URP 14.0.12 版本（[FogWithDepthTextureVolume.cs](../Assets/Scripts/Chapter13/FogWithDepthTextureVolume.cs)、[FogWithDepthTextureFeature.cs](../Assets/Scripts/Chapter13/FogWithDepthTextureFeature.cs)、[Chapter13-FogWithDepthTexture.shader](../Assets/Shaders/Chapter13/Chapter13-FogWithDepthTexture.shader)），并保留原 Built-in 脚本 [FogWithDepthTexture.cs](../Assets/Scripts/Chapter13/FogWithDepthTexture.cs) 供下方 Bug 与原理对照。

### 1. 本项目原 Built-in 源码映射（历史对照）

1. **C# 端构造 4 角射线**：见 [FogWithDepthTexture.cs](../Assets/Scripts/Chapter13/FogWithDepthTexture.cs#L61-L92)
   ```csharp
   float halfHeight = near * Mathf.Tan(fov * 0.5f * Mathf.Deg2Rad);
   Vector3 toRight = cameraTransform.right * halfHeight * aspect;
   Vector3 toTop = cameraTransform.up * halfHeight;

   Vector3 topLeft = cameraTransform.forward * near + toTop - toRight;
   float scale = topLeft.magnitude / near;
   topLeft.Normalize();
   topLeft *= scale;
   // ... 同理计算 topRight / bottomLeft / bottomRight ...

   frustumCorners.SetRow(0, bottomLeft);
   frustumCorners.SetRow(1, bottomRight);
   frustumCorners.SetRow(2, toRight);   // ← 真实 Bug：漏写了 p，应为 topRight！
   frustumCorners.SetRow(3, topLeft);
   ```
   - **【实测发现的源码 Bug】** 第 89 行 `frustumCorners.SetRow(2, toRight);` 把右上角射线错写成了水平偏移向量 `toRight`（缺少 `forward * near` 与 `toTop` 且未乘 `scale`），会导致屏幕右上象限的插值射线整体塌陷（可在配套 HTML 第 4 步一键切换对比）。修复只需改为 `topRight`。
2. **原 Built-in Shader 端“采样深度 → 还原海拔 → 混雾”**（现该文件已原地升级为 URP 14 版本，见第 3 节）：
   ```hlsl
   float d = SAMPLE_DEPTH_TEXTURE(_CameraDepthTexture, i.uv_depth);
   float linearDepth = LinearEyeDepth(d);
   float3 worldPos = _WorldSpaceCameraPos + linearDepth * i.interpolatedRay.xyz;

   float fogDensity = (_FogEnd - worldPos.y) / (_FogEnd - _FogStart);
   fogDensity = saturate(fogDensity * _FogDensity);

   fixed4 finalColor = tex2D(_MainTex, i.uv);
   finalColor.rgb = lerp(finalColor.rgb, _FogColor.rgb, fogDensity);
   ```
   - **【注释勘误】** 同文件第 70 行将采样得到的 `d` 注释为“屏幕空间/视口空间（NDC）中的深度值”，严格来说它是经过透视投影与视口映射的**非线性深度缓冲值**（OpenGL 下 NDC 为 `[-1, 1]`、纹理存 `[0, 1]`；DX11 Reversed-Z 下纹理与裁剪/NDC 均为 `[0, 1]` 但近 `1` 远 `0`）。
   - `vert` 第 50–65 行通过判断 `v.texcoord` 与 `0.5` 的大小给四边形 4 个顶点分配 `index = 0..3`，并在 `UNITY_UV_STARTS_AT_TOP` 且 `_MainTex_TexelSize.y < 0`（DirectX 渲染纹理上下翻转）时执行 `index = 3 - index` 交换上下两行（`0↔3`、`1↔2`）。

### 2. 迁移到 URP 14.0.12 的 4 个核心避坑

1. **`OnRenderImage` 失效**：URP 不再回调 `MonoBehaviour.OnRenderImage` 和 `camera.depthTextureMode`。需沿用 [Chapter 12 后处理框架](Chapter12-PostProcessingFramework.md)（`VolumeComponent` + `ScriptableRendererFeature` + `ScriptableRenderPass`），并在 Pass 构造函数中调用 `ConfigureInput(ScriptableRenderPassInput.Depth)` 请求深度纹理。
2. **全屏三角形破坏 4 顶点判角逻辑**：URP `Blitter.BlitCameraTexture`（`Blit.hlsl` 的 `Vert`）画的是一个覆盖全屏的**3 顶点超大三角形**，而非 Built-in / `cmd.Blit` 的 4 顶点四边形（`Common.hlsl` 中 `GetFullScreenTriangleTexCoord` 在 OpenGL 下输出 `(0,0)`、`(2,0)`、`(0,2)`，在 DX11 `UNITY_UV_STARTS_AT_TOP` 下输出 `(0,1)`、`(2,1)`、`(0,-1)`）。如果强行照搬旧书 `vert` 里的 `if (uv.x < 0.5 ...)`，不仅少掉一个角，还会把位于 2 倍宽处的 `(2,0)` 顶点错当成屏幕边缘 `(1,0)` 赋给 `bottomRight`，导致真正右边缘 `(1,0)` 插值成 `(BL + BR) / 2`、重建出的世界坐标整体缩成一半。*(注：射线法在数学上仍可通过 `lerp(lerp(BL, BR, uv.x), lerp(TL, TR, uv.x), uv.y)` 线性外推兼容全屏三角形，但仍需手写 4 角计算与平台/正交适配；现代 GPU 上深度雾瓶颈在采样带宽，URP 14 中直接复用 [Chapter 13.2](Chapter13-MotionBlurWithDepthTexture.md) 的内置 `ComputeWorldSpacePosition` 更稳妥。)*
3. **区分 `viewportUV` 与 `input.texcoord`（`_BlitScaleBias.xy`）**：采样深度和反推世界坐标必须使用严格落在 `[0, 1]` 的 `float2 viewportUV = input.positionCS.xy / _ScaledScreenParams.xy;`；采样 `_BlitTexture` 原画则使用已乘过 `_BlitScaleBias.xy` 的 `input.texcoord`，避免动态分辨率或缩窗时算偏。
4. **`LinearEyeDepth` 签名变化、天空盒剔除与防除零**：
   - 若改用距离雾，URP 14 的 `LinearEyeDepth` 需传两个参数：`LinearEyeDepth(depth, _ZBufferParams)`（不再是 Built-in 的单参）。
   - 天空盒剔除须兼容 `UNITY_REVERSED_Z`（DX11/Metal/Vulkan 远平面深度约为 `0`，OpenGL 约为 `1`）。
   - 若面板误将 `_FogEnd` 设为等于 `_FogStart`，分母为 `0` 会产生异常像素，需加下限保护。

### 3. 已落地的 URP 14 实现与知乎原文差异

当前实际代码见 [Chapter13-FogWithDepthTexture.shader](../Assets/Shaders/Chapter13/Chapter13-FogWithDepthTexture.shader#L24-L59) 与 [FogWithDepthTextureFeature.cs](../Assets/Scripts/Chapter13/FogWithDepthTextureFeature.cs#L79-L115)。相比知乎原文（URP 12 风格），本次落地做了 5 处适配与修正：

1. **替换废弃 API**：将 `RenderTargetHandle`、`cameraColorTarget` 与 `Blit(cmd, ...)` 改为 URP 14 的 `RTHandle`、`cameraColorTargetHandle` 与 `Blitter.BlitCameraTexture`。
2. **用显式 GPU 逆矩阵替代 4 角射线判角**：`Blitter` 使用 3 顶点全屏三角形，无法照搬 4 顶点 `if` 判角；同时在 C# 端经 `GL.GetGPUProjectionMatrix(cameraData.GetProjectionMatrix(), true)` 算出 `_Chapter13FogVPInverse` 传给 `ComputeWorldSpacePosition`（沿用 13.2 做法，避免后处理阶段 `UNITY_MATRIX_I_VP` 与中间 RT 的 Reversed-Z / Y 翻转不一致，并删去了原文未使用的 `_ViewProjectionInverseMatrix`）。
3. **自动声明深度输入与命令流传参**：在 Pass 构造中调用 `ConfigureInput(ScriptableRenderPassInput.Depth)`（无需手动勾选 URP Asset 的 `Depth Texture`），并用 `cmd.SetGlobal*` 传参避免 `Game` 与 `SceneView` 同帧交替渲染时互相覆盖。
4. **允许 `fogStart` 为负数**：将原文的 `MinFloatParameter(0f, 0f)` 改为 `FloatParameter`（默认 `fogStart = -1.5`、`fogEnd = 3.0`），因为 `Scene_13_3` 地面位于 `y = -1.5`，下限锁 `0` 会调不到原场景雾底。
5. **天空盒剔除与防除零**：按 `UNITY_REVERSED_Z` 跳过最远深度背景，并在分母加 `max(_Chapter13FogEnd - _Chapter13FogStart, 1e-5)` 防止设相等时除零。

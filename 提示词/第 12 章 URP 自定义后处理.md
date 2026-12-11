# 第 12 章 URP 自定义后处理

<!-- prompt-archive:begin -->

## 当前方向

用 HTML 和 Three.js 可视化第 12 章的卷积描边，讲清亮度海拔图、一维滑窗、权重拆解和方向盲区怎样帮助理解轮廓的形成。把这套讲法整理成 Skill，并为 Gemini 和 Codex 加上仅在解答 Shader／URP 原理时启用的规则，Gemini 使用内置 Rule。

## 关键转折

- **2026-12-10** 用户反馈移除后仍报错。（原文 [#112](#prompt-112)）
- **2026-12-11** 用户反馈报错已消失，边缘检测仍未生效，排查重点转到恢复边缘检测效果。（原文 [#113](#prompt-113)、[#114](#prompt-114)、[#115](#prompt-115)）
- **2026-12-11** 在追问 `Vertex` 与 `vertex` 的报错差异后，用户确认三个类已写好，学习重点从补齐代码转到理解 C# 的协作流程。（原文 [#116](#prompt-116)、[#117](#prompt-117)、[#118](#prompt-118)）
- **2026-12-11** 用户明确要求把这次讲解保存在项目中合适的位置。（原文 [#119](#prompt-119)）
- **2026-12-11** 用户从 `edge=1` 追问到卷积逐格计算怎样找出轮廓。确认海拔图和滑窗算例能讲清原因后，决定把这种讲法留给后续模型复用。（原文 [#120](#prompt-120)、[#121](#prompt-121)、[#122](#prompt-122)、[#123](#prompt-123)、[#124](#prompt-124)）

## 提示词原文

<a id="prompt-110"></a>

### 2026-12-10 22:39:10+08:00 · Antigravity · #110

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
https://zhuanlan.zhihu.com/p/573381831
这个帖子我学不会，你来教我
```

<a id="prompt-111"></a>

### 2026-12-10 23:35:59+08:00 · Antigravity · #111

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
The script 'BrightnessSaturationContrastVolume' does not derive from MonoBehaviour, but has been added to Game Object 'Main Camera'. Please remove the script from the Game Object to avoid crashes.
```

<a id="prompt-112"></a>

### 2026-12-10 23:37:55+08:00 · Antigravity · #112

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
删掉了，还报错
```

<a id="prompt-113"></a>

### 2026-12-10 23:40:25+08:00 · Antigravity · #113

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
没报错了，但是边缘检测无效了！
```

<a id="prompt-114"></a>

### 2026-12-10 23:42:13+08:00 · Antigravity · #114

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
你指出我怎么修！
```

<a id="prompt-115"></a>

### 2026-12-11 20:54:57+08:00 · Antigravity · #115

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
能不能给个完整的shader、cs这些
```

<a id="prompt-116"></a>

### 2026-12-11 21:15:11+08:00 · Antigravity · #116

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
用了你这个控制台直接报错了
```

<a id="prompt-117"></a>

### 2026-12-11 21:33:56+08:00 · Antigravity · #117

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
为什么你写float4 _BlitTexture_TexelSize;  Vertex不报错而vertex报错？
```

<a id="prompt-118"></a>

### 2026-12-11 21:46:41+08:00 · Antigravity · #118

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
已经把这3个类搞好了，但是不知道cs的作用，你在关键处打上注释，在合适的地方讲解这样的写法作用，是怎么协作和流程的。
```

<a id="prompt-119"></a>

### 2026-12-11 21:50:12+08:00 · Antigravity · #119

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
你为我讲解的东西留着对话里是没用的，得搞到项目中合适的地方
```

<a id="prompt-120"></a>

### 2026-12-11 21:55:21+08:00 · Antigravity · #120

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
shader代码我看得懂，但是其实核心原理为什么edge=1的时候能够让图像的边缘突出呢？。。
```

<a id="prompt-121"></a>

### 2026-12-11 22:01:57+08:00 · Antigravity · #121

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
你跟我扯lerp这些基本代码是没用的，扯什么edge不edge细节也没用。我的疑惑是为什么能够实现图像轮廓，核心原理是什么，核心原理我知道是卷积，但这个卷积为什么能够实现轮廓，其中间过程是啥，如果太深我又不懂，太浅又不明白道理。
```

<a id="prompt-122"></a>

### 2026-12-11 22:07:48+08:00 · Antigravity · #122

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
又是文字，用html + threedjs 可视化图像表达
```

<a id="prompt-123"></a>

### 2026-12-11 22:16:04+08:00 · Antigravity · #123

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
你用文字说的 这套底层原理（海拔图、一维滑窗过程、[1,2,1] × [-1,0,1] 拆解与方向盲区） 这个我懂了，这就是我想要的 为什么能够实现轮廓，其中间过程是啥，如果太深我又不懂，太浅又不明白道理。

是否做成解答规则还是skill，让之后新模型或者其它原理也能这样形象通俗易懂的解答！
```

<a id="prompt-124"></a>

### 2026-12-11 22:30:23+08:00 · Antigravity · #124

<!-- 会话 815782da-c4d9-4411-b3ca-eb55a102420d -->

```text
两个都做，全局的说明是解答shader urp原理才需要，而且别放在plugins中，直接gemini自带rule，顺便给codex也加上这个rule
```

<!-- prompt-archive:end -->

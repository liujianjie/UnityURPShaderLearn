# 第 12 章 URP 自定义后处理

<!-- prompt-archive:begin -->

## 当前方向

结合知乎的 URP 移植帖学习第 12 章屏幕后处理。三个 C# 类已写好，用户希望在关键代码处补注释，并在项目中合适的位置讲清各类职责、关键写法的用途和协作流程。

## 关键转折

- **2026-12-10** 用户反馈移除后仍报错。（原文 [#112](#prompt-112)）
- **2026-12-11** 用户反馈报错已消失，边缘检测仍未生效，排查重点转到恢复边缘检测效果。（原文 [#113](#prompt-113)、[#114](#prompt-114)、[#115](#prompt-115)）
- **2026-12-11** 在追问 `Vertex` 与 `vertex` 的报错差异后，用户确认三个类已写好，学习重点从补齐代码转到理解 C# 的协作流程。（原文 [#116](#prompt-116)、[#117](#prompt-117)、[#118](#prompt-118)）
- **2026-12-11** 用户明确要求把这次讲解保存在项目中合适的位置。（原文 [#119](#prompt-119)）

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

<!-- prompt-archive:end -->

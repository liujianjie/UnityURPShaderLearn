# 第 12 章 URP 自定义后处理

<!-- prompt-archive:begin -->

## 当前方向

结合知乎的 URP 移植帖学习第 12 章屏幕后处理。当前要查明边缘检测为何失效，给出具体修复步骤和完整的 Shader、C# 代码。

## 关键转折

- **2026-12-10** 用户反馈移除后仍报错。（原文 [#112](#prompt-112)）
- **2026-12-11** 用户反馈报错已消失，边缘检测仍未生效，排查重点转到恢复边缘检测效果。（原文 [#113](#prompt-113)、[#114](#prompt-114)、[#115](#prompt-115)）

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

<!-- prompt-archive:end -->

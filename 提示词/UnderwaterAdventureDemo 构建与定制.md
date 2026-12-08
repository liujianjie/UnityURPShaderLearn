# UnderwaterAdventureDemo 构建与定制

<!-- prompt-archive:begin -->

## 当前方向

把 wasm-tools-net8 迁到 E 盘，具体目录由助手判断。验证 E 盘可用后再卸载 C 盘的旧 workload，保留原 .NET SDK，并继续弄清 Demo 的构建报错、源码修改和定制步骤。

## 关键转折

- **2026-11-28** 用户把 E 盘具体目录交给助手判断，随后从 workload 的安装和迁移追问到 Demo 的构建与定制。（原文 [#47](#prompt-47)、[#48](#prompt-48)、[#50](#prompt-50)、[#51](#prompt-51)、[#55](#prompt-55)、[#56](#prompt-56)）

## 提示词原文

<a id="prompt-47"></a>

### 2026-11-28 11:04:41+08:00 · Codex · #47

<!-- 会话 01a2201c-649c-7c11-abda-1a019f0df7a2 -->

```text
C:\Users\WIN10>dotnet workload install wasm-tools-net8 安装在哪
```

<a id="prompt-48"></a>

### 2026-11-28 11:09:28+08:00 · Codex · #48

<!-- 会话 01a2201c-649c-7c11-abda-1a019f0df7a2 -->

```text
能否安装在其他盘？还是默认安装在c盘的
```

<a id="prompt-50"></a>

### 2026-11-28 11:10:31+08:00 · Codex · #50

<!-- 会话 01a2201c-649c-7c11-abda-1a019f0df7a2 -->

```text
那帮我把 wasm-tools-net8 迁到 E:\AISoft\dotnet，确认 E 盘的能用后，再卸载 C 盘的 workload，保留原来的 .NET SDK。
```

<a id="prompt-51"></a>

### 2026-11-28 11:11:10+08:00 · Codex · #51

<!-- 会话 01a2201c-649c-7c11-abda-1a019f0df7a2 -->

```text
那帮我把 wasm-tools-net8 迁到 E盘，放哪个文件夹你判断，确认 E 盘的能用后，再卸载 C 盘的 workload，保留原来的 .NET SDK。
```

<a id="prompt-55"></a>

### 2026-11-28 11:37:13+08:00 · Codex · #55

<!-- 会话 01a2201c-649c-7c11-abda-1a019f0df7a2 -->

```text
我执行G:\workspace\0.fishingProject\UnderwaterAdventureDemo\Build.bat 为什么报错了
```

<a id="prompt-56"></a>

### 2026-11-28 14:05:20+08:00 · Codex · #56

<!-- 会话 01a220c1-6732-7843-91f6-4d84b8ade111 -->

```text
file:///G:/workspace/0.fishingProject/UnderwaterAdventureDemo/%E6%89%93%E5%BC%80%E9%A2%84%E8%A7%88.html

想修改源码并重新构建？
还需要 [.NET 10 SDK](https://dotnet.microsoft.com/zh-cn/download/dotnet/10.0)；运行自动验收脚本需要 [Node.js 22 或更新版本](https://nodejs.org/en/download/)。只试玩不需要安装它们。

怎么修改源码？

这个项目如何进行定制化和处理？
```

<!-- prompt-archive:end -->

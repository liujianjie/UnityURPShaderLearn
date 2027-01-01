# Unity URP Shader 学习项目

用中文交流。学习笔记放在 [Docs](Docs/README.md)。

## 高频任务 → 必读 Skill

| 任务 | 必读 Skill |
| --- | --- |
| 讲解章节 / Shader / URP / 图形学原理，或新建/大改 `Docs/*.md` 与 `Docs/*.html` 交互教程 | [.agents/skills/shader-principle-explainer/SKILL.md](.agents/skills/shader-principle-explainer/SKILL.md) |
| 落地/实现/迁移章节渲染效果（含参考链接），或编写/补注 Shader 与配套 URP C# | [.agents/skills/urp-effect-implementation/SKILL.md](.agents/skills/urp-effect-implementation/SKILL.md) |
| 用户说“教我 / 带我学 / 考考我” | [.agents/skills/socratic-tutor/SKILL.md](.agents/skills/socratic-tutor/SKILL.md) |

## 按任务切片自动提交并推送

- 每完成一个能独立验证、能单独回退的成果，做与改动相称的检查，通过后立即执行 `git commit`，随后执行 `git push` 推送到当前分支的上游。长任务在进入下一个独立切片前完成提交和推送，最后一个切片在答复前推送，无需用户另行提醒。
- 服务于同一成果的小改动合为一次提交。例如，修正一节序列帧教程时，交互页面和配套笔记一起提交。纯问答没有文件改动就跳过。
- 开始前用 `git status --short` 认清已有改动，提交前核对差异，只提交本切片的文件或代码块，保留用户已有的工作区和暂存区改动。提交说明写清完成了什么，交付时附短提交号和实际推送结果。用户明确要求暂缓提交或推送时，按当次要求执行。

## 学习问答自动归档授权

回答本项目学习问题时，默认授权直接将可复用的已核实结论沉淀到 `Docs/*.md`（用户要求只读或本轮不记时跳过）；具体判断标准、分类分流与写作约束见 [study-notes-archiving.md](.agents/skills/shader-principle-explainer/references/study-notes-archiving.md)。

# AI 编辑评测

衡量模型按指令修改问卷的质量。每个用例是「一份固定问卷 + 一条指令」，只根据执行后的问卷文档判定：

- 要求的修改是否发生；
- 没有被提到的内容是否保持不变（题目内容、数量、相对顺序、问卷设置）。

用例在 `cases.ts`，分为字段修改、新增、删除、排序、问卷设置、克制（指令提到的对象不存在时不乱改）、组合、从零生成八类。

## 运行

评测会调用真实模型，所以不在 `pnpm test` 里。它只读取 `.env.local` 中的 `WENJUAN_AI_*`，不连接数据库。

```bash
pnpm eval                                   # 所有已配置的模型
EVAL_MODELS=glm-4-flash pnpm eval           # 只跑模型 id 包含该字符串的模型
EVAL_CASES=restraint,move pnpm eval         # 只跑 id 包含这些字符串的用例
EVAL_DRAFT=1 pnpm eval                      # 额外用「整份草稿」方式跑支持 tool call 的模型，用于对比
EVAL_RUNS=3 pnpm eval                       # 每个用例跑 3 次，全部通过才算通过
```

结果写入 `results/latest.md`（提交到仓库，作为基线）和 `results/latest.json`（明细，不提交）。

## 怎么用

改提示词、工具定义或模型清单之前先跑一次作为基线，改完再跑一次对比。通过率下降的改动不合并。

## 已有结论

- `results/latest.md`：当前基线。GLM-4-Flash 以 tool call 方式通过 25/30（每例两次都通过才算），延迟中位数约 1 秒。
- `results/draft-comparison.md`：同一模型用「整份草稿」方式只通过 3/30。内容大多改对了，但它会重写整份问卷，题目 id 全部更换（预览里表现为全部删除再全部新增），还会自作主张补上问卷说明。
- `results/glm-4.7-flash.md`：评估 GLM-4.7-Flash 是否加入模型清单的记录。免费额度下延迟中位数 55 秒、8/30 的请求超时或被限流，完成的请求里通过率与 GLM-4-Flash 相当，因此没有加入。

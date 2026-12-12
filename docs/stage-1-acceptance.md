# 阶段 1：AbML 核心验收

- 入口：`packages/core/src/index.ts`。
- `npm test`：53 个用例通过，含规范示例、诊断位置与恢复、双模式序列化、结构摘要。
- `npm exec vitest -- run --config vitest.corpus.config.mts`：31 个论文补充构型和 1 个覆盖检查均通过。语料固定为 [`packages/core/acceptance/fixtures/abydraw-supplement-2.txt`](../packages/core/acceptance/fixtures/abydraw-supplement-2.txt)，来源、SHA-256 与上游许可见同目录 README；可用 `ABML_CORPUS` 覆盖。
- `code-engine check --gate ci`：测试、双工作区类型检查和静态生产构建通过，新增违规为零。

## 边界用例

V1.3 原文的两处勘误见 `abml-grammar.md`。论文补充材料早于 V1.3：`Dock and Lock` 的四个 `X(4)` 和 `IgG-IgG` 的两个 `C(12)` 含重复编号。全部原文照常解析且保留编号往返；校验分别记录三处和一处重复编号。由于没有足够信息安全推断这些旧写法的连接，重新编号模式拒绝处理。其余 29 个构型均验证重编号往返。

构型摘要只从明确连接识别配对位点，并单列未解析配对。总价数不确定时返回 `null`；非特异 ADC 不推断载荷数量；矛盾的双向二硫键数量单列，不纳入已确认总数。

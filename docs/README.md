# MultiAb Toolkit 文档中心

从[本地启动](../README.md#本地运行)开始。若已打开编辑器，可直接按任务查阅下表。

## 文档目录

| 文档 | 内容定位 |
|---|---|
| [使用手册（`user-guide.md`）](user-guide.md) | 界面导览、快捷键、Library / Gallery、FASTA 序列导入、Fc 与 CrossMab 编辑、序列抽屉、Batch 批量工作台、会话 JSON 与常见问题。 |
| [抗体工程与算法详解（`antibody-engineering-qa.md`）](antibody-engineering-qa.md) | 参考序列与同种异型（IgG1 / IgG1(REM) / IgG4 / Cκ / Cλ1–3,7）、EU/Kabat/IMGT 编号绑定、VH/VHH 分类决策树、CrossMab 边界与二硫键证据、Fc 突变目录与冲突规则、工程审查与成药性基序扫描细则。 |
| [AbML 1.3 语法与数据规范（`abml-grammar.md`）](abml-grammar.md) | AbML 1.3 速查表与完整 EBNF、解析与序列化规则、二硫键校验、Standard/Mini 视图、退役语法、预设标识符映射、特异性抗原标注与 Session JSON v1 结构。 |
| [开发者与运维指南（`development.md`）](development.md) | Monorepo 目录结构、单端口 `just start` 与开发模式 `just dev` 原理、环境变量清单、序列服务 HTTP API（`/healthz`、`/v1/annotate`）、自动化测试、Benchmark 评估与参考库维护。 |

## 按角色推荐阅读路径

- **第一次使用（实验/项目人员）**：先看根目录 [README](../README.md) 完成启动 → 浏览 [使用手册](user-guide.md) 掌握画布、突变与导出操作。
- **抗体工程专家 / 审校构型与序列**：直接查阅 [抗体工程与算法详解](antibody-engineering-qa.md) 核对编号口径、CrossMab 上铰链转移边界、Fc 突变互斥规则与审查逻辑。
- **二次开发 / 批量集成 / 本地部署**：查阅 [AbML 1.3 语法与数据规范](abml-grammar.md) 与 [开发者与运维指南](development.md)。

## 维护与验收

- [路线图与架构](../.specs/roadmap.md)记录目标和边界。[功能地图](feature-map.md)关联操作、规则与测试。
- 早期验收记录覆盖[阶段 1](stage-1-acceptance.md)、[阶段 2](stage-2-acceptance.md)、[阶段 3](stage-3-acceptance.md)和[阶段 4](stage-4-acceptance.md)。当前操作以使用手册为准。
- [序列服务状态](stage-5-status.md)与[独立基准评估](stage-5-patent-benchmark.md)区分首次评估、冻结集复跑与未覆盖项。模型更新参阅[参考库维护](../reference/default/README.md#maintainer-refresh)。

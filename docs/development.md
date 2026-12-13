# 本地开发与质量门禁

使用 `.nvmrc` 指定的 Node 26.6.0 和 npm 11.18.0。仅调试前端时，在仓库根目录运行以下命令。

```bash
npm ci
```

```bash
npm run dev
```

日常验证使用 `npm test`、`npm run typecheck` 和 `npm run build`。序列服务支持 Python 3.9 及以上，`ruff.toml` 按 3.9 检查；vibe-engine 同时检查 Python，序列测试在提交和 CI 关卡运行。序列门禁使用 `sh scripts/test-sequence-service.sh`，默认选用 `.venv/bin/python`。可通过 `PYTHON_BIN` 指定装有服务依赖的解释器，依赖缺失会直接报错。CI 用 Python 3.12 的独立环境运行同一脚本。核心包单独用无 DOM 类型环境检查。Vite 的静态站产物在 `apps/web/dist/`。

## 代码与运行入口

```text
MultiAb-toolkit/
├── packages/core/             # 无 DOM 纯 TypeScript 核心引擎（AbML 解析/校验/序列化、布局、SVG 渲染、Fc 突变、工程审查、Library 快照）
├── apps/web/                  # React + Vite 前端工作台（Editor、Batch、PDF/ZIP 导出、双语文案）
├── apps/sequence_service/     # Python FastAPI 序列注释服务（HMMER 3.4 域识别、ANARCI 可变区编号、EU/Kabat 映射、CrossMab/二硫键推断）
├── bin/multiab.mjs            # 命令行批量 PDF 渲染入口（经 Chromium 导出）
├── reference/default/         # 随 Git 分发的默认 23 模型 HMM 库与 EU/Kabat 参考包（约 2.2 MB）
├── scripts/                   # 环境安装、构建复用、浏览器验收与 Library 快照生成脚本
└── justfile                   # 统一启动与检查命令入口
```

全局设计见[路线图](../.specs/roadmap.md)。普通使用者可直接按[首页](../README.md#本地运行)安装。

## 本地启动

首次按 [README](../README.md#本地运行) 安装。开发用 `just dev`，它并行执行 `just web` 和 `just api`。Vite 在 5173 将 /v1 和 /healthz 转给 127.0.0.1:8274。Uvicorn 监视 apps/sequence_service 下的 Python 源码。用 `just dev-check` 分别检查两端。

日常运行用 `just start`。FastAPI 优先匹配 API，再从 apps/web/dist 提供首页和静态资源。缺少首页时独立 API 仍可用。用 `just check` 检查 8274 首页与 /healthz。两种运行方式均限本机，切换前按 Ctrl+C 停止。独立 Uvicorn 默认使用 `MULTIAB_SERVE_WEB=1`。运行 `just api` 或 `just dev` 时设置为 0，即使已有 dist，8274 首页也返回 404。默认允许 localhost 和 127.0.0.1 的 HTTP 5173、8274 来源。设置 `MULTIAB_WEB_ORIGINS` 后以逗号分隔的明确来源替换默认列表，忽略通配符。

[启动脚本](../scripts/ensure-web-build.sh) 仅在首页存在、dist/.build-version 等于当前 HEAD、apps/web 和 packages/core 以及根 package.json、package-lock.json、tsconfig.base.json 均无 Git 可见变更时复用。已暂存、未暂存和未跟踪的源码都参与判断。任意新提交（包括纯文档提交）会触发一次构建。源码有修改或无法获取 Git 状态时，每次启动都构建，成功后标记 dirty，撤销修改后仍会重建一次。构建失败不启动。单独运行 npm run build 不写启动标记，下次 start 会重新验证并构建。依赖变化需先运行 just setup。

[构建回归](../scripts/test-web-build.sh) 使用临时 Git 仓库和模拟 npm。运行 `sh scripts/test-web-build.sh` 验证复用、失效和失败退出。运行 `CHROMIUM_BIN=/path/to/chrome MULTIAB_TEST_URL=http://127.0.0.1:8274 node scripts/verify-editor-import-browser.mjs --same-origin` 验证默认导入。开发模式将端口改为 5173。另见[静态服务测试](../apps/sequence_service/test_api.py)和[地址测试](../apps/web/src/sequence-request.test.ts)。

## 环境变量

| 变量名 | 默认值 | 说明 |
|---|---|---|
| `MULTIAB_MODEL_DIR` | `reference/default` | 指定参考模型库目录（含 `reference.hmm`、`profiles.json`、`eu-references.json`） |
| `MULTIAB_HMM_DATABASE` | — | 单独覆盖 HMM 数据库路径（优先级高于 `MULTIAB_MODEL_DIR`） |
| `MULTIAB_HMM_PROFILES` | — | 单独覆盖 HMM 名称到 AbML 域类型的映射 JSON |
| `MULTIAB_EU_REFERENCE` | — | 单独覆盖恒定区 EU/Kabat 参考包路径（启动时校验与 HMM 库的 SHA-256 绑定） |
| `MULTIAB_HMMSCAN` | `PATH` 中的 `hmmscan` | 指定 HMMER `hmmscan` 可执行文件路径 |
| `MULTIAB_SERVE_WEB` | `1`（`just api`/`just dev` 为 `0`） | 设为 `1` 时 FastAPI 在 `/` 挂载 `apps/web/dist`；设为 `0` 时仅提供 API |
| `MULTIAB_WEB_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:8274,http://127.0.0.1:8274` | CORS 允许来源（逗号分隔，忽略通配符 `*`） |
| `PYTHON_BIN` | `.venv/bin/python` | 指定已安装序列服务依赖的 Python 解释器 |
| `CHROMIUM_BIN` | 依入口而定 | CLI 可自动探测。直接调用浏览器验收脚本时显式提供 Chrome 或 Chromium 可执行文件路径 |

## 序列服务 HTTP API

默认地址为 `http://127.0.0.1:8274`。请求和响应字段以 [FastAPI 模型](../apps/sequence_service/api.py) 为准。以下示例使用短占位序列，只验证数据格式。

- `GET /healthz` 检查数据库、hmmscan、四个压制索引及 ANARCI 运行环境。成功返回 `{"status":"ready"}`，依赖异常时返回 503。
- `POST /v1/annotate` 接收 JSON。请求体最多 2,004,096 字节。全链输入的 text 上限为 500,000 字符，每次 1–128 条链，每条最多 2,500 个残基。[扫描器](../apps/sequence_service/recognize.py)的扫描预算为 60 秒。
- 每个进程分别给全链扫描和单域刷新分配两个并发名额。相应名额用尽时返回 503 和 `Retry-After: 2`。先检查健康状态，服务就绪时再按提示重试。

| format | 输入 | 响应与用途 |
|---|---|---|
| `fasta` | text 为多记录 FASTA，可传 id | 一个分子的物理链，返回 molecules 数组 |
| `csv` | text 为带 ID、Chain、Sequence 表头的 CSV | 按 ID 归组。拆批时保持同一分子的链完整 |
| `domain` | domain_id、domain_type、aseq，可附 context.domains | 单域刷新返回 domain_annotation。提供上下文时目标必须与其中的记录一致 |

```bash
curl -fsS http://127.0.0.1:8274/healthz
curl -fsS http://127.0.0.1:8274/v1/annotate -H 'Content-Type: application/json' \
  -d '{"format":"fasta","id":"demo","text":">A\nACDE\n>B\nFGHI"}'
```

全链响应中 abml 描述结构，domain_sequences 与 domain_metadata 分别保存序列和元数据。chains 使用从 1 开始的闭区间。domain_annotations 提供编号及依赖，annotations 可携带结构证据。加载前检查 warnings 和 pending。参阅[接口测试](../apps/sequence_service/test_api.py)和[批量状态与编号](stage-5-status.md)。

## 基准评估与参考库维护

在仓库根目录运行。第一条使用固定 AbML 语料，第二条复跑本地独立全链数据集，第三条只比较快照。

```bash
npx --no-install vitest run --config vitest.corpus.config.mts
.venv/bin/python -m apps.sequence_service.benchmark apps/sequence_service/acceptance/independent-full-chain-v4.csv \
  --annotations apps/sequence_service/acceptance/independent-full-chain-v4-annotations.json --details
.venv/bin/python scripts/generate-library-snapshots.py --check
```

[评估记录](stage-5-patent-benchmark.md)列出覆盖范围。变更模板或[默认参考库](../reference/default/README.md#maintainer-refresh)后，运行 `.venv/bin/python scripts/generate-library-snapshots.py` 更新快照，逐链审阅差异，再用 `--check` 比较。浏览器完整验收还可按上面的环境配置运行 `node scripts/verify-editor-browser.mjs` 和 `node scripts/verify-batch-browser.mjs`。

## vibe-engine 安装

使用与 CI 相同的 PyPI 版本。用 `pipx` 将检查工具与序列服务环境隔离，并确保 `vibe-engine` 可从 `PATH` 运行：

```bash
pipx install vibe-engine==0.2.0
```

```bash
vibe-engine doctor
```

## Git 和 Agent 门禁

在干净 clone 里确认未绑定自定义钩子，例如查看 `git config --show-origin --get core.hooksPath` 和 `.git/hooks/` 中的已有钩子，再启用项目钩子：

```bash
git config --local core.hooksPath .githooks
```

如果已有 pre-commit 入口，把 `vibe-engine check --gate commit` 接到该入口，保留已有检查。Git 和 Agent 钩子所在进程都需要能在 `PATH` 找到 `vibe-engine`。仓库已提供 Claude 项目级钩子；`vibe-engine doctor` 可检查接入状态。Codex 钩子若另行配置，需在桌面应用中审查并信任，避免项目级与用户级钩子重复运行。

`vibe-engine rules verify` 校验规则示例。`vibe-engine verify test` 记录功能验证。`vibe-engine check --gate ci` 运行与 CI 相同的项目检查。

## CI 验收

GitHub Actions 安装固定版本的 vibe-engine，并从完整 Git 历史取得 PR 基准，再运行 `doctor`、`check --gate ci` 和 `guard`。迁移保留 `Code Engine check` 作业名称、Node 构建、序列服务测试、固定语料和 Chromium 验收。

AbML 语料门禁使用仓库内的固定副本 [`packages/core/acceptance/fixtures/abydraw-supplement-2.txt`](../packages/core/acceptance/fixtures/abydraw-supplement-2.txt)，来源为 abYdraw 固定提交 `481661e1bd49f1c64b24f52ac34942698339cd91`，SHA-256 与上游许可见同目录 README。CI 不再联网下载；本地可用 `ABML_CORPUS` 指向另一份核验后的副本，运行 `npx --no-install vitest run --config vitest.corpus.config.mts`。浏览器 PDF 的页数和链接在 Chromium 验收中检查，文本提取在 CI 用 Poppler、本地 macOS 用 PDFKit 验证。

CI、开发服务和本地测试共用 Git 中的[默认参考库](../reference/default/README.md)。在根目录运行 `sh scripts/test-sequence-service.sh -v` 可核对真实模型验收。测试检查 HMM 摘要、模型清单、四个索引和 EU 绑定，缺失文件会导致失败。维护者可用 `MULTIAB_NUMBERING_TEST_MODELS` 指向待验证的默认库副本。

## Web 发布版本

[发布工作流](../.github/workflows/release.yml)在 GitHub Release published 事件构建 Web 产物。Vite 要求事件 tag_name 与 GITHUB_REF 的标签一致，检出的 HEAD 等于事件 GITHUB_SHA，否则终止发布构建。标签原样写入产物，旧版本不查询 latest。普通构建、单独推送标签和草稿均隐藏版本。Editor 与 Batch 显示当前语言 EN 或中文，切换偏好持久保存。[事件样本测试](../apps/web/release.test.ts)

# 本地开发、架构与维护指南

面向要在本机开发、维护或部署本项目的读者：目录结构、`just` 命令、环境变量、测试与 CI 质量门禁、参考库与快照维护，以及在代码中使用 `@multiab/core`。

## 仓库架构

<ScienceDiagram name="architecture-flow" />

```text
MultiAb-toolkit/
├── packages/core/             # 纯 TypeScript 核心包（零 React/DOM 依赖）：AbML 解析/校验/序列化、布局、SVG 渲染、Fc/CrossMab 工程规则
├── apps/web/                  # React 19 + Vite 8 工作台：编辑、组装、合集、构型库/参考抗体与序列抽屉
├── apps/sequence_service/     # Python FastAPI + HMMER 3.4 + ANARCI 本地序列注释服务
├── bin/                       # 独立命令行工具 multiab（基于无头 Chromium 的批量 PDF 导出）
├── reference/default/         # 随 Git 分发的默认 20 profile HMM 库与 EU 参考包（约 2.2 MB）
├── docs/                      # 独立依赖的 VitePress 双语文档站（默认英文 / + 中文 /zh/）
├── scripts/                   # 构建、快照生成与真实浏览器端到端验收脚本
└── .specs/                    # 路线图、UI 原型与内部功能验收地图（feature-map.md）
```

> [!NOTE]
> **架构边界约束**（由 `engine.toml` 强制检查）：`packages/core` 禁止导入 `apps/web`、`react` 或 `react-dom`，确保核心解析、布局与 SVG 渲染可在浏览器、Web Worker、Node CLI 及 VitePress 文档站中直接复用。

## 环境要求与 `just` 命令全集

- **Node.js / npm**：按 `.nvmrc` 与 `package.json` 锁定为 `Node 26.6.0` / `npm 11.18.0`。
- **Python / 工具**：`Python 3.12`、`HMMER 3.4`（`hmmscan`）、支持 `[parallel]` 的 `just`。

| 命令 | 作用 |
| --- | --- |
| `just setup` | 检查 `hmmscan`，运行 `npm ci` 并初始化 `.venv` Python 序列服务环境 |
| `just start` | 若前端提交有变化则自动重建 `apps/web/dist`，单端口 `127.0.0.1:8274` 同时托管前端与 API |
| `just check` | 校验单端口服务 `8274` 的首页与 `/healthz` |
| `just dev` | 并行启动 Vite 前端（`5173`）与热重载 Uvicorn 序列服务（`8274`，`MULTIAB_SERVE_WEB=0`） |
| `just dev-check` | 同时校验 `5173` 前端与 `8274` `/healthz` |
| `just web` / `just api` | 分别单独启动前端或后端服务 |
| `just docs` | 启动 VitePress 文档站热更新开发服务器 |
| `just docs-build` | 构建静态文档站至 `docs/.vitepress/dist` |
| `just docs-preview` | 构建并在本地启动文档站预览服务 |

## 环境变量清单

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `MULTIAB_MODEL_DIR` | `reference/default` | 自定义参考模型目录（内含 `reference.hmm`、`profiles.json`、`eu-references.json`） |
| `MULTIAB_HMM_DATABASE` | `<MODEL_DIR>/reference.hmm` | 显式覆盖 HMM 索引库（`hmmpress` 生成）路径（优先级高于 `MULTIAB_MODEL_DIR`） |
| `MULTIAB_HMM_PROFILES` | `<MODEL_DIR>/profiles.json` | 显式覆盖 HMM 名称到 AbML 域类型的映射 JSON |
| `MULTIAB_EU_REFERENCE` | `<MODEL_DIR>/eu-references.json` | 显式覆盖恒定区 EU/Kabat 参考包（启动时校验与 HMM 的 SHA-256 一致性） |
| `MULTIAB_HMMSCAN` | `hmmscan` | 指定 HMMER `hmmscan` 可执行文件路径 |
| `MULTIAB_WEB_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:8274,http://127.0.0.1:8274` | 允许跨域访问序列服务的浏览器 Origin 白名单（逗号分隔，禁止 `*`） |
| `MULTIAB_SERVE_WEB` | `1` | 设为 `1` 且 `apps/web/dist/index.html` 存在时由 FastAPI 根路径托管静态前端；`just dev` 下为 `0` |
| `CHROMIUM_BIN` | 自动探测 | 指定 `multiab` CLI 及浏览器验收脚本使用的 Chrome/Chromium 可执行文件路径 |

## 测试与质量门禁

::: code-group
```bash [TypeScript 核心与前端测试]
npm test              # 运行 Vitest 全量单测（含文档双语对称与 AbML 示例校验）
npm run typecheck     # 全 workspace TypeScript 类型检查
npm run build         # 构建 @multiab/core 与 @multiab/web
```

```bash [Python 序列服务测试与静态检查]
sh scripts/test-sequence-service.sh -v   # 真实默认模型 + ANARCI 端到端回归
.venv/bin/ruff check .                   # Python 静态检查
```

```bash [文档站构建验证]
just docs-build       # VitePress 构建与死链校验
```
:::

## 快照与参考库维护

1. **刷新 Library 与 Gallery 快照**：构型库和参考抗体的序列、编号都已预先算好并随代码提供，载入时不再请求序列服务。当模板序列或 `reference/default/` 更新后，请分别重算并逐链审阅差异（加 `--check` 仅做只读一致性比对，CI 使用该模式）：
   ```bash
   .venv/bin/python scripts/generate-library-snapshots.py
   .venv/bin/python scripts/generate-library-snapshots.py --check
   .venv/bin/python scripts/generate-gallery-snapshots.py
   .venv/bin/python scripts/generate-gallery-snapshots.py --check
   ```
   更新 Hero SVG 以及中英文各 6 张界面截图，可在 `npm run build` 后运行 `node scripts/capture-docs-screenshots.mjs`。
2. **Mock HTTP 联调**：不需要真实模型时，可用内置合成夹具启动临时 FastAPI 联调服务：
   ```bash
   .venv/bin/python -m apps.sequence_service.mock_acceptance --serve 8001
   ```
3. **GitHub Pages 自动部署**：推送到 `main` 分支且改动涉及 `docs/**`（或手动触发工作流）时，`.github/workflows/deploy-docs.yml` 会自动执行 `npm ci && npm run build` 并将 `docs/.vitepress/dist` 部署至 GitHub Pages。

## 在代码中使用 `@multiab/core`

核心库负责 AbML 的解析、校验、序列化与 SVG 渲染，可在浏览器、Worker 与 Node 中运行。语法与规则见 [AbML 1.3 语法速查与规范](/zh/abml/grammar)。

```ts
import {
  parseAbml,
  validateAbml,
  serializeAbml,
  renderAbmlSvg,
} from '@multiab/core'

const { molecule, diagnostics: syntaxDiagnostics } = parseAbml(abmlText)
const semanticDiagnostics = validateAbml(molecule)
const allDiagnostics = [...syntaxDiagnostics, ...semanticDiagnostics]

// 规范化输出（可选 sequential 顺序重编 ID 并同步映射伙伴与序列）
const normalized = serializeAbml(molecule, { numbering: 'sequential' })

// 渲染 SVG（零 React / DOM 依赖，可在浏览器、Worker 与 Node 中运行）
const svg = renderAbmlSvg(molecule, {
  labels: true,
  chainLabels: true,
  glycans: true,
})
```

`renderAbmlSvg` 与 `renderAbmlDiagram` 默认省略静态批注框（传 `comments: true` 可在静态图中恢复；交互 SVG 的悬停属性始终保留可见备注）。传入 `sketch: true` 可输出不含文字、链号、突变标注与批注的纯构型草图（用于合集缩略图与汇总 Excel），传入 `transparent: true` 则移除背景矩形并收紧视口。对于仅结构序列化，`serializeAbml` 省略 `ASEQ`/`DSEQ`，`serializePortableAbml` 额外剥离内部 `@MultiAb:*` 标签，`serializeMinimalAbml` 输出紧凑顺序拓扑。

> [!NOTE]
> 每条诊断的 `span` 是相对于原文的半开区间 `{ start, end }`（按 JavaScript 字符串下标计），可直接传给 `abmlText.slice(start, end)` 做高亮定位。

## scFv 局部折叠与构型草图

同链 VH–L–VL 或 VL–L–VH 仅在两端唯一互配时折叠。例如在 `VH(1:2)-L-VL(2:1)` 后添加 L–X，配对域仍相隔 104 个 SVG 单位，中间的 L 形成回环。并列布局为下一条链预留折叠宽度。后续节点跟随第二个域平移，紧接的独立末尾 L 在其下方 12 个单位居中。标准串联保留交替堆叠。

铰链前以第二个域为锚，沿臂角度排布，前缀跟随首域平移。Fc 尾部两个域距 Fc 轴分别为 64 和 168。紧跟 CH3–L 的 scFv 纵向间隙在 KiH 时为 38，其余为 54。这些绘图约定不改变序列或配对。

草图使用已提交的布局、透明背景与糖基，关闭文字、链号和批注。悬停控件位于 SVG 外。几何测试见 `packages/core/src/abml-render.test.ts`，拖拽同步时机、PNG 透明度与两个复制入口的一致性见 `scripts/verify-editor-browser.mjs`。

## 批次与会话验收

[组装与合集](/zh/guide/batch-and-cli)的槽位拼装、汇总表与修饰汇总由核心层 `formatSlotProfile`、`substituteFormatSpecificities`、`batchSummaryTable` 与 `listMoleculeModifications` 实现。Web 层按工作区、批次 ID 和行索引隔离撤销历史；组装输入持久化在 `multiab.batch-design.v1`。全局 **v3** 会话保存当前视图、编辑器项目、组装输入与统一来源分组（自动兼容迁移 v2 与 v1），并在展开或导出时重建批次 worker 与构型图。

- `packages/core/src/batch-design.test.ts`、`abml-batch.test.ts`
- `apps/web/src/batch-design-state.test.ts`、`batch-design-annotate.test.ts`
- `apps/web/src/app-session.test.ts`、`batch-worker.test.ts`、`batch-export.test.ts`
- `scripts/verify-batch-browser.mjs`、`scripts/verify-editor-browser.mjs`

## 构型字体与离线导出

从 Google Fonts 下载下列三个原始文件到 `/tmp/fontsrc`，保留文件名。在仓库根目录运行生成脚本。脚本校验 SHA-256、字重、常用字形和可变轴。许可证为 SIL OFL 1.1，随应用放在 `apps/web/public/fonts`。

- Roboto Condensed 3.008 [Regular](https://github.com/google/fonts/blob/main/ofl/robotocondensed/RobotoCondensed%5Bwght%5D.ttf) / [Italic](https://github.com/google/fonts/blob/main/ofl/robotocondensed/RobotoCondensed-Italic%5Bwght%5D.ttf)
- Noto Sans SC 2.004 [Regular](https://github.com/google/fonts/blob/main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf)

```sh
uv run --no-project --with fonttools==4.69.1 --with brotli==1.2.1 python scripts/build-diagram-fonts.py /tmp/fontsrc apps/web/src/fonts
```

DiagramSans 使用 400、700 和 700 斜体，中文使用 NotoSansSC 400、700。字重从 600 起按粗体处理。画布加载本地 WOFF2，独立图像按文本缓存所需字体，缩略图进入视口才内嵌。PDF 嵌入静态 TTF 子集。纯希腊字母使用 DiagramSans。见 `pdf-fonts.test.ts`、`verify-chain-downloads.mjs` 和 `verify-batch-browser.mjs`。

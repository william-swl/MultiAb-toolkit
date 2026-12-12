# 本地开发与质量门禁

使用 `.nvmrc` 指定的 Node 26.6.0 和 npm 11.18.0。在仓库根目录运行：

```bash
npm ci
```

```bash
npm run dev
```

日常验证使用 `npm test`、`npm run typecheck` 和 `npm run build`。序列服务支持 Python 3.9 及以上，`ruff.toml` 按 3.9 检查；vibe-engine 同时检查 Python，序列测试在提交和 CI 关卡运行。序列门禁使用 `sh scripts/test-sequence-service.sh`，默认选用 `.venv/bin/python`。可通过 `PYTHON_BIN` 指定装有服务依赖的解释器，依赖缺失会直接报错。CI 用 Python 3.12 的独立环境运行同一脚本。核心包单独用无 DOM 类型环境检查。Vite 的静态站产物在 `apps/web/dist/`。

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

CI 在质量门禁前用固定来源摘要构建默认 HMMER/ANARCI 模型。门禁从 `MULTIAB_NUMBERING_TEST_MODELS` 读取同一目录，`MULTIAB_REQUIRE_NUMBERING_TEST_MODELS=1` 将缺失文件或整组默认模型用例跳过视为失败。实际运行默认模型的 Chromium 验收复用该目录。准备好模型之后，测试无需联网。可在项目根目录运行 `MULTIAB_REQUIRE_NUMBERING_TEST_MODELS=1 MULTIAB_NUMBERING_TEST_MODELS="$model_dir" sh scripts/test-sequence-service.sh -v` 核对 `DefaultLibraryTests` 的逐项执行结果。

## Web 发布版本

[发布工作流](../.github/workflows/release.yml)在 GitHub Release published 事件构建 Web 产物。Vite 要求事件 tag_name 与 GITHUB_REF 的标签一致，检出的 HEAD 等于事件 GITHUB_SHA，否则终止发布构建。标签原样写入产物，旧版本不查询 latest。普通构建、单独推送标签和草稿均隐藏版本。Editor 与 Batch 显示当前语言 EN 或中文，切换偏好持久保存。[事件样本测试](../apps/web/release.test.ts)

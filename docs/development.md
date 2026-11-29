# 本地开发与质量门禁

使用 `.nvmrc` 指定的 Node 26.6.0 和 npm 11.18.0。在仓库根目录运行：

```bash
npm ci
```

```bash
npm run dev
```

日常验证使用 `npm test`、`npm run typecheck` 和 `npm run build`。序列服务支持 Python 3.9 及以上，`ruff.toml` 按 3.9 检查；Code Engine 同时检查 Python，序列测试在提交和 CI 关卡运行。序列门禁使用 `sh scripts/test-sequence-service.sh`，默认选用 `.venv/bin/python`。可通过 `PYTHON_BIN` 指定装有服务依赖的解释器，依赖缺失会直接报错。CI 用 Python 3.12 的独立环境运行同一脚本。核心包单独用无 DOM 类型环境检查。Vite 的静态站产物在 `apps/web/dist/`。

## Code Engine 安装

本项目锁定 Code Engine 0.9.0 的上游提交 `bdfb04d237c0595032580862e64e8ea9e7027822`。`.engine/source.sha256` 记录归档名称和 SHA-256，`.engine/constraints.txt` 固定检查工具版本。请从获得授权的分发位置取归档，并在归档所在目录用 `shasum -a 256 -c`（macOS）或 `sha256sum --check`（Linux）读取项目的 `.engine/source.sha256` 核验。使用独立环境安装，例如在项目根目录运行：

```bash
python3 -m venv .venv
```

```bash
.venv/bin/python -m pip install --constraint .engine/constraints.txt /absolute/path/to/code-engine-bdfb04d237c0595032580862e64e8ea9e7027822.tar.gz
```

```bash
source .venv/bin/activate
```

```bash
code-engine doctor
```

## Git 和 Agent 门禁

在干净 clone 里确认未绑定自定义钩子，例如查看 `git config --show-origin --get core.hooksPath` 和 `.git/hooks/` 中的已有钩子，再启用项目钩子：

```bash
git config --local core.hooksPath .githooks
```

如果已有 pre-commit 入口，把 `code-engine check --gate commit` 接到该入口，保留已有检查。Git 钩子所在进程需要能在 `PATH` 找到 `code-engine`。

项目 Agent 钩子由下方命令生成。运行后可用 `code-engine doctor` 查看项目级与用户级钩子，确认两个应用都能从各自的 `PATH` 找到 `code-engine`。Codex 项目钩子需要在桌面应用的钩子设置中审查并信任。

```bash
code-engine init --profile balanced --agents claude,codex
```

`code-engine rules verify` 校验规则示例。`code-engine verify test` 记录功能验证。`code-engine check --gate ci` 运行与 CI 相同的项目检查。

## CI 分发与验收

GitHub Actions 从目标仓库自己的 `code-engine-0.9.0` release 取固定归档。下载用目标仓库的只读 `GITHUB_TOKEN`，随后校验 SHA-256。工作流从完整历史取得 PR 基准，再运行 `doctor`、`check --gate ci` 和 `guard`。

有上游读取与分发权限的维护者可在上游干净 checkout 生成归档，先核对 `.engine/source.sha256`。受限上游内容应分发到获准接收的目标仓库。目标仓库的可见性和分发权限需要先确认。

```bash
git archive --format=tar.gz --prefix=code-engine/ bdfb04d237c0595032580862e64e8ea9e7027822 -o code-engine-bdfb04d237c0595032580862e64e8ea9e7027822.tar.gz
```

发布固定归档后，在测试 PR 中验证 `test.only` 被 CI 拦截、恢复后通过，并验证无理由的基线增长被 `guard` 拒绝。确认这些结果后，将 `Code Engine check` 设为必需检查。缺少 release 归档时，CI 在下载步骤报错。

AbML 语料门禁在 CI 中从 abYdraw 固定提交 `481661e1bd49f1c64b24f52ac34942698339cd91` 获取论文补充材料 2，并在测试前校验 SHA-256。语料保留上游来源。本地可设置 `ABML_CORPUS` 指向核验后的副本，运行 `npx --no-install vitest run --config vitest.corpus.config.mts`。浏览器 PDF 的页数和链接在 Chromium 验收中检查，文本提取在 CI 用 Poppler、本地 macOS 用 PDFKit 验证。

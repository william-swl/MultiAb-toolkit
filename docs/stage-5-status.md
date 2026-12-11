# 阶段 5：序列注释服务状态

**v4 首次独立评估为 58/61 条链、29/32 个分子。** 修复两条受体–Fc 融合链的铰链边界和一条 κ 轻链的 VL–CL 边界后，同一冻结队列复跑为 **61/61 条链、32/32 个分子**，已标注的精确边界为 **19/19**，Fab **29/29**，61 条阴性链均无拆分候选。v4 未覆盖异链 Fc、公共轻链阳性或 EU 位点真值。[首次评估](stage-5-patent-benchmark.md#独立全链评估-v4) · [边界回归](stage-5-patent-benchmark.md#识别器回归与边界诊断)

用重建后的 23 模型抗体库复跑，v4 保持 **61/61 条链、32/32 个分子**、**19/19 个精确边界**和 **29/29 个 Fab 配对**。MGD21 匹配 **1/1 条链、1/1 个拆分组、3/3 个精确边界**。含 TCR 的 v2、v3 队列及评分作为历史记录保留。[抗体模型库回归](stage-5-patent-benchmark.md#抗体模型库回归)

## 使用已配置的服务

服务使用 `apps/sequence_service/requirements.txt` 中的 FastAPI 和 Uvicorn，并要求本机有 HMMER 和预先用 `hmmpress` 处理的域模型库。`MULTIAB_HMM_DATABASE` 指向模型库，`MULTIAB_HMM_PROFILES` 指向 HMM 名称到 AbML 域类型的 JSON 对照表。仓库不打包模型权重、私有序列或公开参考数据副本。可用 `MULTIAB_HMMSCAN` 指定可执行程序，`MULTIAB_WEB_ORIGINS` 限制浏览器来源。`GET /healthz` 检查执行文件和已压制索引文件，失败返回 503。扫描失败的日志记录操作和异常类型。注释请求体最多 2,004,096 字节，每进程最多并行两次扫描。服务繁忙时返回 503 和 `Retry-After`，单次请求的初扫和补扫共用 60 秒预算。

若配置的域映射仍含退役 TCR 域，`GET /healthz` 和 `POST /v1/annotate` 会返回 503 并提示重建。将 HMMER 3.4 放在 `PATH` 中，在项目根目录执行以下命令，将输出路径设为已有父目录下的新目录。

```bash
python3 -m apps.sequence_service.acceptance.fetch_reference_profiles "$workdir/antibody-models"
```

默认库包含 κ（P01834）、λ1（P0CG04）和 λ2（P0DOY2）三种 CL 模型。`--coverage original` 可重建旧默认库，`extended` 和 `broad` 可重建对应的历史扩展库。`model-manifest.json` 记录覆盖档、模型名称及数据库摘要。将 `MULTIAB_HMM_DATABASE`、`MULTIAB_HMM_PROFILES` 和 `MULTIAB_EU_REFERENCE` 指向新目录内对应的文件，再重启服务。已压制索引和 EU 参考与该次构建配套。旧 EU 参考包缺少 CL 条目时，序列服务会从同一套 HMM 模型读取共识序列，并在序列及摘要均与固定参考一致时补齐编号参考。缺少对应 CL 模型时可重建默认库。

从项目根目录运行（假定环境已安装要求中的依赖）：

```bash
python -m uvicorn apps.sequence_service.api:app --host 127.0.0.1 --port 8274
```

在 **Editor → Start from sequences** 逐链粘贴氨基酸序列，或上传多链 FASTA。每行对应一个物理链拷贝，所有行组成一个分子。点击 **Annotate sequences** 会将序列发送到配置的服务。复核构型和待确认项后，点击 **Load into Editor** 将一个 AbML 分子载入画布。批量序列 CSV 可通过 API 提交。API `POST /v1/annotate` 接收 `format` (`fasta` 或 `csv`)、`text` 与可选 `id`，返回同顺序的 `molecules`，其中 `abml` 为纯结构拓扑，逐域序列随 `domain_sequences` 单独返回，每链区域和置信标签在 `chains` 中返回。域坐标为一基闭区间。可变域与恒定域之间不超过两个残基的间隔，可按两侧高置信度命中的非冲突 HMM 包络暂定归属，并用 `junction_adjustment` 返回原始比对坐标。`CH1` 或 `CL` 与 `CH2` 之间符合参考的间隔记为暂定 `H`；`VHH` 之后的完整铰链、`CH1` 后链末端的 IgG1/IgG4 铰链前缀（至少 7 个残基）、IgG1 铰链前多出的一个残基，以及 Gly/Ser 接头后紧跟的铰链也会识别，后者拆为 `L` 和 `H`。高置信度、非拆分的 VH、VL 和 VHH 可在链首、前导区或接头后恢复受 HMM 包络支持的 1–3 个 N 端残基，受模型起点和上游域终点约束。精确标准接头优先保留。常规边界调整保留在域的结构化坐标和注释中。富 G/S 的内部片段可记为暂定接头，未识别部分保留为 `X`，有参考证据时附 `candidate`。高置信度 `CH3` 的短尾段延伸写入 `terminal_extension`。融合在下游接头前的 CH3 尾段锚点调整写入 `junction_adjustment`。

常规臂和 CH1/CL 互换臂按实际的结构域实例寻找唯一互补臂，返回 `fab_pair_candidates`。`fc_pair_candidates` 要求两条链各有一个唯一的高置信度相邻 CH2–CH3 模块，并且 EU 映射在所有近似亚类参考下都支持唯一的一对互补 KIH 或 cFAE 签名。`common_light_pair_candidates` 接受恰有两条不同 VH 序列的常规 IgG 重链和一条高置信度 VL–CL 链的输入。高置信度且无竞争的 Fab、Fc、公共轻链和链内 scFv 关系写成双向 AbML 引用，并在浏览器保留待确认提示。复核时按实际物理拷贝数解释，与构型一致的互补结构域序列用于分配特异性字母。

通用拆分域候选要求同一可变域模型的两段命中覆盖互补位置，中间有高置信度的其他域。部分命中跨入插入域时，服务可对相邻区间重新扫描。若链首 250 个残基与 5NST 的 MGD21 模块完全一致、有高置信度的前段 VH 命中，且无其他已选域与该模块重叠，服务按公开结构标注输出拆分，并在 `split_reference` 给出来源。前段保留原始 HMM 坐标。两部分以 `'1` 和 `'2` 共用显式 ID，并用各自的 `LENGTH` 和原链坐标记录物理长度。该 ID 的唯一 `ASEQ` 按片段顺序拼接，用各段 `LENGTH` 切分即可按链顺序还原完整序列。当前每条链最多输出一组拆分候选。

在 **Batch** 上传列名为 `ID,Chain,Sequence` 的表格，输入 **Sequence service URL**，点击 **Annotate and render**。浏览器按 ID 合并链，保留分子首次出现的顺序和分子内链顺序。每次服务请求最多 128 条链，同一分子的链随同一请求发送。请求全部成功后显示每分子一行，可打开编辑器，并用CSV、PDF、AbML ZIP、SVG ZIP 和 PNG ZIP 导出。待复核项随诊断导出。识别到 AbML 列时使用原有的 AbML 列映射。序列表只有点击注释后才发送到选定服务。

### Batch 状态与导出

Batch 的 Error 来自 AbML 解析、校验或渲染失败。Warning 来自当前构型的校验警告、需要行动的工程发现、适用的导入警告、损坏的编号记录或待确认 VH/VHH 分类。状态栏先显示两条原因，其余可展开。确认或切换 VH/VHH 后，状态与导出诊断随当前证据更新。[核心状态测试](../packages/core/src/abml-batch.test.ts) · [Worker 测试](../apps/web/src/batch-worker.test.ts)

序列服务的 `warnings[]` 提供 `code`、`message` 和可选的 `domain_ids`，`pending` 提供待人工复核的文本。复核内容包括未识别的 `X`、低置信度域、竞争重叠、拆分边界、竞争或未解析的互补配对、IgG2/IgG3 铰链和 CH3 尾段、EU 参考歧义、二硫键与不确定的 VH/VHH 分类。疑似信号肽使用 `signal_peptide` 提醒，保留原始残基。常规配对、参考支持的铰链与接头调整、常规 EU 替换与缺失、共享参考背景及严格 VHH 分类保留在结构化结果。**Start from sequences** 显示结构化警告、AbML 警告及损坏编号提示。旧服务的文本响应会筛出可识别的复核项，并将信号肽提示合并为一条。[识别测试](../apps/sequence_service/test_recognize.py) · [真实 API 测试](../apps/sequence_service/test_api.py) · [导入浏览器验收](../scripts/verify-editor-import-browser.mjs)

多 FASTA 上传使用文件名主干作为分子名称。批内重名或 Append 时与已有分子重名会拒绝整个上传。逐分子 PDF 使用 `<分子名>.pdf`。[FASTA 名称和 PDF 导出验收](feature-map.md#批量预览及导出)

**Results CSV** 保留当前 AbML 诊断、工程信息和有效的导入复核项。Batch 的逐行 PDF、ZIP 内的逐分子 PDF、汇总 PDF 及 CLI 批量报告的诊断使用当前错误与复核原因。逐分子 PDF 有原因时才生成 **Diagnostics**。汇总报告的 **Errors and warnings** 按行引用首条错误或警告。AbML 导出保留纯结构拓扑，逐分子 PDF 另列当前链序列。[PDF 单测](../apps/web/src/chain-sequence-pdf.test.ts) · [批量浏览器验收](../scripts/verify-batch-browser.mjs)

受体–Fc 链在高置信、相邻的 CH2/CH3 前出现与 IgG1 或 IgG4 参考相符的铰链后缀时，将前段标为 `X` 并单列暂定 `H`。高置信 κ VL–CL 的单残基包络冲突可由已核对的 FR4 和 CL 首端解决，原始坐标保留在 `junction_adjustment`。仍无法归属的残基在 `X` 中保留。

## EU 编号与替换注释

使用[参考构建脚本](../apps/sequence_service/acceptance/build_reference_profiles.py)重建模型后，将 `MULTIAB_EU_REFERENCE` 设为同目录下 `eu-references.json` 的路径。程序会校验该文件与 HMM 数据库的 SHA-256 对应关系。未设置时，服务继续提供原有域注释。原模型覆盖 IgG1/IgG4，扩展模型同时支持 IgG2/IgG3。

```bash
MULTIAB_HMM_DATABASE="$workdir/models/reference.hmm" MULTIAB_HMM_PROFILES="$workdir/models/profiles.json" MULTIAB_EU_REFERENCE="$workdir/models/eu-references.json" python -m uvicorn apps.sequence_service.api:app --host 127.0.0.1 --port 8274
```

API 在高置信度 CH1、CH2 和 CH3 区域返回 `eu`。`residues` 将原链的 `chain_position` 映射到 EU 位点，`substitutions` 记录两套坐标、参考和实际残基。IgG1、IgG2、IgG4 的已识别铰链也可编号，包括 IgG4 的 EU 228。无歧义的 IgG1、IgG1(REM)、IgG4 及 κ/λ 来源会写入域级 AbML 参考声明。编号以 HMM 命中的参考区间为锚，插入和有歧义的比对位置保留原序列并计入 `unnumbered`，延伸的 CH3 短尾留在 `ASEQ`。仅在两端均有稳定编号且所有最优比对均支持时，`deletions` 报告内部缺失。IgG3 长铰链、IgG1(REM) 之外的其他同种异型和 EU 插入编号仍待扩展。[人 IgG EU 编号对照表](https://www.imgt.org/IMGTScientificChart/Numbering/Hu_IGHGnber.html)

新版参考包也返回 Cκ（P01834）的 EU 和 Cλ1（P0CG04）的 Kabat 坐标。Cλ1 沿用 `eu` 响应容器，但以 `coordinate_system: "Kabat"` 区分；对齐确认的 107A 表示为 `eu: 107, insertion: "A"`。不会从 λ2 参考猜测 λ1 的编号。

替换以 `reference` 指定的参考为准。默认配套 EU 包中的固定 P01857 模块可在不增加或替换 HMM 的情况下识别与 IgG1(REM) 兼容的序列。要求高置信且相邻的 IgG1 CH2–CH3，CH3 有足量定位残基并支持 EU E356/M358。库中其他 IgG 亚类的 CH3 若有实质竞争则不标 REM。若紧邻上游有 CH1（可隔一个 H），还必须支持 EU R214。支持时 API 以 `Y14737`（`IGHG1*03`）报告参考，同时保留 HMM 模型名与域边界，AbML 将 REM 写成域级参考声明。天然差异不再计为参考相对替换。缺失、单个位点或冲突不触发 REM 选择，且不推断样本基因型。

Library 的 24 条固定成熟链通过同一条 `POST /v1/annotate` 路径生成快照。默认模型准备完成后，运行下面命令可更新快照，追加 `--check` 可对完整输出做一致性比对。CI 的服务测试运行后一模式。 [序列来源、规则与测试](antibody-engineering-qa.md#library-固定参考序列)

```bash
.venv/bin/python scripts/generate-library-snapshots.py --models "$workdir/models"
```

近似参考并列时返回 `alternate_reference`，替换仍供复核，自动预设暂缓。已有明确位点规则覆盖 YTE、LS、LALA、LALAPG、RF、KIH-knob、KIH-hole、N297A 和 N297G。签名完整匹配时，AbML 输出对应符号、适用的 `MOD` 与编辑器可识别的 `NOTE`。同一域命中 LALAPG 时省去其子集 LALA 的重复标记。浏览器的注释备注也显示相对参考的替换。通用电荷预设仍由用户选择。

已在现有专利样本上核对纳武利尤单抗、帕博利珠单抗的 `S228P`，以及法瑞西单抗双重链的 LALAPG 和各自的 KIH 预设。启用编号后，域顺序回归维持 **7/7** 和 **8/9**。七个分子的序列保留与严格 AbML 往返通过。这个样本范围只支持针对上述已知位点的检查。[纳武利尤单抗文献](https://pubmed.ncbi.nlm.nih.gov/38925680/) · [帕博利珠单抗结构文献](https://pubmed.ncbi.nlm.nih.gov/26595420/) · [VEGF/ANG-2 双抗专利](https://patents.google.com/patent/EP2992012B1/en)

```bash
python3 -m unittest apps.sequence_service.test_eu_numbering apps.sequence_service.test_recognize -v
```

## 域编号与刷新

在 POSIX 环境安装 `requirements.txt` 中固定的 ANARCI，并让工作进程能通过 `PATH` 找到 HMMER 3.4 的 `hmmscan`。`MULTIAB_HMMSCAN` 只为结构域识别指定程序路径。服务对最终 VH、VL 和 VHH ASEQ 尝试生成 Kabat 和 IMGT，并保留插入码、工具版本和未编号的残基数。

VH/VHH 分类结合 HMM、IMGT 和融合拓扑。仅需复核的域在 `domain_annotations[]` 中附 `classification_review`，包含 `current`、`alternate` 和 `rule`。Batch 与 Editor 用同一条记录控制确认／切换操作。原始 HMM 置信度、可用位点与分类依据见链的域级证据。[分类规则与回归](antibody-engineering-qa.md#vhvhh-分类与复核)

全链响应在 `molecules[].domain_annotations` 返回各域的证据。每份 EU、Kabat 或 IMGT 映射都带有该域的 ASEQ 摘要。残基以一基 `domain_position` 记录。全链 EU 映射可附原始输入的 `chain_position`。依赖其他域的 EU 映射同时记录对应域 ID 和摘要。编号失败在该域的 `unavailable` 中说明，其他域仍可返回证据。

刷新使用同一 `POST /v1/annotate`，请求传 `format: "domain"`、`domain_id`、`domain_type` 和 `aseq`。需要链上下文时，`context.domains` 按物理链顺序提供各域的相同三项字段，含当前域一次。服务在 `domain_annotation` 返回新证据。会话 JSON 保存证据供离线恢复。[编号使用说明](antibody-engineering-qa.md#如何使用工程提示)

将 `MULTIAB_NUMBERING_TEST_MODELS` 指向新建的默认库，并用 `PYTHON_BIN` 选中已安装固定依赖的 Python，即可运行发布库回归。

```bash
MULTIAB_NUMBERING_TEST_MODELS="$workdir/antibody-models" PYTHON_BIN=.venv/bin/python sh scripts/test-sequence-service.sh -v
```

## Mock 验收

`python3 -m apps.sequence_service.mock_acceptance` 用 HMMER 创建临时合成模型，再用 `ID,Chain,Sequence,Domains` CSV 运行真实扫描及计分。夹具包括一条双链记录和一条未识别记录；结果为链级 **3/3**、分子级 **2/2**。模型由夹具序列本身构建，计分仅用于检查流程和预期结果，不代表真实准确率。可用 `--output <新目录>` 保留 CSV、模型、映射和响应 JSON。

运行 `node scripts/verify-editor-import-browser.mjs` 可用合成 FASTA 和模拟响应验证 Editor 界面。它同时检查逐链输入与 FASTA 提交一致、异常保留原文档、加载和撤销。

### 真实 HTTP 联调（仍使用合成数据）

使用项目预览配置启动 `multiab-web` 和 `multiab-sequence-mock`。后者在 `127.0.0.1:8001` 启动真实 FastAPI，以临时合成 HMM 库为输入，退出时清理临时文件。普通终端也可用 `.venv/bin/python -m apps.sequence_service.mock_acceptance --serve 8001` 启动。已安装服务依赖并设置 `CHROMIUM_BIN` 后，在项目根目录运行：

```bash
PYTHON_BIN=.venv/bin/python MULTIAB_SEQUENCE_TEST_URL=http://127.0.0.1:8001/v1/annotate node scripts/verify-editor-import-browser.mjs
```

验收覆盖 CSV 和 FASTA 的真实 HTTP 响应、非法序列和格式的 422 响应、CORS 预检、通过 Editor 上传多链 FASTA 及打开返回的单分子 AbML。以相同服务变量运行 `node scripts/verify-batch-browser.mjs`，检查 Batch 从交错的链行恢复两个分子，显示服务拒绝的输入，打开可编辑的 AbML，并输出带 ASEQ 和复核提示的结果 CSV 与分子 PDF。

## 已验证及缺口

- `python3 -m unittest apps.sequence_service.test_recognize -v`：输入校验、同序列分组、重叠提示、区间和置信字段、真值计分，以及真实 HMMER 对合成测试夹具的本地扫描均通过。
- `--extended-refs` 增加 IgG2、IgG3、λ1 和 IgM CH1–CH4。`--broad-refs` 增加 λ2 和用三条公开结构参考构建的 VHH 模型。[模型构建与复跑](stage-5-patent-benchmark.md#首组冻结全链真值集v1)
- `python3 -m apps.sequence_service.benchmark <truth.csv>` 接受 `ID,Chain,Sequence,Domains` 格式的本地真值。默认每批扫描 64 条链，并在合并后按分子计分。`--details` 输出差异。`--annotations <truth.json>` 按分子 ID 索引，`boundaries` 按链名提供与 `Domains` 对齐的一基闭区间，`null` 表示未标注。`fab_pairs` 和 `common_light_pairs` 使用 `[重链, 轻链]`，`fc_pairs` 使用无序的两条重链，`split_groups` 按链列出每组的两个一基闭区间。`eu_positions` 按链提供原链坐标与 EU 编号，`eu_changes` 按链提供参考相对变化。边界只比较域顺序匹配的链。结果记录真值和模型的 SHA-256。
- 历史 v2 独立评估在首次扫描前冻结 33 个分子、74 条不同全链，严格域顺序命中 59 条链和 22 个分子。它与此前真值无相同分子 ID 或完全相同的全链，仍可能含相似序列。[首次评估与覆盖范围](stage-5-patent-benchmark.md#独立全链评估-v2)
- MGD21 已按公开结构坐标通过回归。浏览器通过本机 HMMER 服务导入，Editor 用两段共用的 ASEQ 和中间的 X 区还原全部 360 个残基。含未建模插入区的未知短片段仍待独立验证。[首次结果、真值与回归](stage-5-patent-benchmark.md#公开拆分域阳性mgd21)

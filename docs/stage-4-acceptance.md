# 阶段 4：批量功能验收

- 浏览器打开 **Batch**，导入 UTF-8 CSV、TSV 或 XLSX（读取首个工作表，首行作为列名），确认列映射并点击 **Render rows**。每页 20 行；行级编辑和画布固定位置随行保留，直到换文件或改变列映射。画布和数据在本地处理，未上传。
- **Download batch PDF** 直接下载矢量 PDF，只有出现标准 PDF 字体无法显示的字符（如中文）时才下载并嵌入字体；纯英文表格不会请求字体。相同构型在不同 ID 行之间复用渲染缓存（[字体判定回归](../apps/web/src/pdf-fonts.test.ts) · [缓存键回归](../apps/web/src/batch-pdf.test.ts)）。总览链接指向各行详情，长原文可续页。CLI 通过 Chromium 生成同样顺序的报告，使用系统字体；很长的序列在详情页自然续页，不缩小字号。`--id-column` 或 `--abml-column` 找不到表头时会列出可用列名。
- 浏览器验收：自动和手动映射、TSV 和 XLSX 导入、逐行编辑回写、CSV 实际下载、SVG/PNG ZIP 完整性，以及三条混合记录生成的五页 PDF。macOS PDFKit 验证中文 ID 按原顺序可提取、错误行留页、原文在对应页且目录链接指向各行。Debian 12 容器用 Poppler 22.12.0 运行 CI 的同一脚本，确认五页、中文 ID 顺序、AbML 和错误详情。
- 1,000 条有效 IgG CSV 本机 Chromium 确认渲染完成，换页后 20 行有效且各有缩略图。最终本机复测中，预览耗时 115 ms，采样最大帧间隔 17 ms。直接下载的 PDF 共 1,043 页，耗时 4.2 秒，约 3.23 MB。
- 命令行先 `npm run build`，再 `npm run multiab -- render input.csv -o out.pdf`；CLI 也支持 TSV 和 XLSX，XLSX 读取首个工作表。无自动匹配时可以给 `--id-column HEADER --abml-column HEADER`。支持 `CHROMIUM_BIN`。输出存在时不会覆盖。参数、列名、输入和输出路径的报错见 [CLI 回归测试](../bin/multiab.test.ts)。

复验：在浏览器预览服务启动后，设置 `CHROMIUM_BIN` 并运行 `node scripts/verify-batch-browser.mjs`。设置 `MULTIAB_TEST_PDF` 可保留浏览器生成的 PDF；macOS 上用 `swift scripts/verify-batch-pdf.swift <pdf>` 核对固定三行样例。设置 `MULTIAB_TEST_LARGE_PDF=1` 可同时检查 1,000 行直接下载。

# 阶段 4：批量功能验收

- 浏览器打开 **Batch**，导入 UTF-8 CSV 或 TSV，确认列映射并点击 **Render rows**。每页 20 行；行级编辑和画布固定位置随行保留，直到换文件或改变列映射。画布和数据在本地处理，未上传。
- **Print batch PDF** 打开系统打印，选择「保存为 PDF」。Chromium 使用系统字体并嵌入用到的字形；运行机需要有覆盖目标字符的系统字体。浏览器和 CLI 使用同一份打印模板。极长的原文在单页约束下会缩字号，保留源文件用于复核。
- 浏览器验收：自动和手动映射、TSV 导入、逐行编辑回写、CSV 实际下载、SVG/PNG ZIP 完整性，以及三条混合记录生成的五页 PDF。macOS PDFKit 验证中文 ID 按原顺序可提取、错误行留页、原文在对应页且目录链接指向各行。
- 1,000 条有效 IgG CSV 本机 Chromium 确认渲染完成，换页后 20 行有效且各有缩略图。最后一次复测从点击到完成 112 ms；采样最大帧间隔 16 ms。这里测试的是导入后的渲染与预览，不是 1,000 页 PDF 打印耗时。
- 命令行先 `npm run build`，再 `npm run multiab -- render input.csv -o out.pdf`；无自动匹配时可以给 `--id-column HEADER --abml-column HEADER`。支持 `CHROMIUM_BIN`。输出存在时不会覆盖。

复验：在浏览器预览服务启动后，设置 `CHROMIUM_BIN` 并运行 `node scripts/verify-batch-browser.mjs`。设置 `MULTIAB_TEST_PDF` 可保留浏览器生成的 PDF；macOS 上用 `swift scripts/verify-batch-pdf.swift <pdf>` 核对固定三行样例。浏览器脚本调用同一打印文档，不自动操作系统打印对话框。

# 阶段 3：交互编辑器验收

- 编辑器提供实时 AbML 画布、语法错误位置、最近有效画布、撤销与重做、构型库、域编辑、配对、链复制、域内插入、序列字段、本地存储、拖动固定、平移缩放和明暗主题。
- Fc 预设通过合法的 `MOD` 与 `NOTE` 序列化。`NOTE` 内的 `@MultiAb:` 标记用于区分预设负责的字段和手工字段。
- 在本机启动应用后运行 `CHROMIUM_BIN=/path/to/chromium node scripts/verify-editor-browser.mjs`。也可用 `MULTIAB_TEST_URL` 指定本机预览地址。脚本用独立临时浏览器配置。
- Chromium 实测：错误时保留上一有效画布；撤销与重做；用检查器完成含 KIH、YTE、LALAPG、RF 的双特异结构；移除一个预设或注释保留其他条目；实际下载 SVG 和 PNG；用同一打印文档生成并核验单页 PDF。
- PDF 用浏览器的「保存为 PDF」保留矢量图和本地字形，目前未引入外部 PDF 库。没有验证其他浏览器的系统打印对话框。
- 阶段验收时，本地 Code Engine CI 门禁、`code-engine verify test` 及 31 条构型的语料测试通过；这些开发改动未提交，未跑远端 CI。

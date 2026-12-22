---
layout: home

hero:
  name: MultiAb Toolkit
  text: 面向多特异性抗体工程的设计与序列工作台
  tagline: 本地离线工作台：从多链序列自动识别结构域、配对与 EU / Kabat / IMGT 编号，在同一界面完成 Fc / CrossMab 工程编辑、审查与批量处理。
  image:
    src: /hero-antibody.svg
    alt: Ivonescimab（PD-1 × VEGF-A）双特异性 IgG1-scFv 构型示意图
  actions:
    - theme: brand
      text: 5 分钟快速上手
      link: /zh/quickstart
    - theme: alt
      text: 典型工作流与常见问题
      link: /zh/guide/workflow-and-faq
    - theme: alt
      text: AbML 1.3 语法速查
      link: /zh/abml/grammar

features:
  - title: 画布与源码双向编辑
    details: 42 个内置构型（24 张卡）和 9 个带公开来源的参考抗体；画布与 AbML 源码双向同步，支持复制完整构型图或无文字构型草图，并导出逐链序列 PDF。
    link: /zh/guide/editor
  - title: 序列导入与自动编号
    details: 粘贴或上传多链 FASTA，自动识别结构域、配对与二硫键，给出 EU / Kabat / IMGT 编号；序列在本机处理，不上传外网。
    link: /zh/guide/sequences-and-engineering
  - title: Fc / CrossMab 工程与审查
    details: 一键应用 KiH、LALAPG、YTE 等 Fc 突变和 CrossMab 交换；序列抽屉高亮警告级审查，批量诊断保留全量工程规则提示（只提示，不拦截）。
    link: /zh/science/engineering-rules
  - title: 组装、合集与命令行
    details: 在组装页将结合单元批量装入兼容构型，或在合集页解析 CSV / XLSX 与多 FASTA；支持导出唯一链 FASTA、序列 PDF（ZIP）与汇总 Excel（.xlsx），亦可用 CLI 批量生成 PDF。
    link: /zh/guide/batch-and-cli
---

## 文档内演练场：先看看 AbML 长什么样

> [!NOTE]
> 这里只是文档页面里的**语法渲染演示**，用来熟悉 AbML。序列导入、自动编号、工程审查和批量导出需要在本机运行完整工作台，参见 [5 分钟快速上手](/zh/quickstart)。

切换预设构型，点击 **标准 AbML / 最简 AbML** 对比源码写法，或点击 **试改 AbML** 直接修改源码，实时查看校验与渲染：

在**最简 AbML** 源码框任意位置粘贴，可替换当前示例并切回**标准 AbML**。输入有误时保留上次有效图，可修改源码或点击**重置**。

<AbmlPreview
  title="AbML 1.3 演练场"
  :playground="true"
/>

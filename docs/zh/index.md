---
layout: home

hero:
  name: MultiAb Toolkit
  text: 多特异性抗体设计、序列注释与构型文档
  tagline: 基于真实 AbML 1.3 语法、离线 HMMER + ANARCI 编号绑定、Fc / CrossMab 工程审查与批量出图工作台。
  image:
    src: /hero-antibody.svg
    alt: MultiAb Toolkit 双特异性 CrossMab 构型示意图
  actions:
    - theme: brand
      text: 5 分钟快速上手
      link: /zh/quickstart
    - theme: alt
      text: 抗体科学规则
      link: /zh/science/references-and-numbering
    - theme: alt
      text: AbML 1.3 规范
      link: /zh/abml/grammar

features:
  - title: 可视化编辑器与 34 套内置构型
    details: 双向同步的 SVG 构型画布与 AbML 1.3 源码区，内置 34 个离线模板（常规、1+1、2+1、1+1+1、2+2、常用元件）与 9 个可溯源参考分子。
    link: /zh/guide/editor
  - title: 离线序列注释与编号绑定
    details: 本地 FastAPI + HMMER 3.4 + ANARCI 服务完成域识别与 EU / Kabat / IMGT 编号，通过 SHA-256 指纹实现四态校验，纯画布编辑零网络请求。
    link: /zh/science/references-and-numbering
  - title: Fc / CrossMab / VHH 工程审查
    details: 内置 44+4 项 Fc 突变与二硫键预设目录、CrossMab 上铰链转移边界校验、VH/VHH 分类决策树，以及只提示不拦截的生物学工程审查。
    link: /zh/science/engineering-rules
  - title: 批量工作台、CLI 与 HTTP API
    details: 支持 CSV/TSV/XLSX 与多 FASTA 批量处理，导出逐链序列 PDF、汇总 PDF、PNG ZIP 与 Session JSON v1，并提供独立 CLI 与本地 HTTP API。
    link: /zh/guide/batch-and-cli
---

## 在线 AbML 1.3 构型演练场

无需启动本地服务，直接切换真实预设构型、对比 **Standard / Mini** 视图，或点击 **试改 AbML** 实时校验语法与 SVG 渲染（由仓库核心库 `@multiab/core` 驱动）：

<AbmlPreview
  title="AbML 1.3 实时演练场"
  :playground="true"
/>

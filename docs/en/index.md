---
layout: home

hero:
  name: MultiAb Toolkit
  text: Multispecific Antibody Design, Annotation & Schematic Docs
  tagline: True AbML 1.3 grammar, offline HMMER + ANARCI numbering binding, Fc / CrossMab engineering review, and batch workflows.
  image:
    src: /hero-antibody.svg
    alt: MultiAb Toolkit Bispecific CrossMab Schematic
  actions:
    - theme: brand
      text: 5-Minute Quickstart
      link: /quickstart
    - theme: alt
      text: Antibody Science Rules
      link: /science/references-and-numbering
    - theme: alt
      text: AbML 1.3 Grammar
      link: /abml/grammar

features:
  - title: Visual Editor & 34 Offline Topologies
    details: Two-way synchronized SVG canvas and AbML 1.3 editor, 34 offline Library templates (Core, 1+1, 2+1, 1+1+1, 2+2, Building Blocks) and 9 sourced Gallery molecules.
    link: /guide/editor
  - title: Offline Sequence Annotation & Numbering
    details: Local FastAPI + HMMER 3.4 + ANARCI service for domain recognition and EU / Kabat / IMGT numbering with SHA-256 four-state binding and zero-network canvas edits.
    link: /science/references-and-numbering
  - title: Fc / CrossMab / VHH Engineering Review
    details: 44+4 curated Fc & disulfide presets, CrossMab upper-hinge transfer boundary checks, VH/VHH decision tree, and non-blocking engineering review notices.
    link: /science/engineering-rules
  - title: Batch Workbench, CLI & HTTP API
    details: Process CSV/TSV/XLSX tables and multi-FASTA files, export per-chain PDFs, summary PDFs, PNG ZIPs, and Session JSON v1, plus standalone CLI and local HTTP API.
    link: /guide/batch-and-cli
---

## Live AbML 1.3 Schematic Playground

Switch real canonical presets, compare **Standard / Mini** views, or click **Edit AbML** to test real-time syntax validation and SVG rendering directly in your browser (powered by `@multiab/core`):

<AbmlPreview
  title="AbML 1.3 Live Playground"
  :playground="true"
/>

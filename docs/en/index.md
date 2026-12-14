---
layout: home

hero:
  name: MultiAb Toolkit
  text: Turn multispecific antibody sequences into presentation-ready schematics
  tagline: A local, offline workbench. Import heavy and light chains, get domains and numbering annotated automatically, then export diagrams (PNG), per-chain sequence PDFs and batch reports.
  image:
    src: /hero-antibody.svg
    alt: MultiAb Toolkit bispecific CrossMab schematic
  actions:
    - theme: brand
      text: 5-Minute Quickstart
      link: /quickstart
    - theme: alt
      text: Workflow & FAQ
      link: /guide/workflow-and-faq
    - theme: alt
      text: AbML 1.3 Cheat Sheet
      link: /abml/grammar

features:
  - title: Canvas and source, edited both ways
    details: 34 built-in topology templates and 9 sourced reference antibodies. Editing the canvas edits the AbML source and vice versa; export PNG straight into slides.
    link: /guide/editor
  - title: Sequence import with automatic numbering
    details: Paste or upload multi-chain FASTA to get domains, pairing, disulfides and EU / Kabat / IMGT numbering. Sequences are processed on your machine and never leave it.
    link: /guide/sequences-and-engineering
  - title: Fc / CrossMab engineering and review
    details: Apply KiH, LALAPG, YTE and other Fc mutations or CrossMab swaps in one click, with advisory notes on Protein A, FcRn and effector function (advice only, never blocking).
    link: /science/engineering-rules
  - title: Batch rendering and CLI
    details: Import CSV / XLSX or several FASTA files and export diagram PNGs, per-molecule PDFs and a summary PDF. A command-line tool is available for scripts.
    link: /guide/batch-and-cli
---

## In-page playground: see what AbML looks like

> [!NOTE]
> This is only a **syntax rendering demo** embedded in the docs. Sequence import, automatic numbering, engineering review and batch export need the full workbench running on your machine; see the [5-Minute Quickstart](/quickstart).

Switch between preset topologies, compare **Standard / Mini** views, or click **Edit AbML** to change the source and see live validation and rendering:

<AbmlPreview
  title="AbML 1.3 Playground"
  :playground="true"
/>

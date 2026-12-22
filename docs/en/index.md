---
layout: home

hero:
  name: MultiAb Toolkit
  text: A local workbench for multispecific antibody engineering
  tagline: Runs offline on your machine. Recognize domains, pairing and EU / Kabat / IMGT numbering from multi-chain sequences, then edit, review and batch-process Fc / CrossMab designs in one place.
  image:
    src: /hero-antibody.svg
    alt: Ivonescimab (PD-1 × VEGF-A) bispecific IgG1-scFv schematic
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
    details: 42 built-in topologies (24 cards) and 9 sourced reference antibodies. Canvas and AbML source stay in sync both ways; copy full diagrams or label-free format sketches, and export per-chain sequence PDFs.
    link: /guide/editor
  - title: Sequence import with automatic numbering
    details: Paste or upload multi-chain FASTA to get domains, pairing, disulfides and EU / Kabat / IMGT numbering. Sequences are processed on your machine and never leave it.
    link: /guide/sequences-and-engineering
  - title: Fc / CrossMab engineering and review
    details: Apply KiH, LALAPG, YTE and other Fc mutations or CrossMab swaps in one click, with warning-level review in Sequences and full engineering diagnostics (advice only, never blocking).
    link: /science/engineering-rules
  - title: Assemble, Collection and CLI
    details: Combine binding units across compatible formats in Assemble, or parse CSV / XLSX and multi-FASTA batches in Collection. Export unique-chain FASTA, Combined sequence PDF and Summary Excel (.xlsx), or batch-render PDFs via CLI.
    link: /guide/batch-and-cli
---

## In-page playground: see what AbML looks like

> [!NOTE]
> This is only a **syntax rendering demo** embedded in the docs. Sequence import, automatic numbering, engineering review and batch export need the full workbench running on your machine; see the [5-Minute Quickstart](/quickstart).

Switch between preset topologies, click **Standard / Mini** to compare the two source forms, or click **Edit AbML** to change the source and see live validation and rendering:

Paste anywhere in **Mini** to replace this example and open **Standard**. Invalid input keeps the last valid diagram. Correct the text or click **Reset**.

<AbmlPreview
  title="AbML 1.3 Playground"
  :playground="true"
/>

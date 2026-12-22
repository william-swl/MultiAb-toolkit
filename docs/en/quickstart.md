# 5-Minute Quickstart

MultiAb Toolkit is a workbench that **runs on your own machine**: download the code, install the dependencies, and open `http://127.0.0.1:8274/` in your browser. Sequences are only sent to a service on your own computer, and no internet connection is needed to use it.

This page covers install → load a bispecific → read AbML → export a picture. If you already have it installed, jump to [Step 2](#step-2-load-a-molecule-and-export-a-picture).

## Step 1: Install and start

### 1.1 Prerequisites

| Dependency | Version | macOS | Linux (Debian / Ubuntu) | Windows |
| --- | --- | --- | --- | --- |
| Git | any | `xcode-select --install` | `sudo apt install git` | install inside WSL2 |
| Node.js + npm | 26.6.0 / 11.18.0 | use [nvm](https://github.com/nvm-sh/nvm), see below | same | nvm inside WSL2 |
| just | a recent release with `[parallel]` support | `brew install just` | see the [just install docs](https://github.com/casey/just#installation) | install inside WSL2 |
| Python | 3.12 | `brew install python@3.12` | `sudo apt install python3.12 python3.12-venv` | install inside WSL2 |
| HMMER | 3.4 | `brew install hmmer` | `sudo apt install hmmer` (check it is 3.4; otherwise `conda install -c bioconda hmmer`) | install inside WSL2 |

> [!NOTE]
> **Windows users**: install [WSL2](https://learn.microsoft.com/windows/wsl/install) first and run every step below in the WSL2 Ubuntu terminal. You can still open `http://127.0.0.1:8274/` in Chrome or Edge on Windows.

The Node version is pinned by `.nvmrc` in the repository root, so nvm switches to it with one command:

```bash
nvm install   # run inside the project directory; reads .nvmrc
```

### 1.2 Get the code and start

```bash
git clone https://github.com/william-swl/MultiAb-toolkit.git
cd MultiAb-toolkit
just setup   # first run only: installs frontend and Python sequence-service dependencies (needs internet, once)
just start   # starts the workbench
```

Open [http://127.0.0.1:8274/](http://127.0.0.1:8274/). From then on, just run `just start` in the project directory. The reference library (about 2.2 MB) ships with the code, so no network is needed during use.

If `hmmscan` is not found or the port is taken, see the [FAQ](/guide/workflow-and-faq#faq).

## Step 2: Load a molecule and export a picture

<AnnotatedShot
  src="/screenshots/en/editor-overview.png"
  alt="MultiAb Toolkit editor (Faricimab as the example)"
  caption="The editor: chain outline and AbML source on the left, canvas with format sketch in the middle, Info and Modification on the right"
  :pins="[
    { n: 1, x: 10, y: 28, label: 'Left: chain outline and AbML source; Library and Gallery are the tabs at the top' },
    { n: 2, x: 48, y: 42, label: 'Center canvas: click a domain to select it, drag to reposition; floating Format sketch at bottom right' },
    { n: 3, x: 87, y: 30, label: 'Right: Info (summary, antigen names) and Modification (Fc mutations, CrossMab swaps)' },
    { n: 4, x: 28, y: 97, label: 'Bottom: Sequences drawer and Add domains' }
  ]"
/>

1. Open the **Gallery** tab on the left and pick **Faricimab** (a CrossMab bispecific). Its topology appears on the canvas immediately.
2. Click **Copy diagram image** in the canvas toolbar for a labeled PNG schematic, or click the bottom-right **Format sketch** preview (or its toolbar icon) to copy a transparent, label-free PNG.
3. Click **Sequences** at the bottom to open the sequence drawer, inspect each chain's sequence, CDR shading and numbering, and click **Download PDF** for a per-chain sequence PDF.

That is the shortest complete loop. To import your own sequences, see the [workflow](/guide/workflow-and-faq).

## Step 3: Read AbML (the text form of a topology)

The source on the left of the editor is written in **AbML**: physical chains are separated by `|`, and domains within a chain are joined by `-`. We start from the simplest case.

### 3.1 Minimal IgG1: domain order only

One heavy chain `VH-CH1-H-CH2-CH3` and one light chain `VL-CL`:

<AbmlPreview
  title="Minimal IgG1 (one heavy + one light chain)"
  code="VH-CH1-H-CH2-CH3|VL-CL"
/>

### 3.2 Add pairing: a full symmetric IgG1

The numbers in parentheses say who pairs with whom (`(own id:partner id)`), `{n}` is the number of interchain disulfides, and `.a` is antigen specificity a:

<AbmlPreview
  title="Symmetric IgG1 (two heavy + two light chains)"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:13)-CH1(9:14)-H(10:14,3){1,2}-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9,10){0,1}"
/>

### 3.3 Layer on modifications: KiH CrossMab

Add a second specificity `.b`, the Knob-into-Hole markers `>` / `@`, and `[MOD:…]` annotations and you get a real bispecific (click **Edit AbML** to change it and see the result live):

<AbmlPreview
  title="IgG1 KiH CrossMab (CH1–CL)"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:12){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:13)-CL(9:15){1}-H(10:3){2}[LENGTH:11]-CH2(11)-CH3@*(12:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.b(13:8)-L(14)[LENGTH:2]-CH1(15:9){1}"
/>

In daily use you will rarely type AbML by hand: load from a template or sequences and edit with the canvas and the Modification panel. When you need exact syntax, see the [AbML cheat sheet](/abml/grammar).

## Next

- Have a pair of bispecific sequences? → [Workflow & FAQ](/guide/workflow-and-faq)
- Learn the interface and shortcuts → [Editor & Workbench](/guide/editor)
- Fc mutations, CrossMab swaps and review → [Sequences & Engineering](/guide/sequences-and-engineering)
- Many molecules at once → [Assemble, Collection, CLI & Sessions](/guide/batch-and-cli)

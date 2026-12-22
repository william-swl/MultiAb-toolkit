# Workflow & FAQ

## Typical workflow: from bispecific FASTA to an engineered design and per-chain PDF

**Scenario**: you have four sequences of a bispecific antibody (heavy chain A, light chain A, heavy chain B, light chain B). You want to add KiH and LALAPG and finish with a checked schematic, an engineering review and a per-chain sequence PDF.

> [!TIP]
> Make sure the workbench is running (`just start`). The language switch **EN / 中文** is at the top right. Not installed yet? See the [Quickstart](/quickstart).

### 1. Prepare the FASTA

Prepare one FASTA file where **each record is one physical chain**. A full IgG-like molecule has two heavy and two light chains, and identical chains are each written once per copy. Example (sequences truncated):

```text
>HC_A
EVQLVESGGGLVQPGGSLRLSCAAS...
>LC_A
DIQMTQSPSSLSASVGDRVTITC...
>HC_B
QVQLVQSGAEVKKPGASVKVSCKAS...
>LC_B
EIVLTQSPGTLSLSPGERATLSC...
```

### 2. Import and annotate

1. Click **Start from sequences** in the canvas toolbar.
2. Paste the sequences or upload the FASTA file.
3. Click **Annotate sequences**. The workbench identifies domains, infers heavy/light pairing and disulfides, and assigns EU / Kabat / IMGT numbering, all on your machine.

### 3. Handle import warnings

Yellow notes in the import preview do not stop you from continuing, but read each of them:

| Note | Meaning | What to do |
| --- | --- | --- |
| Possible signal peptide | The chain's N-terminus looks like a secretion signal | The workbench never trims it automatically. If you want the mature chain, remove it from the FASTA and re-import |
| VH / VHH needs review | The variable domain could be either VH or VHH | Confirm or switch according to the real molecule; identical copies can be handled at once |
| Unrecognized segment / `X` | A stretch matched no known domain | Check the sequence; if it is correct you can keep it and it is shown as an unrecognized region |
| Competing pairings | One light chain could pair with more than one heavy chain | Look at the evidence in the preview and confirm per design intent; see CrossMab below |
| Ambiguous residues (B/Z/J/U/O/X) | The sequence contains uncertain amino acids | You are reminded when exporting FASTA; complete them first if you can |

When everything looks right, click **Load into Editor**.

### 4. Add KiH and LALAPG

1. In the **Modification** tab on the right, expand **KiH / Heterodimerization**, choose **KiH**, and assign knob and hole to the two heavy chains. Before applying you can expand the per-chain residue preview, and use **Swap applied chains** afterwards if you need to exchange knob and hole.
2. Expand **Effector function** and apply **LALAPG** to the CH2 of both heavy chains.
3. The workbench asks for confirmation before actions such as breaking an existing disulfide or overwriting non-reference residues. If you slip, `Cmd/Ctrl + Z` undoes the whole operation.

### 5. Name the antigens

In **Info → Specificity & Antigens** on the right, type an antigen name for `.a` and `.b`. The specificity switch in the canvas toolbar toggles between `.a / .b` and antigen names.

### 6. Check the engineering review

Click **Sequences** at the bottom to open the sequence drawer. Whenever warning-level items exist (such as asymmetric effector/FcRn designs, conflicting platforms, unpaired cysteines, or unstabilized IgG4 S228), an **Engineering review** block appears at the top with source links. When there are no warnings, the block stays hidden to keep the drawer uncluttered. Reviews are advisory and never block export; judge them against your design goals.

A green dot and **Modified** on a domain button in the sequence drawer means that domain has changed since it was loaded, which helps you check what you edited.

### 7. Export

| Goal | How |
| --- | --- |
| Labeled schematic (PNG) | Click **Copy diagram image** in the canvas toolbar to copy it to the clipboard |
| Clean format sketch (transparent PNG) | Click the bottom-right **Format sketch** preview or **Copy format sketch** in the canvas toolbar |
| Per-chain PDF | **Download PDF** in the sequence drawer (diagram, full-length and per-domain sequences, CDR and mutation marks) |
| Sequence file | **Download FASTA** in the sequence drawer |
| Save progress | Open the **Session** menu in the top bar and click **Export session** (`<name>-session.json`, default `multiab-session.json`, v3 global session); restore it later via **Session → Import session** |

## FAQ

### Install and start

**`just setup` says `hmmscan` is not found**
Install HMMER 3.4 first (macOS: `brew install hmmer`), confirm `hmmscan -h` runs, then rerun `just setup`. If `hmmscan` is not on `PATH`, set the `MULTIAB_HMMSCAN` environment variable to its full path.

**`just setup` says Python 3.12 is required**
Install Python 3.12 and, if needed, point the `PYTHON312` environment variable at it. If an old `.venv` already exists in the project directory, move it aside as the message instructs and rerun.

**ANARCI errors, or annotation fails or is slow**
`just setup` ends with a self-test of the real ANARCI. Check whether it passed; a failure usually means the Python dependencies did not install completely, so rerun `just setup` and keep the full log. `just check` confirms the sequence service is responding.

**Port 8274 is in use**
Usually an earlier `just start` is still running. Run `lsof -i :8274` to find the process and stop it (if it is an earlier MultiAb service, press `Ctrl+C` in its terminal), then `just start` again.

**The page opens but sequence import cannot reach the service**
Confirm `just start` is still running and verify with `just check`. If you changed the "Sequence service URL" in the settings, restore the default `http://127.0.0.1:8274`.

### Using the workbench

**Copying the diagram fails with "the browser blocked copying"**
The browser needs clipboard permission. Allow the clipboard in the site settings next to the address bar, or retry in a recent Chrome / Edge / Safari.

**Numbering shows `stale`**
The domain's sequence was edited after import, so the earlier numbering no longer applies. Select the domain and click **Re-annotate** under **Info → Domain** to refresh just that domain.

**Variable domains contain `X` after loading**
Topologies loaded from the Library use `X` as a placeholder for the three CDRs. Replace them with real sequences in the sequence drawer, or use **Start from sequences** to import your own. If `X` remains when you export FASTA, the workbench asks you to confirm.

**The pairing is not what I expected**
First check that the FASTA has no signal peptide or extra tag, then look at the pairing evidence in the import preview. The CH1–CL crossed arm of a CrossMab is recognised as a crossed pairing, which is expected.

**The engineering review shows warnings. Must I fix them?**
No. The review is advisory and never blocks export; judge it against the molecule's design goal. The basis for each rule is in [Engineering Rules](/science/engineering-rules).

### Data and privacy

**Are my sequences uploaded?**
By default they only go to the sequence service on `127.0.0.1:8274` on your own machine, never to the internet. They go elsewhere only if you manually change the "Sequence service URL" to another address.

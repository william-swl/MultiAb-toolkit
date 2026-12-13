"""Build the patent benchmark's local HMM library from pinned public references."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from collections.abc import Iterator
from pathlib import Path

Reference = tuple[str, str, tuple[tuple[str, int, int], ...]]


ANARCI_SHA256 = '60051f5a838704eb97fe39488f23894aa335ddadd24ad72b241f6e1cea6829ee'
VARIABLE_PROFILES = {'human_H': 'VH', 'human_K': 'VL', 'human_L': 'VL'}
# UniProt feature coordinates are one-based and inclusive.
CONSTANT_REFERENCES = (
    ('P01857', 'e5e56376e328215ccbc6cc341e9cfa37094255c510ab2348dd26ae2b458afc51',
     (('CH1', 1, 98), ('CH2', 115, 224), ('CH3', 225, 328))),
    ('P01861', '9273cdd5aec0717104633236526d201463a6376cecc9626845bde5e71e9f3e57',
     (('CH1', 1, 98), ('CH2', 112, 220), ('CH3', 221, 325))),
    ('P01834', 'd591c34db571eedb43a8703ef3c4eec2b68b12c0a614bbc8f8a8e7d42febb272',
     (('CL', 1, 107),)),
)


# Match the IgG1 module landmarks at the start of CH2 and CH3. For IgM,
# use the UniProt CH1–CH4 intervals and leave the secretory tail outside CH4.
LAMBDA1_REFERENCE = ('P0CG04', 'bd20a21a242db2b85bd3d1e9eb7985db8c6763865253e5695380047d04279dca',
                     (('CL', 1, 106),))
LAMBDA2_REFERENCE = ('P0DOY2', 'c8527780068ed3a3d76646e2b203350b3d44f755e1cc7838b676533db72bcc88',
                     (('CL', 1, 106),))
LAMBDA3_REFERENCE = ('P0DOY3', '0d50632346799b4c292bd08dd280e716cc170ffa9134dfe45804c2bd56fdd822',
                     (('CL', 1, 106),))
LAMBDA7_REFERENCE = ('A0M8Q6', '6e113c8a829ab540f7135d17c9fdafbd360eee0124daf9fceb3a6e174009452d',
                     (('CL', 1, 106),))
COVERAGES = ('default', 'original', 'extended', 'broad')
DEFAULT_CL_HELP = 'κ, λ1, λ2, λ3 and λ7 CL'
IMPORT_ONLY_REFERENCES = (
    ('P01859', 'f54c38491497f5445fc6e49cf190017d90473e81e1e6b461a10faddfb06d2c0c',
     (('CH1', 1, 98), ('CH2', 111, 220), ('CH3', 221, 324))),
    ('P01860', 'ad0c9ea7cd3c7b49cd12037a8fa8143f32344a481a4331c14730625d5041c818',
     (('CH1', 1, 98), ('CH2', 162, 271), ('CH3', 272, 375))),
)
DEFAULT_REFERENCES = (*CONSTANT_REFERENCES, LAMBDA1_REFERENCE, LAMBDA2_REFERENCE, LAMBDA3_REFERENCE, LAMBDA7_REFERENCE, *IMPORT_ONLY_REFERENCES)
EXTENDED_REFERENCES = (
    *IMPORT_ONLY_REFERENCES, LAMBDA1_REFERENCE,
    ('P01871', '2b13e604d6f174adae12877fe7d7f57d867860a3227319adae3cf359fbb73bd0',
     (('CH1', 1, 105), ('CH2', 106, 217), ('CH3', 218, 323), ('CH4', 324, 452))),
)
BROAD_REFERENCES = (LAMBDA2_REFERENCE, LAMBDA3_REFERENCE)
VHH_REFERENCES = (
    ('1MEL_1', '56a649a04633f89796f086ac9e45674bfefe0d6f4ab634ee6d7acada364f6096', 1, 133),
    ('3K1K_2', '646dbe655cf1c0fef1ac6b4e92aa6f17d659734c7f0439d65a11caf0f7719de9', 3, 117),
    ('4KRL_1', 'fb3c4a21b3ffdb78c0976334203c5dd1e3ca6bbe59d2dfab99a5b86c61e1fee2', 1, 124),
)


def vhh_alignment(directory, anarci_hmm, fasta, alignment):
    records = []
    for entity, digest, first, last in VHH_REFERENCES:
        entry = entity.partition('_')[0]
        for block in (directory / f'{entry}.fasta').read_text(encoding='ascii').split('>')[1:]:
            header, *lines = block.splitlines()
            if header.partition('|')[0] == entity:
                sequence = ''.join(lines)
                break
        else:
            raise ValueError(f'Missing reference entity {entity}.')
        if hashlib.sha256(sequence.encode('ascii')).hexdigest() != digest:
            raise ValueError(f'Unexpected reference sequence for {entity}.')
        records.append(f'>{entity}\n{sequence[first - 1:last]}\n')
    fasta.write_text(''.join(records), encoding='ascii')
    guide = fasta.with_suffix('.guide')
    guide.write_text(run('hmmfetch', anarci_hmm, 'alpaca_H'), encoding='ascii')
    run('hmmalign', '--trim', '-o', alignment, guide, fasta)


def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, text=True, timeout=60).stdout


def reference_inputs(coverage: str, uniprot_dir: Path, extended_dir: Path | None,
                     broad_dir: Path | None) -> Iterator[tuple[Path, tuple[Reference, ...]]]:
    if coverage not in COVERAGES:
        raise ValueError('Unsupported reference coverage.')
    yield uniprot_dir, DEFAULT_REFERENCES if coverage == 'default' else CONSTANT_REFERENCES
    if coverage in {'extended', 'broad'}:
        yield extended_dir or uniprot_dir, EXTENDED_REFERENCES
    if coverage == 'broad':
        yield broad_dir or uniprot_dir, BROAD_REFERENCES


def build(anarci_hmm: Path, uniprot_dir: Path, output: Path,
          extended_dir: Path | None = None, broad_dir: Path | None = None, *, coverage: str | None = None) -> None:
    if hashlib.sha256(anarci_hmm.read_bytes()).hexdigest() != ANARCI_SHA256:
        raise ValueError('Unexpected SHA-256 for ANARCI ALL.hmm.')
    # Older direct invocations used the presence of a directory flag as their coverage selector.
    coverage = coverage or ('broad' if broad_dir is not None else 'extended' if extended_dir is not None else 'default')
    profiles = VARIABLE_PROFILES.copy()
    references = [(directory, accession, digest, regions)
                  for directory, entries in reference_inputs(coverage, uniprot_dir, extended_dir, broad_dir)
                  for accession, digest, regions in entries]
    blocks = [run('hmmfetch', anarci_hmm, name) for name in profiles]
    eu_references = {}
    with tempfile.TemporaryDirectory(prefix='multiab-reference-build-') as temp:
        fasta = Path(temp) / 'reference.fasta'
        hmm = Path(temp) / 'reference.hmm'
        for directory, accession, digest, regions in references:
            record = json.loads((directory / f'{accession}.json').read_text(encoding='utf-8'))
            sequence = record['sequence']['value']
            if record['primaryAccession'] != accession or hashlib.sha256(sequence.encode('ascii')).hexdigest() != digest:
                raise ValueError(f'Unexpected reference sequence for {accession}.')
            for kind, first, last in regions:
                name = f'{accession}_{kind}'
                if name in profiles:
                    continue
                fragment = sequence[first - 1:last]
                if kind == 'CL' or accession in {'P01857', 'P01859', 'P01860', 'P01861'}:
                    eu_references[name] = fragment
                fasta.write_text(f'>{name}\n{fragment}\n', encoding='ascii')
                run('hmmbuild', '--cpu', '1', '--seed', '42', '-n', name, hmm, fasta)
                # Strip the build timestamp so identical profiles have identical digests.
                blocks.append(re.sub(r'^DATE[^\n]*\n', '', hmm.read_text(encoding='ascii'), flags=re.MULTILINE))
                profiles[name] = kind
        if coverage == 'broad':
            alignment = Path(temp) / 'vhh.sto'
            vhh_alignment(broad_dir or uniprot_dir, anarci_hmm, fasta, alignment)
            name = 'rcsb_camelid_VHH'
            run('hmmbuild', '--cpu', '1', '--seed', '42', '-n', name, hmm, alignment)
            blocks.append(re.sub(r'^DATE[^\n]*\n', '', hmm.read_text(encoding='ascii'), flags=re.MULTILINE))
            profiles[name] = 'VHH'
        output.mkdir()
        database = output / 'reference.hmm'
        database.write_text(''.join(blocks), encoding='ascii')
        run('hmmpress', database)
        (output / 'profiles.json').write_text(json.dumps(profiles, indent=2) + '\n', encoding='ascii')
        hmm_sha256 = hashlib.sha256(database.read_bytes()).hexdigest()
        eu_bundle = {'hmm_sha256': hmm_sha256, 'references': eu_references}
        (output / 'eu-references.json').write_text(json.dumps(eu_bundle, indent=2) + '\n', encoding='ascii')
        hmmer = re.search(r'HMMER ([\d.]+)', run('hmmpress', '-h'))
        manifest = {
            'coverage': coverage,
            'hmm_sha256': hmm_sha256,
            'anarci_hmm_sha256': ANARCI_SHA256,
            'hmmer_version': hmmer[1] if hmmer else None,
            'profiles': list(profiles),
        }
        (output / 'model-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='ascii')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('anarci_hmm', type=Path, help='Pinned ANARCI ALL.hmm')
    parser.add_argument('uniprot_dir', type=Path,
                        help='Directory with P01857, P01861 and P01834 JSON, plus P01859, P01860, P0CG04, P0DOY2, P0DOY3 and A0M8Q6 for default coverage')
    parser.add_argument('output', type=Path, help='New directory for the HMM database and profile map')
    parser.add_argument('--coverage', choices=COVERAGES,
                        help=f'Default: default ({DEFAULT_CL_HELP}); directory flags retain their historical selection')
    parser.add_argument('--extended-refs', type=Path, help='Directory with P01859, P01860, P0CG04 and P01871 JSON')
    parser.add_argument('--broad-refs', type=Path, help='Directory with pinned λ2 and λ3 UniProt JSON and RCSB FASTA files')
    args = parser.parse_args()
    try:
        build(args.anarci_hmm, args.uniprot_dir, args.output, args.extended_refs, args.broad_refs, coverage=args.coverage)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        parser.exit(1, f'Reference profile build failed: {error}\n')


if __name__ == '__main__':
    main()

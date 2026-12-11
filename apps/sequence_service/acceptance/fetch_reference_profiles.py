"""Fetch pinned public inputs and build a verified local HMM library."""

import argparse
import hashlib
import io
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from .build_reference_profiles import (
    BROAD_REFERENCES,
    CONSTANT_REFERENCES,
    COVERAGES,
    DEFAULT_CL_HELP,
    DEFAULT_REFERENCES,
    EXTENDED_REFERENCES,
    VHH_REFERENCES,
    build,
)

WHEEL_URL = ('https://files.pythonhosted.org/packages/1e/50/1345543216a281cab84030a73ee4918b87e7249679926392d8fa44cb9420/'
             'anarci-2026.2.13.2-py3-none-any.whl')
WHEEL_SHA256 = '8f88d49857abc2c5427c6cc903ebdac7b35e6636635eaa9d60bd8f0d4e7d14b7'
MAX_DOWNLOAD = 32 * 1024 * 1024


def download(url):
    with urllib.request.urlopen(url, timeout=30) as response:
        data = response.read(MAX_DOWNLOAD + 1)
    if len(data) > MAX_DOWNLOAD:
        raise ValueError(f'Reference download exceeds size limit: {url}')
    return data


def fetch_uniprot(directory, references):
    directory.mkdir()
    for accession, _, _ in references:
        url = f'https://rest.uniprot.org/uniprotkb/{accession}.json'
        (directory / f'{accession}.json').write_bytes(download(url))
    return directory


def fetch_and_build(output: Path, coverage: str = 'default') -> None:
    if output.exists():
        raise FileExistsError(output)
    if coverage not in COVERAGES:
        raise ValueError('Unsupported reference coverage.')
    with tempfile.TemporaryDirectory(prefix='multiab-references-', dir=output.parent) as folder:
        work = Path(folder)
        wheel = download(WHEEL_URL)
        if hashlib.sha256(wheel).hexdigest() != WHEEL_SHA256:
            raise ValueError('Unexpected SHA-256 for ANARCI wheel.')
        anarci = work / 'ALL.hmm'
        with zipfile.ZipFile(io.BytesIO(wheel)) as archive:
            anarci.write_bytes(archive.read('anarci/dat/HMMs/ALL.hmm'))
        constant = fetch_uniprot(work / 'constant', DEFAULT_REFERENCES if coverage == 'default' else CONSTANT_REFERENCES)
        extended = fetch_uniprot(work / 'extended', EXTENDED_REFERENCES) if coverage in {'extended', 'broad'} else None
        broad = None
        if coverage == 'broad':
            broad = fetch_uniprot(work / 'broad', BROAD_REFERENCES)
            for entity, _, _, _ in VHH_REFERENCES:
                entry = entity.partition('_')[0]
                (broad / f'{entry}.fasta').write_bytes(download(f'https://www.rcsb.org/fasta/entry/{entry}/display'))
        model = work / 'model'
        build(anarci, constant, model, extended, broad, coverage=coverage)
        model.rename(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New directory under an existing parent.')
    parser.add_argument('--coverage', choices=COVERAGES, default='default', help=f'Default: {DEFAULT_CL_HELP}')
    args = parser.parse_args()
    fetch_and_build(args.output.resolve(), args.coverage)

"""Exercise the sequence pipeline with manufactured strings and a throwaway HMM library."""

import argparse
import csv
import json
import os
import random
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from .recognize import ProfileScanner, annotate_chains, read_chains


def create_fixture(directory):
    rng = random.Random(8415)
    alphabet = 'ACDEFGHIKLMNPQRSTVWY'
    alpha, beta = (''.join(rng.choices(alphabet, k=92)) for _ in range(2))
    database = directory / 'mock.hmm'
    mapping = directory / 'mock-profiles.json'
    truth = directory / 'mock-truth.csv'
    profiles = {'mock-alpha': 'VH', 'mock-beta': 'VL'}
    mapping.write_text(json.dumps(profiles), encoding='utf8')
    with database.open('wb') as models:
        for (name, _), sequence in zip(profiles.items(), (alpha, beta)):
            alignment = directory / f'{name}.fasta'
            alignment.write_text(f'>toy1\n{sequence}\n>toy2\n{sequence}\n', encoding='ascii')
            model = directory / f'{name}.hmm'
            subprocess.run(['hmmbuild', '--amino', '-n', name, str(model), str(alignment)], check=True, capture_output=True, timeout=30)
            models.write(model.read_bytes())
    subprocess.run(['hmmpress', str(database)], check=True, capture_output=True, timeout=30)
    with truth.open('w', encoding='utf8', newline='') as output:
        writer = csv.writer(output)
        writer.writerow(['ID', 'Chain', 'Sequence', 'Domains'])
        writer.writerows([('模拟配对', 'a', alpha, 'VH'), ('模拟配对', 'b', beta, 'VL'), ('模拟未识别', 'a', 'ACDE', 'X')])
    return truth, {
        'MULTIAB_HMM_DATABASE': str(database),
        'MULTIAB_HMM_PROFILES': str(mapping),
        'MULTIAB_HMMSCAN': 'hmmscan',
        'MULTIAB_EU_REFERENCE': '',
    }


def run(directory):
    truth, settings = create_fixture(directory)
    scanner = ProfileScanner(settings['MULTIAB_HMM_DATABASE'], json.loads(Path(settings['MULTIAB_HMM_PROFILES']).read_text(encoding='utf8')))
    chains = read_chains(truth.read_text(encoding='utf8'), 'csv')
    predicted = annotate_chains(chains, scanner)
    (directory / 'mock-response.json').write_text(json.dumps({'molecules': predicted}, ensure_ascii=False), encoding='utf8')
    raw = subprocess.check_output([sys.executable, '-m', 'apps.sequence_service.benchmark', str(truth)], env={**os.environ, **settings}, text=True, timeout=75)
    result = json.loads(raw)
    if result['exact_domain_order_chains'] != 3 or result['exact_domain_order_molecules'] != 2:
        raise RuntimeError(f'Mock benchmark mismatch: {result}')
    print(json.dumps({'fixture_only': True, **result}, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--output', type=Path, help='Keep fixtures in a new directory at this path.')
    mode.add_argument('--serve', type=int, metavar='PORT', help='Run the real API on loopback with temporary mock models.')
    args = parser.parse_args()
    if args.serve is not None:
        import uvicorn

        with TemporaryDirectory(prefix='multiab-api-mock-') as directory:
            _, settings = create_fixture(Path(directory))
            os.environ.update(settings)
            uvicorn.run('apps.sequence_service.api:app', host='127.0.0.1', port=args.serve, access_log=False)
        return
    output = args.output
    if output:
        output = output.resolve()
        output.mkdir()
        run(output)
    else:
        with TemporaryDirectory(prefix='multiab-sequence-mock-') as directory:
            run(Path(directory))


if __name__ == '__main__':
    main()

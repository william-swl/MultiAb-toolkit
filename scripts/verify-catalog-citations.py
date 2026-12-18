"""Check the reviewed Fc references offline, optionally comparing NCBI metadata."""
import argparse
import json
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def verify(online: bool) -> None:
    records = json.loads((ROOT / 'scripts/catalog-citations.json').read_text())
    catalog = json.loads((ROOT / 'apps/web/src/fc-preset-catalog.json').read_text())['entries']
    if set(records) != {'N297A', 'N297G', 'FEA', 'LALAPA', 'ZW1', 'IgG4-R409K', 'LALAGA', 'D265A', 'QL'}:
        raise ValueError('Incomplete reviewed list')
    for key, record in records.items():
        item = catalog[key]
        urls = {f"https://pubmed.ncbi.nlm.nih.gov/{record['pmid']}/"}
        if record['pmcid']:
            urls.add(f"https://pmc.ncbi.nlm.nih.gov/articles/{record['pmcid']}/")
        if item['link'] not in urls or item['literature'] != record['literature']:
            raise ValueError(f'{key}: citation drift')
        if not all(record[field] for field in ('title', 'authorString', 'pubYear', 'doi', 'supports')):
            raise ValueError(f'{key}: evidence missing')
    if online:
        ids = ','.join(sorted({r['pmid'] for r in records.values()}))
        url = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=' + ids
        try:
            with urlopen(url, timeout=25) as response:
                result = json.load(response)['result']
        except (OSError, ValueError, KeyError) as exc:
            raise SystemExit(f'NCBI request failed: {exc}') from exc
        for key, record in records.items():
            row = result.get(record['pmid'], {})
            identifiers = {x['idtype']: x['value'] for x in row.get('articleids', [])}
            if (row.get('title', '').rstrip('.') != record['title'].rstrip('.')
                    or identifiers.get('doi', '').lower() != record['doi'].lower()
                    or record['pubYear'] not in row.get('pubdate', '')
                    or record['pmcid'] and record['pmcid'] != identifiers.get('pmc')):
                raise ValueError(f'{key}: NCBI metadata drift')
    print(f'{len(records)} catalog citations checked. Claim support requires manual review.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--online', action='store_true')
    verify(parser.parse_args().online)

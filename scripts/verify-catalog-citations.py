"""Check the reviewed Fc references offline, optionally comparing NCBI metadata."""
import argparse
import json
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def verify(online: bool) -> None:
    records = json.loads((ROOT / 'scripts/catalog-citations.json').read_text())
    catalog = json.loads((ROOT / 'apps/web/src/fc-preset-catalog.json').read_text())['entries']
    linked = {key for key, entry in catalog.items() if entry.get('link')}
    if set(records) != linked:
        raise ValueError(f'Citation coverage drift: {sorted(linked ^ set(records))}')
    for key, record in records.items():
        item = catalog[key]
        urls = {f"https://pubmed.ncbi.nlm.nih.gov/{record['pmid']}/"}
        if record['doi']:
            urls.add(f"https://doi.org/{record['doi']}")
        if record['pmcid']:
            urls.add(f"https://pmc.ncbi.nlm.nih.gov/articles/{record['pmcid']}/")
        if item['link'] not in urls or item['literature'] != record['literature']:
            raise ValueError(f'{key}: citation drift')
        if not all(record[field] for field in ('title', 'authorString', 'pubYear', 'pmid', 'supports')):
            raise ValueError(f'{key}: evidence missing')
    if online:
        verify_online(records)
    print(f'{len(records)} catalog citations checked. Claim support requires manual review.')


def verify_online(records: dict) -> None:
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
                or identifiers.get('doi', '').lower() != (record['doi'] or '').lower()
                or not row.get('authors') or row['authors'][0]['name'].split()[0] != record['authorString'].split()[0]
                or record['pubYear'] not in row.get('pubdate', '')
                or record['pmcid'] and record['pmcid'] != identifiers.get('pmc')):
            raise ValueError(f'{key}: NCBI metadata drift')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--online', action='store_true')
    verify(parser.parse_args().online)

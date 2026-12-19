from __future__ import annotations

import asyncio
import csv
import json
import logging
import os
import re
import subprocess
import sys
import unittest
from dataclasses import replace
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from fastapi import HTTPException
from pydantic import ValidationError

from . import api, recognize, variable_numbering
from .benchmark import scan_in_batches, score
from .domain_annotations import aseq_sha256, normalize_aseq
from .eu_numbering import CL_REFERENCES
from .recognize import Chain, Hit
from .test_crossmab import bond_sites, reference_request

ACCEPTANCE = Path(__file__).parent / 'acceptance'
RELEASE_MODELS = Path(os.environ.get('MULTIAB_NUMBERING_TEST_MODELS') or Path(__file__).resolve().parents[2] / 'reference/default')


async def _http_post(payload: dict) -> tuple[int, dict]:
    sent = []
    scope = {'type': 'http', 'method': 'POST', 'path': '/v1/annotate', 'headers': [(b'content-type', b'application/json')],
             'scheme': 'http', 'query_string': b'', 'root_path': '', 'server': ('localhost', 80)}

    async def receive() -> dict:
        return {'type': 'http.request', 'body': json.dumps(payload).encode('utf8'), 'more_body': False}

    async def send(message: dict) -> None:
        sent.append(message)

    await api.app(scope, receive, send)
    return sent[0]['status'], json.loads(b''.join(message.get('body', b'') for message in sent))


def public_sequence(corpus: str, molecule: str, chain: str | None = None) -> str:
    with (ACCEPTANCE / f'{corpus}.csv').open(encoding='utf8', newline='') as handle:
        return next(row['Sequence'] for row in csv.DictReader(handle)
                    if row['ID'] == molecule and (chain is None or row['Chain'] == chain))


def final_sequences(molecule: dict) -> dict[int, str]:
    assert 'ASEQ(' not in molecule['abml']
    return {int(domain_id): sequence for domain_id, sequence in molecule['domain_sequences'].items()}


class FakeScanner:
    def __init__(self, database, executable='python3'):
        self.database = database
        self.executable = executable
        self.eu_references = None

    def scan(self, chains):
        return [[] for _ in chains]


class ServiceContractTests(unittest.TestCase):
    def test_static_web_requires_index_and_serves_assets(self) -> None:
        async def get(path: str) -> tuple[int, bytes]:
            sent = []

            async def send(message: dict) -> None:
                sent.append(message)

            await app({'type': 'http', 'method': 'GET', 'path': path, 'headers': [], 'query_string': b''},
                      mock.AsyncMock(), send)
            return sent[0]['status'], b''.join(message.get('body', b'') for message in sent)

        with TemporaryDirectory() as folder:
            root = Path(folder)
            app = api.FastAPI()
            api.mount_web(app, root)
            self.assertEqual(asyncio.run(get('/'))[0], 404)
            (root / 'index.html').write_text('editor', encoding='utf8')
            (root / 'assets').mkdir()
            (root / 'assets/worker.js').write_text('worker', encoding='utf8')
            with mock.patch.dict(os.environ, {'MULTIAB_SERVE_WEB': '0'}):
                api.mount_web(app, root)
                self.assertEqual(asyncio.run(get('/'))[0], 404)
            with mock.patch.dict(os.environ, {'MULTIAB_SERVE_WEB': '1'}):
                api.mount_web(app, root)
            self.assertEqual(asyncio.run(get('/')), (200, b'editor'))
            self.assertEqual(asyncio.run(get('/assets/worker.js')), (200, b'worker'))
            self.assertEqual(asyncio.run(get('/assets/missing.js'))[0], 404)

    def test_default_library_and_environment_overrides(self) -> None:
        models = Path(__file__).resolve().parents[2] / 'reference/default'
        with mock.patch.dict(os.environ, {}, clear=True):
            scanner = api.ProfileScanner.from_environment()
            self.assertEqual(scanner.database, models / 'reference.hmm')
            self.assertEqual(scanner.eu_reference_path, models / 'eu-references.json')
        with TemporaryDirectory() as folder, mock.patch.dict(os.environ, {
            'MULTIAB_MODEL_DIR': folder, 'MULTIAB_EU_REFERENCE': '',
        }, clear=True):
            database = Path(folder) / 'reference.hmm'
            database.touch()
            (Path(folder) / 'profiles.json').write_text('{"custom": "VH"}', encoding='ascii')
            scanner = api.ProfileScanner.from_environment()
            self.assertEqual(scanner.database, database.resolve())
            self.assertEqual(scanner.profiles, {'custom': 'VH'})
            self.assertIsNone(scanner.eu_reference_path)

    def test_required_default_suite_is_enabled(self) -> None:
        if os.environ.get('MULTIAB_REQUIRE_NUMBERING_TEST_MODELS') == '1':
            self.assertFalse(getattr(DefaultLibraryTests, '__unittest_skip__', False))

    def test_ready_requires_executable_and_nonempty_pressed_indexes(self):
        with TemporaryDirectory() as folder:
            database = Path(folder) / 'models.hmm'
            database.write_bytes(b'models')
            for extension in ('h3f', 'h3i', 'h3m', 'h3p'):
                Path(f'{database}.{extension}').write_bytes(b'x')
            with (mock.patch.object(api, 'local_scanner', return_value=FakeScanner(database)),
                  mock.patch.object(api, 'check_numbering_runtime') as runtime):
                self.assertEqual(api.readiness(), {'status': 'ready'})
                runtime.assert_called_once_with()
                runtime.side_effect = ValueError('ANARCI version mismatch')
                with self.assertRaises(HTTPException) as caught:
                    api.readiness()
                self.assertEqual(caught.exception.status_code, 503)
            Path(f'{database}.h3m').write_bytes(b'')
            with mock.patch.object(api, 'local_scanner', return_value=FakeScanner(database)), self.assertRaises(HTTPException) as caught:
                api.readiness()
            self.assertEqual(caught.exception.status_code, 503)
            Path(f'{database}.h3m').write_bytes(b'x')
            with mock.patch.object(
                api, 'local_scanner', return_value=FakeScanner(database, 'missing-hmmscan-binary'),
            ), self.assertRaises(HTTPException):
                api.readiness()

    def test_failure_log_names_the_operation_without_paths_or_sequences(self):
        secret = 'ACDEFGHIKLMNPQRSTVWY'
        error = OSError(f'/private/location/{secret}.hmm')
        with self.assertLogs('uvicorn.error', level=logging.WARNING) as logs:
            response = api.scanner_unavailable('annotation', error)
        self.assertEqual(response.status_code, 503)
        message = '\n'.join(logs.output)
        self.assertIn('annotation', message)
        self.assertIn('OSError', message)
        self.assertNotIn('/private', message)
        self.assertNotIn(secret, message)
        self.assertNotIn('/private', str(response.detail))

    def test_annotation_returns_molecules_and_maps_scanner_failures_to_503(self):
        request = api.AnnotationRequest(text='>heavy\nACDEFGHIKL', format='fasta', id='sample')
        with mock.patch.object(api, 'local_scanner', return_value=FakeScanner(Path('unused'))):
            result = api.run_annotation(request)
        self.assertEqual([molecule['id'] for molecule in result['molecules']], ['sample'])
        with mock.patch.object(api, 'local_scanner', side_effect=OSError('missing')), self.assertRaises(HTTPException) as caught:
            api.run_annotation(request)
        self.assertEqual(caught.exception.status_code, 503)

    def test_legacy_profile_map_reports_how_to_rebuild(self) -> None:
        with TemporaryDirectory() as folder:
            database = Path(folder) / 'models.hmm'
            database.write_bytes(b'models')
            mapping = Path(folder) / 'profiles.json'
            mapping.write_text('{"antibody": "VH", "legacy": "VA"}', encoding='ascii')
            configuration = {'MULTIAB_HMM_DATABASE': str(database), 'MULTIAB_HMM_PROFILES': str(mapping)}
            request = api.AnnotationRequest(text='>chain\nACDE', format='fasta')
            with mock.patch.dict('os.environ', configuration, clear=True), mock.patch.object(
                api, 'local_scanner', side_effect=api.ProfileScanner.from_environment,
            ):
                with self.assertRaises(HTTPException) as readiness:
                    api.readiness()
                with self.assertRaises(HTTPException) as annotation:
                    api.run_annotation(request)
            for failure in (readiness.exception, annotation.exception):
                self.assertEqual(failure.status_code, 503)
                self.assertIn('Rebuild the HMM database and profile map', failure.detail)
                self.assertNotIn(str(database), failure.detail)

    def test_invalid_sequences_are_client_errors(self):
        request = api.AnnotationRequest(text='>heavy\nAC1', format='fasta')
        with mock.patch.object(
            api, 'local_scanner', return_value=FakeScanner(Path('unused')),
        ), self.assertRaises(HTTPException) as caught:
            api.run_annotation(request)
        self.assertEqual(caught.exception.status_code, 422)

    def test_annotation_limits_queued_scans_and_unknown_fields(self):
        with self.assertRaises(ValidationError):
            api.AnnotationRequest(text='>heavy\nACDE', format='fasta', extra='unknown')
        request = api.AnnotationRequest(text='>heavy\nACDE', format='fasta')
        with mock.patch.object(api, 'scan_slots') as slots:
            slots.acquire.return_value = False
            with self.assertRaises(HTTPException) as caught:
                api.run_annotation(request)
            self.assertEqual(caught.exception.status_code, 503)
            self.assertEqual(caught.exception.headers, {'Retry-After': '2'})
            slots.release.assert_not_called()

    def test_domain_refresh_has_independent_capacity(self) -> None:
        request = api.DomainAnnotationRequest(format='domain', domain_id=1, domain_type='VH', aseq='ACDE')
        failure = {'unavailable': ['Numbering failed']}
        with mock.patch.object(api, 'scan_slots') as slots, mock.patch.object(api, 'number_variable_domains', return_value=[failure]):
            slots.acquire.return_value = False
            self.assertEqual(api.run_annotation(request)['domain_annotation']['unavailable'], failure['unavailable'])
            slots.acquire.assert_not_called()

    def test_vhh_reclassification_survives_missing_second_pass_imgt(self) -> None:
        from .recognize import _publish_vhh_classifications

        domain = {'id': 1, 'type': 'VHH', 'start': 1, 'end': 20, 'confidence': 'high'}
        molecule = {
            'id': 'm',
            'chains': [{'name': 'a', 'domains': [domain]}],
            'pending': [],
            'domain_annotations': [{'domain_id': 1, 'unavailable': ['Timed out']}],
        }
        _publish_vhh_classifications(molecule, {('m', 'a', 0, 20): 'strict'})
        self.assertEqual(domain['classification']['rule'], 'strict')
        self.assertEqual(molecule['pending'], [])
        self.assertEqual(molecule['domain_annotations'][0]['unavailable'], ['Timed out'])

    def test_imgt_serine52_can_supply_the_third_strict_vhh_hallmark(self) -> None:
        from .recognize import _vhh_hallmark

        residues = [{'position': position, 'observed': residue, 'insertion': ''}
                    for position, residue in ((42, 'Y'), (49, 'Q'), (50, 'G'), (52, 'S'))]
        self.assertEqual(_vhh_hallmark({'variable_numbering': [{'scheme': 'IMGT', 'residues': residues}]}), 'strict')

    def test_request_limit_counts_streamed_bytes_before_calling_the_app(self):
        async def run(parts):
            stream = iter(parts)
            scope = {'type': 'http', 'method': 'POST', 'path': '/v1/annotate'}
            forwarded = []
            sent = []

            async def receive():
                return next(stream)

            async def send(message):
                sent.append(message)

            async def downstream(scope, receive, send):
                forwarded.append(await receive())

            await api.AnnotationBodyLimit(downstream)(scope, receive, send)
            return forwarded, sent

        part = {'type': 'http.request', 'body': b'abc', 'more_body': True}
        end = {'type': 'http.request', 'body': b'de', 'more_body': False}
        with mock.patch.object(api, 'MAX_BODY_BYTES', 5):
            forwarded, sent = asyncio.run(run([part, end]))
            self.assertEqual(forwarded, [{'type': 'http.request', 'body': b'abcde', 'more_body': False}])
            self.assertEqual(sent, [])
            forwarded, sent = asyncio.run(run([part, part]))
            self.assertEqual(forwarded, [])
            self.assertEqual(sent[0]['status'], 413)

    def test_cors_allows_only_configured_local_origins_and_read_methods(self):
        options = next(layer.kwargs for layer in api.app.user_middleware if layer.cls.__name__ == 'CORSMiddleware')
        self.assertEqual(sorted(options['allow_methods']), ['GET', 'POST'])
        self.assertNotIn('*', options['allow_origins'])
        if 'MULTIAB_WEB_ORIGINS' not in os.environ:
            self.assertCountEqual(options['allow_origins'], [f'http://{host}:{port}'
                                  for host in ('127.0.0.1', 'localhost') for port in (5173, 8274)])


class EvidenceAssertions(unittest.TestCase):
    def assert_bound_sites(self, evidence: dict, sequence: str) -> None:
        self.assertEqual(evidence['aseq_sha256'], sha256(sequence.encode('ascii')).hexdigest())
        self.assertEqual(evidence['unnumbered'], len(sequence) - len(evidence['residues']))
        positions = [site['domain_position'] for site in evidence['residues']]
        self.assertEqual(positions, sorted(set(positions)))
        for site in evidence['residues']:
            self.assertEqual(site['observed'], sequence[site['domain_position'] - 1])


class EvidenceContractTests(EvidenceAssertions):
    def test_openapi_documents_both_payload_and_response_shapes(self) -> None:
        schema = api.app.openapi()
        route = schema['paths']['/v1/annotate']['post']
        body = route['requestBody']['content']['application/json']['schema']
        self.assertEqual(set(body['discriminator']['mapping']), {'csv', 'fasta', 'domain'})
        response = route['responses']['200']['content']['application/json']['schema']
        self.assertEqual({shape['$ref'].split('/')[-1] for shape in response['anyOf']},
                         {'ChainAnnotationResponse', 'DomainAnnotationResponse'})
        evidence = schema['components']['schemas']['DomainAnnotation']['properties']
        self.assertEqual(set(evidence), {'domain_id', 'domain_type', 'eu', 'variable_numbering', 'germline', 'unavailable', 'classification_review'})

    def test_refresh_validates_schema_and_canonicalizes_ascii_aseq(self) -> None:
        target = {'domain_id': 123, 'domain_type': 'VH', 'aseq': ' aC\tbX\nzj\vu\fo\r'}
        self.assertEqual(normalize_aseq(target['aseq']), 'ACBXZJUO')
        self.assertEqual(aseq_sha256(normalize_aseq(target['aseq'])),
                         'd464b8338f9406201d3cec6bbc14269dc0e88ad22dc45d39613d26bcde8c8b70')
        unavailable = variable_numbering.unavailable_maps('ANARCI found no variable-domain hit.')
        with mock.patch.object(api, 'number_variable_domains', return_value=[unavailable]) as run, mock.patch.object(api, 'local_scanner') as scanner:
            status, body = asyncio.run(_http_post(dict(format='domain', **target)))
        self.assertEqual(status, 200)
        self.assertEqual(body['domain_annotation'], dict(domain_id=123, domain_type='VH', **unavailable))
        run.assert_called_once_with([('VH', 'ACBXZJUO')])
        scanner.assert_not_called()
        for invalid in (
            {'aseq': ' '}, {'aseq': 'AA\xa0AA'}, {'aseq': 'A' * (api.MAX_RESIDUES + 1)}, {'aseq': 'AA?A'},
            {'domain_id': True}, {'domain_id': '123'}, {'domain_id': 0}, {'domain_type': 'VA'},
            {'context': {'domains': []}}, {'context': {'domains': [target, target]}},
            {'context': {'domains': [{**target, 'domain_id': 124}]}},
            {'context': {'domains': [{**target, 'aseq': 'AAAA'}]}},
            {'context': {'domains': [target, {**target, 'domain_id': 124, 'aseq': 'A' * api.MAX_RESIDUES}]}},
        ):
            with self.subTest(invalid=list(invalid)):
                self.assertEqual(asyncio.run(_http_post({'format': 'domain', **target, **invalid}))[0], 422)

    def test_eu_refresh_uses_ordered_context_and_caller_ids(self) -> None:
        ch2 = 'ACDEFGHIKLMNPQRSTVWY' * 5 + 'ACDE'
        ch3 = 'G' + ch2[1:]
        alternate = 'R' + ch3[1:]
        original = 'A' + ch3[1:]
        hit2 = Hit('CH2', 0, len(ch2), 100, 1e-30, 'P01861_CH2', 1, model_span=(0, len(ch2)))
        hit3 = Hit('CH3', len(ch2), len(ch2 + ch3), 100, 1e-30, 'P01857_CH3', 1, model_span=(0, len(ch3)))
        scanner = FakeScanner(Path('unused'))
        scanner.eu_references = {'P01861_CH2': ch2, 'P01857_CH3': original, 'P01861_CH3': alternate}
        upstream = {'domain_id': 81, 'domain_type': 'CH2', 'aseq': ch2}
        target = {'domain_id': 72, 'domain_type': 'CH3', 'aseq': ch3}
        alt_hit = replace(hit3, profile='P01861_CH3', score=96)
        with mock.patch.object(api, 'local_scanner', return_value=scanner), mock.patch.object(scanner, 'scan', return_value=[[hit2, hit3, alt_hit]]):
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>Fc\n{ch2 + ch3}'}))
            self.assertEqual(status, 200)
            molecule, = body['molecules']
            _, annotated = molecule['domain_annotations']
            status, refreshed = asyncio.run(_http_post(dict(format='domain', **target, context={'domains': [upstream, target]})))
            self.assertEqual(status, 200)
            self._check_eu_refresh(molecule, annotated, refreshed['domain_annotation'], upstream, target)

            edited = {**upstream, 'aseq': 'F' + ch2[1:]}
            changed = asyncio.run(_http_post(dict(format='domain', **target, context={'domains': [edited, target]})))[1]['domain_annotation']
            self.assertEqual(changed['eu']['aseq_sha256'], annotated['eu']['aseq_sha256'])
            self.assertEqual(changed['eu']['dependencies'], [{'domain_id': 81, 'aseq_sha256': aseq_sha256(edited['aseq'])}])

            # The caller's target would eat the last residue of the preceding recognized constant domain.
            mislabeled_target = {**target, 'aseq': ch2[-1] + ch3}
            mismatched = dict(format='domain', **mislabeled_target, context={'domains': [{**upstream, 'aseq': ch2[:-1]}, mislabeled_target]})
            unavailable = asyncio.run(_http_post(mismatched))[1]['domain_annotation']
            self.assertIn('could not verify', unavailable['unavailable'][0])
            self.assertNotIn('eu', unavailable)

    def test_domain_refresh_binds_ch3_tail_with_or_without_a_fusion(self) -> None:
        profile = 'P01861_CH3'
        reference = ('GQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSRLTVDKSRWQE'
                     'GNVFSCSVMHEALHNHYTQKSLSLSL')
        hit = Hit('CH3', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
        scanner = FakeScanner(Path('unused'))
        scanner.eu_references = {profile: reference}
        for suffix, terminal, with_context, last, deleted in (
            ('', True, False, (445, 'L'), True),
            ('', False, False, (445, 'L'), False),
            ('', None, True, (445, 'L'), False),
            ('GK', None, False, (447, 'K'), False),
            ('CK', True, False, (447, 'K'), False),
            ('K', True, False, (447, 'K'), False),
            ('G', None, False, (446, 'G'), True),
            ('G', False, False, (446, 'G'), True),
            ('GK', False, False, (447, 'K'), False),
            ('GR', True, False, (447, 'R'), False),
            ('GK', None, True, (447, 'K'), False),
            ('G', False, True, (446, 'G'), True),
        ):
            with self.subTest(suffix=suffix, terminal=terminal, with_context=with_context):
                sequence = reference + suffix
                target = {'domain_id': 72, 'domain_type': 'CH3', 'aseq': sequence}
                request = dict(format='domain', **target)
                if terminal is not None:
                    request['is_chain_terminal'] = terminal
                if with_context:
                    request['context'] = {'domains': [target, {'domain_id': 73, 'domain_type': 'X', 'aseq': 'MHHHHHH'}]}
                with mock.patch.object(api, 'local_scanner', return_value=scanner), mock.patch.object(scanner, 'scan', return_value=[[hit]]):
                    status, body = asyncio.run(_http_post(request))
                self.assertEqual(status, 200)
                record = body['domain_annotation']
                self.assertEqual(record['domain_id'], 72)
                self.assertEqual(bool(record.get('unavailable')), suffix == 'K')
                eu = record['eu']
                self.assert_bound_sites(eu, sequence)
                self.assertEqual((eu['residues'][-1]['eu'], eu['residues'][-1]['observed']), last)
                self.assertNotIn('chain_position', eu['residues'][-1])
                expected = []
                if deleted and not suffix:
                    expected.append({'eu': 446, 'reference': 'G', 'name': 'G446del'})
                if deleted:
                    expected.append({'eu': 447, 'reference': 'K', 'name': 'K447del'})
                self.assertEqual(eu['deletions'], expected)
                self.assertEqual(eu['presets'], ['K447del' if suffix else 'GKdel'] if deleted else [])
                self.assertEqual(eu['unnumbered'], 0)

    def test_domain_refresh_preserves_ch3_fusion_tail_deletions_and_dependency(self) -> None:
        profile = 'P01861_CH3'
        reference = ('GQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSRLTVDKSRWQE'
                     'GNVFSCSVMHEALHNHYTQKSLSLSL')
        linker, payload = 'GGGGS' * 3, 'ACDEFGHIKLMNPQRSTVWY' * 5
        payload_start = len(reference + linker)
        hits = [Hit('CH3', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference))),
                Hit('VH', payload_start, payload_start + len(payload), 100, 1e-30, 'human_H', 1)]
        scanner = FakeScanner(Path('unused'))
        scanner.eu_references = {profile: reference}
        target = {'domain_id': 72, 'domain_type': 'CH3', 'aseq': reference}
        spans = [target, {'domain_id': 73, 'domain_type': 'L', 'aseq': linker},
                 {'domain_id': 74, 'domain_type': 'VH', 'aseq': payload}]
        with mock.patch.object(api, 'local_scanner', return_value=scanner), mock.patch.object(scanner, 'scan', return_value=[hits]):
            status, body = asyncio.run(_http_post(dict(format='domain', **target, context={'domains': spans})))
        self.assertEqual(status, 200)
        eu = body['domain_annotation']['eu']
        self.assertEqual([deletion['name'] for deletion in eu['deletions']], ['G446del', 'K447del'])
        self.assertEqual(eu['dependencies'], [{'domain_id': 73, 'aseq_sha256': aseq_sha256(linker)}])
        self.assert_bound_sites(eu, reference)

    def _check_eu_refresh(self, molecule: dict, original: dict, refreshed: dict, upstream: dict, target: dict) -> None:
        annotated = original['eu']
        eu = refreshed['eu']
        self.assertEqual(refreshed['domain_id'], target['domain_id'])
        self.assertEqual(annotated['reference'], 'P01861')
        self.assertEqual(eu['reference'], annotated['reference'])
        self.assertEqual(eu['alternate_reference'], 'P01857_CH3')
        self.assertEqual(annotated['dependencies'], [{'domain_id': 1, 'aseq_sha256': aseq_sha256(upstream['aseq'])}])
        self.assertEqual(eu['dependencies'], [{'domain_id': 81, 'aseq_sha256': aseq_sha256(upstream['aseq'])}])
        self.assert_bound_sites(eu, target['aseq'])
        self.assertEqual(eu['residues'], [{key: val for key, val in site.items() if key != 'chain_position'} for site in annotated['residues']])
        self.assertEqual(eu['substitutions'][0]['domain_position'], 1)
        legacy = molecule['chains'][0]['domains'][1]['eu']
        self.assertEqual(legacy['residues'][0]['chain_position'], len(upstream['aseq']) + 1)
        self.assertNotIn('domain_position', legacy['residues'][0])
        self.assertNotIn('aseq_sha256', legacy)

    def test_crossmab_binds_canonical_eu_to_ch1_aseq_only_after_seam_and_hinge(self) -> None:
        chains, scans = reference_request()
        sequence = next(chain.sequence for chain in chains if chain.name == 'reference-3')
        original = sequence[110:208]
        scanner = FakeScanner(Path('unused'))
        kappa = next(chain.sequence[107:] for chain in chains if chain.name == 'reference-4')
        scanner.eu_references = {'P01857_CH1': original, 'P01834_CL': kappa}
        hits = [[replace(hit, model_span=(0, hit.end - hit.start)) if hit.profile in scanner.eu_references else hit
                 for hit in chain] for chain in scans]
        unavailable = variable_numbering.unavailable_maps(variable_numbering.RUNTIME_ERROR)
        with mock.patch.object(api, 'local_scanner', return_value=scanner), mock.patch.object(scanner, 'scan', return_value=hits), \
                mock.patch.object(recognize, 'number_variable_domains', side_effect=lambda queries: [unavailable for _ in queries]) as number:
            status, response = asyncio.run(_http_post({'format': 'fasta', 'text': '\n'.join(f'>{chain.name}\n{chain.sequence}' for chain in chains)}))
        self.assertEqual(status, 200)
        molecule, = response['molecules']
        short = next(chain for chain in molecule['chains'] if chain['name'] == 'reference-3')
        vl, linker, ch1 = short['domains']
        self.assertEqual(vl['end'], 108)
        self.assertEqual((linker['type'], linker['start'], linker['end']), ('L', 109, 110))
        self.assertIn(('VL', sequence[:108]), number.call_args.args[0])
        records = {record['domain_id']: record for record in molecule['domain_annotations']}
        self.assertIn('runtime failed', records[vl['id']]['unavailable'][0])
        eu = records[ch1['id']]['eu']
        final = final_sequences(molecule)[ch1['id']]
        self.assertEqual(final, original + 'EPKSC')
        self.assert_bound_sites(eu, final)
        self.assertEqual(eu['unnumbered'], 0)
        self.assertEqual((eu['residues'][-1]['eu'], eu['residues'][-1]['observed']), (220, 'C'))
        self.assertEqual(eu['residues'][-1]['chain_position'], 213)
        self.assertNotEqual(eu['aseq_sha256'], aseq_sha256(original))
        self.assertEqual(ch1['eu']['unnumbered'], 0)
        crossed = next(chain for chain in molecule['chains'] if chain['name'] == 'reference-1')
        cl = next(domain for domain in crossed['domains'] if domain['type'] == 'CL')
        cl_eu = records[cl['id']]['eu']
        self.assert_bound_sites(cl_eu, final_sequences(molecule)[cl['id']])
        self.assertEqual(cl_eu['reference'], 'P01834')
        self.assertEqual([site['eu'] for site in cl_eu['residues']], list(range(108, 215)))
        self.assertEqual(len(molecule['structure_annotations']['arms']), 1)

    def test_unavailable_reasons_distinguish_context_configuration_and_runtime(self) -> None:
        item = {'format': 'domain', 'domain_id': 1, 'domain_type': 'H', 'aseq': 'EPKSCDKTHTCPPCPA'}
        for domain, reason in [('H', 'requires ordered chain context'), ('X', 'does not apply'),
                               ('CL', 'no EU reference bundle'), ('CH2', 'no EU reference bundle')]:
            with self.subTest(domain=domain), mock.patch.object(api, 'local_scanner', return_value=FakeScanner(Path('unused'))):
                status, response = asyncio.run(_http_post({**item, 'domain_type': domain}))
                self.assertEqual(status, 200)
                self.assertIn(reason, response['domain_annotation']['unavailable'][0])
        with mock.patch.dict(os.environ, {'PATH': ''}):
            status, response = asyncio.run(_http_post({**item, 'domain_type': 'VH'}))
        self.assertEqual(status, 200)
        record = response['domain_annotation']
        self.assertNotIn('variable_numbering', record)
        self.assertTrue(all('runtime failed' in reason for reason in record['unavailable']))

    def test_masked_timeout_preserves_unmasked_domains_in_input_order(self) -> None:
        def delayed_mask(input_path: Path, output_path: Path) -> str:
            queries = json.loads(input_path.read_text())
            with output_path.open('w') as output:
                for index, (_, sequence) in enumerate(queries):
                    if 'X' in sequence:
                        return variable_numbering.TIMEOUT
                    output.write(json.dumps([index, {'completed': sequence}]) + '\n')
            return variable_numbering.RUNTIME_ERROR

        with mock.patch.object(variable_numbering, '_run_worker', side_effect=delayed_mask):
            masked, other = variable_numbering.number_variable_domains([('VH', 'AXXX'), ('VL', 'ACDE')])
        self.assertEqual(masked, variable_numbering.unavailable_maps(variable_numbering.TIMEOUT))
        self.assertEqual(other, {'completed': 'ACDE'})

    def test_worker_timeout_preserves_completed_batch_members(self) -> None:
        completed = variable_numbering.unavailable_maps('completed domain has no hit.')

        def time_out(input_path: Path, output_path: Path) -> str:
            self.assertEqual(len(json.loads(input_path.read_text())), 2)
            output_path.write_text(json.dumps([0, completed]) + '\n[1,', encoding='ascii')
            return variable_numbering.TIMEOUT

        with mock.patch.object(variable_numbering, '_run_worker', side_effect=time_out):
            first, second, duplicate = variable_numbering.number_variable_domains([('VH', 'ACDE'), ('VL', 'HGKI'), ('VH', 'ACDE')])
        self.assertEqual(first, completed)
        self.assertEqual(duplicate, first)
        self.assertTrue(all('timed out' in reason for reason in second['unavailable']))

    def test_worker_isolates_batch_failure_with_redacted_traceback(self) -> None:
        engine = mock.Mock()
        private_detail = 'private HMMER parser input'
        engine.run_hmmer.side_effect = [
            RuntimeError(private_detail), RuntimeError(private_detail), [(None, [], [])],
        ]

        with self.assertLogs('uvicorn.error', level=logging.WARNING) as logs:
            failed, no_hit = variable_numbering._batch_results(engine, [('VH', 'ACDE'), ('VL', 'HGKI')], 0)

        self.assertEqual(failed, variable_numbering.unavailable_maps(variable_numbering.RUNTIME_ERROR))
        self.assertEqual(no_hit, variable_numbering.unavailable_maps('ANARCI found no variable-domain hit.'))
        self.assertEqual(engine.run_hmmer.call_args_list, [
            mock.call([('domain0', 'ACDE'), ('domain1', 'HGKI')], ncpu=1),
            mock.call([('domain0', 'ACDE')], ncpu=1),
            mock.call([('domain1', 'HGKI')], ncpu=1),
        ])
        self.assertEqual(len(logs.output), 1)
        self.assertIn('Traceback', logs.output[0])
        self.assertIn('RuntimeError', logs.output[0])
        self.assertNotIn(private_detail, logs.output[0])

    # docs/antibody-engineering-qa.md#igv-基因型证据
    def test_igv_germline_assignments_and_unrestricted_species(self) -> None:
        # Sonelokimab N-terminal VHH, WHO Recommended INN List 83, pp. 94–95.
        vhh = ('DVQLVESGGGLVQPGGSLRLSCAASGRTFSSYVVGWFRQAPGKEREFIGAISGSGESIYYAVSEKGRFTISRDNSKNTLYLQMNSL'
               'RPEDTAVYYCTADQEFGYLRFGRSEYWGQGTLVTVSS')
        cases = (
            ('VH', public_sequence('patent-holdout-truth', 'faricimab', 'VEGF-HC')[:123],
             'human', 'human', 'IGHV3-23*04', 0.755, 'IGHJ5*01', 0.929),
            ('VL', public_sequence('patent-holdout-truth', 'faricimab', 'VEGF-LC')[:107],
             'human', 'human', 'IGKV1-16*01', 0.891, 'IGKJ1*01', 1.0),
            ('VL', public_sequence('patent-holdout-truth', 'faricimab', 'ANG2-LC')[:108],
             'rhesus', 'human', 'IGLV3-21*02', 1.0, 'IGLJ3*02', 1.0),
            ('VHH', vhh, 'alpaca', 'alpaca', 'IGHV3-3*01', 0.847, 'IGHJ5*01', 0.923),
        )
        for kind, sequence, hmm_species, species, v, v_identity, j, j_identity in cases:
            with self.subTest(allele=v):
                status, body = asyncio.run(_http_post({'format': 'domain', 'domain_id': 1, 'domain_type': kind, 'aseq': sequence}))
                self.assertEqual(status, 200)
                evidence = body['domain_annotation']['germline']
                self.assertEqual(evidence['aseq_sha256'], aseq_sha256(sequence))
                self.assertEqual((evidence['hmm_species'], evidence['v_species'], evidence['j_species']),
                                 (hmm_species, species, species))
                for segment, allele, identity in (('v', v, v_identity), ('j', j, j_identity)):
                    self.assertEqual(evidence[f'{segment}_allele'], allele)
                    self.assertEqual(evidence[f'{segment}_gene'], allele.split('*')[0])
                    self.assertAlmostEqual(evidence[f'{segment}_identity'], identity, delta=0.0005)

        engine = variable_numbering.check_numbering_runtime()
        _, vectors, hits = engine.run_hmmer([('vhh', vhh)], ncpu=1)[0]
        restricted = engine.run_germline_assignment(vectors[0], vhh, hits[0]['chain_type'], allowed_species=['human'])
        self.assertEqual(restricted['v_gene'][0], ('human', 'IGHV3-23*04'))
        self.assertAlmostEqual(restricted['v_gene'][1], 0.816, delta=0.0005)

    def test_germline_failure_preserves_numbering_and_redacts_input(self) -> None:
        engine = variable_numbering.check_numbering_runtime()
        sequence = public_sequence('patent-holdout-truth', 'faricimab', 'VEGF-HC')[:123]
        item = ('domain0', sequence)
        alignment, = engine.run_hmmer([item], ncpu=1)
        with (mock.patch.object(engine, 'run_germline_assignment', side_effect=RuntimeError(sequence)),
              self.assertLogs('uvicorn.error', level=logging.WARNING) as logs):
            result = variable_numbering._number_one(engine, item, 'VH', alignment)
        self.assertNotIn('germline', result)
        self.assertEqual(len(result['variable_numbering']), 2)
        self.assertEqual(result['unavailable'], [f'Germline unavailable: {variable_numbering.RUNTIME_ERROR}'])
        self.assertNotIn(sequence, '\n'.join(logs.output))

    def test_real_anarci_insertions_partial_coverage_and_no_hit(self) -> None:
        variable_numbering.check_numbering_runtime()
        # Faricimab VH from the public patent fixture, with a Kabat insertion
        # loop and an IMGT loop insertion. Add or trim termini only.
        chains, _ = reference_request()
        sequence = next(chain.sequence[:129] for chain in chains if chain.name == 'reference-1')
        for submitted, first, last in (('MMMMMM' + sequence + 'SSSSGGGGSSSS', 7, 135), (sequence[13:-10], 1, 92)):
            with self.subTest(length=len(submitted)):
                status, payload = asyncio.run(_http_post({'format': 'domain', 'domain_id': 20, 'domain_type': 'VH', 'aseq': submitted}))
                self.assertEqual(status, 200)
                annotation = payload['domain_annotation']
                self.assertEqual(annotation['domain_id'], 20)
                if first == 1:
                    self.assertEqual(annotation['germline']['v_gene'], 'IGHV1-2')
                    self.assertNotIn('j_gene', annotation)
                else:
                    self.assertNotIn('unavailable', annotation)
                kabat, imgt = annotation['variable_numbering']
                self.assertEqual([kabat['scheme'], imgt['scheme']], ['Kabat', 'IMGT'])
                self.assertTrue(any(site['insertion'] for site in kabat['residues']))
                for evidence in (kabat, imgt):
                    self.assert_bound_sites(evidence, submitted)
                    self.assertEqual((evidence['source'], evidence['source_version']), ('ANARCI', variable_numbering.ANARCI_VERSION))
                    self.assertEqual((evidence['residues'][0]['domain_position'], evidence['residues'][-1]['domain_position']), (first, last))
        no_hit = asyncio.run(_http_post({'format': 'domain', 'domain_id': 20, 'domain_type': 'VH', 'aseq': 'GHKP' * 8}))[1]['domain_annotation']
        self.assertNotIn('variable_numbering', no_hit)
        self.assertTrue(all('no variable-domain hit' in reason for reason in no_hit['unavailable']))
        vhh = public_sequence('independent-full-chain-v1', 'caplacizumab', 'A')[:128]
        status, payload = asyncio.run(_http_post({'format': 'domain', 'domain_id': 32, 'domain_type': 'VHH', 'aseq': vhh}))
        self.assertEqual(status, 200)
        self.assertEqual([evidence['scheme'] for evidence in payload['domain_annotation']['variable_numbering']], ['Kabat', 'IMGT'])
        for evidence in payload['domain_annotation']['variable_numbering']:
            self.assert_bound_sites(evidence, vhh)


class DefaultLibraryTests(EvidenceAssertions):
    # reference/default/README.md
    def test_reference_bundle_matches_manifest(self) -> None:
        manifest = json.loads((RELEASE_MODELS / 'model-manifest.json').read_text())
        profiles = json.loads((RELEASE_MODELS / 'profiles.json').read_text())
        self.assertEqual(manifest['hmm_sha256'], sha256((RELEASE_MODELS / 'reference.hmm').read_bytes()).hexdigest())
        self.assertCountEqual(manifest['profiles'], profiles.keys())
        for suffix in ('h3f', 'h3i', 'h3m', 'h3p'):
            self.assertGreater((RELEASE_MODELS / f'reference.hmm.{suffix}').stat().st_size, 0)


    def test_gallery_snapshots_match_real_annotation_route(self) -> None:
        root = Path(__file__).resolve().parents[2]
        subprocess.run([sys.executable, str(root / 'scripts/generate-gallery-snapshots.py'), '--check',
                        '--models', RELEASE_MODELS], cwd=root, check=True)

    def test_masked_library_maintains_constant_evidence_without_anarci(self) -> None:
        root = Path(__file__).resolve().parents[2]
        template = json.loads((root / 'packages/core/src/abml-library-snapshots.json').read_text())['igg1']
        sequences = template['domainSequences']
        chains = [''.join(sequences[str(i)] for i in ids) for ids in (range(1, 6), (6, 7), range(8, 13), (13, 14))]
        self.assertTrue(all('X' in chain for chain in chains))
        fasta = '\n'.join(f'>Chain-{i}\n{chain}' for i, chain in enumerate(chains, 1))
        scanner = self.scanner()
        for reason in (variable_numbering.RUNTIME_ERROR, variable_numbering.TIMEOUT, 'ANARCI found no variable-domain hit.'):
            with self.subTest(reason=reason), mock.patch.object(api, 'local_scanner', return_value=scanner), \
                    mock.patch.object(variable_numbering, '_run_worker', return_value=reason):
                status, body = asyncio.run(_http_post({'format': 'fasta', 'text': fasta}))
                self.assertEqual(status, 200)
                result, = body['molecules']
                self.assertEqual(result['abml'], template['abml'])
                self.assertEqual(len(result['structure_annotations']['disulfides']), 4)
                self.assertEqual(len(result['domain_annotations']), len(template['domainAnnotations']))
                for actual, expected in zip(result['domain_annotations'], template['domainAnnotations']):
                    if 'eu' in expected:
                        self.assertEqual(actual['eu']['residues'], expected['eu']['residues'])
                    else:
                        self.assertTrue(any(reason in warning for warning in actual['unavailable']))
                        self.assertNotIn('variable_numbering', actual)

    def test_library_snapshots_match_real_annotation_route(self) -> None:
        root = Path(__file__).resolve().parents[2]
        subprocess.run([sys.executable, str(root / 'scripts/generate-library-snapshots.py'), '--check',
                        '--models', RELEASE_MODELS], cwd=root, check=True)

    def scanner(self, eu_reference_path: Path | None = None) -> api.ProfileScanner:
        release = RELEASE_MODELS
        profiles = json.loads((release / 'profiles.json').read_text())
        return api.ProfileScanner(release / 'reference.hmm', profiles,
                                  eu_reference_path=eu_reference_path or release / 'eu-references.json')

    # docs/antibody-engineering-qa.md — Phase 2
    def test_five_subclass_import_scope(self) -> None:
        scanner = self.scanner()
        vh = public_sequence('patent-truth', 'trastuzumab', 'HC').split('ASTKGPS')[0]
        for reference, hinge, label in (
            ('P01857', 'EPKSCDKTHTCPPCPA', 'IgG1'),
            ('Y14737', 'EPKSCDKTHTCPPCPA', 'IgG1(REM)'),
            ('P01861', 'ESKYGPPCPSCPA', 'IgG4'),
            ('P01859', 'ERKCCVECPPCP', 'IgG2'),
            ('P01860', 'ELKTPLGDTTHTCPRCP' + 'EPKSCDTPPPCPRCP' * 3 + 'A', 'IgG3'),
        ):
            with self.subTest(label=label), mock.patch.object(api, 'local_scanner', return_value=scanner):
                base = 'P01857' if reference == 'Y14737' else reference
                ch1, ch2, ch3 = (scanner.eu_references[f'{base}_{name}'] for name in ('CH1', 'CH2', 'CH3'))
                if reference == 'Y14737':
                    ch1 = ch1[:-2] + 'R' + ch1[-1]
                    ch3 = ch3[:14] + 'E' + ch3[15:16] + 'M' + ch3[17:]
                seq = vh + ch1 + hinge + ch2 + ch3 + 'GK'
                status, data = asyncio.run(_http_post({'format': 'fasta', 'text': f'>HC\n{seq}'}))
                self.assertEqual(status, 200)
                result, = data['molecules']
                self.assertEqual(''.join(final_sequences(result).values()), seq)
                self.assertEqual(any(w['code'] == 'outside_scope' for w in result['warnings']), label in {'IgG2', 'IgG3'})
                for record in result['domain_annotations']:
                    if record['domain_type'] in {'CH1', 'CH2', 'CH3'}:
                        self.assertEqual(record['eu']['reference'], reference)
                        if label in {'IgG2', 'IgG3'}:
                            self.assertFalse(record['eu']['presets'])

    # docs/antibody-engineering-qa.md#library-固定参考序列
    def test_fab2_requires_two_matched_subclass_hinges_with_both_cysteines(self) -> None:
        scanner = self.scanner()
        vh = public_sequence('patent-truth', 'trastuzumab', 'HC').split('ASTKGPS')[0]
        light = public_sequence('patent-truth', 'trastuzumab', 'LC')
        igg4_fd = vh + scanner.eu_references['P01861_CH1']
        igg4 = igg4_fd + 'ESKYGPPCPSC'
        igg1 = vh + scanner.eu_references['P01857_CH1'] + 'EPKSCDKTHTCPPC'
        cases = (
            ('IgG4', igg4, 2, ''),
            ('tagged', igg4 + 'HHHHHH', 2, ''),
            ('leader', 'MKWVTFISLLFLFSSAYS' + igg4, 2, ''),
            ('unknown', igg4 + 'QQQQQQ', 0, 'requires review'),
            ('missing C229', igg4[:-1] + 'S', 0, 'require both EU C226 and C229'),
            ('mixed subclass', igg1, 0, "mixed-subclass F(ab')₂ requires review (P01861 / P01857)"),
        )
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            for case, second, bond_count, review in cases:
                with self.subTest(case=case):
                    fasta = f'>H1\n{igg4}\n>L1\n{light}\n>H2\n{second}\n>L2\n{light}'
                    status, body = asyncio.run(_http_post({'format': 'fasta', 'text': fasta}))
                    self.assertEqual(status, 200)
                    molecule, = body['molecules']
                    bonds = molecule.get('structure_annotations', {}).get('disulfides', [])
                    hh = [bond for bond in bonds if {bond[side]['chain'] for side in ('left', 'right')} == {'H1', 'H2'}]
                    self.assertEqual(len(hh), bond_count)
                    if review:
                        self.assertTrue(any(review in note for note in molecule['pending']), molecule['pending'])
                    if bond_count:
                        self.assertEqual([tuple(bond[side]['chainPosition'] for side in ('left', 'right')) for bond in hh],
                                         [(p, p + second.index(igg4)) for p in (len(igg4_fd) + 8, len(igg4))])
                        self.assertEqual([bond['source'] for bond in hh], [
                            "Paired F(ab')₂ hinges · P01861 EU C226", "Paired F(ab')₂ hinges · P01861 EU C229",
                        ])
                    if case != 'mixed subclass':
                        self.assertEqual(len(bonds) - len(hh), 2, 'Retain both Fab H–L bonds')

    def test_benchmark_scores_the_same_final_domains_and_pairs_as_api(self) -> None:
        nbalfa = ''.join((ACCEPTANCE / '6i2g-nbalfa-chain-a.fasta').read_text().splitlines()[1:])[2:]
        tandem = public_sequence('independent-full-chain-v2', 'ozoralizumab', 'tandem-VHH')
        conventional = public_sequence('patent-truth', 'trastuzumab', 'HC').split('ASTKGPS')[0]
        fixtures = (
            ('NbALFA', nbalfa, ['VHH']),
            ('ozoralizumab', tandem, ['VHH', 'L', 'VHH', 'L', 'VHH']),
            ('conventional', conventional, ['VH']),
        )
        payload = 'ID,Chain,Sequence\n' + ''.join(f'{name},A,{sequence}\n' for name, sequence, _ in fixtures)
        chains = recognize.read_chains(payload, 'csv')
        expected = {(name, 'A'): ' '.join(order) for name, _, order in fixtures}
        scanner = self.scanner()
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, response = asyncio.run(_http_post({'format': 'csv', 'text': payload}))
        self.assertEqual(status, 200)
        raw = scanner.scan(chains)
        trace = {}
        single = scan_in_batches(scanner, chains, 1, trace=trace)
        batched = scan_in_batches(scanner, chains, 64)
        self.assertEqual(single, batched)
        self.assertEqual(score(expected, single)['exact_domain_order_chains'], len(fixtures))
        for observed, served in zip(single, response['molecules'], strict=True):
            with self.subTest(molecule=observed['id']):
                for field in ('abml', 'fab_pair_candidates', 'fc_pair_candidates', 'common_light_pair_candidates'):
                    self.assertEqual(observed[field], served[field])
                self.assertEqual(
                    [(d['type'], d['start'], d['end']) for d in observed['chains'][0]['domains']],
                    [(d['type'], d['start'], d['end']) for d in served['chains'][0]['domains']],
                )
        for chain, hits in zip(chains, raw, strict=True):
            self.assertEqual(trace[chain.molecule, chain.name]['hits'], hits)

    def test_vhh_heuristics_preserve_sequence_and_report_classification_uncertainty(self) -> None:
        vh = public_sequence('patent-truth', 'trastuzumab', 'HC').split('ASTKGPS')[0]
        self.assertEqual((len(vh), vh[109]), (120, 'W'))
        mutant = vh[:109] + 'R' + vh[110:]  # IMGT W118R in the conventional VH.
        strict = public_sequence('independent-full-chain-v2', 'envafolimab', 'VHH-Fc')
        cases = (('conventional', vh, 'VH', None), ('W118R', mutant, 'VH', None),
                 ('strict', strict, 'VHH', 'strict'))
        with mock.patch.object(api, 'local_scanner', return_value=self.scanner()):
            for name, sequence, kind, rule in cases:
                with self.subTest(name=name):
                    status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>{name}\n{sequence}'}))
                    self.assertEqual(status, 200)
                    molecule, = body['molecules']
                    chain, = molecule['chains']
                    domain = chain['domains'][0]
                    self.assertEqual(domain['type'], kind)
                    sequences = final_sequences(molecule)
                    self.assertEqual(''.join(sequences[d['id']] for d in chain['domains']), sequence)
                    reviews = [note for note in molecule['pending'] if 'VHH classification candidate' in note]
                    evidence = next(r for r in molecule['domain_annotations'] if r['domain_id'] == domain['id'])
                    warnings = [w for w in molecule['warnings'] if w['code'] == 'vhh_classification']
                    if rule == 'contextual':
                        self.assertEqual(evidence['classification_review'],
                                         {'current': 'VHH', 'alternate': 'VH', 'rule': rule})
                        self.assertEqual([w['domain_ids'] for w in warnings], [[domain['id']]])
                    else:
                        self.assertNotIn('classification_review', evidence)
                        self.assertEqual(warnings, [])
                    if rule is None:
                        self.assertNotIn('classification', domain)
                        self.assertEqual(reviews, [])
                        continue
                    self.assertEqual(domain['profile_confidence'], 'high')
                    self.assertEqual(domain['confidence'], 'tentative' if rule == 'contextual' else 'high')
                    classification = domain['classification']
                    self.assertEqual((classification['candidate'], classification['confidence'], classification['rule']),
                                     ('VHH', 'tentative', rule))
                    self.assertEqual(classification['source'], 'ANARCI')
                    observed = {site['position']: site['observed'] for site in classification['observed_sites']}
                    self.assertEqual(''.join(observed[pos] for pos in (42, 49, 50, 52, 118)),
                                     'VGLWR' if rule == 'contextual' else 'FERRW')
                    self.assertEqual(len(reviews), int(rule == 'contextual'))
                    if rule == 'contextual':
                        self.assertIn('review VH/VHH classification', reviews[0])

    def test_public_vhh_import_with_default_library(self) -> None:
        v2 = 'independent-full-chain-v2'
        tandem = public_sequence(v2, 'ozoralizumab', 'tandem-VHH')
        cases = (
            ('ozoralizumab-domain-1', tandem[:115], (('VHH', 115),), ('VGLWR',)),
            ('ozoralizumab', tandem, (('VHH', 115), ('L', 124), ('VHH', 239), ('L', 248), ('VHH', 363)),
             ('VGLWR', 'VGLWS', 'VGLWR')),
            ('caplacizumab', public_sequence('independent-full-chain-v1', 'caplacizumab', 'A'),
             (('VHH', 128), ('L', 131), ('VHH', 259)), ('FGRLW', 'FGRLW')),
            ('envafolimab', public_sequence(v2, 'envafolimab', 'VHH-Fc'),
             (('VHH', 128), ('H', 144), ('CH2', 254), ('CH3', 360)), ('FERRW',)),
        )
        scanner = self.scanner()
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            for name, sequence, expected, signatures in cases:
                with self.subTest(name=name):
                    status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>{name}\n{sequence}'}))
                    self.assertEqual(status, 200)
                    molecule, = body['molecules']
                    chain, = molecule['chains']
                    domains = chain['domains']
                    self.assertEqual(tuple((d['type'], d['end']) for d in domains), expected)
                    self.assertEqual([d['start'] for d in domains], [1, *(end + 1 for _, end in expected[:-1])])
                    self.assertEqual(molecule['fab_pair_candidates'], [])
                    abml_chain = molecule['abml'].splitlines()[0]
                    self.assertEqual(re.findall(r'\b(VHH|VH|L|H|CH2|CH3)(?:\.[a-z]+)?[>@+_!*]*\(', abml_chain),
                                     [kind for kind, _ in expected])
                    if name == 'envafolimab':
                        # The published VHH-Fc hinge is EPKSSDKTHTCPPCPA: C220S, because the chain
                        # has no light chain to pair with EU C220.
                        hinge, = (r for r in molecule['domain_annotations'] if r['domain_type'] == 'H')
                        self.assertEqual(hinge['eu']['presets'], ['C220S'])
                        self.assertIn('[MOD:OTHER,NOTE:C220S]', abml_chain)
                    asequences = final_sequences(molecule)
                    ids = [int(index) for index in re.findall(r'\((\d+)', abml_chain)]
                    self.assertEqual(ids, [d['id'] for d in domains])
                    self.assertEqual(''.join(asequences[index] for index in ids), sequence)
                    records = [r for r in molecule['domain_annotations'] if 'variable_numbering' in r]
                    self.assertEqual([(r['domain_id'], r['domain_type']) for r in records],
                                     [(d['id'], 'VHH') for d in domains if d['type'] == 'VHH'])
                    self.assertEqual(len(records), len(signatures))
                    for record, signature in zip(records, signatures):
                        kabat, imgt = record['variable_numbering']
                        self.assertEqual((kabat['scheme'], imgt['scheme']), ('Kabat', 'IMGT'))
                        for evidence in (kabat, imgt):
                            self.assertEqual(evidence['source'], 'ANARCI')
                            self.assert_bound_sites(evidence, asequences[record['domain_id']])
                        sites = {site['position']: site['observed'] for site in imgt['residues'] if not site['insertion']}
                        self.assertEqual(''.join(sites[pos] for pos in (42, 49, 50, 52, 118)), signature)

    def test_public_nbalfa_alpaca_requires_review(self) -> None:
        fasta = (ACCEPTANCE / '6i2g-nbalfa-chain-a.fasta').read_text(encoding='ascii')
        deposited, = recognize.read_chains(fasta, 'fasta')
        self.assertEqual(sha256(deposited.sequence.encode('ascii')).hexdigest(),
                         '536976af8d604b4eb27e6762a60920259a0e4ce102287e0891cb39bf1c458e53')
        # 6I2G entity 1, label-sequence positions 3–124: unchanged VHH domain without the leading SG.
        domain_sequence = deposited.sequence[2:]
        scanner = self.scanner()
        for name, sequence, expected in (
            ('domain', domain_sequence, [('VHH', 1, 122)]),
            ('deposited', deposited.sequence, [('X', 1, 2), ('VHH', 3, 124)]),
        ):
            with self.subTest(name=name):
                text = f'>{name}\n{sequence}'
                chains = recognize.read_chains(text, 'fasta')
                initial, = recognize.annotate(chains, scanner.scan(chains), scanner.eu_references)
                self.assertEqual([d['type'] for d in initial['chains'][0]['domains'] if d['confidence'] == 'high'], ['VH'])
                with mock.patch.object(api, 'local_scanner', return_value=scanner):
                    status, body = asyncio.run(_http_post({'format': 'fasta', 'text': text}))
                self.assertEqual(status, 200)
                molecule, = body['molecules']
                chain, = molecule['chains']
                self.assertEqual([(d['type'], d['start'], d['end']) for d in chain['domains']], expected)
                asequences = final_sequences(molecule)
                self.assertEqual(''.join(asequences[d['id']] for d in chain['domains']), sequence)
                record, = [r for r in molecule['domain_annotations'] if 'variable_numbering' in r]
                self.assertEqual(record['domain_type'], expected[-1][0])
                self.assertEqual(record['classification_review']['rule'], 'alpaca')
                self.assertTrue(recognize.alpaca_evidence(record))
                self.assertEqual(asequences[record['domain_id']], domain_sequence)
                self.assertRegex(molecule['abml'].splitlines()[0], rf'\b{expected[-1][0]}\.[a-z]+\({record["domain_id"]}\)')
                kabat, imgt = record['variable_numbering']
                self.assertEqual((kabat['scheme'], imgt['scheme']), ('Kabat', 'IMGT'))
                for evidence in (kabat, imgt):
                    self.assertEqual(evidence['source'], 'ANARCI')
                    self.assert_bound_sites(evidence, domain_sequence)
                sites = {site['position']: site['observed'] for site in imgt['residues'] if not site['insertion']}
                self.assertEqual(''.join(sites[pos] for pos in (42, 49, 50, 52, 118)), 'YRRMW')

    def test_public_vhh_import_keeps_conventional_fab_as_vh_vl(self) -> None:
        fasta = '\n'.join(f'>{chain}\n{public_sequence("patent-truth", "trastuzumab", chain)}' for chain in ('HC', 'LC'))
        with mock.patch.object(api, 'local_scanner', return_value=self.scanner()):
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': fasta}))
        self.assertEqual(status, 200)
        molecule, = body['molecules']
        self.assertEqual([[d['type'] for d in c['domains']] for c in molecule['chains']],
                         [['VH', 'CH1', 'H', 'CH2', 'CH3'], ['VL', 'CL']])
        pair, = molecule['fab_pair_candidates']
        self.assertEqual((pair['heavy'], pair['light']), ('HC', 'LC'))
        self.assertNotIn('VHH', molecule['abml'])
        self.assertEqual([w['code'] for w in molecule['warnings']], ['UNPAIRED-FREE-CYS'] * 2)
        self.assertEqual(molecule['pending'], [f'UNPAIRED-FREE-CYS · domain 3 · residue {p}' for p in (11, 14)])

    # docs/antibody-engineering-qa.md#vhvhh-分类与复核
    def test_light_chain_fusion_has_fab_disulfide_and_numbered_review(self) -> None:
        heavy = public_sequence('patent-truth', 'trastuzumab', 'HC')
        light = public_sequence('patent-truth', 'trastuzumab', 'LC')
        # The same conventional VH is unpaired in the added linked module.
        fusion = heavy.split('ASTKGPS')[0]
        for copies in (1, 2):
            with self.subTest(copies=copies):
                fasta = ''.join(f'>HC{i}\n{heavy}\n>LC{i}\n{fusion}{"GGGGS" * 3}{light}\n' for i in range(copies))
                with mock.patch.object(api, 'local_scanner', return_value=self.scanner()):
                    status, body = asyncio.run(_http_post({'format': 'fasta', 'text': fasta}))
                self.assertEqual(status, 200)
                molecule, = body['molecules']
                self.assertEqual(len(molecule['fab_pair_candidates']), copies)
                types = {d['id']: d['type'] for chain in molecule['chains'] for d in chain['domains']}
                bonds = molecule['structure_annotations']['disulfides']
                self.assertEqual(sum({types[bond[side]['domainId']] for side in ('left', 'right')} == {'H', 'CL'}
                                     for bond in bonds), copies)
                self.assertEqual(len(re.findall(r'CH1\(\d+:\d+\)', molecule['abml'])), copies)
                self.assertEqual({w['code'] for w in molecule['warnings']}, {'vhh_classification', 'UNPAIRED-FREE-CYS'} if copies == 1 else {'vhh_classification'})
                for bond in bonds:
                    if types[bond['right']['domainId']] == 'CL':
                        self.assertEqual(bond['right']['chainPosition'], len(fusion) + 15 + len(light))
                self.assertEqual(molecule['abml'].count('VH.b'), copies)
                self.assertEqual(molecule['abml'].count('VL.a'), copies)
                self.assertEqual(molecule['abml'].count('VH.a'), copies)
                reviews = [r for r in molecule['domain_annotations'] if 'classification_review' in r]
                self.assertEqual(len(reviews), copies)
                for record in reviews:
                    self.assertEqual(record['classification_review']['rule'], 'topology')
                    self.assertEqual([m['scheme'] for m in record['variable_numbering']], ['Kabat', 'IMGT'])
                    for evidence in record['variable_numbering']:
                        self.assert_bound_sites(evidence, fusion)

    def test_public_common_light_and_clinical_igg1_allotype(self) -> None:
        scanner = self.scanner()
        for name, chain_names in (('emicizumab', ('Q499-z121', 'J327-z119', 'L404-k')),
                                  ('trastuzumab', ('HC', 'LC'))):
            with self.subTest(name=name), mock.patch.object(api, 'local_scanner', return_value=scanner):
                fasta = '\n'.join(f'>{chain}\n{public_sequence("patent-truth", name, chain)}' for chain in chain_names)
                status, body = asyncio.run(_http_post({'format': 'fasta', 'text': fasta}))
            self.assertEqual(status, 200)
            result, = body['molecules']
            if name == 'emicizumab':
                candidate, = result['common_light_pair_candidates']
                self.assertEqual((candidate['heavy'], candidate['light']), (list(chain_names[:2]), chain_names[2]))
                self.assertEqual(len([note for note in result['pending'] if 'CL record is shared' in note]), 2)
            else:
                ch3 = next(record['eu'] for record in result['domain_annotations'] if record['domain_type'] == 'CH3')
                self.assertEqual(ch3['reference_version'], 'G1m17,nG1m1')
                self.assertEqual(ch3['substitutions'], [])

    def test_igg1_k214_keeps_its_ch3_reference_after_e356k_on_import(self) -> None:
        original = public_sequence('patent-truth', 'trastuzumab', 'HC')
        scanner = self.scanner()
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>HC\n{original}'}))
            self.assertEqual(status, 200)
            molecule, = body['molecules']
            records = {record['domain_type']: record['eu'] for record in molecule['domain_annotations'] if 'eu' in record}
            k214, = [site for site in records['CH1']['residues'] if site['eu'] == 214]
            e356, = [site for site in records['CH3']['residues'] if site['eu'] == 356]
            self.assertEqual((k214['observed'], e356['reference'], e356['observed']), ('K', 'E', 'E'))
            index = e356['chain_position'] - 1
            self.assertEqual(original[index], 'E')
            edited = original[:index] + 'K' + original[index + 1:]
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>HC\n{edited}'}))
        self.assertEqual(status, 200)
        molecule, = body['molecules']
        ch3, = [record['eu'] for record in molecule['domain_annotations'] if record['domain_type'] == 'CH3']
        self.assertEqual((ch3['reference'], ch3['reference_version']), ('P01857', 'G1m17,nG1m1'))
        self.assertEqual([change['name'] for change in ch3['substitutions']], ['E356K'])
        self.assertEqual({site['eu']: (site['reference'], site['observed']) for site in ch3['residues']
                          if site['eu'] in {356, 358}}, {356: ('E', 'K'), 358: ('M', 'M')})

    def test_igg1_fc_fragment_reports_shared_ch3_reference_on_import(self) -> None:
        # Trastuzumab HC hinge starts at physical position 219 in the frozen mature sequence.
        fc = public_sequence('patent-truth', 'trastuzumab', 'HC')[218:]
        with mock.patch.object(api, 'local_scanner', return_value=self.scanner()):
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>Fc\n{fc}'}))
        self.assertEqual(status, 200)
        molecule, = body['molecules']
        ch3, = [record['eu'] for record in molecule['domain_annotations'] if record['domain_type'] == 'CH3']
        self.assertEqual((ch3['reference'], ch3['reference_version']), ('P01857', 'G1m17,nG1m1 / IGHG1*03'))
        self.assertEqual(ch3['substitutions'], [])
        self.assertEqual(molecule['pending'], [f'UNPAIRED-FREE-CYS · domain 1 · residue {p}' for p in (5, 11, 14)])

    def test_faricimab_import_recognizes_ihh_aaa_and_ch3_terminal_lysine(self) -> None:
        name = 'faricimab'
        retained = public_sequence('patent-holdout-truth', name, 'ANG2-HC')
        clipped = public_sequence('patent-holdout-truth', name, 'VEGF-HC')[:-1]
        with mock.patch.object(api, 'local_scanner', return_value=self.scanner()):
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>retained\n{retained}\n>clipped\n{clipped}'}))
        self.assertEqual(status, 200)
        molecule, = body['molecules']
        sequences = final_sequences(molecule)
        evidence = {record['domain_id']: record for record in molecule['domain_annotations']}
        for chain, lysine in zip(molecule['chains'], (True, False)):
            with self.subTest(chain=chain['name']):
                ch2, ch3 = [evidence[domain['id']] for domain in chain['domains'] if domain['type'] in {'CH2', 'CH3'}]
                self.assertIn('IHH-AAA-CH2', ch2['eu']['presets'])
                eu = ch3['eu']
                self.assertIn('IHH-AAA-CH3', eu['presets'])
                self.assertNotIn(ch3['domain_id'], {item['domain_id'] for item in ch2['eu'].get('dependencies', [])})
                self.assertEqual('K447del' in eu['presets'], not lysine)
                self.assertEqual(eu['residues'][-1]['eu'], 447 if lysine else 446)
                self.assert_bound_sites(eu, sequences[ch3['domain_id']])

    def test_fc_catalog_import_prioritizes_combinations_and_resolves_reverse_kih(self) -> None:
        original = public_sequence('patent-truth', 'trastuzumab', 'HC')
        scanner = self.scanner()
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, baseline = asyncio.run(_http_post({'format': 'fasta', 'text': f'>native\n{original}'}))
            self.assertEqual(status, 200)
            sites = {site['eu']: site for record in baseline['molecules'][0]['domain_annotations']
                     if record['domain_type'] in {'CH2', 'CH3'} for site in record['eu']['residues']}

            def edits(changes: dict[int, str]) -> str:
                residues = list(original)
                for position, residue in changes.items():
                    residues[sites[position]['chain_position'] - 1] = residue
                return ''.join(residues)

            knob = edits({239: 'D', 330: 'L', 332: 'E', 236: 'A', 349: 'C', 366: 'W', 434: 'A', 435: 'R', 436: 'F'})
            hole = edits({250: 'Q', 354: 'C', 366: 'S', 368: 'A', 407: 'V', 428: 'L', 435: 'R', 436: 'F'})
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>knob\n{knob}\n>hole\n{hole[:-2]}'}))
        self.assertEqual(status, 200)
        molecule, = body['molecules']
        expected = [
            ['GASDALIE'], ['RF', 'KIH-knob', 'KIH-Y349C', 'N434A'],
            ['QL-CH2'], ['RF', 'KIH-hole', 'KIH-S354C', 'GKdel', 'QL-CH3'],
        ]
        self.assertEqual([record['eu']['presets'] for record in molecule['domain_annotations']
                          if record['domain_type'] in {'CH2', 'CH3'}], expected)
        self.assertIn('[MOD:ENHANCEFCGR,NOTE:GASDALIE]', molecule['abml'])
        self.assertTrue({'fc_rf_fcrn', 'fc_rf_pair'} <= {warning['code'] for warning in molecule['warnings']})
        self.assertTrue(any(bond['evidence'] == 'predicted' and 'C349 / C354' in bond['source']
                            for bond in molecule['structure_annotations']['disulfides']))

    def test_faricimab_refresh_treats_fc_presets_as_contextual_but_preserves_local_numbering(self) -> None:
        sequence = public_sequence('patent-holdout-truth', 'faricimab', 'VEGF-HC')
        scanner = self.scanner()
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>heavy\n{sequence}'}))
            self.assertEqual(status, 200)
            molecule, = body['molecules']
            sequences = final_sequences(molecule)
            ch2, ch3 = ({'domain_id': domain['id'], 'domain_type': domain['type'], 'aseq': sequences[domain['id']]}
                        for domain in molecule['chains'][0]['domains'] if domain['type'] in {'CH2', 'CH3'})
            for context, combined in (([ch2, ch3], True), ([ch2, {'domain_id': 99, 'domain_type': 'X', 'aseq': 'M' * 20}, ch3], False),
                                      ([ch2, {'domain_id': 99, 'domain_type': 'L', 'aseq': 'GGGGS' * 4}, ch3], False)):
                for domain, positions in ((ch2, {253, 310}), (ch3, {435})):
                    with self.subTest(context=len(context), type=domain['domain_type']):
                        status, body = asyncio.run(_http_post({'format': 'domain', **domain, 'context': {'domains': context}}))
                        self.assertEqual(status, 200)
                        eu = body['domain_annotation']['eu']
                        self.assertEqual(f"IHH-AAA-{domain['domain_type']}" in eu['presets'], combined)
                        self.assertTrue(positions <= {site['eu'] for site in eu['residues']})

    def test_public_crossmab_and_tandem_fab_bonds_are_locally_inferred(self) -> None:
        scenarios = (
            ('patent-holdout-truth', 'faricimab', {
                'ANG2-HC': (236, 242, 245, 365), 'VEGF-HC': (226, 232, 235, 360),
                'VEGF-LC': (214,), 'ANG2-LC': (213,),
            }, ((('ANG2-LC', 213), ('ANG2-HC', 236), 'predicted'),
                (('VEGF-HC', 226), ('VEGF-LC', 214), 'canonical'),
                (('VEGF-HC', 232), ('ANG2-HC', 242), 'canonical'),
                (('VEGF-HC', 235), ('ANG2-HC', 245), 'canonical'),
                (('VEGF-HC', 360), ('ANG2-HC', 365), 'predicted'))),
            ('independent-full-chain-v3', 'cibisatamab', {
                'tandem-HC': (467, 473, 476, 601), 'conventional-HC': (230, 233, 353),
                'conventional-LC': (), 'crossed-LC': (214,),
            }, ((('crossed-LC', 214), ('tandem-HC', 467), 'predicted'),
                (('tandem-HC', 473), ('conventional-HC', 230), 'canonical'),
                (('tandem-HC', 476), ('conventional-HC', 233), 'canonical'),
                (('tandem-HC', 601), ('conventional-HC', 353), 'predicted'))),
            ('independent-full-chain-v2', 'glofitamab', {
                'tandem-HC': (222, 447, 453, 456, 581), 'CD20-HC': (222, 228, 231, 351),
                'CD20-LC': (219,), 'CD3-crossed-LC': (232,),
                'independent-light-copy': (219,),
            }, ((('tandem-HC', 447), ('CD3-crossed-LC', 232), 'predicted'),
                (('tandem-HC', 222), ('CD20-LC', 219), 'canonical'),
                (('CD20-HC', 222), ('independent-light-copy', 219), 'canonical'),
                (('tandem-HC', 453), ('CD20-HC', 228), 'canonical'),
                (('tandem-HC', 456), ('CD20-HC', 231), 'canonical'),
                (('tandem-HC', 581), ('CD20-HC', 351), 'predicted'))),
        )
        for corpus, name, chain_sites, expected in scenarios:
            with self.subTest(name=name):
                sequences = {chain: public_sequence(corpus, name, 'CD20-LC' if chain == 'independent-light-copy' else chain)
                             for chain in chain_sites}
                with mock.patch.object(api, 'local_scanner', return_value=self.scanner()):
                    text = '\n'.join(f'>{chain}\n{sequence}' for chain, sequence in sequences.items())
                    status, payload = asyncio.run(_http_post({'format': 'fasta', 'text': text}))
                self.assertEqual(status, 200)
                molecule, = payload['molecules']
                self.assertEqual(bond_sites(molecule), {frozenset((a, b)): evidence for a, b, evidence in expected})
                asequences = final_sequences(molecule)
                for bond in molecule['structure_annotations']['disulfides']:
                    for site in (bond['left'], bond['right']):
                        self.assertIn(site['chainPosition'], chain_sites[site['chain']])
                        self.assertEqual(site['sequence'], asequences[site['domainId']])
                        self.assertEqual(site['sequence'][site['position'] - 1], 'C')
                        self.assertEqual(sequences[site['chain']][site['chainPosition'] - 1], 'C')
                for text_chain, sequence in zip(molecule['abml'].splitlines()[0].split('|'), sequences.values()):
                    self.assertEqual(''.join(asequences[int(index)] for index in re.findall(r'\((\d+)', text_chain)), sequence)
                if name == 'glofitamab':
                    self.assertNotIn('fab_pairing', {w['code'] for w in molecule['warnings']})
                    self.assertCountEqual([(pair['heavy'], pair['light']) for pair in molecule['fab_pair_candidates']],
                                          [('tandem-HC', 'CD20-LC'), ('CD20-HC', 'independent-light-copy'),
                                           ('tandem-HC', 'CD3-crossed-LC')])
                    self.assertEqual(molecule['structure_annotations']['arms'], [])
                    self.assertEqual(re.findall(r'VH\.([a-z])', molecule['abml']), ['a', 'a', 'b'])
                    tandem = molecule['chains'][0]['domains']
                    self.assertEqual([(d['type'], d['start'], d['end']) for d in tandem[5:8]],
                                     [('L', 343, 344), ('CH1', 345, 442), ('H', 443, 458)])
                else:
                    arm, = molecule['structure_annotations']['arms']
                    short = next(chain for chain in molecule['chains'] if chain['name'] == arm['shortName'])
                    vl_end = 108 if name == 'faricimab' else 109
                    self.assertEqual([(d['type'], d['start'], d['end']) for d in short['domains']],
                                     [('VL', 1, vl_end), ('L', vl_end + 1, vl_end + 2),
                                      ('CH1', vl_end + 3, vl_end + 100)])
                    self.assertEqual(asequences[short['domains'][1]['id']], 'SS')
                    self.assertIn({'placement': 'linker', 'operation': 'insert', 'reference': '', 'observed': 'SS'},
                                  [record.get('observedJunction') for record in molecule['domain_metadata'].values()])
                    fragment, = short['fragments']
                    self.assertEqual(fragment['start'], 209 if name == 'faricimab' else 210)
                    self.assertEqual(fragment['sequence'], 'EPKSC')

    def test_crossed_short_linkers_use_fr4_and_keep_eu_numbering(self) -> None:
        scanner = self.scanner()
        reference = scanner.eu_references['P01857_CH1']
        kappa = public_sequence('patent-holdout-truth', 'faricimab', 'VEGF-LC')[:107]
        lambda_ = public_sequence('patent-holdout-truth', 'faricimab', 'ANG2-LC')[:108]
        queries = {f'{light_type}-{spacer}-{operation}': (vl, spacer, operation, offset)
                   for light_type, vl in (('kappa', kappa), ('lambda', lambda_))
                   for spacer in ('S', 'G', 'SS', 'GS', 'SG', 'GG')
                   for operation, offset in (('insert', 0), ('substitute', 1))}
        text = 'ID,Chain,Sequence\n' + ''.join(f'{name},A,{vl}{spacer}{reference[offset:]}\n'
                                              for name, (vl, spacer, _, offset) in queries.items())
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, payload = asyncio.run(_http_post({'format': 'csv', 'text': text}))
        self.assertEqual(status, 200)
        self.assertEqual({molecule['id'] for molecule in payload['molecules']}, queries.keys())
        for molecule in payload['molecules']:
            name = molecule['id']
            with self.subTest(name=name):
                vl, spacer, operation, offset = queries[name]
                constant = reference[offset:]
                linker_end = len(vl) + len(spacer)
                chain, = molecule['chains']
                self.assertEqual([(d['type'], d['start'], d['end']) for d in chain['domains']],
                                 [('VL', 1, len(vl)), ('L', len(vl) + 1, linker_end),
                                  ('CH1', linker_end + 1, linker_end + len(constant))])
                vl_domain, linker_domain, ch1_domain = chain['domains']
                sequences = final_sequences(molecule)
                self.assertEqual([sequences[d['id']] for d in chain['domains']], [vl, spacer, constant])
                self.assertIn(f"L({linker_domain['id']})[LENGTH:{len(spacer)}]", molecule['abml'])
                ref = 'A' if offset else '-'
                self.assertIn({'placement': 'linker', 'operation': operation,
                                          'reference': '' if ref == '-' else ref, 'observed': spacer},
                                          [record.get('observedJunction') for record in molecule['domain_metadata'].values()])
                evidence = {record['domain_id']: record for record in molecule['domain_annotations']}
                kabat, imgt = evidence[vl_domain['id']]['variable_numbering']
                self.assertEqual((kabat['scheme'], imgt['scheme']), ('Kabat', 'IMGT'))
                for numbering in (kabat, imgt):
                    self.assertEqual(numbering['unnumbered'], 0)
                    self.assert_bound_sites(numbering, vl)
                last = imgt['residues'][-1]
                self.assertEqual((last['position'], last['observed']), (127, vl[-1]))
                eu = evidence[ch1_domain['id']]['eu']
                self.assertEqual(eu['unnumbered'], 0)
                self.assert_bound_sites(eu, constant)
                first = eu['residues'][0]
                self.assertEqual((first['eu'], first['domain_position'], first['chain_position']),
                                 (118 + offset, 1, linker_end + 1))

    def test_igg4_cfae_wt_and_double_are_imported_as_a_candidate(self) -> None:
        wild_type = public_sequence('independent-full-chain-v2', 'dupilumab', 'HC')
        scanner = self.scanner()
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>WT\n{wild_type}'}))
            self.assertEqual(status, 200)
            molecule, = body['molecules']
            ch3, = [record['eu'] for record in molecule['domain_annotations'] if record['domain_type'] == 'CH3']
            sites = {site['eu']: site for site in ch3['residues'] if site['eu'] in {405, 409}}
            self.assertEqual({eu: site['observed'] for eu, site in sites.items()}, {405: 'F', 409: 'R'})
            edited = list(wild_type)
            for eu, residue in ((405, 'L'), (409, 'K')):
                edited[sites[eu]['chain_position'] - 1] = residue
            double = ''.join(edited)
            status, body = asyncio.run(_http_post({'format': 'fasta', 'text': f'>WT\n{wild_type}\n>double\n{double}'}))
        self.assertEqual(status, 200)
        molecule, = body['molecules']
        self.assertEqual(molecule['fc_pair_candidates'], [{
            'chains': ['double', 'WT'],
            'confidence': 'tentative',
            'evidence': 'complementary_cfae_eu_signatures',
        }])
        ch3_records = [record['eu'] for record in molecule['domain_annotations'] if record['domain_type'] == 'CH3']
        self.assertEqual([eu['reference'] for eu in ch3_records], ['P01861', 'P01861'])
        self.assertEqual([change['name'] for change in ch3_records[1]['substitutions']], ['F405L', 'R409K'])
        self.assertNotIn('cFAE-F405L-R409K', ch3_records[0]['presets'])
        self.assertIn('cFAE-F405L-R409K', ch3_records[1]['presets'])

    def test_symmetric_igg4_copies_keep_all_four_canonical_bonds(self) -> None:
        heavy = public_sequence('independent-full-chain-v2', 'dupilumab', 'HC')
        light = public_sequence('independent-full-chain-v2', 'dupilumab', 'LC')
        orders = [['HC2', 'LC1', 'HC1', 'LC2'], ['LC2', 'HC1', 'LC1', 'HC2']]
        with mock.patch.object(api, 'local_scanner', return_value=self.scanner()):
            for order in orders:
                text = '\n'.join(f'>{name}\n{heavy if name.startswith("HC") else light}' for name in order)
                status, payload = asyncio.run(_http_post({'format': 'fasta', 'text': text}))
                self.assertEqual(status, 200)
                molecule, = payload['molecules']
                self.assertEqual({pair['evidence'] for pair in molecule['fab_pair_candidates']}, {'equivalent_fab_copies'})
                bonds = bond_sites(molecule)
                self.assertEqual(set(bonds.values()), {'canonical'})
                self.assertCountEqual([sorted(position for _, position in pair) for pair in bonds],
                                      [[139, 219], [139, 219], [231, 231], [234, 234]])

    def test_hmm_clipped_igg1_pva_gap_remains_part_of_ch2(self) -> None:
        heavy = public_sequence('independent-full-chain-v2', 'avelumab', 'HC')
        scanner = self.scanner()
        for prefix, changes in (('PELLGPS', set()), ('PPVAGPS', {'E233P', 'L234V', 'L235A'})):
            with self.subTest(prefix=prefix), mock.patch.object(api, 'local_scanner', return_value=scanner):
                self.assertIn('PELLGGPS', heavy)
                edited = heavy.replace('PELLGGPS', prefix, 1)
                status, response = asyncio.run(_http_post({'format': 'fasta', 'text': f'>HC\n{edited}'}))
                self.assertEqual(status, 200)
                item, = response['molecules']
                record = next(record for record in item['domain_annotations'] if record['domain_type'] == 'CH2')
                self.assertTrue(final_sequences(item)[record['domain_id']].startswith(prefix))
                eu = record['eu']
                self.assertEqual({site['name'] for site in eu['substitutions'] if 233 <= site['eu'] <= 235}, changes)
                self.assertEqual(eu['deletions'], [{'eu': 236, 'reference': 'G', 'name': 'G236del', 'canonical_gap': True}])

    def test_lambda_fab_connects_c214_to_igg1_or_igg4(self) -> None:
        light = public_sequence('independent-full-chain-v2', 'avelumab', 'LC')
        for name, heavy_end in (('avelumab', 220), ('dupilumab', 131)):
            with self.subTest(name=name), mock.patch.object(api, 'local_scanner', return_value=self.scanner()):
                heavy = public_sequence('independent-full-chain-v2', name, 'HC')
                status, payload = asyncio.run(_http_post({'format': 'fasta', 'text': f'>HC\n{heavy}\n>LC\n{light}'}))
                self.assertEqual(status, 200)
                molecule, = payload['molecules']
                bond, = molecule['structure_annotations']['disulfides']
                evidence = {record['domain_id']: record['eu'] for record in molecule['domain_annotations'] if 'eu' in record}
                endpoints = {site['chain']: site for site in (bond['left'], bond['right'])}
                for chain, position in (('HC', heavy_end), ('LC', 214)):
                    endpoint = endpoints[chain]
                    site, = (item for item in evidence[endpoint['domainId']]['residues'] if item['domain_position'] == endpoint['position'])
                    self.assertEqual((site['eu'], site['observed']), (position, 'C'))

    def test_symmetric_rem_copies_keep_four_canonical_bonds_with_e356k(self) -> None:
        scanner = self.scanner()
        source_heavy = public_sequence('independent-full-chain-v2', 'avelumab', 'HC')
        variable, *_ = sorted(scanner.scan([api.Chain('m', 'HC', source_heavy)])[0], key=lambda hit: (hit.start, -hit.score))
        references = scanner.eu_references
        ch1, ch2, ch3 = (references[f'P01857_{kind}'] for kind in ('CH1', 'CH2', 'CH3'))
        ch1 = ch1[:-2] + 'R' + ch1[-1]
        light = public_sequence('independent-full-chain-v2', 'avelumab', 'LC')
        for residue in ('E', 'K'):
            with self.subTest(eu_356=residue), mock.patch.object(api, 'local_scanner', return_value=scanner):
                rem = ch3[:14] + residue + ch3[15:16] + 'M' + ch3[17:]
                heavy = source_heavy[:variable.end] + ch1 + 'EPKSCDKTHTCPPCPA' + ch2 + rem + 'GK'
                text = f'>HC1\n{heavy}\n>LC1\n{light}\n>HC2\n{heavy}\n>LC2\n{light}'
                status, payload = asyncio.run(_http_post({'format': 'fasta', 'text': text}))
                self.assertEqual(status, 200)
                molecule, = payload['molecules']
                self.assertEqual(list(bond_sites(molecule).values()), ['canonical'] * 4)
                self.assertEqual([record['eu']['reference'] for record in molecule['domain_annotations']
                                  if record['domain_type'] in {'CH1', 'H', 'CH2', 'CH3'}], ['Y14737'] * 8)

    # docs/antibody-engineering-qa.md#cλ-参考与回归
    def test_default_model_classifies_kappa_and_four_lambda_constants(self) -> None:
        release = RELEASE_MODELS
        bundle = json.loads((release / 'eu-references.json').read_text())
        bundle['references'] = {name: seq for name, seq in bundle['references'].items() if not name.endswith('_CL')}
        with TemporaryDirectory() as directory:
            legacy_path = Path(directory) / 'eu-references.json'
            legacy_path.write_text(json.dumps(bundle), encoding='ascii')
            scanner = self.scanner(legacy_path)
        manifest = json.loads((scanner.database.parent / 'model-manifest.json').read_text())
        self.assertEqual(manifest['coverage'], 'default')
        self.assertEqual(manifest['hmm_sha256'], sha256(scanner.database.read_bytes()).hexdigest())
        self.assertEqual(manifest['anarci_hmm_sha256'], variable_numbering.ANARCI_MODEL_SHA256)
        self.assertEqual(set(manifest['profiles']), set(scanner.profiles))
        lambda_profiles = ('P0CG04_CL', 'P0DOY2_CL', 'P0DOY3_CL', 'A0M8Q6_CL')
        profiles = {'P01834_CL', *lambda_profiles}
        self.assertEqual({profile for profile, kind in scanner.profiles.items() if kind == 'CL'}, profiles)
        for suffix in ('h3f', 'h3i', 'h3m', 'h3p'):
            self.assertGreater(scanner.database.with_suffix(f'.hmm.{suffix}').stat().st_size, 0)
        for profile in lambda_profiles:
            with self.subTest(profile=profile), mock.patch.object(api, 'local_scanner', return_value=scanner):
                sequence, digest = CL_REFERENCES[profile]
                status, refreshed = asyncio.run(_http_post({'format': 'domain', 'domain_type': 'CL', 'domain_id': 42, 'aseq': sequence}))
                self.assertEqual(status, 200)
                eu = refreshed['domain_annotation']['eu']
                self.assert_bound_sites(eu, sequence)
                self.assertEqual((eu['reference'], eu['reference_sha256'], eu['coordinate_system']),
                                 (profile.partition('_')[0], digest, 'Kabat'))
                self.assertEqual(eu['substitutions'], [])
                self.assertEqual(eu['unnumbered'], 0)
                cysteine = eu['residues'][-2]
                self.assertEqual((cysteine['domain_position'], cysteine['eu'], cysteine['observed']), (105, 214, 'C'))
        # Independently sourced GSRS full-chain entries (provenance in the v2/v4 manifests).
        samples = (
            ('independent-full-chain-v4', 'ramucirumab', 'LC', 107, 214, 'human_K', 'P01834_CL', (1, 108, 214)),
            ('independent-full-chain-v2', 'dupilumab', 'LC', 112, 219, 'human_K', 'P01834_CL', (1, 108, 214)),
            ('independent-full-chain-v2', 'avelumab', 'LC', 110, 216, 'human_L', 'P0CG04_CL', (1, 107, 215)),
            ('independent-full-chain-v2', 'teclistamab', 'BCMA-LC', 108, 214, 'human_L', 'P0DOY2_CL', (1, 107, 215)),
            ('independent-full-chain-v4', 'nipocalimab', 'LC', 110, 216, 'human_L', 'P0DOY3_CL', (1, 107, 215)),
        )
        for corpus, molecule, chain, junction, length, variable, constant, positions in samples:
            with self.subTest(molecule=molecule), mock.patch.object(api, 'local_scanner', return_value=scanner):
                sequence = public_sequence(corpus, molecule, chain)
                status, response = asyncio.run(_http_post({'format': 'fasta', 'text': f'>{chain}\n{sequence}'}))
                self.assertEqual(status, 200)
                item, = response['molecules']
                self.assertEqual([(d['type'], d['start'], d['end'], d['profile']) for d in item['chains'][0]['domains']],
                                 [('VL', 1, junction, variable), ('CL', junction + 1, length, constant)])
                vl, cl = item['domain_annotations']
                light_type = 'kappa' if variable == 'human_K' else 'lambda'
                self.assertEqual(sum(record.get('lightType') == f'{light_type}' for record in item['domain_metadata'].values()), 2)
                self.assertEqual([evidence['scheme'] for evidence in vl['variable_numbering']], ['Kabat', 'IMGT'])
                for evidence in vl['variable_numbering']:
                    self.assert_bound_sites(evidence, sequence[:junction])
                self.assertNotIn('unavailable', cl)
                target = {'domain_type': 'CL', 'domain_id': 42, 'aseq': sequence[junction:]}
                imported = cl['eu']
                self.assert_bound_sites(imported, target['aseq'])
                self.assertEqual(imported.get('coordinate_system', 'EU'),
                                 'EU' if light_type == 'kappa' else 'Kabat')
                self.assertEqual(imported['reference'], constant.partition('_')[0])
                first, *_, last = imported['residues']
                self.assertEqual((first['domain_position'], first['eu'], last['eu']), positions)
                self.assertEqual(first.get('insertion'), 'A' if light_type == 'lambda' else None)
                self.assertEqual(imported['unnumbered'], positions[0] - 1)
                skipped = {169, 201, 202} if light_type == 'lambda' else set()
                self.assertEqual([site['eu'] for site in imported['residues']],
                                 [position for position in range(positions[1], positions[2] + 1) if position not in skipped])
                status, refreshed = asyncio.run(_http_post(dict(format='domain', **target)))
                self.assertEqual(status, 200)
                self.assertEqual(refreshed['domain_annotation']['domain_id'], 42)
                eu = refreshed['domain_annotation']['eu']
                self.assert_bound_sites(eu, target['aseq'])
                self.assertEqual(eu['reference_sha256'], imported['reference_sha256'])
                self.assertEqual(eu['residues'], [{key: val for key, val in site.items() if key != 'chain_position'}
                                                  for site in imported['residues']])

    # docs/antibody-engineering-qa.md#cλ-参考与回归
    def test_default_model_preserves_frozen_corpus_cl_references(self) -> None:
        lambda_references = {
            ('avelumab', 'LC'): 'P0CG04',
            ('erenumab', 'LC'): 'P0CG04',
            ('epcoritamab', 'CD3-LC'): 'P0DOY2',
            ('teclistamab', 'BCMA-LC'): 'P0DOY2',
            ('teclistamab', 'CD3-LC'): 'P0DOY2',
            ('guselkumab', 'LC'): 'P0DOY2',
            ('tezepelumab', 'LC'): 'P0DOY2',
            ('tralokinumab', 'LC'): 'P0DOY2',
            ('nipocalimab', 'LC'): 'P0DOY3',
        }
        chains = []
        expected = {}
        corpora = [*sorted(ACCEPTANCE.glob('independent-full-chain-v?.csv')),
                   ACCEPTANCE / 'patent-truth.csv', ACCEPTANCE / 'patent-holdout-truth.csv']
        for corpus in corpora:
            with corpus.open(encoding='utf8', newline='') as handle:
                for row in csv.DictReader(handle):
                    if 'CL' in row['Domains'].split():
                        pair = (row['ID'], row['Chain'])
                        sample = '/'.join((corpus.stem, *pair))
                        chains.append(Chain(sample, row['Chain'], row['Sequence']))
                        expected[sample] = [lambda_references.get(pair, 'P01834')]
        self.assertEqual(sum(refs == ['P01834'] for refs in expected.values()), 99)
        self.assertEqual(sum(refs != ['P01834'] for refs in expected.values()), 9)
        actual = {molecule['id']: [record.get('eu', {}).get('reference') for record in molecule['domain_annotations']
                                  if record['domain_type'] == 'CL']
                  for molecule in scan_in_batches(self.scanner(), chains, 32)}
        for sample, references in expected.items():
            with self.subTest(sample=sample):
                self.assertEqual(actual.get(sample), references)

    def test_release_igg4_hinge_import_and_refresh_agree_with_igg4_subclass_metadata(self) -> None:
        scanner = self.scanner()
        sequence = public_sequence('independent-full-chain-v2', 'dupilumab', 'HC')
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, response = asyncio.run(_http_post({'format': 'fasta', 'text': f'>HC\n{sequence}'}))
            self.assertEqual(status, 200)
            molecule, = response['molecules']
            self.assertEqual(sum(record.get('subclass') == 'IgG4' for record in molecule['domain_metadata'].values()), 4)
            hinge_record = next(record for record in molecule['domain_annotations'] if record['domain_type'] == 'H')
            imported = hinge_record['eu']
            domains = molecule['chains'][0]['domains']
            asequences = final_sequences(molecule)
            context = [{'domain_id': 100 + d['id'], 'domain_type': d['type'], 'aseq': asequences[d['id']]} for d in domains]
            hinge_index = next(i for i, domain in enumerate(context) if domain['domain_type'] == 'H')
            target = context[hinge_index]
            status, refreshed = asyncio.run(_http_post(dict(format='domain', **target, context={'domains': context})))
            fc_status, fc_only = asyncio.run(_http_post(dict(format='domain', **target, context={'domains': context[hinge_index:]})))
        self.assertEqual(status, 200)
        self.assertEqual(fc_status, 200)
        eu = refreshed['domain_annotation']['eu']
        self.assertEqual(fc_only['domain_annotation']['eu']['residues'], eu['residues'])
        self.assertEqual(refreshed['domain_annotation']['domain_id'], target['domain_id'])
        self.assert_bound_sites(eu, target['aseq'])
        self.assertEqual(eu['reference'], 'P01861')
        self.assertEqual(eu['presets'], ['S228P'])
        self.assertEqual(eu['substitutions'], [{'domain_position': 10, 'eu': 228, 'reference': 'S', 'observed': 'P', 'name': 'S228P'}])
        self.assertEqual(eu['residues'], [{key: val for key, val in site.items() if key != 'chain_position'}
                                         for site in imported['residues']])
        self.assertEqual(eu['dependencies'], [{**dep, 'domain_id': 100 + dep['domain_id']} for dep in imported['dependencies']])

    def test_release_numbers_a_split_aseq_exactly_once(self) -> None:
        scanner = self.scanner()
        sequence = public_sequence('split-structure-truth', 'MGD21 (5NST)')
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, payload = asyncio.run(_http_post({'format': 'fasta', 'text': f'>heavy\n{sequence}'}))
        self.assertEqual(status, 200)
        molecule, = payload['molecules']
        parts = [domain for domain in molecule['chains'][0]['domains'] if domain.get('split')]
        self.assertEqual([(part['split'], part['start'], part['end']) for part in parts], [(1, 1, 98), (2, 235, 250)])
        final = sequence[:98] + sequence[234:250]
        self.assertEqual(final_sequences(molecule)[parts[0]['id']], final)
        variable, = [record for record in molecule['domain_annotations'] if record['domain_type'] == 'VH']
        self.assertEqual(variable['domain_id'], parts[0]['id'])
        self.assertEqual([map_['scheme'] for map_ in variable['variable_numbering']], ['Kabat', 'IMGT'])
        for evidence in variable['variable_numbering']:
            self.assert_bound_sites(evidence, final)

    def test_release_crossmab_hinge_refresh_reuses_numbering_with_new_ids(self) -> None:
        scanner = self.scanner()
        chains, _ = reference_request()
        fasta = '\n'.join(f'>{chain.name}\n{chain.sequence}' for chain in chains)
        with mock.patch.object(api, 'local_scanner', return_value=scanner):
            status, result = asyncio.run(_http_post({'format': 'fasta', 'text': fasta}))
            self.assertEqual(status, 200)
            molecule, = result['molecules']
            arm, = molecule['structure_annotations']['arms']
            self.assertEqual(arm['longName'], 'reference-1')
            chain = next(chain for chain in molecule['chains'] if chain['name'] == arm['longName'])
            old = next(record['eu'] for record in molecule['domain_annotations'] if record['domain_id'] == arm['hinge'])
            sequences = final_sequences(molecule)
            context = [{'domain_id': 100 + d['id'], 'domain_type': d['type'], 'aseq': sequences[d['id']]} for d in chain['domains']]
            target = next(domain for domain in context if domain['domain_type'] == 'H')
            self.assertEqual(''.join(domain['aseq'] for domain in context), next(c.sequence for c in chains if c.name == arm['longName']))
            status, response = asyncio.run(_http_post(dict(format='domain', **target, context={'domains': context})))
        self.assertEqual(status, 200)
        self.assertEqual(response['domain_annotation']['domain_id'], target['domain_id'])
        refreshed = response['domain_annotation']['eu']
        self.assert_bound_sites(refreshed, target['aseq'])
        self.assertEqual(refreshed['residues'], [{key: val for key, val in site.items() if key != 'chain_position'} for site in old['residues']])
        self.assertEqual(refreshed['dependencies'], [{**dep, 'domain_id': 100 + dep['domain_id']} for dep in old['dependencies']])
        self.assertEqual(refreshed['reference_sha256'], old['reference_sha256'])


if __name__ == '__main__':
    unittest.main()

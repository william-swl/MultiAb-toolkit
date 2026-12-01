import asyncio
import logging
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from fastapi import HTTPException
from pydantic import ValidationError

from . import api


class FakeScanner:
    def __init__(self, database, executable='python3'):
        self.database = database
        self.executable = executable
        self.eu_references = None

    def scan(self, chains):
        return [[] for _ in chains]


class ServiceContractTests(unittest.TestCase):
    def test_ready_requires_executable_and_nonempty_pressed_indexes(self):
        with TemporaryDirectory() as folder:
            database = Path(folder) / 'models.hmm'
            database.write_bytes(b'models')
            for extension in ('h3f', 'h3i', 'h3m', 'h3p'):
                Path(f'{database}.{extension}').write_bytes(b'x')
            with mock.patch.object(api, 'local_scanner', return_value=FakeScanner(database)):
                self.assertEqual(api.readiness(), {'status': 'ready'})
            Path(f'{database}.h3m').write_bytes(b'')
            with mock.patch.object(api, 'local_scanner', return_value=FakeScanner(database)):
                with self.assertRaises(HTTPException) as caught:
                    api.readiness()
            self.assertEqual(caught.exception.status_code, 503)
            Path(f'{database}.h3m').write_bytes(b'x')
            with mock.patch.object(api, 'local_scanner', return_value=FakeScanner(database, 'missing-hmmscan-binary')):
                with self.assertRaises(HTTPException):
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
        with mock.patch.object(api, 'local_scanner', side_effect=OSError('missing')):
            with self.assertRaises(HTTPException) as caught:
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
        with mock.patch.object(api, 'local_scanner', return_value=FakeScanner(Path('unused'))):
            with self.assertRaises(HTTPException) as caught:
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


if __name__ == '__main__':
    unittest.main()

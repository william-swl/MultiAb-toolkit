import logging
import unittest
from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

HAS_FASTAPI = find_spec('fastapi') is not None
if HAS_FASTAPI:
    from fastapi import HTTPException

    from . import api


class FakeScanner:
    def __init__(self, database, executable='python3'):
        self.database = database
        self.executable = executable
        self.eu_references = None

    def scan(self, chains):
        return [[] for _ in chains]


@unittest.skipUnless(HAS_FASTAPI, 'FastAPI is not installed')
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

    def test_invalid_sequences_are_client_errors(self):
        request = api.AnnotationRequest(text='>heavy\nAC1', format='fasta')
        with mock.patch.object(api, 'local_scanner', return_value=FakeScanner(Path('unused'))):
            with self.assertRaises(HTTPException) as caught:
                api.run_annotation(request)
        self.assertEqual(caught.exception.status_code, 422)

    def test_cors_allows_only_configured_local_origins_and_read_methods(self):
        options = next(layer.kwargs for layer in api.app.user_middleware if layer.cls.__name__ == 'CORSMiddleware')
        self.assertEqual(sorted(options['allow_methods']), ['GET', 'POST'])
        self.assertNotIn('*', options['allow_origins'])


if __name__ == '__main__':
    unittest.main()

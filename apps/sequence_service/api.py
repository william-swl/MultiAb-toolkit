import logging
import os
import shutil
import subprocess
from functools import lru_cache
from threading import BoundedSemaphore
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from .recognize import MAX_INPUT, ProfileScanner, UnsupportedProfileDomainError, annotate, read_chains

logger = logging.getLogger('uvicorn.error')
MAX_BODY_BYTES = 4 * MAX_INPUT + 4096
scan_slots = BoundedSemaphore(2)


class AnnotationBodyLimit:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope['type'] != 'http' or scope['method'] != 'POST' or scope['path'] != '/v1/annotate':
            await self.app(scope, receive, send)
            return

        body = bytearray()
        while True:
            message = await receive()
            if message['type'] == 'http.disconnect':
                return
            chunk = message.get('body', b'')
            if len(body) + len(chunk) > MAX_BODY_BYTES:
                await JSONResponse({'detail': 'Annotation request body is too large.'}, status_code=413)(scope, receive, send)
                return
            body.extend(chunk)
            if not message.get('more_body', False):
                break

        delivered = False

        async def limited_receive():
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {'type': 'http.request', 'body': bytes(body), 'more_body': False}

        await self.app(scope, limited_receive, send)

app = FastAPI(title='MultiAb sequence annotations', version='1')
app.add_middleware(AnnotationBodyLimit)
origins = [origin.strip() for origin in os.environ.get('MULTIAB_WEB_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173').split(',') if origin.strip() and origin.strip() != '*']
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=['GET', 'POST'], allow_headers=['Content-Type'])


class AnnotationRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    format: Literal['csv', 'fasta']
    text: str = Field(min_length=1, max_length=MAX_INPUT)
    id: str = Field(default='Molecule 1', min_length=1, max_length=200)


@lru_cache(maxsize=1)
def local_scanner():
    return ProfileScanner.from_environment()


def scanner_unavailable(operation: str, error: Exception) -> HTTPException:
    # Exceptions may include command paths or temporary sequence filenames.
    logger.warning('Sequence service %s failed (%s)', operation, type(error).__name__)
    if isinstance(error, UnsupportedProfileDomainError):
        return HTTPException(503, str(error))
    return HTTPException(503, 'Local profile scan unavailable; check service configuration and pressed HMM database.')


@app.get('/healthz')
def readiness():
    try:
        scanner = local_scanner()
        if not scanner.database.is_file() or not shutil.which(scanner.executable):
            raise ValueError('Missing scanner or database')
        for ext in ('h3f', 'h3i', 'h3m', 'h3p'):
            with open(f'{scanner.database}.{ext}', 'rb') as index:
                if not index.read(1):
                    raise ValueError('Empty pressed database index')
        return {'status': 'ready'}
    except (OSError, ValueError) as error:
        raise scanner_unavailable('readiness check', error) from error


@app.post('/v1/annotate')
def run_annotation(request: AnnotationRequest):
    try:
        chains = read_chains(request.text, request.format, request.id)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    if not scan_slots.acquire(blocking=False):
        raise HTTPException(503, 'Sequence service is busy. Retry shortly.', headers={'Retry-After': '2'})
    try:
        scanner = local_scanner()
        return {'molecules': annotate(chains, scanner.scan(chains), scanner.eu_references)}
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise scanner_unavailable('annotation', error) from error
    finally:
        scan_slots.release()

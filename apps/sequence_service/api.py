import logging
import os
import shutil
import subprocess
from functools import lru_cache
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .recognize import MAX_INPUT, ProfileScanner, annotate, read_chains

logger = logging.getLogger('uvicorn.error')

app = FastAPI(title='MultiAb sequence annotations', version='1')
origins = [origin.strip() for origin in os.environ.get('MULTIAB_WEB_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173').split(',') if origin.strip() and origin.strip() != '*']
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=['GET', 'POST'], allow_headers=['Content-Type'])


class AnnotationRequest(BaseModel):
    format: Literal['csv', 'fasta']
    text: str = Field(min_length=1, max_length=MAX_INPUT)
    id: str = Field(default='Molecule 1', min_length=1, max_length=200)


@lru_cache(maxsize=1)
def local_scanner():
    return ProfileScanner.from_environment()


def scanner_unavailable(operation, error):
    # Exceptions may include command paths or temporary sequence filenames.
    logger.warning('Sequence service %s failed (%s)', operation, type(error).__name__)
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
    try:
        scanner = local_scanner()
        return {'molecules': annotate(chains, scanner.scan(chains), scanner.eu_references)}
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise scanner_unavailable('annotation', error) from error

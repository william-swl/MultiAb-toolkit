from __future__ import annotations

import logging
import os
import shutil
import subprocess
from functools import lru_cache
from pathlib import Path
from threading import BoundedSemaphore
from typing import Annotated, Literal, Optional, Union

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from .domain_annotations import (
    EU_TYPES,
    DomainSpan,
    bind_variable_annotation,
    eu_unavailable,
    identity,
    normalize_aseq,
    refresh_eu,
)
from .recognize import (
    MAX_CHAINS,
    MAX_INPUT,
    MAX_RESIDUES,
    Chain,
    ProfileScanner,
    UnsupportedProfileDomainError,
    annotate,
    annotate_chains,
    read_chains,
)
from .variable_numbering import (
    VARIABLE_TYPES,
    check_numbering_runtime,
    number_variable_domains,
)

logger = logging.getLogger('uvicorn.error')
MAX_BODY_BYTES = 4 * MAX_INPUT + 4096
scan_slots = BoundedSemaphore(2)
domain_slots = BoundedSemaphore(2)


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
origins = [origin.strip() for origin in os.environ.get('MULTIAB_WEB_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:8274,http://127.0.0.1:8274').split(',') if origin.strip() and origin.strip() != '*']
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=['GET', 'POST'], allow_headers=['Content-Type'],
                   expose_headers=['Retry-After'])


class AnnotationRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    format: Literal['csv', 'fasta']
    text: str = Field(min_length=1, max_length=MAX_INPUT)
    id: str = Field(default='Molecule 1', min_length=1, max_length=200)


DomainType = Literal['VH', 'VL', 'VHH', 'CH1', 'CH2', 'CH3', 'CH4', 'CL', 'H', 'L', 'X', 'CH5', 'CHS', 'J', 'C']


class SubmittedDomain(BaseModel):
    model_config = ConfigDict(extra='forbid')

    domain_id: int = Field(strict=True, gt=0, le=2**53 - 1)
    domain_type: DomainType
    aseq: str = Field(min_length=1, max_length=4 * MAX_RESIDUES)

    @field_validator('aseq')
    @classmethod
    def normalize_sequence(cls, value: str) -> str:
        sequence = normalize_aseq(value)
        if len(sequence) > MAX_RESIDUES:
            raise ValueError('ASEQ exceeds the residue limit.')
        return sequence


class ChainContext(BaseModel):
    model_config = ConfigDict(extra='forbid')

    domains: list[SubmittedDomain] = Field(min_length=1, max_length=MAX_CHAINS)

    @field_validator('domains')
    @classmethod
    def validate_chain(cls, domains: list[SubmittedDomain]) -> list[SubmittedDomain]:
        if len({domain.domain_id for domain in domains}) != len(domains):
            raise ValueError('Each chain context domain needs a distinct ID.')
        if sum(len(domain.aseq) for domain in domains) > MAX_RESIDUES:
            raise ValueError('Chain context exceeds the residue limit.')
        return domains

    def spans(self) -> list[DomainSpan]:
        spans = []
        start = 1
        for domain in self.domains:
            span = DomainSpan(domain.domain_id, domain.domain_type, domain.aseq, start)
            spans.append(span)
            start = span.end + 1
        return spans


class DomainAnnotationRequest(SubmittedDomain):
    format: Literal['domain']
    context: Union[ChainContext, None] = None
    is_chain_terminal: Optional[bool] = None

    @model_validator(mode='after')
    def validate_target(self) -> DomainAnnotationRequest:
        if self.context is None:
            return self
        target = next((domain for domain in self.context.domains if domain.domain_id == self.domain_id), None)
        if target is None or (target.domain_type, target.aseq) != (self.domain_type, self.aseq):
            raise ValueError('Ordered chain context must contain the submitted domain with the same type and ASEQ.')
        return self


class DomainFingerprint(BaseModel):
    domain_id: int
    aseq_sha256: str


class EuResidue(BaseModel):
    domain_position: int
    chain_position: Union[int, None] = None
    eu: int
    insertion: Union[Literal['A'], None] = None
    observed: str
    reference: str


class EuSubstitution(EuResidue):
    name: str


class EuDeletion(BaseModel):
    eu: int
    reference: str
    name: str
    canonical_gap: Optional[Literal[True]] = None


class EuAmbiguity(BaseModel):
    domain_position: int
    candidates: list[int]
    possible_insertion: bool
    display_deletion: Union[int, None] = None
    replacement: Union[str, None] = None


class EuAnnotation(BaseModel):
    ambiguities: Union[list[EuAmbiguity], None] = None
    model_config = ConfigDict(extra='allow')

    aseq_sha256: str
    scheme: Literal['EU']
    coordinate_system: Union[Literal['Kabat'], None] = None
    reference: str
    reference_sha256: str
    residues: list[EuResidue]
    unnumbered: int
    substitutions: list[EuSubstitution]
    deletions: list[EuDeletion]
    dependencies: Union[list[DomainFingerprint], None] = None
    source: str
    source_version: str


class VariableResidue(BaseModel):
    domain_position: int
    position: int
    insertion: str
    observed: str


class VariableAnnotation(BaseModel):
    aseq_sha256: str
    scheme: Literal['Kabat', 'IMGT']
    source: str
    source_version: str
    residues: list[VariableResidue]
    unnumbered: int


class GermlineAnnotation(BaseModel):
    aseq_sha256: str
    source: Literal['ANARCI']
    source_version: str
    hmm_species: str
    v_gene: str
    v_allele: str
    v_species: str
    v_identity: float
    j_gene: str | None = None
    j_allele: str | None = None
    j_species: str | None = None
    j_identity: float | None = None


class ClassificationReview(BaseModel):
    current: Literal['VH', 'VHH']
    alternate: Literal['VH', 'VHH']
    rule: Literal['contextual', 'topology', 'constant_junction', 'alpaca']


class RecognitionWarning(BaseModel):
    code: str
    message: str
    domain_ids: Union[list[int], None] = None


class DomainAnnotation(BaseModel):
    domain_id: int
    domain_type: DomainType
    eu: Union[EuAnnotation, None] = None
    variable_numbering: Union[list[VariableAnnotation], None] = None
    germline: Union[GermlineAnnotation, None] = None
    unavailable: Union[list[str], None] = None
    classification_review: Union[ClassificationReview, None] = None


class DomainAnnotationResponse(BaseModel):
    domain_annotation: DomainAnnotation


class MoleculeAnnotation(BaseModel):
    model_config = ConfigDict(extra='allow')

    id: str
    abml: str
    domain_sequences: dict[str, str]
    domain_metadata: dict[int, dict]
    chains: list[dict]
    domain_annotations: list[DomainAnnotation]
    warnings: list[RecognitionWarning]


class ChainAnnotationResponse(BaseModel):
    molecules: list[MoleculeAnnotation]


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
    except (OSError, ValueError) as error:
        raise scanner_unavailable('readiness check', error) from error
    try:
        check_numbering_runtime()
    except (OSError, ValueError, ImportError, subprocess.SubprocessError) as error:
        logger.warning('ANARCI readiness check failed (%s)', type(error).__name__)
        raise HTTPException(503, 'ANARCI numbering unavailable; check the pinned ANARCI and HMMER installations.') from error
    return {'status': 'ready'}


def _annotate_chains(chains: list[Chain]) -> dict:
    try:
        return {'molecules': annotate_chains(chains, local_scanner())}
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise scanner_unavailable('annotation', error) from error


def _annotate_domain(request: DomainAnnotationRequest) -> dict:
    record = identity(request.domain_id, request.domain_type)
    if request.domain_type in VARIABLE_TYPES:
        result, = number_variable_domains([(request.domain_type, request.aseq)])
        return bind_variable_annotation(record, request.aseq, result)
    if request.domain_type not in EU_TYPES:
        return {**record, 'unavailable': ['Numbering does not apply to this domain type.']}
    if request.domain_type == 'H' and request.context is None:
        return eu_unavailable(record, 'hinge numbering requires ordered chain context.')

    context = request.context or ChainContext(domains=[request])
    spans = context.spans()
    target = next(span for span in spans if span.domain_id == request.domain_id)
    sequence = ''.join(span.aseq for span in spans)
    chains = [Chain('refresh', 'chain', sequence)]
    try:
        scanner = local_scanner()
        if not scanner.eu_references:
            return eu_unavailable(record, 'no EU reference bundle is configured.')
        imported, = annotate(chains, scanner.scan(chains), scanner.eu_references)
        terminal = target == spans[-1] and request.is_chain_terminal is not False
        return refresh_eu(target, spans, sequence, imported, is_chain_terminal=terminal)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        scanner_unavailable('domain EU annotation', error)
        return eu_unavailable(record, 'local profile scan failed.')


# Describe the new evidence without filtering legacy chain fields or optional evidence extensions.
@app.post('/v1/annotate', response_model=None,
          responses={200: {'model': Union[ChainAnnotationResponse, DomainAnnotationResponse]}})
def run_annotation(request: Annotated[Union[AnnotationRequest, DomainAnnotationRequest], Field(discriminator='format')]) -> dict:
    if isinstance(request, AnnotationRequest):
        try:
            chains = read_chains(request.text, request.format, request.id)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
    slots = domain_slots if isinstance(request, DomainAnnotationRequest) else scan_slots
    if not slots.acquire(blocking=False):
        raise HTTPException(503, 'Sequence service is busy. Retry shortly.', headers={'Retry-After': '2'})
    try:
        if isinstance(request, DomainAnnotationRequest):
            return {'domain_annotation': _annotate_domain(request)}
        return _annotate_chains(chains)
    finally:
        slots.release()


def mount_web(application: FastAPI, directory: Path) -> None:
    if os.environ.get('MULTIAB_SERVE_WEB', '1') == '1' and (directory / 'index.html').is_file():
        application.mount('/', StaticFiles(directory=directory, html=True), name='web')


mount_web(app, Path(__file__).resolve().parents[1] / 'web' / 'dist')

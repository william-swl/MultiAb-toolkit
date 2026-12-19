import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { bindDomainAnnotationsSync, parseAbml } from '@multiab/core';
import type { DomainAnnotationBinding } from '@multiab/core';
import { InspectorReference } from './inspector-reference';
import { sequenceImportText } from './sequence-import-language';

const lightEvidence = bindDomainAnnotationsSync(parseAbml('CL(1)ASEQ(1)=G;').molecule, [{
  domain_id: 1, domain_type: 'CL', eu: {
    scheme: 'EU', coordinate_system: 'Kabat', reference: 'P0DOY2', reference_sha256: 'b'.repeat(64),
    aseq_sha256: '333e0a1e27815d0ceee55c473fe3dc93d56c63e3bee2b3b4aee8eed6d70191a3',
    unnumbered: 1, residues: [], substitutions: [], deletions: [],
  },
}]).get(1)!;

function render(source: string, binding?: DomainAnnotationBinding, language: 'en' | 'zh' = 'en') {
  const domain = parseAbml(source).molecule.chains[0]!.domains[0]!;
  return renderToStaticMarkup(createElement(InspectorReference, { domain, binding, euByDomain: undefined, t: sequenceImportText(language) }));
}

test('uses the matched CL reference and reports unannotated and split states', () => {
  expect(render('CL(1)', lightEvidence)).toMatch(/Constant region.*IGLC2.*P0DOY2 · Kabat numbering/);
  expect(render('CL(1)')).toMatch(/Not annotated yet/);
  expect(render("CL'1(1)", lightEvidence, 'zh')).toMatch(/拆分域不提供/);
  expect(render('CH3(1)')).toMatch(/Subclass.*Not specified/);
  expect(render('L(1)')).toBe('');
});

test('shows compact V and J genes with mutually exclusive review messages', () => {
  const germline = {
    aseq_sha256: 'a'.repeat(64), source: 'ANARCI', source_version: 'fixture', hmm_species: 'rhesus',
    v_gene: 'IGHV3-23', v_allele: 'IGHV3-23*04', v_identity: 0.755, v_species: 'human',
    j_gene: 'IGHJ5', j_allele: 'IGHJ5*01', j_identity: 0.929, j_species: 'human',
  } as const;
  const binding: DomainAnnotationBinding = { status: 'valid', germline, stale: [], unavailable: [], variable_numbering: [],
    evidence: { domain_id: 1, domain_type: 'VH', germline } };
  const low = render('VH(1)', binding);
  expect(low).toContain('human IGHV3-23, IGHJ5');
  expect(low).not.toMatch(/identity 75|IGHJ5\*|HMM species/);
  expect(low).toContain('Low identity — review');
  expect(low).not.toContain('Species disagreement');
  const mismatch = render('VHH(1)', { ...binding, germline: { ...germline, v_identity: 0.8 } }, 'zh');
  expect(mismatch).toContain('物种判定不一致，待复核');
  expect(mismatch).not.toContain('一致度偏低');
  expect(render('VL(1)', { status: 'unavailable', stale: [], variable_numbering: [],
    evidence: { domain_id: 1, domain_type: 'VL' }, unavailable: ['Germline unavailable: no hit'] })).toContain('Germline assignment unavailable.');
});

test('exposes ambiguous heavy-chain coordinates in both languages', () => {
  const evidence = { ...lightEvidence, eu: { ...lightEvidence.eu!, reference: 'P01857', ambiguities: [
    { domain_position: 1, candidates: [184,185], possible_insertion: false, replacement: 'V→W' },
  ] } };
  expect(render('CH1(1)', evidence)).toContain('184 / 185');
  expect(render('CH1(1)', evidence)).toContain('one deletion');
  expect(render('CH1(1)', evidence, 'zh')).toContain('缺失一位');
  expect(render('CH1(1)', evidence, 'zh')).toContain('位置有歧义');
});

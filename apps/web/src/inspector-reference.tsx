import { inferredDomainSubclass, LAMBDA_CONSTANT_REFERENCES, LIGHT_REFERENCES } from '@multiab/core';
import type { AbmlDomain, DomainAnnotationBinding, EuByDomain, GermlineEvidence } from '@multiab/core';
import type { sequenceImportText, WorkbenchKey } from './sequence-import-language';

const lightConstants = [LIGHT_REFERENCES.kappa, ...LAMBDA_CONSTANT_REFERENCES];

type Text = ReturnType<typeof sequenceImportText>;

function Genotype({ evidence, t }: { evidence: GermlineEvidence; t: Text }) {
  const review = evidence.v_identity < 0.8 ? 'selectionLowIdentity'
    : evidence.hmm_species !== evidence.v_species ? 'selectionSpeciesMismatch' : undefined;
  const j = evidence.j_species === evidence.v_species ? '' : evidence.j_species + ' ';
  return <><strong>{evidence.v_species} {evidence.v_gene}{evidence.j_gene && ', ' + j + evidence.j_gene}</strong>
    {review && <span role="img" tabIndex={0} className="reference-review" aria-label={t(review)} data-hint={t(review)} data-hint-on-tap>⚠</span>}</>;
}

export function InspectorReference({ domain, binding, euByDomain, t }: {
  domain: AbmlDomain; binding: DomainAnnotationBinding | undefined; euByDomain: EuByDomain | undefined; t: Text;
}) {
  const label: WorkbenchKey | undefined = ['CH1', 'H', 'CH2', 'CH3'].includes(domain.type) ? 'selectionSubclass'
    : domain.type === 'CL' ? 'selectionConstant'
    : ['VH', 'VL', 'VHH'].includes(domain.type) ? 'selectionGenotype' : undefined;
  if (!label) return null;

  let content;
  if (domain.split !== undefined) {
    content = t('selectionSplit');
  } else if (label === 'selectionSubclass') {
    const subclass = inferredDomainSubclass(domain, euByDomain);
    content = <><strong>{subclass ?? t('notSpecified')}</strong></>;
  } else if (label === 'selectionConstant') {
    const eu = binding?.eu;
    const reference = lightConstants.find(({ accession }) => accession === eu?.reference);
    content = eu ? <><strong>{reference?.gene ?? eu.reference}</strong>
      <small>{reference && `${eu.reference} · `}{t(eu.coordinate_system === 'Kabat' ? 'selectionKabat' : 'selectionEu')}</small></>
      : t(binding?.stale.includes('EU') ? 'selectionStale' : binding ? 'selectionReferenceMissing' : 'selectionPending');
  } else if (binding?.germline) {
    content = <Genotype evidence={binding.germline} t={t}/>;
  } else {
    content = t(binding?.stale.includes('Germline') ? 'selectionStale'
      : binding?.unavailable.some(reason => reason.startsWith('Germline unavailable:')) ? 'selectionGermlineUnavailable' : 'selectionPending');
  }
  return <div className="field inspector-reference">{label !== 'selectionGenotype' && <span>{t(label)}</span>}<div>{content}
    {domain.split === undefined && binding?.eu?.ambiguities?.map(site => <small key={site.domain_position}>
      {t('ambiguousSite')} · {site.domain_position} → {binding.eu?.coordinate_system ?? 'EU'} {site.candidates.join(' / ')}
      {site.possible_insertion && ' / ' + t('possibleInsertion')}{site.replacement && ' · ' + site.replacement + ' + ' + t('ambiguousDeletion')}{site.display_deletion != null && ` · Δ${site.display_deletion} (${t('displayOnlyGap')})`}</small>)}
  </div></div>;
}

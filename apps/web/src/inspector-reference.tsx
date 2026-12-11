import { inferredDomainSubclass, LAMBDA_CONSTANT_REFERENCES, LIGHT_REFERENCES } from '@multiab/core';
import type { AbmlDomain, DomainAnnotationBinding, EuByDomain, GermlineEvidence } from '@multiab/core';
import type { sequenceImportText, WorkbenchKey } from './sequence-import-language';

const lightConstants = [LIGHT_REFERENCES.kappa, ...LAMBDA_CONSTANT_REFERENCES];

type Text = ReturnType<typeof sequenceImportText>;

function Genotype({ evidence, t }: { evidence: GermlineEvidence; t: Text }) {
  const identity = (value: number) => t('selectionIdentity', { value: Math.round(value * 1000) / 10 });
  const review = evidence.v_identity < 0.8 ? 'selectionLowIdentity'
    : evidence.hmm_species !== evidence.v_species ? 'selectionSpeciesMismatch' : undefined;
  return <>
    <dl className="reference-rows">
      <div>
        <dt>V</dt>
        <dd><strong>{evidence.v_gene}</strong><small>{identity(evidence.v_identity)} · {t('selectionClosestAllele', { allele: evidence.v_allele })} · {t('selectionGermlineSpecies', { species: evidence.v_species })}</small></dd>
      </div>
      <div>
        <dt>J</dt>
        <dd><strong>{evidence.j_allele}</strong><small>{identity(evidence.j_identity)}</small></dd>
      </div>
    </dl>
    <small>{t('selectionHmmSpecies', { species: evidence.hmm_species })}</small>
    {review && <span className="reference-review">{t(review)}</span>}
  </>;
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
    content = <><strong>{subclass ?? t('notSpecified')}</strong><small>{t('selectionSubclassHint')}</small></>;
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
  return <div className="field inspector-reference"><span>{t(label)}</span><div>{content}</div></div>;
}

import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { parseAbml, renderAbmlSvg, withDomainMetadata, withDomainSequences } from '@multiab/core';
import type { DomainAnnotation, DomainMetadataMap, DomainSequence, SpecificityDisplay, StructureAnnotations } from '@multiab/core';

export function StructurePreview({ abml, label, specificityDisplay, sequences, annotations, domainAnnotations, domainMetadata }: {
  abml: string;
  label: string;
  specificityDisplay?: SpecificityDisplay;
  sequences?: readonly DomainSequence[] | undefined;
  annotations?: StructureAnnotations | undefined;
  domainAnnotations?: readonly DomainAnnotation[] | undefined;
  domainMetadata?: DomainMetadataMap | undefined;
}): ReactElement {
  const source = useMemo(() => {
    const molecule = withDomainMetadata(withDomainSequences(parseAbml(abml).molecule, sequences), domainMetadata);
    const svg = renderAbmlSvg(molecule, { ...(specificityDisplay ? { specificityDisplay } : {}), labels: true, comments: false, glycans: true,
      ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}) });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [abml, specificityDisplay, sequences, annotations, domainAnnotations, domainMetadata]);
  return <img className="structure-preview" src={source} alt={label}/>;
}

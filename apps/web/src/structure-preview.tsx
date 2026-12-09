import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { parseAbml, renderAbmlSvg, withDomainSequences } from '@multiab/core';
import type { DomainAnnotation, DomainSequence, StructureAnnotations } from '@multiab/core';

export function StructurePreview({ abml, theme, label, sequences, annotations, domainAnnotations }: {
  abml: string;
  theme: 'light' | 'dark';
  label: string;
  sequences?: readonly DomainSequence[] | undefined;
  annotations?: StructureAnnotations | undefined;
  domainAnnotations?: readonly DomainAnnotation[] | undefined;
}): ReactElement {
  const source = useMemo(() => {
    const molecule = withDomainSequences(parseAbml(abml).molecule, sequences);
    const svg = renderAbmlSvg(molecule, { theme, labels: true, comments: false, glycans: true,
      ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}) });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [abml, theme, sequences, annotations, domainAnnotations]);
  return <img className="structure-preview" src={source} alt={label}/>;
}

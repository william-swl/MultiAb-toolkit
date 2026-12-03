import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { parseAbml, renderAbmlSvg } from '@multiab/core';
import type { DomainAnnotation, StructureAnnotations } from '@multiab/core';

export function StructurePreview({ abml, theme, label, annotations, domainAnnotations }: {
  abml: string;
  theme: 'light' | 'dark';
  label: string;
  annotations?: StructureAnnotations | undefined;
  domainAnnotations?: readonly DomainAnnotation[] | undefined;
}): ReactElement {
  const source = useMemo(() => {
    const svg = renderAbmlSvg(parseAbml(abml).molecule, { theme, labels: true, comments: false, glycans: true,
      ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}) });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [abml, theme, annotations, domainAnnotations]);
  return <img className="structure-preview" src={source} alt={label}/>;
}

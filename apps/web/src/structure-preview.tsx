import { useMemo } from 'react';
import { parseAbml, renderAbmlSvg } from '@multiab/core';
import type { StructureAnnotations } from '@multiab/core';

export function StructurePreview({ abml, theme, label, annotations }: {
  abml: string; theme: 'light' | 'dark'; label: string; annotations?: StructureAnnotations | undefined;
}) {
  const source = useMemo(() => {
    const svg = renderAbmlSvg(parseAbml(abml).molecule, { theme, labels: true, comments: false, glycans: true, ...(annotations ? { annotations } : {}) });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [abml, theme, annotations]);
  return <img className="structure-preview" src={source} alt={label}/>;
}

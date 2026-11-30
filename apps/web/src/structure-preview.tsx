import { useMemo } from 'react';
import { parseAbml, renderAbmlSvg } from '@multiab/core';

export function StructurePreview({ abml, theme, label }: { abml: string; theme: 'light' | 'dark'; label: string }) {
  const source = useMemo(() => {
    const svg = renderAbmlSvg(parseAbml(abml).molecule, { theme, labels: true, comments: false, glycans: true });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [abml, theme]);
  return <img className="structure-preview" src={source} alt={label}/>;
}

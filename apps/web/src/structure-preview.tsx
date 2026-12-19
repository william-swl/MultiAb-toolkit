import { diagramBlob } from './export';
import { useMemo, useRef, useEffect } from 'react';
import type { ReactElement } from 'react';
import { parseAbml, renderAbmlSvg, withDomainMetadata, withDomainSequences } from '@multiab/core';
import type {
  DomainAnnotation,
  DomainMetadataMap,
  DomainSequence,
  SpecificityDisplay,
  StructureAnnotations,
} from '@multiab/core';

export function StructurePreview({
  abml,
  label,
  specificityDisplay,
  sequences,
  annotations,
  domainAnnotations,
  domainMetadata,
}: {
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
    const svg = renderAbmlSvg(molecule, {
      ...(specificityDisplay ? { specificityDisplay } : {}),
      labels: true,
      comments: false,
      glycans: true,
      ...(annotations ? { annotations } : {}),
      ...(domainAnnotations?.length ? { domainAnnotations } : {}),
    });
    return svg;
  }, [abml, specificityDisplay, sequences, annotations, domainAnnotations, domainMetadata]);
  return <DiagramImage className="structure-preview" svg={source} alt={label} />;
}

export function DiagramImage({ svg, alt, className }: { svg: string; alt: string; className?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current!;
    if (!svg.includes('<text')) return;
    let active = true;
    let url: string | undefined;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void diagramBlob(svg)
        .then(blob => {
          if (active) img.src = url = URL.createObjectURL(blob);
        })
        .catch(() => {
          if (active) img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        });
    }, { rootMargin: '200px' });
    observer.observe(img);
    return () => {
      active = false;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [svg]);
  return (
    <img
      ref={ref}
      draggable={false}
      className={className}
      alt={alt}
      loading="lazy"
      src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)}
    />
  );
}

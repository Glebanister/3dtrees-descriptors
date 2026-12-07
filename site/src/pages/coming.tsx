import { useLocation } from 'react-router-dom';
import { PAGES } from '@/components/shell';

const WHAT: Record<string, string> = {
  '/descriptors': 'A sortable table of every descriptor (coverage, failures, spread, Method sensitivity), a page per descriptor, and tick boxes that build the MVP shortlist.',
  '/clusters': 'Kinds of Datasets: clusters on chosen descriptors, with a 2D map, profiles, stability and typical members.',
  '/methods': 'SegmentAnyTree against ForestMamba: paired tree matching on the Datasets with both, per-Method distributions, a disagreement ranking.',
  '/gaps': 'Our share of each kind of forest against the world’s, from world reference maps: representation ratios and the worst-covered combinations.',
  '/alphaearth': 'World forest pixels in AlphaEarth embedding space, with our Datasets on top, forest types and a coverage map.',
};

export function ComingPage() {
  const { pathname } = useLocation();
  const page = PAGES.find((p) => p.path === pathname);
  return (
    <div className="mx-auto max-w-2xl space-y-2 rounded-xl border border-dashed p-8">
      <h1 className="text-xl font-semibold">{page?.label ?? 'Page'}: coming in a later stage</h1>
      <p className="text-sm text-muted-foreground">{WHAT[pathname] ?? 'This page does not exist.'}</p>
    </div>
  );
}

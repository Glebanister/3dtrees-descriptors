// Curated dashboards: topics hold questions, a question shows a few preset Views.
// Adding a question is adding an entry here (and its presets in spec.ts).

import { PRESETS, type Preset } from './spec';

export interface Question {
  id: string;
  title: string;
  /** One or two lines on what to look for. */
  intro: string;
  views: string[];
  /** Questions to try while looking. */
  try?: string[];
  /** Shown on Home. */
  hot?: boolean;
}

export interface Topic {
  id: string;
  label: string;
  questions: Question[];
  /** Not built yet: listed so people see what is coming. */
  coming?: string;
}

export const TOPICS: Topic[] = [
  {
    id: 'composition',
    label: 'Composition',
    questions: [
      {
        id: 'platforms',
        title: 'Which platforms, and how well located?',
        intro: 'How the Catalog splits by scanner and by how reliably each Dataset can be placed on a map.',
        views: ['platform-location', 'years'],
        try: [
          'Which platform dominates, and does that change if you count area instead of Datasets?',
          'Select the approximate ULS Datasets: when were they scanned?',
        ],
        hot: true,
      },
      {
        id: 'campaigns',
        title: 'Which campaigns dominate?',
        intro: 'Datasets of one collection share site, sensor and team, so they are not independent.',
        views: ['campaigns'],
        try: ['Which campaigns would dominate a training set picked at random?'],
      },
    ],
  },
  {
    id: 'geography',
    label: 'Geography',
    questions: [
      {
        id: 'where',
        title: 'Where are the Datasets?',
        intro: 'Located Datasets on a world map. Approximate locations can be kilometres off.',
        views: ['map'],
        try: ['Select the ULS Datasets: where in the world are they?', 'Which continents have no TLS at all?'],
        hot: true,
      },
    ],
  },
  {
    id: 'sampling',
    label: 'Sampling',
    questions: [
      {
        id: 'density',
        title: 'How densely and how widely was each platform scanned?',
        intro: 'Point density and footprint per platform. Models trained on one density see different detail on another.',
        views: ['density', 'area'],
        try: ['Select the densest TLS Datasets: are they single trees or plots?'],
        hot: true,
      },
    ],
  },
  {
    id: 'completeness',
    label: 'Completeness',
    questions: [
      {
        id: 'methods',
        title: 'Which Datasets have Method outputs and audits?',
        intro: 'Only Datasets with both Methods can be compared tree by tree; audits add tags and grades.',
        views: ['methods', 'audit'],
        try: ['Do the Datasets without Method outputs share a platform or a year?'],
      },
    ],
  },
  {
    id: 'quality',
    label: 'Quality',
    questions: [
      {
        id: 'flags',
        title: 'What looks wrong?',
        intro: 'Audit tags and values far from what is typical for the platform.',
        views: ['tags', 'outliers'],
        try: ['Pick one descriptor under Open and look at its outliers alone.'],
        hot: true,
      },
    ],
  },
  { id: 'canopy', label: 'Canopy and terrain', questions: [], coming: 'Canopy height, cover, slope: computing on geos now.' },
  { id: 'methods-diff', label: 'Methods', questions: [], coming: 'SegmentAnyTree against ForestMamba on the same points.' },
  { id: 'clusters', label: 'Clusters', questions: [], coming: 'Kinds of Datasets from clustering runs.' },
  { id: 'world', label: 'World gaps', questions: [], coming: 'Our share of each kind of forest against the world’s.' },
  { id: 'alphaearth', label: 'AlphaEarth', questions: [], coming: 'World forests in embedding space, with our Datasets on top.' },
  { id: 'descriptors', label: 'Descriptors', questions: [], coming: 'Coverage, spread and redundancy per descriptor; the MVP shortlist.' },
];

export function findQuestion(id: string): { topic: Topic; question: Question } | undefined {
  for (const topic of TOPICS) {
    const question = topic.questions.find((q) => q.id === id);
    if (question) return { topic, question };
  }
  return undefined;
}

export function presetOf(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

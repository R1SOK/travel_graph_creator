import { describe, expect, it } from 'vitest';
import type { BackendTravelGraph, TripVibe } from './backendGraph';
import { editTripVibe, setTripVibe } from './vibe';

const original: TripVibe = {
  summary: 'Море и прогулки',
  stated: ['море'],
  inferred: ['спокойно'],
  avoid: ['долгие переезды'],
  status: 'suggested',
  sourceText: 'Хочу море и немного прогулок',
};
const graph: BackendTravelGraph = {
  schemaVersion: '1',
  graphId: 'trip',
  nodes: [],
  stages: [],
  edges: [],
  selections: { transport: [{ stageId: 's', edgeId: 'e', optionId: 'o' }], hotels: [] },
  extensions: {
    vibe: original,
    tripIntent: { title: 'Отдых' },
    planningDraft: { tripIntent: { notes: 'море', vibe: original } },
  },
};

describe('trip mood', () => {
  it('confirms without changing route decisions and synchronises the draft for the next chat request', () => {
    const result = setTripVibe(graph, { ...original, status: 'confirmed' });
    expect(result.selections).toEqual(graph.selections);
    expect(result.extensions?.vibe?.status).toBe('confirmed');
    expect(
      (result.extensions?.planningDraft as { tripIntent: { vibe: { summary: string; status?: string } } })
        .tripIntent.vibe,
    ).toEqual({
      summary: original.summary,
      stated: original.stated,
      inferred: original.inferred,
      avoid: original.avoid,
    });
    expect(graph.extensions?.vibe?.status).toBe('suggested');
  });
  it('uses the user correction for subsequent planning and preserves the original message', () => {
    const result = editTripVibe(graph, {
      summary: 'Архитектура и море',
      stated: ['архитектура'],
      inferred: [],
      avoid: ['долгие переезды'],
    });
    expect(result.extensions?.vibe).toMatchObject({
      summary: 'Архитектура и море',
      status: 'confirmed',
      sourceText: original.sourceText,
    });
    expect(result.extensions?.tripIntent?.vibe?.summary).toBe('Архитектура и море');
  });
});

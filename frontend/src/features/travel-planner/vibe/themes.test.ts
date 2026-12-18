import { describe, expect, it } from 'vitest';
import { examples } from './examples';
import { preparedTrip } from './preparedTrips';
import { themeForGraph, themeNames } from './themes';

describe('travel colour themes', () => {
  it('assigns every prepared trip a theme that survives serialization', () => {
    const themes = new Set(examples.map(idea => themeForGraph(JSON.parse(JSON.stringify(preparedTrip(idea))))));
    expect(themes).toEqual(new Set(Object.keys(themeNames)));
  });
  it('restores legacy example themes and respects manual overrides', () => {
    const graph = preparedTrip(examples.find(idea => idea.id === 'karelia')!);
    expect(themeForGraph({ ...graph, extensions: { ...graph.extensions, colorTheme: undefined } })).toBe('forest');
    expect(themeForGraph({ ...graph, extensions: { ...graph.extensions, colorTheme: 'sunset' } })).toBe('sunset');
    expect(themeForGraph()).toBe('sea');
  });
});

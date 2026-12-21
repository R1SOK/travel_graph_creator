/// <reference types="node" />
import { existsSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { examples } from './examples';
import { photoOptions } from './activityPhotos';
import backups from './photos.json';

it('ships only credited fallback illustrations and covers every prepared activity', () => {
  const files = Object.values(backups).map((photo) => photo.url.split('/').pop());
  expect(readdirSync('public/travel-images/activities').sort()).toEqual(files.sort());
  for (const p of Object.values(backups)) {
    expect(existsSync('public' + p.url), p.url).toBe(true);
    expect(p.illustration).toBe(true);
    expect(p.source).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    expect(p.author).toBeTruthy();
    expect(p.license).toBeTruthy();
    expect(p.licenseUrl).toMatch(/^https:\/\//);
  }
  for (const activity of examples.flatMap((idea) => idea.activities)) {
    expect(photoOptions(activity).fallback).toBeDefined();
  }
});

it('keeps the activity theme more specific than the offline fallback', () => {
  const place = {
    city: 'Рим',
    place: 'Площадь',
    title: 'Попробовать пиццу',
    reason: '',
  };
  expect(photoOptions(place)).toEqual({
    theme: 'pizza',
    fallback: backups.food,
  });
  expect(photoOptions({ ...place, title: 'ВЫПИТЬ КОФЕ' })).toEqual({
    theme: 'coffee',
    fallback: backups.coffee,
  });
  expect(photoOptions({ ...place, title: 'Увидеть город' })).toEqual({
    theme: 'town',
    fallback: backups.town,
  });
});

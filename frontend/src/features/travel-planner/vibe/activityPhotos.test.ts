/// <reference types="node" />
import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { examples } from './examples';
import { activityPhoto, catalogue } from './activityPhotos';

it('ships local, credited photos for all prepared activities', () => {
  const activities = examples.flatMap((idea) => idea.activities);
  const pictures = activities.map(activityPhoto);
  expect(new Set(pictures.map((p) => p.file)).size).toBe(activities.length);
  for (const p of Object.values(catalogue)) {
    expect(existsSync('public/travel-images/activities/' + p.file), p.file).toBe(true);
    expect(p.source).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    expect(p.author).toBeTruthy();
    expect(p.license).toBeTruthy();
    expect(p.licenseUrl).toMatch(/^https:\/\//);
  }
});

it('matches normalized city and place together and labels thematic fallbacks', () => {
  const place = {
    city: '  СОЧИ ',
    place: 'Дендрарий',
    title: 'Выпить кофе',
    reason: '',
  };
  expect(activityPhoto(place).file).toBe('sochi-2.jpg');
  const other = activityPhoto({ ...place, city: 'Париж' });
  expect(other.file).toBe('coffee.jpg');
  expect(other.illustration).toBe(true);
  expect(activityPhoto({ ...place, city: 'Рим', title: 'Попробовать пиццу' }).file).toBe('pizza.jpg');
  expect(
    activityPhoto({
      ...place,
      city: 'Рим',
      title: 'Увидеть город',
      place: 'Площадь',
    }).illustration,
  ).toBe(true);
});

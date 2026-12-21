import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';

async function openPlanner(t) {
  const vite = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  t.after(() => vite.close());
  await vite.listen();
  const url = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1380, height: 900 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(7000);
  await page.route('**/v1/chats', (route) => route.fulfill({ json: [] }));
  await page.route('**/v1/chats/*', (route) => route.fulfill({ json: { revision: 1 } }));
  return { page, url };
}

test('checkout photos, credits and saved activities survive API outages on desktop and mobile', async (t) => {
  const { page, url } = await openPlanner(t);
  await page.route('**/v1/travel/activity-photo?*', (route) => route.fulfill({ status: 503 }));
  await page.goto(url);
  await page.getByRole('button', { name: /Анталья.*Выдохнуть у моря/ }).click();
  await page.getByRole('button', { name: 'Перейти к оформлению' }).click();
  const dialog = page.getByRole('dialog', { name: 'Оформление поездки' });
  const photos = dialog.locator('figure img');
  await photos.nth(2).waitFor();
  assert.equal(await photos.count(), 3);
  assert.equal(
    await photos.evaluateAll(async (imgs) => {
      await Promise.all(imgs.map((img) => img.decode()));
      return new Set(
        imgs
          .filter(
            (img) => img.naturalWidth && img.src.startsWith(location.origin + '/travel-images/activities/'),
          )
          .map((img) => img.src),
      ).size;
    }),
    3,
  );
  const info = dialog.getByLabel('Источник фото — Пляж Коньяалты');
  await info.click();
  await dialog
    .getByRole('link', { name: /Wikimedia Commons/ })
    .first()
    .waitFor();
  await info.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await photos.last().scrollIntoViewIfNeeded();
  assert.equal(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
  await dialog.getByRole('button', { name: 'Чем заняться на месте' }).click();
  const local = page
    .getByRole('dialog')
    .filter({ hasText: 'Вайб поездки' })
    .filter({ has: page.locator('article') });
  await local.locator('article img').nth(2).waitFor();
  assert.equal(await local.locator('article img').count(), 3);
  await local.getByRole('button', { name: 'Сохранить — Парк Ататюрка' }).click();
  await local.getByRole('button', { name: 'Закрыть Вайб' }).click();
  await dialog.getByRole('list', { name: 'Сохранённые занятия' }).waitFor();
  assert.equal(await photos.count(), 1);
  assert.match(await photos.first().getAttribute('src'), /coffee.jpg$/);
});

test('checkout uses remote photos with their credits and falls back on missing or broken images', async (t) => {
  const { page, url } = await openPlanner(t);
  const requests = [];
  const base = 'https://upload.wikimedia.org/';
  await page.route('**/v1/travel/activity-photo?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(Object.fromEntries(params));
    const place = params.get('place');
    if (place === 'Калеичи') return route.fulfill({ contentType: 'application/json', body: 'null' });
    return route.fulfill({
      json: {
        url: base + (place === 'Парк Ататюрка' ? 'broken.jpg' : 'beach.jpg'),
        source: 'https://commons.wikimedia.org/wiki/File:Beach.jpg',
        author: 'Beach photographer',
        license: 'CC BY 3.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
        illustration: false,
        selectedByVision: true,
      },
    });
  });
  await page.route(base + 'broken.jpg', (route) => route.abort());
  await page.route(base + 'beach.jpg', (route) =>
    route.fulfill({ path: 'public/travel-images/activities/beach.jpg' }),
  );
  await page.goto(url);
  await page.getByRole('button', { name: /Анталья.*Выдохнуть у моря/ }).click();
  await page.getByRole('button', { name: 'Перейти к оформлению' }).click();
  const dialog = page.getByRole('dialog', { name: 'Оформление поездки' });
  await dialog.locator('img[src="' + base + 'beach.jpg"]').waitFor();
  await dialog.locator('img[src="/travel-images/activities/coffee.jpg"]').waitFor();
  await dialog.locator('img[src="/travel-images/activities/town.jpg"]').waitFor();
  await dialog.locator('figure img').evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())));
  assert.equal(await dialog.getByText('Иллюстрация', { exact: true }).count(), 2);
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.find((q) => q.place === 'Пляж Коньяалты'),
    {
      city: 'Анталья',
      place: 'Пляж Коньяалты',
      theme: 'beach',
    },
  );
  await dialog.getByLabel('Источник фото — Пляж Коньяалты').click();
  await dialog.getByRole('link', { name: /Beach photographer/ }).waitFor();
  await dialog.getByText(/Фото выбрал GigaChat/).waitFor();
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';

test('checkout photos, credits and saved activities work offline on desktop and mobile', async (t) => {
  const vite = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  t.after(() => vite.close());
  await vite.listen();
  const url = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1380, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(7000);
  await page.route('**/v1/chats', (route) => route.fulfill({ json: [] }));
  await page.route('**/v1/chats/*', (route) => route.fulfill({ json: { revision: 1 } }));
  await page.goto(url);
  await page.getByRole('button', { name: /Анталья.*Выдохнуть у моря/ }).click();
  await page.getByRole('button', { name: 'Перейти к оформлению' }).click();
  const dialog = page.getByRole('dialog', { name: 'Оформление поездки' });
  const photos = dialog.locator('figure img');
  await photos.first().waitFor();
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
  const local = page.getByRole('dialog').filter({ hasText: 'Вайб поездки' }).filter({ has: page.locator('article') });
  await local.locator('article img').first().waitFor();
  assert.equal(await local.locator('article img').count(), 3);
  await local.getByRole('button', { name: 'Сохранить — Парк Ататюрка' }).click();
  await local.getByRole('button', { name: 'Закрыть Вайб' }).click();
  await dialog.getByRole('list', { name: 'Сохранённые занятия' }).waitFor();
  assert.equal(await photos.count(), 1);
  assert.match(await photos.first().getAttribute('src'), /antalya-2.jpg$/);
});

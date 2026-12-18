import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const date = '2027-01-15';
const leg = (id, fromCityNodeId, toCityNodeId, order) => ({
  id, fromCityNodeId, toCityNodeId, order, departureDate: date,
});
const graph = {
  schemaVersion: '1.0.0', graphId: 'trip', currency: 'RUB',
  nodes: [
    { id: 'a', type: 'city', name: 'Москва', extensions: { role: 'origin' } },
    { id: 'b', type: 'city', name: 'Владимир' },
    { id: 'c', type: 'city', name: 'Казань' },
    { id: 'd', type: 'city', name: 'Самара' },
  ],
  stages: [leg('right', 'b', 'd', 1), leg('left', 'b', 'c', 1), leg('common', 'a', 'b', 0)],
  edges: [],
  selections: { transport: [], hotels: [] },
  extensions: {
    routeChoiceGroups: [{
      id: 'direction', label: 'Куда дальше', required: true,
      options: [
        { id: 'left', label: 'Через Казань', stageIds: ['common', 'left'] },
        { id: 'right', label: 'Через Самару', stageIds: ['common', 'right'] },
      ],
    }],
  },
};

function withOffer(graph, stageId) {
  const stage = graph.stages.find(item => item.id === stageId);
  return {
    ...graph,
    edges: [...graph.edges, {
      id: `edge-${stage.id}`, stageId, fromNodeId: stage.fromCityNodeId, toNodeId: stage.toCityNodeId,
      type: 'transport', mode: 'bus', availability: 'available',
      options: [{
        id: `offer-${stage.id}`, rank: 1, durationMin: 120, price: { amount: 1500, currency: 'RUB', basis: 'search_total' },
        departureAt: `${date}T08:00:00+03:00`, arrivalAt: `${date}T10:00:00+03:00`,
      }],
    }],
  };
}

test('choose a branch, search its legs, reopen the trip and switch checkout to the other branch', { timeout: 30_000 }, async t => {
  const vite = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  t.after(() => vite.close());
  await vite.listen();
  const addr = vite.httpServer.address();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);

  let saved = { id: 'trip', title: 'Проверка веток', revision: 1, messages: [], graph };
  await page.route('**/v1/chats', route => route.fulfill({ json: [saved] }));
  await page.route('**/v1/chats/trip', route => {
    const { revision, ...snapshot } = route.request().postDataJSON();
    if (revision !== saved.revision) return route.fulfill({ status: 409 });
    saved = { ...saved, ...snapshot, revision: revision + 1 };
    return route.fulfill({ json: { id: saved.id, revision: saved.revision } });
  });

  const requested = [];
  await page.route('**/v1/travel/enrich', route => {
    const input = route.request().postDataJSON().graph;
    requested.push(input);
    return route.fulfill({ json: withOffer(input, ['common', 'left', 'right'][requested.length - 1]) });
  });

  const branch = page.getByLabel('Куда дальше');
  const checkout = page.getByRole('button', { name: 'Перейти к оформлению' });
  const waitSave = (ticketCount) => page.waitForResponse(r =>
    r.url().endsWith('/v1/chats/trip') && r.ok()
    && r.request().postDataJSON().graph.selections.transport.length === ticketCount);
  const load = () => page.goto(`http://127.0.0.1:${addr.port}`);
  const confirm = async (label) => {
    const card = page.locator('[data-transport-label]').filter({ has: page.getByRole('button', { name: label }) });
    await card.getByRole('button', { name: 'Подтвердить вариант' }).focus();
    await page.keyboard.press('Enter');
  };
  const search = async () => {
    const response = page.waitForResponse(r => r.url().endsWith('/v1/travel/enrich'));
    await page.getByRole('button', { name: 'Искать следующий этап' }).click();
    await response;
  };

  await load();
  await branch.waitFor();
  assert.equal(await checkout.count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Искать следующий этап' }).count(), 0);

  const firstSave = waitSave(0);
  await branch.selectOption({ label: 'Через Казань' });
  await firstSave;
  await page.getByText('Выбрано 0 из 2 этапов').waitFor();
  await search();
  const nextSearch = page.waitForResponse(r => r.url().endsWith('/v1/travel/enrich'));
  await confirm('автобус: Москва → Владимир');
  await nextSearch;
  assert.deepEqual(requested[1].selections.transport.map(choice => choice.stageId), ['common']);
  assert.ok(requested.slice(0, 2).every(input => input.selections.routes[0].optionId === 'left'));
  await page.getByText('Выбрано 1 из 2 этапов').waitFor();

  const ticketSaved = waitSave(2);
  await confirm('автобус: Владимир → Казань');
  await ticketSaved;
  await page.reload();
  await page.getByText('Выбрано 2 из 2 этапов').waitFor();
  assert.equal(await branch.inputValue(), 'option:left');
  await checkout.click();
  let dialog = page.getByRole('dialog', { name: 'Оформление поездки' });
  await dialog.getByRole('heading', { name: 'Владимир → Казань', exact: true }).waitFor();
  assert.equal(await dialog.getByRole('heading', { name: 'Владимир → Самара', exact: true }).count(), 0);
  await dialog.getByRole('button', { name: 'К маршруту', exact: true }).first().click();

  await branch.selectOption({ label: 'Через Самару' });
  await page.getByText('Выбрано 1 из 2 этапов').waitFor();
  await search();
  assert.equal(requested[2].selections.routes[0].optionId, 'right');
  await checkout.click();
  dialog = page.getByRole('dialog', { name: 'Оформление поездки' });
  await dialog.getByRole('heading', { name: 'Владимир → Самара', exact: true }).waitFor();
  assert.equal(await dialog.getByRole('heading', { name: 'Владимир → Казань', exact: true }).count(), 0);
});

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { createApp } from '../server/app';
import { catalog, openingCash, type Game, type Journal } from '../src/model';

const directory = await mkdtemp(join(tmpdir(), 'shop-browser-'));
const app = createApp({ databasePath: join(directory, 'browser.sqlite') });
const failures: string[] = [];
const screenshots = process.env.SHOP_SCREENSHOTS ?? 'artifacts/browser';

function monitor(page: Page) {
  page.on('pageerror', error => failures.push(error.message));
  page.on('console', message => { if (message.type() === 'error') failures.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
}

const base = await app.listen({ host: '127.0.0.1', port: 0 });
const snapshot = async () => (await fetch(base + '/api/game')).json() as Promise<Game>;
try {
  const browser = await chromium.launch();
  try {
    await mkdir(screenshots, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' });
    monitor(page);
    page.setDefaultTimeout(6500);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    async function action(name: string) {
      const completed = page.waitForResponse(response => response.url().endsWith('/api/commands') && response.request().method() === 'POST');
      await button(name).click();
      assert.equal((await completed).status(), 200);
    }
    const hideOutcome = async () => {
      if (await button('Скрыть результат').isVisible()) await button('Скрыть результат').click();
    };
    const screen = async (name: string, target = page) => {
      await target.evaluate(() => document.fonts.ready);
      await target.screenshot({ fullPage: false, path: join(screenshots, name + '.png') });
    };
    const buy = async (productId: string) => {
      await button('Принять поставку').click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('combobox', { name: 'Товар', exact: true }).selectOption(productId);
      await dialog.getByLabel('Количество', { exact: true }).fill('8');
      await dialog.getByRole('button', { name: 'Принять поставку', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
    };
    const restock = async () => {
      await button('Товары').click();
      for (const product of catalog) {
        await button('Автозакупка: ' + product.name).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Включить автозакупку').check();
        await action('Сохранить правило');
        await dialog.waitFor({ state: 'hidden' });
      }
      await button('Обзор').click();
    };
    const simulate = async (days: '1 день' | '30 дней') => {
      await button('Прогон дней').click();
      await page.getByRole('radio', { name: days, exact: true }).check();
      await action('Запустить прогон');
      await page.getByText('Симуляция завершена.', { exact: true }).waitFor();
    };

    await page.goto(base);
    await page.getByRole('heading', { name: 'Лавка у дома', exact: true }).waitFor();

    await button('Товары').click();
    await button('Автозакупка: Хлеб').click();
    const rule = page.getByRole('dialog');
    await rule.getByLabel('Включить автозакупку').check();
    await rule.getByLabel('Размер партии').fill('999');
    await action('Сохранить правило');
    await page.getByText('Лавка у дома · Хлеб: на партию не хватило денег.').waitFor();
    const rejected = await snapshot();
    const bread = rejected.stock.find(item => item.storeId === 1 && item.productId === 'bread');
    assert.equal(bread?.rule.enabled, true);
    assert.equal(bread?.quantity, 0);
    assert.equal(rejected.cash, openingCash);
    assert.equal(rejected.operationCount, 0);
    await page.getByRole('table').waitFor();
    await screen('06-insufficient-funds');

    await button('Автозакупка: Хлеб').click();
    await rule.getByLabel('Включить автозакупку').uncheck();
    await rule.getByLabel('Размер партии').fill('8');
    await action('Сохранить правило');
    await rule.waitFor({ state: 'hidden' });
    await button('Обзор').click();
    await buy('bread');
    await action('Позвать покупателя');
    const customer = (await snapshot()).pending!;
    if (customer.productId !== 'bread') await buy(customer.productId);
    await page.getByText('Покупатель ждёт', { exact: true }).waitFor();
    await action('Провести продажу');
    assert.equal((await snapshot()).totals.sales, 1);

    await button('Вывести деньги').click();
    const payout = page.getByRole('dialog');
    await payout.getByLabel('Сумма в монетах').fill('2');
    await action('Вывести');
    await payout.waitFor({ state: 'hidden' });
    assert.equal((await snapshot()).totals.payout, 200);

    await restock();
    await simulate('1 день');
    await action('Расширить');
    assert.equal((await snapshot()).stage, 2);
    await simulate('1 день');
    await action('Расширить');
    assert.equal((await snapshot()).stage, 3);

    await page.getByLabel('Торговая точка').selectOption('2');
    await restock();
    await page.getByText('Торговая сеть', { exact: true }).first().waitFor();
    await action('Позвать покупателя');
    await page.getByText('Покупатель ждёт', { exact: true }).waitFor();
    await hideOutcome();
    await screen('01-dashboard');
    const rendered = await page.evaluate(() => JSON.parse(window.render_game_to_text!()));
    assert.equal(rendered.game.stage, 3);
    assert.equal(rendered.game.pending.storeId, 2);
    await action('Провести продажу');

    const before = (await snapshot()).operationCount;
    await simulate('30 дней');
    const after = await snapshot();
    assert.ok(after.operationCount - before >= 500);
    console.log(`Браузерный прогон: ${after.operationCount - before} новых операций.`);
    const cashReport = await (await fetch(base + '/api/operations')).json() as Journal;
    assert.equal(cashReport.openingCash + cashReport.totals.revenue - cashReport.totals.purchases
      - cashReport.totals.expansion - cashReport.totals.payout, after.cash);
    assert.equal(cashReport.closingCash, after.cash);
    assert.equal(cashReport.count, after.operationCount);
    console.log('Сверка кассы в сотых долях монеты:', JSON.stringify({
      opening: cashReport.openingCash, ...cashReport.totals, closing: cashReport.closingCash,
      operations: cashReport.count,
    }));
    await screen('07-simulation');

    await button('Журнал').click();
    await page.getByRole('table').waitFor();
    await screen('02-journal');
    await button('Следующая страница').click();
    await page.getByText(/страница 2 из/).waitFor();
    await page.getByLabel('Поиск по товару').fill('яблоки');
    await page.getByRole('combobox', { name: 'Точка', exact: true }).selectOption('2');
    const operationFilter = page.getByRole('combobox', { name: 'Операция', exact: true });
    await operationFilter.selectOption('delivery');
    await page.getByRole('row').filter({ hasText: /Поставка.*Автозакупка.*Лавка у парка.*Яблоки/s }).first().waitFor();
    await screen('08-automatic-deliveries');
    await operationFilter.selectOption('sale');
    const rows = page.getByRole('row').filter({ hasText: 'Яблоки' });
    await rows.first().waitFor();
    assert.match(await rows.first().innerText(), /Продажа.*Лавка у парка/s);

    await button('Товары').click();
    await page.getByRole('table').waitFor();
    await screen('04-inventory');
    await page.getByRole('combobox', { name: 'Наличие' }).selectOption('out');
    await page.getByText('По этим фильтрам товаров нет.').waitFor();

    await button('Спрос').click();
    await page.getByText(/запросов при последнем пересчёте/).waitFor();
    await screen('03-demand');
    await button('Сбросить веса').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Сбросить веса', exact: true }).click();
    await page.getByText('Начальные веса · по 1/6 на каждый товар').waitFor();
    const reset = await snapshot();
    assert.equal(reset.operationCount, after.operationCount);
    assert.equal(reset.cash, after.cash);
    const resetWeights = reset.demand.filter(row => row.storeId === 2);
    assert.equal(resetWeights.length, catalog.length);
    assert.ok(resetWeights.every(row => row.weight === 1 / catalog.length && row.requests === 0 && row.sampleDay === null));
    await screen('09-demand-reset');
    await page.reload();
    await page.getByRole('heading', { name: 'Лавка у дома', exact: true }).waitFor();
    assert.equal((await snapshot()).day, after.day);

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1, hasTouch: true });
    monitor(mobile);
    await mobile.goto(base);
    await mobile.getByRole('heading', { name: 'Лавка у дома', exact: true }).waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await mobile.setViewportSize({ width: 390, height: 980 });
    await screen('05-mobile', mobile);
    await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.getByRole('button', { name: 'Позвать покупателя' }).click();
    await mobile.getByText('Покупатель ждёт', { exact: true }).waitFor();
    await mobile.getByRole('button', { name: 'Провести продажу' }).click();
    await mobile.getByText(/Продажа проведена/).waitFor();
    await mobile.getByRole('button', { name: 'Журнал', exact: true }).click();
    await mobile.getByRole('table').waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.deepEqual(failures, []);
    console.log('Ручные операции, расширение, автозакупка, таблицы и адаптация проверены в Chromium.');
  } finally {
    await browser.close();
  }
} finally {
  await app.close();
  await rm(directory, { recursive: true, force: true });
}

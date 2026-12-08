const { test, expect } = require('@playwright/test');

// Запрещаем любые запросы на изменение содержимого базы и управление голосованием.
// Даже если при будущей доработке тест случайно кликнет не туда, запрос не уйдёт на сервер.
test.beforeEach(async ({ page }) => {
  await page.route('**/*', async route => {
    const request = route.request();
    const url = request.url();
    const method = request.method().toUpperCase();
    const modifiesDatabase =
      /\/rest\/v1\/(?:books|votes|polls|book_ratings|birthdays|admins)(?:\?|$)/i.test(url) ||
      /\/rest\/v1\/rpc\//i.test(url) ||
      /\/storage\/v1\/object\//i.test(url);
    if (modifiesDatabase && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  await page.goto('./', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#books')).toBeVisible();
});

async function waitForArchive(page) {
  const firstMonth = page.locator('#archive-month option[value]:not([value="all"])');
  await expect(firstMonth.first()).toBeAttached();
  await expect(page.locator('#archive-month-options .rating-picker-option').first()).toBeAttached();
}

async function chooseArchiveMonth(page, index = 1) {
  await page.locator('#archive-month-button').click();
  const option = page.locator('#archive-month-options .rating-picker-option').nth(index);
  const label = (await option.innerText()).trim();
  await option.click();
  await expect(page.locator('#archive-month-button')).toContainText(label);
  return label;
}

async function clearArchiveMonth(page) {
  await page.locator('#archive-month-button').click();
  await page.locator('#archive-month-options .rating-picker-option').first().click();
}

test('01 — Главная страница и базовые разделы доступны', async ({ page }) => {
  await expect(page.locator('#books')).toBeAttached();
  await expect(page.locator('#archive-card')).toBeVisible();
  await expect(page.locator('#archive-search')).toBeVisible();
  await expect(page.locator('#archive-month-button')).toBeVisible();
  await expect(page.locator('#history')).toBeVisible();
  await expect(page.locator('#history-year-button')).toBeVisible();
});

test('02 — Архив изначально компактный', async ({ page }) => {
  await waitForArchive(page);
  await expect(page.locator('#archive-month')).toHaveValue('all');
  await expect(page.locator('#archive-search')).toHaveValue('');
  await expect(page.locator('#archive-books .archive-book-item:visible')).toHaveCount(0);
  await expect(page.locator('#archive-filter-empty')).toContainText('Выбери месяц');
});

test('03 — Выбор месяца раскрывает архив и показывает только этот месяц', async ({ page }) => {
  await waitForArchive(page);
  const ids = await page.locator('#archive-month option').evaluateAll(opts =>
    opts.filter(o => o.value !== 'all').map(o => o.value)
  );
  expect(ids.length).toBeGreaterThan(0);
  await chooseArchiveMonth(page);
  const selectedId = await page.locator('#archive-month').inputValue();
  expect(ids).toContain(selectedId);
  await expect.poll(async () => page.locator('#archive-books .archive-book-item:visible').count())
    .toBeGreaterThan(0);
  const seenIds = await page.locator('#archive-books .archive-book-item:visible').evaluateAll(
    rows => [...new Set(rows.map(r => r.dataset.pollId))]
  );
  expect(seenIds).toEqual([selectedId]);
});

test('04 — Поиск по настоящему названию работает, очистка снова сворачивает архив', async ({ page }) => {
  await waitForArchive(page);
  await chooseArchiveMonth(page);
  const firstRow = page.locator('#archive-books .archive-book-item:visible').first();
  await expect(firstRow).toBeVisible();
  const firstTitle = (await firstRow.locator('.book-title').innerText()).replace(/^👑\s*/, '').trim();
  expect(firstTitle.length).toBeGreaterThan(1);
  await clearArchiveMonth(page);
  await page.locator('#archive-search').fill(firstTitle);
  await expect.poll(async () => page.locator('#archive-books .archive-book-item:visible').count())
    .toBeGreaterThan(0);
  await expect(page.locator('#archive-books .archive-book-item:visible').first()).toContainText(firstTitle);
  await page.locator('#archive-search').fill('');
  await expect(page.locator('#archive-books .archive-book-item:visible')).toHaveCount(0);
});

test('05 — Несуществующая книга даёт понятное пустое состояние', async ({ page }) => {
  await waitForArchive(page);
  await page.locator('#archive-search').fill('zz_no_such_book_7f39af');
  await expect(page.locator('#archive-books .archive-book-item:visible')).toHaveCount(0);
  await expect(page.locator('#archive-filter-empty')).toContainText('Ничего не найдено');
});

test('06 — Карточка архивной книги открывает аннотацию и закрывается', async ({ page }) => {
  await waitForArchive(page);
  await chooseArchiveMonth(page);
  const row = page.locator('#archive-books .archive-book-item:visible').first();
  await expect(row).toBeVisible();
  const title = (await row.locator('.book-title').innerText()).replace(/^👑\s*/, '').trim();
  await row.click();
  await expect(page.locator('#book-dialog')).toBeVisible();
  await expect(page.locator('#modal-title')).toHaveText(title);
  await page.locator('#close-book-dialog').click();
  await expect(page.locator('#book-dialog')).not.toBeVisible();
});

test('07 — Полка показывает победителей и правильный год', async ({ page }) => {
  await expect(page.locator('#history-year')).not.toHaveValue('');
  const year = await page.locator('#history-year').inputValue();
  expect(year).toMatch(/^20\d{2}$/);
  await expect(page.locator('#history-year-label')).toContainText(year);
  const items = page.locator('#history .history-item');
  await expect.poll(async () => items.count()).toBeGreaterThan(0);
  const months = await items.locator('.history-month').allInnerTexts();
  for (const month of months) expect(month).toContain(year);
  await expect(page.locator('#history-year-options .rating-picker-option')).toHaveCount(
    await page.locator('#history-year option').count()
  );
});

test('08 — Победитель открывает карточку книги, оценки не теряются', async ({ page }) => {
  const row = page.locator('#history .history-item').first();
  await expect(row).toBeVisible();
  const rawTitle = (await row.locator('.history-title').innerText()).replace(/^👑\s*/, '').trim();
  // Отдельная кнопка «Оценить» не должна перехватывать клик по карточке.
  await row.locator('.history-title').click();
  await expect(page.locator('#book-dialog')).toBeVisible();
  await expect(page.locator('#modal-title')).toHaveText(rawTitle);
  await page.locator('#close-book-dialog').click();
  await expect(page.locator('#book-dialog')).not.toBeVisible();
});

test('09 — Элементы голосования не противоречат состоянию интерфейса', async ({ page }) => {
  const voterRow = page.locator('#voter-row');
  const addBook = page.locator('#add-book-card');
  const choices = page.locator('#books .book .vote button').filter({ hasText: /^(Выбрать|Выбрано)/ });
  // Этот тест не открывает/закрывает голосование и не отправляет голоса.
  if (!(await voterRow.isVisible())) {
    await expect(choices.filter({ visible: true })).toHaveCount(0);
  }
  if (await voterRow.isVisible()) {
    await expect(addBook).not.toBeVisible();
  }
});

test('10 — Никакие тесты не требуют доступа в админку', async ({ page }) => {
  await expect(page.locator('#admin-login')).toBeAttached();
  // Тест не логинится и не кликает административные кнопки.
  await expect(page.locator('#admin-rating-toggle')).toBeAttached();
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectRssRecipes } from '../src/lib/rss-selection.js';

const articles = [{ slug: 'earlier-article', revision: 1 }, { slug: 'first-new-article', revision: 5 }];
test('unset RSS hold preserves existing feed entries and order', () => {
  assert.deepEqual(selectRssRecipes(articles, []), articles);
});
test('holding one exact new entry leaves the old entry, and removing hold restores it', () => {
  assert.deepEqual(selectRssRecipes(articles, ['first-new-article']), [articles[0]]);
  assert.deepEqual(selectRssRecipes(articles, []), articles);
  assert.equal(articles.length, 2);
});
test('a misspelt, duplicated, non-string or malformed hold fails closed', () => {
  for (const hold of [['typo'], ['earlier-article', 'earlier-article'], ['/earlier-article'], [null], 'earlier-article', null]) {
    assert.throws(() => selectRssRecipes(articles, hold), /RSS hold/);
  }
});

test('freeze automatically excludes every newer site publication, not just a listed hold', () => {
  const next = [...articles, { slug: 'next-automatic-issue', revision: 1 }];
  assert.deepEqual(selectRssRecipes(next, { mode: 'freeze', existingSlugs: ['earlier-article'] }), [articles[0]]);
  assert.deepEqual(selectRssRecipes(next, { mode: 'freeze', existingSlugs: [] }), []);
  assert.throws(() => selectRssRecipes(next, { mode: 'freeze', existingSlugs: [], unexpected: true }), /RSS hold/);
});

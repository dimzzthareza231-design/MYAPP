import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jakartaDate, formatJakartaDate } from '../src/utils/jakartaDate.ts';

test('jakartaDate mengembalikan format YYYY-MM-DD', () => {
  assert.equal(jakartaDate(new Date('2026-11-30T05:00:00Z')), '2026-11-30');
});

test('formatJakartaDate memformat tanggal Indonesia', () => {
  assert.match(formatJakartaDate('2026-08-17T03:00:00Z'), /17 Agustus 2026/);
});

test('formatJakartaDate menolak input tidak valid', () => {
  assert.equal(formatJakartaDate('bukan-tanggal'), '-');
});

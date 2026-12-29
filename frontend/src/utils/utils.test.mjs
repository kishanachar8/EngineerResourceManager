import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeCsvCell } from './csv.js';
import { getUtcDateKey, isTaskOverdue } from './ticketMeta.js';

describe('utils/csv', () => {
  it('neutralizes CSV formula injection payloads', () => {
    assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(escapeCsvCell('+cmd|"/C calc"!A0'), "\"'+cmd|\"\"/C calc\"\"!A0\"");
    assert.equal(escapeCsvCell('-2+3'), "'-2+3");
    assert.equal(escapeCsvCell('@evil'), "'@evil");
  });

  it('escapes commas, quotes, and newlines cleanly', () => {
    assert.equal(escapeCsvCell('Hello, "world"\nline2'), '"Hello, ""world"" line2"');
    assert.equal(escapeCsvCell(null), '');
  });
});

describe('utils/ticketMeta', () => {
  it('compares task due dates using UTC date keys', () => {
    assert.equal(getUtcDateKey('2026-12-29T23:59:59Z'), '2026-12-29');
    assert.equal(isTaskOverdue({ status: 'In Progress', dueDate: '2026-12-28T00:00:00Z' }, '2026-12-29'), true);
    assert.equal(isTaskOverdue({ status: 'In Progress', dueDate: '2026-12-29T00:00:00Z' }, '2026-12-29'), false);
    assert.equal(isTaskOverdue({ status: 'Done', dueDate: '2026-12-01T00:00:00Z' }, '2026-12-29'), false);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { checkField, identityKey, parseDate, type Field } from '../../lib/fields';
import { fileProblem, cleanName } from '../../lib/storage';
import { mayAutoMove } from '../../lib/status';

const f = (x: Partial<Field>): Field => ({ key: 'a', label: 'A', type: 'text', required: true, ...x });
test('dates', () => {
  assert.equal(parseDate('31-12-2026'), '2026-12-31'); assert.equal(parseDate('1/2/2026'), '2026-02-01'); assert.equal(parseDate('2026-02-01'), '2026-02-01');
  assert.equal(parseDate('31-02-2026'), null); assert.equal(parseDate('12-31-2026'), null); assert.equal(parseDate('soon'), null);
  assert.equal(parseDate(new Date(Date.UTC(2026, 0, 5))), '2026-01-05');
  assert.match(checkField(f({ type: 'date', past: true }), '01-01-2150').error!, /future/);
});
test('numbers, phones, choices and patterns', () => {
  assert.equal(checkField(f({ type: 'number', min: 1 }), '5,00,000').value, '500000');
  assert.ok(checkField(f({ type: 'number', min: 1 }), '0').error); assert.ok(checkField(f({ type: 'number' }), 'five').error);
  assert.equal(checkField(f({ type: 'phone' }), '98200 12345').error, undefined); assert.ok(checkField(f({ type: 'phone' }), '12345').error);
  assert.equal(checkField(f({ type: 'select', options: ['Male'] }), 'male').value, 'Male'); assert.ok(checkField(f({ type: 'select', options: ['Male'] }), 'x').error);
  assert.ok(checkField(f({ pattern: '^\\d{6}$' }), '12').error); assert.ok(checkField(f({}), ' ').error); assert.equal(checkField(f({ required: false }), '').error, undefined);
});
test('identity ignores case and spacing', () => {
  const fs = [f({ key: 'id', identity: true }), f({ key: 'n', identity: true }), f({ key: 'x' })];
  assert.equal(identityKey(fs, { id: 'E1', n: 'Ravi  Kumar', x: '1' }), identityKey(fs, { id: 'e1', n: 'ravi kumar', x: '2' }));
});
test('uploads are checked by content, not only by name', () => {
  assert.equal(fileProblem('a.pdf', Buffer.from('%PDF-1.7')), null); assert.ok(fileProblem('a.pdf', Buffer.from('MZ')));
  assert.ok(fileProblem('a.exe', Buffer.from('MZ'))); assert.ok(fileProblem('a.html', Buffer.from('<script>'))); assert.ok(!/[\\/]/.test(cleanName('..\\..\\x/y.pdf')));
});
test('late emails never move an endorsement backwards', () => {
  assert.equal(mayAutoMove('under_process', 'acknowledged'), 'record'); assert.equal(mayAutoMove('completed', 'under_process'), 'record');
  assert.equal(mayAutoMove('completed', 'rejected'), 'review'); assert.equal(mayAutoMove('rejected', 'completed'), 'review'); assert.equal(mayAutoMove('sent', 'completed'), 'move');
});

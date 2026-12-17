import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMeeting, applyEvents, hashBytes, validDate, searchMeetings, deduplicateRecords } from '../src/core.js';

test('unknown data never invents owners, due dates, statuses or decisions', () => {
  const m = normalizeMeeting({ actions: [{ text: '확인한다', status: 'probably done', due: '2026-02-31' }] });
  assert.equal(m.actions[0].owner, ''); assert.equal(m.actions[0].due, ''); assert.equal(m.actions[0].status, '');
  assert.deepEqual(m.decisions, []); assert.equal(m.date, '');
  assert.throws(() => normalizeMeeting({ schemaVersion: 2 }));
});
test('date validation rejects overflow', () => {
  assert.equal(validDate('2026-02-29'), ''); assert.equal(validDate('2024-02-29'), '2024-02-29');
  assert.equal(validDate('tomorrow'), '');
});
test('content hashes are stable and distinguish byte changes', async () => {
  const bytes = new TextEncoder().encode('中文 회의록');
  assert.equal(await hashBytes(bytes), await hashBytes(bytes));
  assert.notEqual(await hashBytes(bytes), await hashBytes(new TextEncoder().encode('中文 회의록 ')));
});
test('status events converge regardless of delivery order and do not mutate source', () => {
  const m = { ...normalizeMeeting({ title: '회의', actions: [{ text: '확인', status: '내 회신 필요' }] }), id: 'a', createdAt: '2026-12-17' };
  const events = [{ id: '1', at: '2026-12-17T01:00:00Z', meetingId: 'a', actionId: 'action-1', status: '본사 답변 대기' }, { id: '2', at: '2026-12-17T02:00:00Z', meetingId: 'a', actionId: 'action-1', status: '완료' }];
  assert.deepEqual(applyEvents([m], events), applyEvents([m], [...events].reverse()));
  assert.equal(applyEvents([m], events)[0].actions[0].status, '완료');
  assert.equal(m.actions[0].status, '내 회신 필요');
});
test('search includes customer project Korean and indexed Chinese text', () => {
  const m = { ...normalizeMeeting({ customer: '가상', project: 'UART', summary: '온도 확인' }), searchText: '工作温度范围' };
  for (const q of ['가상', 'uart', '온도', '温度', 'UART 温度']) assert.equal(searchMeetings([m], q).length, 1);
  assert.equal(searchMeetings([m], 'nonexistent').length, 0);
});
test('simultaneous imports are folded by hash and explicitly counted', () => {
  const { meetings, duplicates } = deduplicateRecords([{ id: 'a', createdAt: '2026-12-17', metadataFileId: 'b' }, { id: 'a', createdAt: '2026-12-17', metadataFileId: 'a' }]);
  assert.equal(meetings.length, 1); assert.equal(duplicates, 1); assert.equal(meetings[0].metadataFileId, 'a');
});

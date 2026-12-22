import test from 'node:test';
import assert from 'node:assert/strict';
import { OriginalDocuments } from '../src/originals.js';
const bytes = source => new TextEncoder().encode(source);

test('original reads are shared and cached without changing source bytes', async () => {
  let reads = 0;
  const store = { async originalBytes() { reads++; return bytes('<h1>中文 원문</h1>'); } };
  const documents = new OriginalDocuments(source => `safe:${source}`), meeting = { id: 'one' };
  const first = documents.load(store, meeting), second = documents.load(store, meeting);
  assert.equal(first, second);
  const result = await first;
  assert.equal(result.html, 'safe:<h1>中文 원문</h1>');
  assert.deepEqual(result.bytes, bytes('<h1>中文 원문</h1>'));
  await documents.load(store, meeting); assert.equal(reads, 1);
});

test('failed source reads remain retryable', async () => {
  let failed = true;
  const store = { async originalBytes() { if (failed) throw new Error('offline'); return bytes('restored'); } };
  const documents = new OriginalDocuments(source => source), meeting = { id: 'one' };
  await assert.rejects(documents.load(store, meeting), /offline/);
  assert.equal(documents.entry(store, meeting).state, 'error');
  failed = false; documents.forget(store, meeting);
  assert.equal((await documents.load(store, meeting)).source, 'restored');
});

test('source caches never cross account/store boundaries', async () => {
  const a = { async originalBytes() { return bytes('account A'); } };
  const b = { async originalBytes() { return bytes('account B'); } };
  const documents = new OriginalDocuments(source => source), meeting = { id: 'same-id' };
  await documents.load(a, meeting);
  assert.equal(documents.entry(b, meeting), undefined);
  assert.equal((await documents.load(b, meeting)).source, 'account B');
});

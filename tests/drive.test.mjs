import test from 'node:test';
import assert from 'node:assert/strict';
import { DriveStore } from '../src/drive.js';
import { normalizeMeeting } from '../src/core.js';

test('Drive: two devices, metadata-only lists, exact original, lost responses and idempotent retry', async () => {
  const savedFetch = globalThis.fetch;
  const files = new Map(), calls = [];
  let sequence = 0, clock = 0, failMetadata = true, loseStatusResponse = true;
  const response = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url); calls.push({ url: String(url), method: init.method || 'GET' });
    if (u.pathname.endsWith('/about')) return response({ user: { permissionId: 'test-account', emailAddress: 'fictional@example.invalid' } });
    if (u.pathname.endsWith('/generateIds')) return response({ ids: Array.from({ length: Number(u.searchParams.get('count')) }, () => `generated-${++sequence}`) });
    if (u.pathname.includes('/upload/')) {
      const body = await init.body.text();
      const boundary = init.headers.get('Content-Type').split('boundary=')[1];
      const parts = body.split(`--${boundary}`);
      const metadata = JSON.parse(parts[1].split('\r\n\r\n')[1].trim());
      if (files.has(metadata.id)) return response({ error: { message: 'Already exists' } }, 409);
      if (metadata.appProperties.mymeetbook === 'meeting-v1' && failMetadata) { failMetadata = false; throw new TypeError('offline'); }
      const data = parts[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
      files.set(metadata.id, { ...metadata, data, modifiedTime: String(++clock), createdTime: String(clock) });
      if (metadata.appProperties.mymeetbook === 'status-v1' && loseStatusResponse) { loseStatusResponse = false; throw new TypeError('response lost after commit'); }
      return response({ id: metadata.id });
    }
    if (u.pathname.endsWith('/files') && init.method === 'POST') {
      const file = { ...JSON.parse(init.body), id: `folder-${++sequence}`, modifiedTime: String(++clock) };
      files.set(file.id, file); return response({ id: file.id });
    }
    if (u.pathname.endsWith('/files')) {
      const q = u.searchParams.get('q');
      let result = [...files.values()];
      if (q.includes("value='root-v1'")) result = result.filter(f => f.appProperties.mymeetbook === 'root-v1');
      else {
        const parent = q.match(/'([^']+)' in parents/)?.[1];
        result = result.filter(f => f.parents?.includes(parent));
        if (q.includes("value='status-v1'")) result = result.filter(f => ['meeting-v1', 'status-v1'].includes(f.appProperties.mymeetbook));
        else result = result.filter(f => f.appProperties.mymeetbook === 'meeting-v1');
        const key = q.match(/key='key' and value='([^']+)'/)?.[1];
        if (key) result = result.filter(f => f.appProperties.key === key);
      }
      return response({ files: result.map(({ data, ...f }) => f) });
    }
    const id = decodeURIComponent(u.pathname.split('/').at(-1));
    const file = files.get(id);
    if (!file) return response({ error: { message: 'Not found' } }, 404);
    if (u.searchParams.get('alt') === 'media') return new Response(file.data);
    return response(file);
  };
  try {
    const auth = { token: 'fake-not-a-real-token', expiresAt: Date.now() + 3600000 };
    const phone = new DriveStore(auth); await phone.init();
    const original = '<h1>가상 회의</h1><p>原文。</p>';
    const op = { kind: 'import', identity: phone.identity, meeting: { ...normalizeMeeting({ title: '가상 회의', actions: [{ text: '확인', status: '내 회신 필요' }] }), id: 'fake-sha256', createdAt: '2026-12-17T10:00:00Z' }, originalBase64: Buffer.from(original).toString('base64') };
    let persisted;
    const persist = value => { persisted = structuredClone(value); };
    await assert.rejects(phone.saveImport(op, persist), /네트워크/);
    assert.equal(files.size, 2); // Folder and original, metadata did not commit.
    const retry = structuredClone(persisted);
    await phone.saveImport(retry, persist);
    assert.equal(files.size, 3); // Retry verified the original ID; no duplicate.
    assert.deepEqual(await phone.saveImport(retry, persist), { duplicate: true });
    const pc = new DriveStore(auth); await pc.init();
    const beforeList = calls.length;
    const list = await pc.load();
    assert.equal(list.meetings.length, 1);
    const originalId = list.meetings[0].originalFileId;
    assert.ok(!calls.slice(beforeList).some(c => c.url.includes(`${originalId}?alt=media`)));
    const event = { kind: 'status', identity: pc.identity, id: 'test-event', at: '2026-12-17T11:00:00Z', meetingId: 'fake-sha256', actionId: 'action-1', status: '완료' };
    await assert.rejects(pc.saveStatus(event, persist), /네트워크/);
    const size = files.size;
    await pc.saveStatus(structuredClone(persisted), persist);
    assert.equal(files.size, size);
    assert.equal((await phone.load()).meetings[0].actions[0].status, '완료');
    assert.equal(await phone.original(list.meetings[0]), original);
    assert.deepEqual(await phone.originalBytes(list.meetings[0]), new Uint8Array(Buffer.from(original)));
    const wrong = new DriveStore(auth); wrong.identity = 'different-account';
    await assert.rejects(wrong.saveImport(op, persist), /계정/);
    const expired = new DriveStore({ token: 'fake', expiresAt: 0 });
    await assert.rejects(expired.load(), /만료/);
  } finally { globalThis.fetch = savedFetch; }
});

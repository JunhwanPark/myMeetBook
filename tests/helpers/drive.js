export function fakeDrive({ authMode = 'success', failOriginalReads = 0 } = {}) {
  const files = new Map();
  const originalReads = [];
  let sequence = 0, failMetadata = true, loseStatusResponse = true;
  async function install(context) {
    await context.addInitScript(mode => {
      // Fake OAuth only in isolated test browser contexts; no real account/token.
      window.__authMode = mode;
      window.__authRequests = [];
      window.google = { accounts: { oauth2: { initTokenClient: options => ({ requestAccessToken: config => {
        window.__authRequests.push({ prompt: config.prompt, hint: options.login_hint || '' });
        queueMicrotask(() => {
          if (window.__authMode === 'blocked') options.error_callback({ type: 'popup_failed_to_open' });
          else if (window.__authMode === 'denied') options.callback({ error: 'access_denied' });
          else options.callback({ access_token: 'FAKE_TEST_TOKEN', expires_in: 3600 });
        });
      } }) } } };
    }, authMode);
    await context.route('https://www.googleapis.com/**', async route => {
      const request = route.request(), u = new URL(request.url());
      const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
      if (request.headers().authorization === 'Bearer REVOKED_FAKE_TOKEN') return json({ error: { message: 'Invalid credentials' } }, 401);
      if (u.pathname.endsWith('/about')) return json({ user: { permissionId: 'fictional-account', emailAddress: 'demo@example.invalid' } });
      if (u.pathname.endsWith('/generateIds')) return json({ ids: Array.from({ length: Number(u.searchParams.get('count')) }, () => `generated-${++sequence}`) });
      if (u.pathname.includes('/upload/')) {
        const boundary = request.headers()['content-type'].split('boundary=')[1];
        const parts = request.postDataBuffer().toString('utf8').split(`--${boundary}`);
        const metadata = JSON.parse(parts[1].split('\r\n\r\n')[1].trim());
        if (files.has(metadata.id)) return json({ error: { message: 'Already exists' } }, 409);
        if (metadata.appProperties.mymeetbook === 'meeting-v1' && failMetadata) { failMetadata = false; return json({ error: { message: 'Simulated offline/server failure' } }, 503); }
        const data = parts[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
        files.set(metadata.id, { ...metadata, data, modifiedTime: new Date().toISOString(), createdTime: new Date().toISOString() });
        if (metadata.appProperties.mymeetbook === 'status-v1' && loseStatusResponse) { loseStatusResponse = false; return route.abort('connectionfailed'); }
        return json({ id: metadata.id });
      }
      if (u.pathname.endsWith('/files') && request.method() === 'POST') {
        const file = { ...request.postDataJSON(), id: `folder-${++sequence}`, modifiedTime: new Date().toISOString() };
        files.set(file.id, file); return json({ id: file.id });
      }
      if (u.pathname.endsWith('/files')) {
        const q = u.searchParams.get('q'); let list = [...files.values()];
        if (q.includes("value='root-v1'")) list = list.filter(f => f.appProperties.mymeetbook === 'root-v1');
        else {
          const parent = q.match(/'([^']+)' in parents/)?.[1];
          list = list.filter(f => f.parents?.includes(parent));
          if (q.includes("value='status-v1'")) list = list.filter(f => ['meeting-v1', 'status-v1'].includes(f.appProperties.mymeetbook));
          else list = list.filter(f => f.appProperties.mymeetbook === 'meeting-v1');
          const key = q.match(/key='key' and value='([^']+)'/)?.[1];
          if (key) list = list.filter(f => f.appProperties.key === key);
        }
        return json({ files: list.map(({ data, ...file }) => file) });
      }
      const file = files.get(decodeURIComponent(u.pathname.split('/').at(-1)));
      if (!file) return json({ error: { message: 'Not found' } }, 404);
      if (u.searchParams.get('alt') === 'media') {
        if (file.appProperties.mymeetbook === 'original-v1') {
          originalReads.push(file.id);
          if (failOriginalReads > 0) { failOriginalReads--; return json({ error: { message: '원본 조회 실패 (가상)' } }, 503); }
        }
        return route.fulfill({ status: 200, body: file.data });
      }
      return json(file);
    });
  }
  return { files, install, originalReads };
}

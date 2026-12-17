import { applyEvents, deduplicateRecords } from './core.js';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
let gisPromise;
export function loadGoogleIdentity() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisPromise) gisPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => { gisPromise = null; script.remove(); reject(new Error('Google 연결 도구 응답이 없습니다. 네트워크를 확인하고 다시 로그인해 주세요.')); }, 12000);
    script.src = 'https://accounts.google.com/gsi/client'; script.async = true;
    script.onload = () => { clearTimeout(timer); resolve(); };
    script.onerror = () => { clearTimeout(timer); gisPromise = null; script.remove(); reject(new Error('Google 로그인 도구를 불러오지 못했습니다. 네트워크를 확인해 주세요.')); };
    document.head.append(script);
  });
  return gisPromise;
}
export async function authorize(clientId, { automatic = false, hint = '', selectAccount = false } = {}) {
  await loadGoogleIdentity();
  return new Promise((resolve, reject) => {
    const timer = automatic ? setTimeout(() => reject(new Error('자동 연결을 완료하지 못했습니다. Google로 로그인을 눌러 계속해 주세요.')), 15000) : null;
    const fail = message => { clearTimeout(timer); reject(new Error(message)); };
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE, ...(hint ? { login_hint: hint } : {}),
      callback: response => {
        clearTimeout(timer);
        if (response.error || !response.access_token) fail('Google 연결이 취소되었거나 권한 승인이 필요합니다. Google로 로그인을 눌러 주세요.');
        else resolve({ token: response.access_token, expiresAt: Date.now() + Number(response.expires_in || 3600) * 1000 });
      },
      error_callback: event => fail(event.type === 'popup_failed_to_open' ? '브라우저가 자동 로그인 창을 차단했습니다. Google로 로그인을 누르면 계속할 수 있습니다.' : '로그인 창이 닫혔습니다. Google로 로그인을 눌러 다시 연결해 주세요.')
    });
    try { client.requestAccessToken({ prompt: selectAccount ? 'select_account' : '' }); }
    catch { fail('로그인을 시작하지 못했습니다. Google로 로그인을 눌러 주세요.'); }
  });
}
export class DriveStore {
  constructor(auth) { this.mode = 'drive'; this.auth = auth; this.folderId = null; this.cache = new Map(); }
  async request(url, init = {}) {
    if (Date.now() >= this.auth.expiresAt - 30000) {
      const error = new Error('Google 연결이 만료되었습니다. 다시 로그인하면 보류된 저장을 재시도할 수 있습니다.');
      error.code = 'AUTH_REQUIRED'; throw error;
    }
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.auth.token}`);
    let response;
    try { response = await fetch(url, { ...init, headers }); }
    catch { throw new Error('네트워크에 연결할 수 없습니다. 저장은 확인되지 않았습니다. 연결 후 재시도해 주세요.'); }
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.json()).error?.message || ''; } catch {}
      const error = new Error(response.status === 401 ? 'Google 연결이 만료되었습니다. 다시 연결해 주세요.' : `Drive 요청 실패 (${response.status}). ${detail}`);
      error.status = response.status;
      if (response.status === 401) error.code = 'AUTH_REQUIRED';
      throw error;
    }
    return response;
  }
  async list(q) {
    let pageToken = '', files = [];
    do {
      const params = new URLSearchParams({ q: `trashed = false and (${q})`, fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,createdTime,appProperties,size)', pageSize: '1000', spaces: 'drive' });
      if (pageToken) params.set('pageToken', pageToken);
      const data = await (await this.request(`${API}/files?${params}`)).json();
      files.push(...data.files); pageToken = data.nextPageToken;
    } while (pageToken);
    return files;
  }
  async init() {
    const about = await (await this.request(`${API}/about?fields=user(permissionId,displayName,emailAddress),storageQuota(limit,usage)`)).json();
    this.account = about.user;
    const folders = await this.list("mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='mymeetbook' and value='root-v1' }");
    if (folders.length > 1) throw new Error('myMeetBook 저장 폴더가 여러 개 발견되었습니다. Drive에서 폴더를 확인해 주세요. 자동으로 임의의 폴더를 선택하지 않았습니다.');
    if (folders.length) this.folderId = folders[0].id;
    else {
      const folder = await (await this.request(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'myMeetBook', mimeType: 'application/vnd.google-apps.folder', appProperties: { mymeetbook: 'root-v1' } }) })).json();
      this.folderId = folder.id;
    }
    this.identity = `${this.account.permissionId}:${this.folderId}`;
  }
  async ids(count) {
    return (await (await this.request(`${API}/files/generateIds?count=${count}&space=drive&type=files`)).json()).ids;
  }
  async createOnce(id, name, type, body, kind, key) {
    const boundary = `mmb_${crypto.randomUUID()}`;
    const metadata = { id, name, mimeType: type, parents: [this.folderId], appProperties: { mymeetbook: kind, key } };
    const multipart = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      `--${boundary}\r\nContent-Type: ${type}\r\n\r\n`, body, `\r\n--${boundary}--`
    ]);
    try {
      await this.request(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart });
    } catch (error) {
      // A retry uses the same generated ID. A prior committed request returns 409.
      if (error.status !== 409) throw error;
      const existing = await (await this.request(`${API}/files/${encodeURIComponent(id)}?fields=id,appProperties,parents,trashed`)).json();
      if (existing.trashed || !existing.parents?.includes(this.folderId) || existing.appProperties?.key !== key || existing.appProperties?.mymeetbook !== kind) throw new Error('저장 재시도 파일이 일치하지 않습니다.');
    }
  }
  async load() {
    const files = await this.list(`'${this.folderId}' in parents and (appProperties has { key='mymeetbook' and value='meeting-v1' } or appProperties has { key='mymeetbook' and value='status-v1' })`);
    const records = [], events = [];
    // Bounded concurrency prevents a large history from spawning hundreds of requests.
    let cursor = 0;
    const worker = async () => {
      while (cursor < files.length) {
        const file = files[cursor++];
        const cached = this.cache.get(file.id);
        let value;
        if (cached?.modifiedTime === file.modifiedTime) value = cached.value;
        else {
          value = await (await this.request(`${API}/files/${encodeURIComponent(file.id)}?alt=media`)).json();
          this.cache.set(file.id, { modifiedTime: file.modifiedTime, value });
        }
        if (file.appProperties.mymeetbook === 'meeting-v1') {
          if (value.id !== file.appProperties.key || !Array.isArray(value.actions) || !value.createdAt) throw new Error('Drive 회의 메타데이터 형식이 올바르지 않습니다.');
          records.push({ ...value, metadataFileId: file.id });
        } else {
          if (!value.id || !value.at || !value.meetingId) throw new Error('Drive 액션 기록 형식이 올바르지 않습니다.');
          // Use Drive's server clock so phone/PC clock drift cannot pin an old status.
          events.push({ ...value, at: file.createdTime || value.at });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));
    const result = deduplicateRecords(records);
    return { meetings: applyEvents(result.meetings, events), duplicates: result.duplicates };
  }
  async saveImport(operation, persist) {
    if (operation.identity !== this.identity) throw new Error('저장을 시작한 Google 계정과 현재 계정이 다릅니다. 원래 계정으로 다시 연결해 주세요.');
    const existing = await this.list(`'${this.folderId}' in parents and appProperties has { key='mymeetbook' and value='meeting-v1' } and appProperties has { key='key' and value='${operation.meeting.id}' }`);
    if (existing.length) return { duplicate: true };
    if (!operation.driveIds) { operation.driveIds = await this.ids(2); persist(operation); }
    const [originalId, metadataId] = operation.driveIds;
    const bytes = Uint8Array.from(atob(operation.originalBase64), c => c.charCodeAt(0));
    await this.createOnce(originalId, `${operation.meeting.id}.html`, 'text/html', bytes, 'original-v1', operation.meeting.id);
    await this.createOnce(metadataId, `${operation.meeting.id}.json`, 'application/json', JSON.stringify({ ...operation.meeting, originalFileId: originalId }), 'meeting-v1', operation.meeting.id);
    return { duplicate: false };
  }
  async saveStatus(operation, persist) {
    if (operation.identity !== this.identity) throw new Error('저장을 시작한 Google 계정으로 다시 연결해 주세요.');
    if (!operation.driveIds) { operation.driveIds = await this.ids(1); persist(operation); }
    const { driveIds, identity, ...event } = operation;
    await this.createOnce(driveIds[0], `${event.id}.json`, 'application/json', JSON.stringify(event), 'status-v1', event.id);
  }
  async originalBytes(meeting) {
    return new Uint8Array(await (await this.request(`${API}/files/${encodeURIComponent(meeting.originalFileId)}?alt=media`)).arrayBuffer());
  }
  async original(meeting) { return decodeHTML(await this.originalBytes(meeting)); }
}
export function decodeHTML(bytes) {
  const prefix = new TextDecoder().decode(bytes.slice(0, 2048));
  const charset = prefix.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1] || 'utf-8';
  try { return new TextDecoder(charset).decode(bytes); }
  catch { return new TextDecoder('utf-8').decode(bytes); }
}

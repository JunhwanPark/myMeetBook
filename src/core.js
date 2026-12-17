export const STATUSES = ['내 회신 필요', '본사 답변 대기', '고객 확인 필요', '완료'];
export const SCHEMA_VERSION = 1;
export const text = value => typeof value === 'string' ? value.trim() : '';
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function validDate(value) {
  const s = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s ? s : '';
}
export function normalizeMeeting(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('회의 데이터는 JSON 객체여야 합니다.');
  if (input.schemaVersion !== undefined && input.schemaVersion !== 1) throw new Error('지원하지 않는 회의록 형식 버전입니다.');
  const items = (values, kind) => (Array.isArray(values) ? values : []).filter(v => v && typeof v === 'object' && text(v.text)).map((v, i) => ({
    id: `${kind}-${i + 1}`, text: text(v.text), evidence: text(v.evidence), chinese: text(v.chinese), timestamp: text(v.timestamp),
    ...(kind === 'action' ? { owner: text(v.owner), due: validDate(v.due), status: STATUSES.includes(v.status) ? v.status : '' } : {})
  }));
  return { schemaVersion: 1, title: text(input.title), date: validDate(input.date), customer: text(input.customer), project: text(input.project),
    summary: text(input.summary), decisions: items(input.decisions, 'decision'), questions: items(input.questions, 'question'), actions: items(input.actions, 'action') };
}
export async function hashBytes(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}
export function applyEvents(meetings, events) {
  const list = structuredClone(meetings);
  const map = new Map(list.map(m => [m.id, m]));
  const ordered = [...events].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  for (const event of ordered) {
    const action = map.get(event.meetingId)?.actions.find(a => a.id === event.actionId);
    if (action && STATUSES.includes(event.status)) action.status = event.status;
  }
  return list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt.localeCompare(a.createdAt));
}
export function searchMeetings(meetings, query) {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return meetings.filter(m => {
    const haystack = [m.title, m.customer, m.project, m.summary, m.searchText, ...['decisions', 'questions', 'actions'].flatMap(k => m[k].flatMap(v => [v.text, v.evidence, v.chinese, v.owner]))].join(' ').toLocaleLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}
export function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function isOverdue(action) { return Boolean(action.due && action.due < localDate() && action.status !== '완료'); }
export function deduplicateRecords(records) {
  const seen = new Map();
  let duplicates = 0;
  for (const record of [...records].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.metadataFileId.localeCompare(b.metadataFileId))) {
    if (seen.has(record.id)) duplicates++;
    else seen.set(record.id, record);
  }
  return { meetings: [...seen.values()], duplicates };
}

import { applyEvents, normalizeMeeting } from './core.js';
const key = 'mymeetbook.demo.v1';
export class DemoStore {
  constructor() { this.mode = 'demo'; }
  read() {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
    const data = { meetings: [], events: [], originals: {}, originalBytes: {} };
    return data;
  }
  write(data) { localStorage.setItem(key, JSON.stringify(data)); }
  async load() { const d = this.read(); return { meetings: applyEvents(d.meetings, d.events), duplicates: 0 }; }
  async saveImport(operation) {
    const d = this.read();
    if (d.meetings.some(m => m.id === operation.meeting.id)) return { duplicate: true };
    d.meetings.push(operation.meeting);
    d.originals[operation.meeting.id] = operation.original;
    d.originalBytes ||= {};
    if (operation.originalBase64) d.originalBytes[operation.meeting.id] = operation.originalBase64;
    this.write(d);
    return { duplicate: false };
  }
  async saveStatus(event) {
    const d = this.read();
    if (!d.events.some(e => e.id === event.id)) d.events.push(event);
    this.write(d);
  }
  async original(meeting) { const raw = this.read().originals[meeting.id]; if (raw === undefined) throw new Error('원본이 없습니다.'); return raw; }
  async originalBytes(meeting) {
    const data = this.read();
    if (data.originalBytes?.[meeting.id]) return Uint8Array.from(atob(data.originalBytes[meeting.id]), c => c.charCodeAt(0));
    return new TextEncoder().encode(await this.original(meeting));
  }
  async seed() {
    if (this.read().meetings.length) return;
    const response = await fetch('./examples/sample-meeting.html');
    if (!response.ok) throw new Error('가상 예시를 읽을 수 없습니다.');
    const original = await response.text();
    const json = original.match(/<script type="application\/json" id="mymeetbook-data">([\s\S]*?)<\/script>/)[1];
    const { hashBytes } = await import('./core.js');
    const id = await hashBytes(new TextEncoder().encode(original));
    const meeting = { ...normalizeMeeting(JSON.parse(json)), id, createdAt: new Date().toISOString(), searchText: '散热条件 温度范围 通信协议 请确认工作温度范围。', filename: 'sample-meeting.html', metadataFileId: 'demo' };
    await this.saveImport({ meeting, original });
  }
}

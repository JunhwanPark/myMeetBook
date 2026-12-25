import { validDate } from './core.js';

export function validMonth(value) { return typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value); }

export function shiftMonth(month, offset) {
  if (!validMonth(month)) throw new Error('올바른 달이 아닙니다.');
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  const result = `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  return validMonth(result) ? result : month;
}

export function monthDays(month) {
  if (!validMonth(month)) throw new Error('올바른 달이 아닙니다.');
  const first = new Date(`${month}-01T12:00:00Z`);
  const last = new Date(first); last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const days = Array(first.getUTCDay()).fill(null);
  for (let day = 1; day <= last.getUTCDate(); day++) days.push({ day, date: `${month}-${String(day).padStart(2, '0')}` });
  while (days.length % 7) days.push(null);
  return days;
}

export function meetingDateCounts(meetings) {
  const counts = new Map();
  for (const meeting of meetings) if (validDate(meeting.date)) counts.set(meeting.date, (counts.get(meeting.date) || 0) + 1);
  return counts;
}

import { normalizeMeeting, validDate } from './core.js';

function inertFragment(source) {
  const template = document.createElement('template');
  template.innerHTML = source;
  return template.content;
}
// Extract only inert strings. Never insert the imported DOM into the app document.
export function parseHTML(source, filename = '') {
  const doc = inertFragment(source);
  const machine = doc.querySelector('script[type="application/json"][id="mymeetbook-data"]');
  let warnings = [];
  let data;
  if (machine) {
    try { data = normalizeMeeting(JSON.parse(machine.textContent)); }
    catch (e) { warnings.push(`기계 판독 JSON을 읽지 못했습니다: ${e.message} 원문에서 추출했습니다.`); }
  }
  doc.querySelectorAll('script,style,link,iframe,object,embed,template,noscript,svg,math').forEach(n => n.remove());
  const bodyText = (doc.textContent || '').replace(/[ \t]+/g, ' ').trim();
  if (!data) {
    const title = doc.querySelector('h1')?.textContent?.trim() || doc.querySelector('title')?.textContent?.trim() || filename.replace(/\.html?$/i, '');
    const findLabel = labels => {
      const regex = new RegExp(`(?:${labels})\\s*[:：]\\s*([^\\n\\r]+)`, 'i');
      const blocks = [...doc.querySelectorAll('p,li,tr,div')].map(n => n.textContent);
      return blocks.map(s => s.match(regex)?.[1]?.trim()).find(Boolean) || bodyText.match(regex)?.[1]?.trim() || '';
    };
    const actions = [], questions = [], decisions = [];
    const category = s => /액션|후속|할 일|action item|待办|后续/i.test(s) ? actions : /미해결|질문|open question|unresolved|待确认|问题/i.test(s) ? questions : /결정|decision|决定|决议/i.test(s) ? decisions : null;
    for (const section of doc.querySelectorAll('h2,h3,h4')) {
      const target = category(section.textContent);
      if (!target) continue;
      let node = section.nextElementSibling;
      while (node && !/^H[1-4]$/.test(node.tagName)) {
        if (node.matches('ul,ol')) for (const li of node.querySelectorAll(':scope > li')) target.push({ text: li.textContent.trim(), evidence: li.textContent.trim() });
        else if (node.matches('p')) target.push({ text: node.textContent.trim(), evidence: node.textContent.trim() });
        node = node.nextElementSibling;
      }
    }
    for (const table of doc.querySelectorAll('table')) {
      const rows = [...table.rows];
      const headers = rows.shift()?.textContent || '';
      const heading = table.previousElementSibling?.textContent || '';
      const target = category(heading) || category(headers);
      if (!target) continue;
      for (const row of rows) {
        const value = [...row.cells].map(c => c.textContent.trim()).filter(Boolean).join(' · ');
        if (value) target.push({ text: value, evidence: value });
      }
    }
    data = normalizeMeeting({ title, date: validDate(findLabel('날짜|일자|date|日期').slice(0, 10)), customer: findLabel('고객|customer|客户'), project: findLabel('프로젝트|project|项目'), actions, questions, decisions });
    warnings.push('일반 HTML에서 보수적으로 추출했습니다. 담당자·기한·상태는 자동으로 추정하지 않습니다. 모든 항목을 확인해 주세요.');
  }
  // Keep searchable visible source text, including Chinese. No separate full HTML download on search.
  return { meeting: data, searchText: bodyText, warnings };
}

export function safeOriginalDocument(source) {
  const fragment = inertFragment(source);
  // Preserve document-local presentation inside a sandbox with an opaque origin.
  // CSP permits only inline CSS: imports, fonts, images and every network request
  // remain blocked, including URLs hidden in CSS variables or escaped identifiers.
  const allowed = new Set('html head body title style article section main header footer aside nav div span p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table caption colgroup col thead tbody tfoot tr th td blockquote pre code strong em b i u s small sub sup br hr details summary mark time a figure figcaption address abbr cite q kbd samp var del ins'.split(' '));
  const attributes = new Set('id class style title colspan rowspan scope headers lang dir width height align valign border cellpadding cellspacing bgcolor open start reversed'.split(' '));
  const forbidden = 'script,link,meta,base,iframe,frame,frameset,object,embed,applet,img,picture,source,video,audio,track,svg,math,form,input,button,textarea,select,template,noscript';
  fragment.querySelectorAll(forbidden).forEach(n => n.remove());
  for (const element of [...fragment.querySelectorAll('*')].reverse()) {
    if (!allowed.has(element.localName)) { element.replaceWith(...element.childNodes); continue; }
    for (const attr of [...element.attributes]) {
      if (!attributes.has(attr.name)) element.removeAttribute(attr.name);
      else if (['colspan', 'rowspan'].includes(attr.name) && !/^\d{1,3}$/.test(attr.value)) element.removeAttribute(attr.name);
    }
  }
  const doc = document.implementation.createHTMLDocument('회의록 안전 보기');
  const csp = doc.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; frame-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  doc.head.prepend(csp);
  const viewport = doc.createElement('meta');
  viewport.name = 'viewport'; viewport.content = 'width=device-width, initial-scale=1';
  doc.head.append(viewport);
  for (const style of fragment.querySelectorAll('style')) doc.head.append(style);
  doc.body.append(fragment);
  return '<!doctype html>' + doc.documentElement.outerHTML;
}

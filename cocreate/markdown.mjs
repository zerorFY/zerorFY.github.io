const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/u;
const listItem = /^ {0,3}([-+*]|\d{1,9}[.)])[ \t]+(.+)$/u;
const quote = /^ {0,3}>[ \t]?(.*)$/u;
const fence = /^ {0,3}(`{3,}|~{3,})/u;
const divider = /^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/u;

export function safeExternalUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\//iu.test(value) || /[\s\u0000-\u001f\u007f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

export function externalLink(document, label, url) {
  const link = document.createElement('a');
  link.textContent = label;
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer nofollow ugc';
  return link;
}

function appendInline(document, target, text) {
  const tokens = /`([^`\n]{1,2000})`|\*\*([^*\n]{1,1000})\*\*|__([^_\n]{1,1000})__|\*([^*\n]{1,1000})\*|_([^_\n]{1,1000})_|(?<!!)\[([^\][\n]{1,300})\]\(([^)\s]{1,2048})\)|<(https?:\/\/[^<>\s]{1,2048})>/giu;
  let previous = 0;
  for (const match of text.matchAll(tokens)) {
    const [raw, code, bold, boldUnderscore, italic, italicUnderscore, label, href, bare] = match;
    target.append(text.slice(previous, match.index));
    if (href || bare) {
      const url = safeExternalUrl(href || bare);
      target.append(url ? externalLink(document, label || bare, url) : raw);
    } else {
      const formatted = document.createElement(code ? 'code' : bold || boldUnderscore ? 'strong' : 'em');
      formatted.textContent = code || bold || boldUnderscore || italic || italicUnderscore;
      target.append(formatted);
    }
    previous = match.index + raw.length;
  }
  target.append(text.slice(previous));
}

export function renderMarkdown(document, markdown, title) {
  let lines = String(markdown ?? '').replace(/^\uFEFF/u, '').split(/\r\n?|\n/u);
  if (lines[0]?.trim() === '---') {
    const end = lines.slice(1, 51).findIndex(line => line.trim() === '---');
    if (end > 0 && lines.slice(1, end + 1).some(line => /^[\w-]+\s*:/u.test(line))) lines = lines.slice(end + 2);
  }
  const output = document.createDocumentFragment();
  let cursor = 0;
  while (cursor < lines.length) {
    const line = lines[cursor++];
    if (!line.trim()) continue;

    const openingFence = line.match(fence);
    if (openingFence) {
      const marker = openingFence[1];
      const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}[ \\t]*$`, 'u');
      const content = [];
      while (cursor < lines.length && !closing.test(lines[cursor])) content.push(lines[cursor++]);
      if (cursor < lines.length) cursor++;
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = content.join('\n');
      pre.append(code);
      output.append(pre);
      continue;
    }

    const section = line.match(heading);
    if (section) {
      const label = section[2].replace(/[ \t]+#+[ \t]*$/u, '').trim();
      if (section[1].length === 1 && label === title && output.childNodes.length === 0) continue;
      const element = document.createElement(`h${Math.max(2, section[1].length)}`);
      appendInline(document, element, label);
      output.append(element);
      continue;
    }

    if (divider.test(line)) {
      output.append(document.createElement('hr'));
      continue;
    }

    const firstItem = line.match(listItem);
    if (firstItem) {
      const ordered = /^\d/u.test(firstItem[1]);
      const list = document.createElement(ordered ? 'ol' : 'ul');
      if (ordered) list.start = Number.parseInt(firstItem[1], 10);
      let item = firstItem;
      while (item) {
        const child = document.createElement('li');
        appendInline(document, child, item[2]);
        list.append(child);
        const next = lines[cursor]?.match(listItem);
        item = next && /^\d/u.test(next[1]) === ordered ? next : null;
        if (item) cursor++;
      }
      output.append(list);
      continue;
    }

    const firstQuote = line.match(quote);
    if (firstQuote) {
      const content = [firstQuote[1]];
      while (lines[cursor]?.match(quote)) content.push(lines[cursor++].replace(quote, '$1'));
      const block = document.createElement('blockquote');
      appendInline(document, block, content.join('\n'));
      output.append(block);
      continue;
    }

    const paragraph = [line.trim()];
    while (lines[cursor]?.trim() && ![heading, fence, divider, listItem, quote].some(pattern => pattern.test(lines[cursor]))) {
      paragraph.push(lines[cursor++].trim());
    }
    const element = document.createElement('p');
    appendInline(document, element, paragraph.join(' '));
    output.append(element);
  }
  return output;
}

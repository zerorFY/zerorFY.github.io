import { externalLink, renderMarkdown, safeExternalUrl } from './markdown.mjs';

const params = new URLSearchParams(location.search);
const fixture = location.hostname === '127.0.0.1' && params.get('preview') === '1';
const api = fixture ? '/api/cocreate' : 'https://zeror-aiq.vzobole.chatgpt.site/api/cocreate';
const maxBody = 2000;
const maxName = 40;
const maxLinkLength = 500;
const maxCommentBytes = 16 * 1024;
const byId = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeZone: 'America/New_York' });

const loadStatus = byId('load-status');
const form = byId('comment-form');
const bodyInput = byId('body');
const formStatus = byId('form-status');
const replyTarget = byId('reply-target');
const state = { articleId: null, parentId: null, request: null, submitting: false };

async function fetchJson(path, options) {
  const response = await fetch(`${api}${path}`, {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    ...options,
  });
  if (!response.ok) throw Object.assign(new Error('Request failed'), { status: response.status });
  return response.json();
}

function setDate(element, value) {
  const date = new Date(value);
  element.hidden = !value || Number.isNaN(date.valueOf());
  if (!element.hidden) {
    element.dateTime = date.toISOString();
    element.textContent = dateFormat.format(date);
  }
}

function articleLink(slug) {
  const url = new URL('./', location.href);
  if (fixture) url.searchParams.set('preview', '1');
  if (slug) url.searchParams.set('article', slug);
  return url;
}

function showArchive(articles) {
  const articleList = byId('article-list');
  byId('archive').hidden = false;
  byId('empty-archive').hidden = articles.length > 0;
  for (const { title, slug, published_at } of articles) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    const name = document.createElement('strong');
    const date = document.createElement('time');
    const arrow = document.createElement('span');
    link.className = 'article-row';
    link.href = articleLink(slug);
    name.textContent = title;
    setDate(date, published_at);
    arrow.textContent = '→';
    arrow.ariaHidden = 'true';
    link.append(name, date, arrow);
    item.append(link);
    articleList.append(item);
  }
}

function setReply(comment) {
  if (state.submitting) return;
  state.parentId = comment?.id ?? null;
  replyTarget.hidden = !comment;
  byId('reply-label').textContent = comment ? `回复 ${comment.name || '匿名'}` : '';
  bodyInput.focus();
}

function renderComment(comment, canReply) {
  const item = document.createElement('li');
  item.className = canReply ? 'thread' : 'comment';
  const meta = document.createElement('div');
  const name = document.createElement('strong');
  const date = document.createElement('time');
  const body = document.createElement('p');
  const links = document.createElement('ul');
  meta.className = 'comment-meta';
  name.textContent = comment.name || '匿名';
  setDate(date, comment.created_at);
  meta.append(name, date);
  body.className = 'comment-body';
  body.textContent = comment.body;
  links.className = 'comment-links';
  for (const value of comment.links || []) {
    const url = safeExternalUrl(value);
    if (!url) continue;
    const linkItem = document.createElement('li');
    linkItem.append(externalLink(document, url.href, url));
    links.append(linkItem);
  }
  item.append(meta, body);
  if (links.childElementCount) item.append(links);
  if (canReply) {
    const reply = document.createElement('button');
    reply.className = 'text-button';
    reply.type = 'button';
    reply.textContent = '回复';
    reply.addEventListener('click', () => setReply(comment));
    item.append(reply);
  }
  return item;
}

function showDiscussion(comments) {
  const threads = byId('threads');
  const replies = new Map();
  const roots = [];
  for (const comment of comments) {
    if (!comment.parent_id) {
      roots.push(comment);
      continue;
    }
    let children = replies.get(comment.parent_id);
    if (!children) {
      children = [];
      replies.set(comment.parent_id, children);
    }
    children.push(comment);
  }
  byId('empty-discussion').hidden = roots.length > 0;
  for (const comment of roots) {
    const thread = renderComment(comment, true);
    const children = replies.get(comment.id);
    if (children?.length) {
      const list = document.createElement('ul');
      list.className = 'replies';
      list.append(...children.map(child => renderComment(child, false)));
      thread.append(list);
    }
    threads.append(thread);
  }
}

function showArticle(article, comments) {
  state.articleId = article.id;
  byId('article-title').textContent = article.title;
  byId('back-to-list').href = articleLink();
  setDate(byId('article-date'), article.published_at);
  byId('article-body').append(renderMarkdown(document, article.markdown, article.title));
  showDiscussion(comments);
  byId('detail').hidden = false;
  document.title = `${article.title} · 开放思想共创`;
}

function showFormStatus(message, error = false) {
  formStatus.textContent = message;
  formStatus.classList.toggle('error', error);
  formStatus.hidden = !message;
}

function countCharacters(value) {
  return Array.from(value).length;
}

function refreshCount() {
  byId('count').textContent = `${countCharacters(bodyInput.value.normalize('NFC').trim())} / ${maxBody}`;
}

async function submitComment(event) {
  event.preventDefault();
  if (state.submitting || !state.articleId) return;
  const name = byId('name').value.normalize('NFC').trim();
  const body = bodyInput.value.normalize('NFC').trim();
  const rawLinks = byId('links').value.split(/\r\n?|\n/u).map(line => line.trim()).filter(Boolean);
  const parsedLinks = rawLinks.map(link => safeExternalUrl(link));
  if (!body || countCharacters(body) > maxBody) {
    showFormStatus(`请输入 1–${maxBody} 字的留言。`, true);
    bodyInput.focus();
    return;
  }
  if (countCharacters(name) > maxName) {
    showFormStatus(`称呼最多 ${maxName} 字。`, true);
    byId('name').focus();
    return;
  }
  if (rawLinks.length > 3 || parsedLinks.some((url, index) =>
    !url || rawLinks[index].length > maxLinkLength || url.href.length > maxLinkLength
  )) {
    showFormStatus(`资料链接最多 3 条。每行填写一个完整的 HTTP 或 HTTPS 地址，每条最长 ${maxLinkLength} 字符。`, true);
    byId('links-panel').open = true;
    byId('links').focus();
    return;
  }

  const links = [...new Set(parsedLinks.map(url => url.href))];
  const content = { article_id: state.articleId, parent_id: state.parentId, name, body, links };
  const signature = JSON.stringify(content);
  if (state.request?.signature !== signature) state.request = { signature, id: crypto.randomUUID() };
  const requestBody = JSON.stringify({ ...content, request_id: state.request.id });
  if (new TextEncoder().encode(requestBody).byteLength > maxCommentBytes) {
    showFormStatus('提交内容过长，请缩短留言或资料链接后重试。', true);
    return;
  }
  state.submitting = true;
  byId('comment-fields').disabled = true;
  showFormStatus('正在提交…');
  try {
    const result = await fetchJson('/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: requestBody,
    });
    if (result.status !== 'received') throw new Error('Unexpected submission response');
    state.request = null;
    state.parentId = null;
    replyTarget.hidden = true;
    form.reset();
    byId('links-panel').open = false;
    refreshCount();
    showFormStatus('已收到留言，审核通过后会公开。');
  } catch (error) {
    const message = error.status === 429 ? '提交次数已达上限，请稍后再试。' : '提交暂未完成，已保留输入，请重试。';
    showFormStatus(message, true);
  } finally {
    state.submitting = false;
    byId('comment-fields').disabled = false;
  }
}

byId('cancel-reply').addEventListener('click', () => setReply(null));
bodyInput.addEventListener('input', refreshCount);
form.addEventListener('submit', submitComment);

try {
  const slug = params.get('article');
  if (slug) {
    const { article, comments } = await fetchJson(`/articles/${encodeURIComponent(slug)}`);
    showArticle(article, comments);
    if (location.hash === '#discussion') byId('discussion').scrollIntoView();
  } else {
    const { articles } = await fetchJson('/articles');
    showArchive(articles);
  }
  loadStatus.hidden = true;
} catch (error) {
  loadStatus.replaceChildren(error.status === 404 ? '找不到这篇文章。' : '暂时无法读取文章。');
  const link = document.createElement('a');
  link.href = error.status === 404 ? articleLink() : location.href;
  link.textContent = error.status === 404 ? '返回文章列表' : '重试';
  loadStatus.append(' ', link);
}

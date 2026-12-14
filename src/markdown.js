import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import anchor from 'markdown-it-anchor';
import hljs from 'highlight.js/lib/common';
import DOMPurify from 'dompurify';

const md = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: true,
  highlight(code, lang) {
    try {
      if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
      return hljs.highlightAuto(code).value;
    } catch {
      return '';
    }
  },
})
  .use(taskLists, { enabled: false, label: true })
  .use(anchor, { slugify: (s) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-') });

// Tag every top-level block with its source line so the preview can follow the editor.
for (const rule of ['paragraph_open', 'heading_open', 'blockquote_open', 'bullet_list_open', 'ordered_list_open',
  'table_open', 'hr', 'code_block', 'fence', 'html_block', 'list_item_open']) {
  const original = md.renderer.rules[rule] || ((tokens, idx, opts, env, self) => self.renderToken(tokens, idx, opts));
  md.renderer.rules[rule] = (tokens, idx, opts, env, self) => {
    const tok = tokens[idx];
    if (tok.map) tok.attrSet('data-line', String(tok.map[0]));
    return original(tokens, idx, opts, env, self);
  };
}

// Fenced code: wrap with a header that shows the language and a copy button.
const fence = md.renderer.rules.fence;
md.renderer.rules.fence = (tokens, idx, opts, env, self) => {
  const tok = tokens[idx];
  const lang = (tok.info || '').trim().split(/\s+/)[0];
  const html = fence(tokens, idx, opts, env, self);
  const line = tok.map ? ` data-line="${tok.map[0]}"` : '';
  return `<div class="code-block"${line}><div class="code-head"><span>${md.utils.escapeHtml(lang || 'text')}</span>` +
    `<button class="copy-btn" type="button">Copy</button></div>${html}</div>`;
};

/** Path separator used by a path: "/" on macOS/Linux, "\\" on Windows. */
export const sepOf = (p) => (p && p.includes('/') && !p.includes('\\') ? '/' : '\\');

/** Resolve a relative path against a folder, handling "." and "..". */
export function resolvePath(dir, src) {
  if (!dir) return null;
  const sep = sepOf(dir);
  const parts = (dir + sep + decodeURI(src)).split(/[\\/]/);
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return (sep === '/' ? '/' : '') + out.join(sep);
}

const isAbsoluteFile = (url) => /^[a-z]:[\\/]/i.test(url) || url.startsWith('/');
const isExternal = (url) => /^(https?:|mailto:|data:|asset:|blob:|#)/i.test(url) || isAbsoluteFile(url);

/**
 * Render markdown to sanitized HTML.
 * @returns {{ html: string, headings: {level:number, text:string, line:number, id:string}[] }}
 */
export function render(source, { baseDir, toFileUrl }) {
  const env = {};
  const tokens = md.parse(source, env);
  const headings = [];
  tokens.forEach((tok, i) => {
    if (tok.type === 'heading_open') {
      headings.push({
        level: Number(tok.tag.slice(1)),
        text: tokens[i + 1].children.filter((c) => c.type !== 'image').map((c) => c.content).join(''),
        line: tok.map?.[0] ?? 0,
        id: tok.attrGet('id') || '',
      });
    }
    // Rewrite relative image paths so local images show up.
    if (tok.type === 'inline' && tok.children) {
      for (const c of tok.children) {
        if (c.type === 'image') {
          const src = c.attrGet('src') || '';
          if (!isExternal(src)) {
            const abs = resolvePath(baseDir, src);
            if (abs) c.attrSet('src', toFileUrl(abs));
          } else if (isAbsoluteFile(src)) {
            c.attrSet('src', toFileUrl(src));
          }
        }
      }
    }
  });
  const raw = md.renderer.render(tokens, md.options, env);
  const html = DOMPurify.sanitize(raw, {
    ADD_ATTR: ['data-line', 'target'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|asset|data|blob):|https?:\/\/asset\.localhost|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  });
  return { html, headings };
}


import { EditorState, EditorSelection, RangeSetBuilder } from '@codemirror/state';
import {
  EditorView, keymap, drawSelection, highlightActiveLine, dropCursor,
  rectangularSelection, crosshairCursor, placeholder, ViewPlugin, Decoration,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching, syntaxTree } from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';

const mdHighlight = HighlightStyle.define([
  { tag: t.heading1, fontSize: '1.45em', fontWeight: '700', color: 'var(--md-heading)' },
  { tag: t.heading2, fontSize: '1.28em', fontWeight: '700', color: 'var(--md-heading)' },
  { tag: t.heading3, fontSize: '1.14em', fontWeight: '650', color: 'var(--md-heading)' },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: '650', color: 'var(--md-heading)' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--accent-text)' },
  { tag: t.monospace, color: 'var(--md-code)', fontFamily: 'var(--font-mono)' },
  { tag: t.quote, color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: 'var(--md-marker)' },
  { tag: t.list, color: 'var(--accent-text)' },
  // Code inside fenced blocks
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: 'var(--syn-keyword)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--syn-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syn-function)' },
  { tag: [t.typeName, t.className, t.tagName], color: 'var(--syn-type)' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--syn-attr)' },
]);

const baseTheme = EditorView.theme({
  '&': { height: '100%', fontSize: 'var(--editor-font-size)', backgroundColor: 'transparent', color: 'var(--text)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-editor)', lineHeight: 'var(--editor-line-height)', padding: '28px 0 40vh' },
  '.cm-content': { maxWidth: 'var(--editor-measure)', margin: '0 auto', padding: '0 40px', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0' },
  '.cm-codeline': { fontFamily: 'var(--font-mono)', fontSize: '0.9em', backgroundColor: 'var(--code-bg)', padding: '0 12px' },
  '.cm-codeline-first': { borderTopLeftRadius: '6px', borderTopRightRadius: '6px', paddingTop: '4px' },
  '.cm-codeline-last': { borderBottomLeftRadius: '6px', borderBottomRightRadius: '6px', paddingBottom: '4px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--selection) !important' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)', borderRadius: '4px' },
  '.cm-selectionMatch': { backgroundColor: 'var(--match)' },
  '.cm-matchingBracket': { backgroundColor: 'var(--match)', outline: 'none' },
  '.cm-placeholder': { color: 'var(--text-faint)' },
  '.cm-panels': { backgroundColor: 'var(--surface-2)', color: 'var(--text)', borderColor: 'var(--stroke)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--stroke)' },
  '.cm-panel.cm-search': { padding: '8px 12px', fontFamily: 'var(--font-ui)', fontSize: '13px' },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': { fontFamily: 'var(--font-ui)', fontSize: '13px' },
  '.cm-searchMatch': { backgroundColor: 'var(--search-match)', borderRadius: '2px' },
  '.cm-searchMatch-selected': { backgroundColor: 'var(--search-match-active)' },
});

/* Fenced code always renders in the monospace font, on a soft background, whatever the prose font is. */
const codeLine = Decoration.line({ class: 'cm-codeline' });
const codeFirst = Decoration.line({ class: 'cm-codeline cm-codeline-first' });
const codeLast = Decoration.line({ class: 'cm-codeline cm-codeline-last' });
const codeOnly = Decoration.line({ class: 'cm-codeline cm-codeline-first cm-codeline-last' });

function codeDecorations(view) {
  const builder = new RangeSetBuilder();
  const { doc } = view.state;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from, to,
      enter: (node) => {
        if (node.name !== 'FencedCode' && node.name !== 'CodeBlock') return;
        const first = doc.lineAt(node.from).number;
        const last = doc.lineAt(node.to).number;
        for (let n = first; n <= last; n++) {
          const line = doc.line(n);
          if (line.to < from || line.from > to) continue;
          const deco = first === last ? codeOnly : n === first ? codeFirst : n === last ? codeLast : codeLine;
          builder.add(line.from, line.from, deco);
        }
        return false;
      },
    });
  }
  return builder.finish();
}

const codeBlocks = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = codeDecorations(view); }
  update(u) {
    if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = codeDecorations(u.view);
  }
}, { decorations: (v) => v.decorations });

/* ---------- Formatting commands ---------- */

function wrap(view, before, after = before, placeholderText = 'text') {
  const { state } = view;
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    // Toggle off if already wrapped
    const outerFrom = range.from - before.length;
    const outerTo = range.to + after.length;
    if (outerFrom >= 0 && state.sliceDoc(outerFrom, range.from) === before && state.sliceDoc(range.to, outerTo) === after) {
      return {
        changes: [{ from: outerFrom, to: range.from }, { from: range.to, to: outerTo }],
        range: EditorSelection.range(outerFrom, range.to - before.length),
      };
    }
    const inner = text || placeholderText;
    return {
      changes: { from: range.from, to: range.to, insert: before + inner + after },
      range: EditorSelection.range(range.from + before.length, range.from + before.length + inner.length),
    };
  });
  view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input.format' }));
  view.focus();
  return true;
}

function linePrefix(view, prefixFn, matcher) {
  const { state } = view;
  const lines = new Set();
  for (const r of state.selection.ranges) {
    for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.add(l);
  }
  const list = [...lines].sort((a, b) => a - b).map((n) => state.doc.line(n));
  const allHave = list.every((line) => matcher.test(line.text));
  const changes = list.map((line, i) => {
    const m = line.text.match(matcher);
    if (allHave) return { from: line.from, to: line.from + m[0].length, insert: '' };
    // Replace any existing list/quote/heading marker with the new one
    const existing = line.text.match(/^(\s*)(#{1,6}\s|>\s?|[-*+]\s\[[ xX]\]\s|[-*+]\s|\d+[.)]\s)?/);
    const indent = existing[1];
    const len = existing[0].length;
    return { from: line.from, to: line.from + len, insert: indent + prefixFn(i) };
  });
  view.dispatch({ changes, scrollIntoView: true, userEvent: 'input.format' });
  view.focus();
  return true;
}

function cycleHeading(view) {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  const m = line.text.match(/^(#{1,6})\s/);
  const level = m ? m[1].length : 0;
  const next = level >= 3 ? 0 : level + 1; // cycle: none → H1 → H2 → H3 → none
  const insert = next ? '#'.repeat(next) + ' ' : '';
  view.dispatch({ changes: { from: line.from, to: line.from + (m ? m[0].length : 0), insert }, userEvent: 'input.format' });
  view.focus();
  return true;
}

function insertBlock(view, text, selectOffset, selectLength = 0) {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const empty = line.text.trim().length === 0;
  const from = empty ? line.from : line.to;
  const lead = empty ? '' : '\n\n';
  const at = from + lead.length;
  view.dispatch({
    changes: { from, to: line.to, insert: lead + text },
    selection: EditorSelection.range(at + selectOffset, at + selectOffset + selectLength),
    scrollIntoView: true,
    userEvent: 'input.format',
  });
  view.focus();
  return true;
}

function insertLink(view, image = false) {
  const { state } = view;
  const r = state.selection.main;
  const text = state.sliceDoc(r.from, r.to);
  const isUrl = /^https?:\/\//.test(text);
  const label = isUrl ? (image ? 'image' : 'link') : text || (image ? 'alt text' : 'link text');
  const url = isUrl ? text : 'https://';
  const insert = `${image ? '!' : ''}[${label}](${url})`;
  const urlStart = r.from + insert.length - url.length - 1;
  view.dispatch({
    changes: { from: r.from, to: r.to, insert },
    selection: isUrl || !text
      ? EditorSelection.range(r.from + (image ? 2 : 1), r.from + (image ? 2 : 1) + label.length)
      : EditorSelection.range(urlStart, urlStart + url.length),
    userEvent: 'input.format',
  });
  view.focus();
  return true;
}

export const commands = {
  bold: (v) => wrap(v, '**'),
  italic: (v) => wrap(v, '*'),
  strike: (v) => wrap(v, '~~'),
  code: (v) => wrap(v, '`', '`', 'code'),
  link: (v) => insertLink(v),
  image: (v) => insertLink(v, true),
  heading: (v) => cycleHeading(v),
  ul: (v) => linePrefix(v, () => '- ', /^\s*[-*+]\s(?!\[[ xX]\])/),
  ol: (v) => linePrefix(v, (i) => `${i + 1}. `, /^\s*\d+[.)]\s/),
  task: (v) => linePrefix(v, () => '- [ ] ', /^\s*[-*+]\s\[[ xX]\]\s/),
  quote: (v) => linePrefix(v, () => '> ', /^\s*>\s?/),
  codeblock: (v) => {
    const sel = v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to);
    if (sel) return wrap(v, '```\n', '\n```');
    return insertBlock(v, '```\n\n```', 4);
  },
  table: (v) => insertBlock(v, '| Column | Column |\n| ------ | ------ |\n| Cell   | Cell   |', 2, 6),
  hr: (v) => insertBlock(v, '---\n', 5),
};

const formatKeymap = [
  { key: 'Mod-b', run: commands.bold },
  { key: 'Mod-i', run: commands.italic },
  { key: 'Mod-Shift-x', run: commands.strike },
  { key: 'Mod-`', run: commands.code },
  { key: 'Mod-k', run: commands.link },
  { key: 'Mod-h', run: commands.heading },
];

export function createEditor(parent, { onChange, onCursor, onScroll }) {
  const extensions = [
    history(),
    drawSelection(),
    dropCursor(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    search({ top: true }),
    EditorView.lineWrapping,
    EditorState.allowMultipleSelections.of(true),
    placeholder('Start writing…'),
    markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: true }),
    syntaxHighlighting(mdHighlight),
    baseTheme,
    codeBlocks,
    keymap.of([...formatKeymap, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) onChange?.(u);
      if (u.selectionSet || u.docChanged) onCursor?.(u.state);
    }),
    EditorView.domEventHandlers({ scroll: () => { onScroll?.(); } }),
  ];
  const view = new EditorView({ parent, state: EditorState.create({ doc: '', extensions }) });
  // Swap documents with a fresh undo history, keeping the same configuration.
  view.loadDoc = (text) => view.setState(EditorState.create({ doc: text, extensions }));
  return view;
}

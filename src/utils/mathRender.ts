/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import katex from 'katex';
import { sanitizeQuestionHtml } from './api';

interface Segment {
  type: 'text' | 'math';
  content: string;
  displayMode?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isEscaped(str: string, pos: number): boolean {
  let backslashes = 0;
  for (let i = pos - 1; i >= 0 && str[i] === '\\'; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

/**
 * Splits a string into plain/HTML text segments and LaTeX math segments.
 * Supports: $$...$$, \[...\], \(...\), and $...$ (with currency protection).
 */
export function splitMathSegments(input: string): Segment[] {
  if (!input) return [];
  const clean = input.replace(/\0/g, '');
  const segments: Segment[] = [];
  let buffer = '';
  let i = 0;

  const flushText = () => {
    if (buffer) {
      segments.push({ type: 'text', content: buffer });
      buffer = '';
    }
  };

  while (i < clean.length) {
    // 1. Block math: $$ ... $$
    if (clean[i] === '$' && clean[i + 1] === '$' && !isEscaped(clean, i)) {
      let closeIdx = -1;
      let j = i + 2;
      while (j < clean.length - 1) {
        if (clean[j] === '$' && clean[j + 1] === '$' && !isEscaped(clean, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const inner = clean.slice(i + 2, closeIdx).trim();
        if (inner.length > 0) {
          flushText();
          segments.push({ type: 'math', content: inner, displayMode: true });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // 2. Block math: \[ ... \]
    if (clean[i] === '\\' && clean[i + 1] === '[' && !isEscaped(clean, i)) {
      let closeIdx = -1;
      let j = i + 2;
      while (j < clean.length - 1) {
        if (clean[j] === '\\' && clean[j + 1] === ']' && !isEscaped(clean, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const inner = clean.slice(i + 2, closeIdx).trim();
        if (inner.length > 0) {
          flushText();
          segments.push({ type: 'math', content: inner, displayMode: true });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // 3. Inline math: \( ... \)
    if (clean[i] === '\\' && clean[i + 1] === '(' && !isEscaped(clean, i)) {
      let closeIdx = -1;
      let j = i + 2;
      while (j < clean.length - 1) {
        if (clean[j] === '\\' && clean[j + 1] === ')' && !isEscaped(clean, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const inner = clean.slice(i + 2, closeIdx).trim();
        if (inner.length > 0) {
          flushText();
          segments.push({ type: 'math', content: inner, displayMode: false });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // 4. Inline math: $ ... $ (cannot span newlines, cannot start/end with whitespace)
    if (clean[i] === '$' && clean[i + 1] !== '$' && !isEscaped(clean, i)) {
      let closeIdx = -1;
      let j = i + 1;
      while (j < clean.length) {
        if (clean[j] === '\n') break;
        if (clean[j] === '$' && clean[j + 1] !== '$' && !isEscaped(clean, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const rawInner = clean.slice(i + 1, closeIdx);
        const validBoundary =
          rawInner.length > 0 &&
          !/^\s/.test(rawInner) &&
          !/\s$/.test(rawInner);
        if (validBoundary) {
          flushText();
          segments.push({ type: 'math', content: rawInner, displayMode: false });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    // Unescape \$ in plain text if present
    if (clean[i] === '\\' && clean[i + 1] === '$') {
      buffer += '$';
      i += 2;
      continue;
    }

    buffer += clean[i];
    i++;
  }

  flushText();
  return segments;
}

export interface RenderMathOptions {
  allowHtml?: boolean;
  preserveNewlines?: boolean;
}

/**
 * Safely renders mixed HTML/text and LaTeX math into sanitized HTML with KaTeX markup.
 * Security flow:
 * 1. Extract math blocks before HTML sanitization.
 * 2. Sanitize (or HTML-escape when allowHtml=false) the non-math text with placeholders.
 * 3. Render each math block via KaTeX and substitute back into placeholders.
 */
export function renderMathRichHtml(raw: string, options: RenderMathOptions = {}): string {
  if (!raw) return '';
  const { allowHtml = true, preserveNewlines = false } = options;

  const segments = splitMathSegments(raw);
  const katexSlots: string[] = [];

  const withPlaceholders = segments
    .map((seg) => {
      if (seg.type === 'text') {
        if (allowHtml) {
          return preserveNewlines ? seg.content.replace(/\n/g, '<br/>') : seg.content;
        }
        const escaped = escapeHtml(seg.content);
        return preserveNewlines ? escaped.replace(/\n/g, '<br/>') : escaped;
      }

      const idx = katexSlots.length;
      let rendered = '';
      try {
        rendered = katex.renderToString(seg.content, {
          displayMode: Boolean(seg.displayMode),
          throwOnError: false,
          strict: false,
          output: 'htmlAndMathml'
        });
      } catch {
        rendered = `<code>${escapeHtml(seg.content)}</code>`;
      }

      const wrapped = seg.displayMode
        ? `<span class="cbt-math-display">${rendered}</span>`
        : `<span class="cbt-math-inline">${rendered}</span>`;

      katexSlots.push(wrapped);
      return `\0CBTK${idx}\0`;
    })
    .join('');

  const safeBase = allowHtml ? sanitizeQuestionHtml(withPlaceholders) : withPlaceholders;

  return safeBase.replace(/\0CBTK(\d+)\0/g, (_, idxStr) => {
    const idx = Number(idxStr);
    return katexSlots[idx] ?? '';
  });
}

/**
 * Converts LaTeX/HTML math text to readable plain Unicode text for places where
 * HTML cannot be rendered (e.g. native <select><option>, table one-line preview).
 */
export function toPlainReadableMath(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\$\$/g, '')
    .replace(/\\\(|\\\)|\\\[|\\\]/g, '')
    .replace(/(?<!\\)\$/g, '');

  // Expand simple nested fractions cleanly (2 passes)
  for (let pass = 0; pass < 2; pass++) {
    text = text.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
  }

  text = text
    .replace(/\\sqrt\[([^\]]+)\]\{([^{}]+)\}/g, '$1√($2)')
    .replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\le/g, '≤')
    .replace(/\\ge/g, '≥')
    .replace(/\\ne/g, '≠')
    .replace(/\\approx/g, '≈')
    .replace(/\\infty/g, '∞')
    .replace(/\\pi/g, 'π')
    .replace(/\\theta/g, 'θ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\delta/g, 'δ')
    .replace(/\\sum/g, '∑')
    .replace(/\\int/g, '∫')
    .replace(/\\rightarrow|\\to/g, '→')
    .replace(/\\Rightarrow/g, '⇒')
    .replace(/\\in/g, '∈')
    .replace(/\\cup/g, '∪')
    .replace(/\\cap/g, '∩')
    .replace(/\^\\circ|\\circ/g, '°')
    .replace(/\^2(?![0-9a-zA-Z])/g, '²')
    .replace(/\^3(?![0-9a-zA-Z])/g, '³')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Math as DocxMath,
  MathComponent,
  MathCurlyBrackets,
  MathDenominator,
  MathFraction,
  MathIntegral,
  MathNumerator,
  MathRadical,
  MathRoundBrackets,
  MathRun,
  MathSquareBrackets,
  MathSubScript,
  MathSubSuperScript,
  MathSum,
  MathSuperScript,
  Packer,
  Paragraph,
  ParagraphChild,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from 'docx';
import { MataPelajaran, Pengaturan, Soal } from '../types';
import { splitMathSegments, toPlainReadableMath } from './mathRender';

export interface WordExportOptions {
  mapelList: MataPelajaran[];
  branding?: Pengaturan | null;
  filterMapelLabel?: string;
  filterTingkatLabel?: string;
  includeAnswerKey?: boolean;
}

const FONT_DOC = 'Times New Roman';
const COLOR_DARK = '1E293B';
const COLOR_MUTED = '64748B';
const COLOR_ACCENT = '1D4ED8';
const COLOR_BORDER = 'CBD5E1';
const COLOR_BG_SOFT = 'F8FAFC';
const COLOR_BG_HEADER = 'EFF6FF';

// ---------------------------------------------------------------------------
// 1. Image Decoding & Sizing Helper (Browser + Node-safe)
// ---------------------------------------------------------------------------

interface DecodedWordImage {
  data: Uint8Array;
  type: 'png' | 'jpg' | 'gif' | 'bmp';
  width: number;
  height: number;
}

function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  // Node.js fallback (used during automated verification)
  return Uint8Array.from(Buffer.from(base64, 'base64'));
}

function clampImageDimensions(natW: number, natH: number, maxW: number, maxH: number) {
  if (!natW || !natH) return { width: Math.min(260, maxW), height: Math.min(160, maxH) };
  let w = natW;
  let h = natH;
  if (w > maxW) {
    h = (h * maxW) / w;
    w = maxW;
  }
  if (h > maxH) {
    w = (w * maxH) / h;
    h = maxH;
  }
  return {
    width: Math.max(24, Math.round(w)),
    height: Math.max(24, Math.round(h))
  };
}

function measureImageInBrowser(
  dataUrl: string,
  convertToPng: boolean
): Promise<{ width: number; height: number; convertedDataUrl?: string }> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined' || typeof document === 'undefined') {
      resolve({ width: 260, height: 160 });
      return;
    }
    const img = new Image();
    img.onload = () => {
      const natW = img.naturalWidth || img.width || 260;
      const natH = img.naturalHeight || img.height || 160;
      if (convertToPng) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = natW;
          canvas.height = natH;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            resolve({
              width: natW,
              height: natH,
              convertedDataUrl: canvas.toDataURL('image/png')
            });
            return;
          }
        } catch {
          // ignore canvas errors
        }
      }
      resolve({ width: natW, height: natH });
    };
    img.onerror = () => resolve({ width: 260, height: 160 });
    img.src = dataUrl;
  });
}

async function decodeImageForWord(
  rawUrl: string | undefined,
  maxWidth = 340,
  maxHeight = 220
): Promise<DecodedWordImage | null> {
  if (!rawUrl || !rawUrl.startsWith('data:image/')) return null;
  const match = rawUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/s);
  if (!match) return null;

  const subtype = match[1].toLowerCase();
  const base64Body = match[2].replace(/\s+/g, '');

  let wordType: 'png' | 'jpg' | 'gif' | 'bmp' | null = null;
  if (subtype === 'png') wordType = 'png';
  else if (subtype === 'jpeg' || subtype === 'jpg') wordType = 'jpg';
  else if (subtype === 'gif') wordType = 'gif';
  else if (subtype === 'bmp') wordType = 'bmp';

  const needsConversion = wordType === null;
  const measured = await measureImageInBrowser(rawUrl, needsConversion);

  let finalBytes: Uint8Array;
  let finalType: 'png' | 'jpg' | 'gif' | 'bmp' = wordType || 'png';

  if (needsConversion && measured.convertedDataUrl) {
    const convMatch = measured.convertedDataUrl.match(/^data:image\/png;base64,(.+)$/s);
    if (!convMatch) return null;
    finalBytes = base64ToUint8Array(convMatch[1]);
    finalType = 'png';
  } else if (!needsConversion) {
    finalBytes = base64ToUint8Array(base64Body);
  } else {
    return null;
  }

  const dims = clampImageDimensions(measured.width, measured.height, maxWidth, maxHeight);
  return {
    data: finalBytes,
    type: finalType,
    width: dims.width,
    height: dims.height
  };
}

// ---------------------------------------------------------------------------
// 2. LaTeX -> Word OMML (MathComponent[]) Converter with Safe Fallback
// ---------------------------------------------------------------------------

const LATEX_SYMBOLS: Record<string, string> = {
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  equiv: '≡',
  infty: '∞',
  pi: 'π',
  theta: 'θ',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  Delta: 'Δ',
  delta: 'δ',
  lambda: 'λ',
  mu: 'μ',
  sigma: 'σ',
  phi: 'φ',
  omega: 'ω',
  rightarrow: '→',
  to: '→',
  leftarrow: '←',
  Rightarrow: '⇒',
  Leftrightarrow: '⇔',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  forall: '∀',
  exists: '∃',
  circ: '°',
  angle: '∠',
  perp: '⊥',
  parallel: '∥',
  triangle: '△',
  mid: '|',
  ldots: '…',
  cdots: '⋯',
  quad: '  ',
  qquad: '    '
};

function ensureNonEmptyMath(arr: MathComponent[]): MathComponent[] {
  return arr.length > 0 ? arr : [new MathRun(' ')];
}

function readBalancedGroup(
  src: string,
  startPos: number,
  openChar = '{',
  closeChar = '}'
): { content: string; nextPos: number } | null {
  if (src[startPos] !== openChar) return null;
  let depth = 0;
  let i = startPos;
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === openChar) depth++;
    else if (src[i] === closeChar) {
      depth--;
      if (depth === 0) {
        return {
          content: src.slice(startPos + 1, i),
          nextPos: i + 1
        };
      }
    }
    i++;
  }
  return null;
}

function skipSpaces(src: string, pos: number): number {
  let i = pos;
  while (i < src.length && /\s/.test(src[i])) i++;
  return i;
}

function readScriptArgument(src: string, pos: number): { content: string; nextPos: number } | null {
  const p = skipSpaces(src, pos);
  if (p >= src.length) return null;
  if (src[p] === '{') {
    return readBalancedGroup(src, p, '{', '}');
  }
  if (src[p] === '\\') {
    const cmdMatch = src.slice(p).match(/^\\([a-zA-Z]+|.)/);
    if (cmdMatch) {
      return { content: cmdMatch[0], nextPos: p + cmdMatch[0].length };
    }
  }
  return { content: src[p], nextPos: p + 1 };
}

function parseMathEnvironment(envName: string, body: string): MathComponent[] {
  const rows = body
    .split(/\\\\/)
    .map((r) => r.trim())
    .filter(Boolean);

  if (envName === 'cases') {
    const rowComponents: MathComponent[] = [];
    rows.forEach((r, idx) => {
      if (idx > 0) rowComponents.push(new MathRun(' ; '));
      rowComponents.push(...parseLatexSegment(r.replace(/&/g, ' ')));
    });
    return [new MathCurlyBrackets({ children: ensureNonEmptyMath(rowComponents) })];
  }

  if (envName === 'pmatrix' || envName === 'bmatrix' || envName === 'vmatrix' || envName === 'matrix') {
    const inner: MathComponent[] = [];
    rows.forEach((r, idx) => {
      if (idx > 0) inner.push(new MathRun(' ; '));
      const cols = r.split('&').map((c) => c.trim());
      cols.forEach((c, cIdx) => {
        if (cIdx > 0) inner.push(new MathRun('  '));
        inner.push(...parseLatexSegment(c));
      });
    });
    if (envName === 'bmatrix') {
      return [new MathSquareBrackets({ children: ensureNonEmptyMath(inner) })];
    }
    return [new MathRoundBrackets({ children: ensureNonEmptyMath(inner) })];
  }

  return parseLatexSegment(body.replace(/\\\\/g, '; ').replace(/&/g, ' '));
}

function parseLatexSegment(raw: string): MathComponent[] {
  const src = raw.trim();
  if (!src) return [];

  const nodes: MathComponent[] = [];
  let textBuf = '';
  let i = 0;

  const flushTextBuf = () => {
    if (textBuf) {
      nodes.push(new MathRun(textBuf));
      textBuf = '';
    }
  };

  while (i < src.length) {
    const ch = src[i];

    // Escaped spacing / literal symbols
    if (ch === '\\') {
      const nextCh = src[i + 1];
      if (nextCh === ',' || nextCh === ':' || nextCh === ';') {
        textBuf += ' ';
        i += 2;
        continue;
      }
      if (nextCh === '!') {
        i += 2;
        continue;
      }
      if (nextCh === '{' || nextCh === '}' || nextCh === '%' || nextCh === '&' || nextCh === '$') {
        textBuf += nextCh;
        i += 2;
        continue;
      }

      // Environment \begin{...}...\end{...}
      if (src.startsWith('\\begin{', i)) {
        const envGroup = readBalancedGroup(src, i + 6, '{', '}');
        if (envGroup) {
          const endTag = `\\end{${envGroup.content}}`;
          const endIdx = src.indexOf(endTag, envGroup.nextPos);
          if (endIdx !== -1) {
            flushTextBuf();
            const body = src.slice(envGroup.nextPos, endIdx);
            nodes.push(...parseMathEnvironment(envGroup.content.trim(), body));
            i = endIdx + endTag.length;
            continue;
          }
        }
      }

      // \left( ... \right) / \left[ ... \right] / \left\{ ... \right\}
      if (src.startsWith('\\left', i)) {
        const afterLeft = skipSpaces(src, i + 5);
        const delim = src.slice(afterLeft, afterLeft + 2) === '\\{' ? '\\{' : src[afterLeft];
        // Find matching \right at depth 0
        let depth = 1;
        let scan = afterLeft + (delim === '\\{' ? 2 : 1);
        let rightPos = -1;
        let rightDelimLen = 1;
        while (scan < src.length) {
          if (src.startsWith('\\left', scan)) {
            depth++;
            scan += 5;
            continue;
          }
          if (src.startsWith('\\right', scan)) {
            depth--;
            if (depth === 0) {
              rightPos = scan;
              const afterR = skipSpaces(src, scan + 6);
              rightDelimLen = src.slice(afterR, afterR + 2) === '\\}' ? 2 : 1;
              break;
            }
            scan += 6;
            continue;
          }
          scan++;
        }
        if (rightPos !== -1) {
          flushTextBuf();
          const innerLatex = src.slice(afterLeft + (delim === '\\{' ? 2 : 1), rightPos);
          const innerNodes = ensureNonEmptyMath(parseLatexSegment(innerLatex));
          if (delim === '[') {
            nodes.push(new MathSquareBrackets({ children: innerNodes }));
          } else if (delim === '\\{' || delim === '{') {
            nodes.push(new MathCurlyBrackets({ children: innerNodes }));
          } else {
            nodes.push(new MathRoundBrackets({ children: innerNodes }));
          }
          const afterRightKeyword = skipSpaces(src, rightPos + 6);
          i = afterRightKeyword + rightDelimLen;
          continue;
        }
      }

      // Extract command name
      const cmdMatch = src.slice(i + 1).match(/^[a-zA-Z]+/);
      if (cmdMatch) {
        const cmd = cmdMatch[0];
        let cursor = i + 1 + cmd.length;

        if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
          const p1 = skipSpaces(src, cursor);
          const numG = readScriptArgument(src, p1);
          if (numG) {
            const p2 = skipSpaces(src, numG.nextPos);
            const denG = readScriptArgument(src, p2);
            if (denG) {
              flushTextBuf();
              nodes.push(
                new MathFraction({
                  numerator: ensureNonEmptyMath(parseLatexSegment(numG.content)),
                  denominator: ensureNonEmptyMath(parseLatexSegment(denG.content))
                })
              );
              i = denG.nextPos;
              continue;
            }
          }
        }

        if (cmd === 'sqrt') {
          let p = skipSpaces(src, cursor);
          let degreeNodes: MathComponent[] | undefined;
          if (src[p] === '[') {
            const degG = readBalancedGroup(src, p, '[', ']');
            if (degG) {
              degreeNodes = ensureNonEmptyMath(parseLatexSegment(degG.content));
              p = skipSpaces(src, degG.nextPos);
            }
          }
          const bodyG = readScriptArgument(src, p);
          if (bodyG) {
            flushTextBuf();
            nodes.push(
              new MathRadical({
                children: ensureNonEmptyMath(parseLatexSegment(bodyG.content)),
                degree: degreeNodes
              })
            );
            i = bodyG.nextPos;
            continue;
          }
        }

        if (cmd === 'sum' || cmd === 'int') {
          let subNodes: MathComponent[] | undefined;
          let supNodes: MathComponent[] | undefined;
          let p = skipSpaces(src, cursor);
          for (let pass = 0; pass < 2; pass++) {
            if (src[p] === '_' && !subNodes) {
              const g = readScriptArgument(src, p + 1);
              if (g) {
                subNodes = ensureNonEmptyMath(parseLatexSegment(g.content));
                p = skipSpaces(src, g.nextPos);
                continue;
              }
            }
            if (src[p] === '^' && !supNodes) {
              const g = readScriptArgument(src, p + 1);
              if (g) {
                supNodes = ensureNonEmptyMath(parseLatexSegment(g.content));
                p = skipSpaces(src, g.nextPos);
                continue;
              }
            }
          }
          flushTextBuf();
          if (cmd === 'sum') {
            nodes.push(
              new MathSum({
                children: [new MathRun(' ')],
                subScript: subNodes,
                superScript: supNodes
              })
            );
          } else {
            nodes.push(
              new MathIntegral({
                children: [new MathRun(' ')],
                subScript: subNodes,
                superScript: supNodes
              })
            );
          }
          i = p;
          continue;
        }

        if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mathbf') {
          const p = skipSpaces(src, cursor);
          const g = readScriptArgument(src, p);
          if (g) {
            textBuf += g.content;
            i = g.nextPos;
            continue;
          }
        }

        if (cmd === 'mathbb') {
          const p = skipSpaces(src, cursor);
          const g = readScriptArgument(src, p);
          if (g) {
            const bbMap: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' };
            textBuf += bbMap[g.content.trim()] || g.content;
            i = g.nextPos;
            continue;
          }
        }

        if (cmd === 'sin' || cmd === 'cos' || cmd === 'tan' || cmd === 'cot' || cmd === 'sec' || cmd === 'csc' || cmd === 'log' || cmd === 'ln' || cmd === 'lim' || cmd === 'det' || cmd === 'max' || cmd === 'min') {
          flushTextBuf();
          const funcRun = new MathRun(cmd);
          const p = skipSpaces(src, cursor);
          if (src[p] === '_') {
            const subG = readScriptArgument(src, p + 1);
            if (subG) {
              nodes.push(
                new MathSubScript({
                  children: [funcRun],
                  subScript: ensureNonEmptyMath(parseLatexSegment(subG.content))
                })
              );
              i = subG.nextPos;
              continue;
            }
          }
          nodes.push(new MathRun(`${cmd} `));
          i = cursor;
          continue;
        }

        if (LATEX_SYMBOLS[cmd]) {
          textBuf += LATEX_SYMBOLS[cmd];
          i = cursor;
          continue;
        }

        // Fallback unknown command
        textBuf += cmd;
        i = cursor;
        continue;
      }
    }

    // Superscript ^ and Subscript _
    if (ch === '^' || ch === '_') {
      // Check if previous token is something attached cleanly (last char of textBuf, or last node if textBuf is empty)
      let baseNodes: MathComponent[] = [];
      if (textBuf.length > 0) {
        // Grab trailing alphanumeric token or closing bracket
        const tokenMatch = textBuf.match(/([a-zA-Z0-9°]+|\)|\})$/);
        const tokenStr = tokenMatch ? tokenMatch[0] : textBuf.slice(-1);
        const prefix = textBuf.slice(0, textBuf.length - tokenStr.length);
        textBuf = prefix;
        flushTextBuf();
        baseNodes = [new MathRun(tokenStr)];
      } else if (nodes.length > 0) {
        const lastNode = nodes.pop()!;
        baseNodes = [lastNode];
      } else {
        // Pre-superscript such as ^2\log 8
        baseNodes = [new MathRun('')];
      }

      let subArgs: MathComponent[] | undefined;
      let supArgs: MathComponent[] | undefined;
      let cursor = i;
      for (let pass = 0; pass < 2; pass++) {
        const c = skipSpaces(src, cursor);
        if (src[c] === '^' && !supArgs) {
          const g = readScriptArgument(src, c + 1);
          if (g) {
            if (g.content.trim() === '\\circ') {
              // Render angle degree neatly as ° instead of superscript
              nodes.push(...baseNodes, new MathRun('°'));
              cursor = g.nextPos;
              subArgs = undefined;
              supArgs = undefined;
              baseNodes = [];
              break;
            }
            supArgs = ensureNonEmptyMath(parseLatexSegment(g.content));
            cursor = g.nextPos;
            continue;
          }
        }
        if (src[c] === '_' && !subArgs) {
          const g = readScriptArgument(src, c + 1);
          if (g) {
            subArgs = ensureNonEmptyMath(parseLatexSegment(g.content));
            cursor = g.nextPos;
            continue;
          }
        }
        break;
      }

      if (baseNodes.length > 0) {
        if (subArgs && supArgs) {
          nodes.push(
            new MathSubSuperScript({
              children: ensureNonEmptyMath(baseNodes),
              subScript: subArgs,
              superScript: supArgs
            })
          );
        } else if (supArgs) {
          nodes.push(
            new MathSuperScript({
              children: ensureNonEmptyMath(baseNodes),
              superScript: supArgs
            })
          );
        } else if (subArgs) {
          nodes.push(
            new MathSubScript({
              children: ensureNonEmptyMath(baseNodes),
              subScript: subArgs
            })
          );
        } else {
          nodes.push(...baseNodes);
          textBuf += ch;
          cursor = i + 1;
        }
      }
      i = cursor;
      continue;
    }

    // Plain brace grouping { ... }
    if (ch === '{') {
      const g = readBalancedGroup(src, i, '{', '}');
      if (g) {
        flushTextBuf();
        nodes.push(...parseLatexSegment(g.content));
        i = g.nextPos;
        continue;
      }
    }

    // Parentheses group: keep native characters cleanly
    textBuf += ch;
    i++;
  }

  flushTextBuf();
  return nodes;
}

function buildDocxMathRun(latex: string): DocxMath {
  try {
    const components = parseLatexSegment(latex);
    if (components.length > 0) {
      return new DocxMath({ children: components });
    }
  } catch {
    // Fallback below
  }
  return new DocxMath({
    children: [new MathRun(toPlainReadableMath(latex) || latex)]
  });
}

// ---------------------------------------------------------------------------
// 3. Mixed HTML + LaTeX -> Paragraph[] / ParagraphChild[] Renderer
// ---------------------------------------------------------------------------

interface TextStyleFlags {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  superScript?: boolean;
  subScript?: boolean;
  size?: number; // half-points (e.g. 22 = 11pt)
  color?: string;
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function htmlChunkToTextRuns(html: string, baseStyle: TextStyleFlags): TextRun[] {
  const normalized = html
    .replace(/<\/?(?:p|div|li)[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');

  const tagRegex = /<(\/?)(b|strong|i|em|u|sup|sub)(?:\s[^>]*)?>|<[^>]+>/gi;
  const runs: TextRun[] = [];
  const style: TextStyleFlags = { ...baseStyle };
  let boldDepth = baseStyle.bold ? 1 : 0;
  let italicDepth = baseStyle.italics ? 1 : 0;
  let underDepth = baseStyle.underline ? 1 : 0;
  let supDepth = baseStyle.superScript ? 1 : 0;
  let subDepth = baseStyle.subScript ? 1 : 0;

  const pushPlainText = (chunk: string) => {
    if (!chunk) return;
    const decoded = decodeBasicHtmlEntities(chunk);
    const lines = decoded.split('\n');
    lines.forEach((line, idx) => {
      if (idx > 0) {
        runs.push(new TextRun({ break: 1 }));
      }
      if (line.length > 0) {
        runs.push(
          new TextRun({
            text: line,
            font: FONT_DOC,
            size: style.size ?? 22,
            color: style.color ?? COLOR_DARK,
            bold: boldDepth > 0,
            italics: italicDepth > 0,
            underline: underDepth > 0 ? {} : undefined,
            superScript: supDepth > 0,
            subScript: subDepth > 0
          })
        );
      }
    });
  };

  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(normalized)) !== null) {
    if (m.index > lastIndex) {
      pushPlainText(normalized.slice(lastIndex, m.index));
    }
    const isClosing = m[1] === '/';
    const tag = (m[2] || '').toLowerCase();
    const delta = isClosing ? -1 : 1;
    if (tag === 'b' || tag === 'strong') boldDepth = Math.max(0, boldDepth + delta);
    else if (tag === 'i' || tag === 'em') italicDepth = Math.max(0, italicDepth + delta);
    else if (tag === 'u') underDepth = Math.max(0, underDepth + delta);
    else if (tag === 'sup') supDepth = Math.max(0, supDepth + delta);
    else if (tag === 'sub') subDepth = Math.max(0, subDepth + delta);
    lastIndex = tagRegex.lastIndex;
  }
  if (lastIndex < normalized.length) {
    pushPlainText(normalized.slice(lastIndex));
  }

  return runs;
}

/**
 * Renders mixed HTML & LaTeX into inline children + optional separate display-math paragraphs
 * (when $$...$$ or \[...\] blocks exist).
 */
function buildRichParagraphBlocks(
  raw: string,
  options: {
    baseStyle?: TextStyleFlags;
    indentLeft?: number;
    hanging?: number;
    spacingAfter?: number;
    prefixRuns?: ParagraphChild[];
  } = {}
): Paragraph[] {
  const {
    baseStyle = { size: 22, color: COLOR_DARK },
    indentLeft = 0,
    hanging = 0,
    spacingAfter = 80,
    prefixRuns = []
  } = options;

  const segments = splitMathSegments(raw || '');
  const paragraphs: Paragraph[] = [];
  let currentChildren: ParagraphChild[] = [...prefixRuns];

  const flushParagraph = (isLast: boolean) => {
    if (currentChildren.length === 0 && !isLast) return;
    paragraphs.push(
      new Paragraph({
        children:
          currentChildren.length > 0
            ? currentChildren
            : [new TextRun({ text: '', font: FONT_DOC, size: baseStyle.size ?? 22 })],
        indent: indentLeft > 0 ? { left: indentLeft, hanging: hanging > 0 ? hanging : undefined } : undefined,
        spacing: { after: isLast ? spacingAfter : 60, line: 276 }
      })
    );
    currentChildren = [];
  };

  segments.forEach((seg) => {
    if (seg.type === 'text') {
      const runs = htmlChunkToTextRuns(seg.content, baseStyle);
      currentChildren.push(...runs);
    } else if (seg.displayMode) {
      // Flush preceding inline text if any before centered display equation
      if (currentChildren.length > 0) {
        flushParagraph(false);
      }
      paragraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [buildDocxMathRun(seg.content)],
          indent: indentLeft > 0 ? { left: indentLeft } : undefined,
          spacing: { before: 60, after: 80 }
        })
      );
    } else {
      currentChildren.push(buildDocxMathRun(seg.content));
    }
  });

  if (currentChildren.length > 0 || paragraphs.length === 0) {
    flushParagraph(true);
  }

  return paragraphs;
}

function buildInlineRuns(raw: string, baseStyle: TextStyleFlags = { size: 21, color: COLOR_DARK }): ParagraphChild[] {
  const segments = splitMathSegments(raw || '');
  const out: ParagraphChild[] = [];
  segments.forEach((seg) => {
    if (seg.type === 'text') {
      out.push(...htmlChunkToTextRuns(seg.content, baseStyle));
    } else {
      out.push(buildDocxMathRun(seg.content));
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// 4. Official Table & Answer Key Helpers
// ---------------------------------------------------------------------------

const THIN_BORDER = { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER };
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };

function formatTipeLabel(tipe: Soal['tipe']): string {
  if (tipe === 'pg') return 'Pilihan Ganda';
  if (tipe === 'pg_kompleks') return 'PG Kompleks';
  if (tipe === 'pg_kategori') return 'PG Kategori (B/S)';
  if (tipe === 'menjodohkan') return 'Menjodohkan';
  if (tipe === 'essay') return 'Uraian / Esai';
  return String(tipe);
}

function formatKunciAnswerSummary(soal: Soal): string {
  if (soal.tipe === 'pg') {
    const opsi = Array.isArray(soal.opsiPG) ? soal.opsiPG : [];
    const keyStr = String(soal.kunciJawaban || '').trim();
    const idx = opsi.findIndex((o) => o.trim() === keyStr);
    const letter = idx >= 0 ? String.fromCharCode(65 + idx) : '';
    const readable = toPlainReadableMath(keyStr);
    return letter ? `${letter}. ${readable}` : readable || '-';
  }
  if (soal.tipe === 'pg_kompleks') {
    const opsi = Array.isArray(soal.opsiPGKompleks) ? soal.opsiPGKompleks : [];
    const keys = Array.isArray(soal.kunciJawaban) ? soal.kunciJawaban : [];
    const parts = keys.map((k: string) => {
      const idx = opsi.findIndex((o) => o.trim() === String(k).trim());
      return idx >= 0 ? `${String.fromCharCode(65 + idx)}` : toPlainReadableMath(String(k));
    });
    return parts.join(', ') || '-';
  }
  if (soal.tipe === 'pg_kategori') {
    const items = Array.isArray(soal.opsiPGKategori) ? soal.opsiPGKategori : [];
    const keyObj = soal.kunciJawaban && typeof soal.kunciJawaban === 'object' ? soal.kunciJawaban : {};
    return (
      items.map((st, idx) => `${idx + 1}: ${keyObj[st.id] || '-'}`).join(' | ') || '-'
    );
  }
  if (soal.tipe === 'menjodohkan') {
    const keyObj = soal.kunciJawaban && typeof soal.kunciJawaban === 'object' ? soal.kunciJawaban : {};
    const kiriList =
      soal.opsiMenjodohkan?.kiri && soal.opsiMenjodohkan.kiri.length > 0
        ? soal.opsiMenjodohkan.kiri
        : Object.keys(keyObj);
    const kananList = soal.opsiMenjodohkan?.kanan || [];
    return (
      kiriList
        .map((k, idx) => {
          const expected = String(keyObj[k] || '');
          const rIdx = kananList.findIndex((r) => r.trim() === expected.trim());
          const code = rIdx >= 0 ? String.fromCharCode(65 + rIdx) : toPlainReadableMath(expected);
          return `${idx + 1}→${code}`;
        })
        .join(', ') || '-'
    );
  }
  return toPlainReadableMath(String(soal.kunciJawaban || '')) || '-';
}

// ---------------------------------------------------------------------------
// 5. Public Document Builder & Export Trigger
// ---------------------------------------------------------------------------

export async function buildSoalWordDocument(
  soalList: Soal[],
  options: WordExportOptions
): Promise<Document> {
  const {
    mapelList,
    branding,
    filterMapelLabel = 'Semua Mata Pelajaran',
    filterTingkatLabel = 'Semua Tingkat',
    includeAnswerKey = true
  } = options;

  const schoolName = (branding?.namaSekolah || 'SEKOLAH MENENGAH KEJURUAN / SMA').toUpperCase();
  const examTitle = (branding?.judulKegiatan || 'NASKAH SOAL UJIAN BERBASIS KOMPUTER').toUpperCase();
  const printDate = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date());

  const getMapelName = (id: string) => mapelList.find((m) => m.id === id)?.nama || id || '-';

  const children: (Paragraph | Table)[] = [];

  // --- KOP SURAT / HEADER RESMI ---
  const logoDecoded = await decodeImageForWord(branding?.logoSekolah, 64, 64);

  const kopCenterParagraphs = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: schoolName,
          font: FONT_DOC,
          size: 28,
          bold: true,
          color: COLOR_DARK
        })
      ]
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: examTitle,
          font: FONT_DOC,
          size: 24,
          bold: true,
          color: COLOR_ACCENT
        })
      ]
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: `Mata Pelajaran: ${filterMapelLabel}   |   Tingkat: ${filterTingkatLabel}`,
          font: FONT_DOC,
          size: 20,
          italics: true,
          color: COLOR_MUTED
        })
      ]
    })
  ];

  const kopRowCells: TableCell[] = [];
  if (logoDecoded) {
    kopRowCells.push(
      new TableCell({
        width: { size: 15, type: WidthType.PERCENTAGE },
        borders: {
          top: NO_BORDER,
          left: NO_BORDER,
          right: NO_BORDER,
          bottom: { style: BorderStyle.DOUBLE, size: 12, color: COLOR_DARK }
        },
        margins: { top: 40, bottom: 100, left: 40, right: 80 },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                data: logoDecoded.data,
                type: logoDecoded.type,
                transformation: { width: logoDecoded.width, height: logoDecoded.height }
              })
            ]
          })
        ]
      })
    );
  }
  kopRowCells.push(
    new TableCell({
      width: { size: logoDecoded ? 85 : 100, type: WidthType.PERCENTAGE },
      borders: {
        top: NO_BORDER,
        left: NO_BORDER,
        right: NO_BORDER,
        bottom: { style: BorderStyle.DOUBLE, size: 12, color: COLOR_DARK }
      },
      margins: { top: 40, bottom: 100, left: 40, right: 40 },
      children: kopCenterParagraphs
    })
  );

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({ children: kopRowCells })]
    })
  );

  children.push(new Paragraph({ spacing: { after: 120 } }));

  // --- IDENTITAS NASKAH & PESERTA ---
  const metaCell = (label: string, val: string, w: number) =>
    new TableCell({
      width: { size: w, type: WidthType.PERCENTAGE },
      borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
      shading: { fill: COLOR_BG_SOFT, type: ShadingType.CLEAR },
      margins: { top: 70, bottom: 70, left: 110, right: 110 },
      children: [
        new Paragraph({
          spacing: { after: 0 },
          children: [
            new TextRun({ text: `${label}: `, font: FONT_DOC, size: 19, bold: true, color: COLOR_DARK }),
            new TextRun({ text: val, font: FONT_DOC, size: 19, color: COLOR_DARK })
          ]
        })
      ]
    });

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            metaCell('Mata Pelajaran', filterMapelLabel, 50),
            metaCell('Tingkat / Kelas', filterTingkatLabel, 50)
          ]
        }),
        new TableRow({
          children: [
            metaCell('Jumlah Soal', `${soalList.length} Butir Soal`, 50),
            metaCell('Tanggal Cetak', printDate, 50)
          ]
        }),
        new TableRow({
          children: [
            metaCell('Nama Peserta', '.......................................................', 50),
            metaCell('No. Peserta / Kelas', '.......................................................', 50)
          ]
        })
      ]
    })
  );

  children.push(
    new Paragraph({
      spacing: { before: 120, after: 180 },
      children: [
        new TextRun({
          text: 'PETUNJUK UMUM: ',
          font: FONT_DOC,
          size: 19,
          bold: true,
          color: COLOR_DARK
        }),
        new TextRun({
          text: 'Bacalah setiap butir soal dengan saksama sebelum menjawab. Untuk soal Pilihan Ganda Kompleks pilih lebih dari satu jawaban yang benar, dan untuk soal Uraian tuliskan langkah penyelesaian secara lengkap.',
          font: FONT_DOC,
          size: 19,
          italics: true,
          color: COLOR_MUTED
        })
      ]
    })
  );

  // --- DAFTAR BUTIR SOAL ---
  for (let idx = 0; idx < soalList.length; idx++) {
    const soal = soalList[idx];
    const displayNo = idx + 1;

    // 1. Stem pertanyaan dengan nomor gantung (hanging indent)
    const stemParagraphs = buildRichParagraphBlocks(soal.pertanyaan, {
      baseStyle: { size: 22, color: COLOR_DARK },
      indentLeft: 420,
      hanging: 420,
      spacingAfter: soal.image ? 80 : 80,
      prefixRuns: [
        new TextRun({
          text: `${displayNo}.   `,
          font: FONT_DOC,
          size: 22,
          bold: true,
          color: COLOR_DARK
        })
      ]
    });
    children.push(...stemParagraphs);

    // 2. Gambar ilustrasi soal (jika ada Base64 valid)
    const decodedImg = await decodeImageForWord(soal.image, 320, 210);
    if (decodedImg) {
      children.push(
        new Paragraph({
          indent: { left: 420 },
          spacing: { before: 40, after: 100 },
          children: [
            new ImageRun({
              data: decodedImg.data,
              type: decodedImg.type,
              transformation: {
                width: decodedImg.width,
                height: decodedImg.height
              }
            })
          ]
        })
      );
    }

    // 3. Opsi jawaban sesuai tipe soal
    if (soal.tipe === 'pg') {
      const opsi = Array.isArray(soal.opsiPG) ? soal.opsiPG : [];
      opsi.forEach((optText, oIdx) => {
        const letter = String.fromCharCode(65 + oIdx);
        children.push(
          ...buildRichParagraphBlocks(optText, {
            baseStyle: { size: 21, color: COLOR_DARK },
            indentLeft: 780,
            hanging: 360,
            spacingAfter: oIdx === opsi.length - 1 ? 140 : 45,
            prefixRuns: [
              new TextRun({
                text: `${letter}.   `,
                font: FONT_DOC,
                size: 21,
                bold: true,
                color: COLOR_DARK
              })
            ]
          })
        );
      });
    } else if (soal.tipe === 'pg_kompleks') {
      children.push(
        new Paragraph({
          indent: { left: 420 },
          spacing: { after: 50 },
          children: [
            new TextRun({
              text: '(Pilih lebih dari satu jawaban yang benar)',
              font: FONT_DOC,
              size: 19,
              italics: true,
              color: COLOR_MUTED
            })
          ]
        })
      );
      const opsi = Array.isArray(soal.opsiPGKompleks) ? soal.opsiPGKompleks : [];
      opsi.forEach((optText, oIdx) => {
        const letter = String.fromCharCode(65 + oIdx);
        children.push(
          ...buildRichParagraphBlocks(optText, {
            baseStyle: { size: 21, color: COLOR_DARK },
            indentLeft: 820,
            hanging: 400,
            spacingAfter: oIdx === opsi.length - 1 ? 140 : 45,
            prefixRuns: [
              new TextRun({
                text: `☐ ${letter}.  `,
                font: FONT_DOC,
                size: 21,
                bold: true,
                color: COLOR_DARK
              })
            ]
          })
        );
      });
    } else if (soal.tipe === 'pg_kategori') {
      const statements = Array.isArray(soal.opsiPGKategori) ? soal.opsiPGKategori : [];
      const headerCell = (text: string, w: number, align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT) =>
        new TableCell({
          width: { size: w, type: WidthType.PERCENTAGE },
          borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
          shading: { fill: COLOR_BG_HEADER, type: ShadingType.CLEAR },
          margins: { top: 70, bottom: 70, left: 100, right: 100 },
          children: [
            new Paragraph({
              alignment: align,
              spacing: { after: 0 },
              children: [new TextRun({ text, font: FONT_DOC, size: 19, bold: true, color: COLOR_DARK })]
            })
          ]
        });

      const tableRows: TableRow[] = [
        new TableRow({
          children: [
            headerCell('No', 8, AlignmentType.CENTER),
            headerCell('Pernyataan', 68, AlignmentType.LEFT),
            headerCell('Benar', 12, AlignmentType.CENTER),
            headerCell('Salah', 12, AlignmentType.CENTER)
          ]
        })
      ];

      statements.forEach((st, stIdx) => {
        tableRows.push(
          new TableRow({
            children: [
              new TableCell({
                width: { size: 8, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 60, right: 60 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 0 },
                    children: [new TextRun({ text: String(stIdx + 1), font: FONT_DOC, size: 20, color: COLOR_DARK })]
                  })
                ]
              }),
              new TableCell({
                width: { size: 68, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    spacing: { after: 0, line: 260 },
                    children: buildInlineRuns(st.pernyataan, { size: 20, color: COLOR_DARK })
                  })
                ]
              }),
              new TableCell({
                width: { size: 12, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 60, right: 60 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 0 },
                    children: [new TextRun({ text: '☐', font: FONT_DOC, size: 22, color: COLOR_MUTED })]
                  })
                ]
              }),
              new TableCell({
                width: { size: 12, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 60, right: 60 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 0 },
                    children: [new TextRun({ text: '☐', font: FONT_DOC, size: 22, color: COLOR_MUTED })]
                  })
                ]
              })
            ]
          })
        );
      });

      children.push(
        new Table({
          width: { size: 94, type: WidthType.PERCENTAGE },
          indent: { size: 420, type: WidthType.DXA },
          rows: tableRows
        })
      );
      children.push(new Paragraph({ spacing: { after: 140 } }));
    } else if (soal.tipe === 'menjodohkan') {
      const keyObj = soal.kunciJawaban && typeof soal.kunciJawaban === 'object' ? soal.kunciJawaban : {};
      const kiri =
        soal.opsiMenjodohkan?.kiri && soal.opsiMenjodohkan.kiri.length > 0
          ? soal.opsiMenjodohkan.kiri
          : Object.keys(keyObj);
      const kanan =
        soal.opsiMenjodohkan?.kanan && soal.opsiMenjodohkan.kanan.length > 0
          ? soal.opsiMenjodohkan.kanan
          : Array.from(new Set(Object.values(keyObj).map(String)));

      const maxRows = Math.max(kiri.length, kanan.length, 1);
      const headerCell = (text: string, w: number, align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT) =>
        new TableCell({
          width: { size: w, type: WidthType.PERCENTAGE },
          borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
          shading: { fill: COLOR_BG_HEADER, type: ShadingType.CLEAR },
          margins: { top: 70, bottom: 70, left: 90, right: 90 },
          children: [
            new Paragraph({
              alignment: align,
              spacing: { after: 0 },
              children: [new TextRun({ text, font: FONT_DOC, size: 19, bold: true, color: COLOR_DARK })]
            })
          ]
        });

      const matchTableRows: TableRow[] = [
        new TableRow({
          children: [
            headerCell('No', 7, AlignmentType.CENTER),
            headerCell('Pernyataan / Premis', 43, AlignmentType.LEFT),
            headerCell('Pasangan', 12, AlignmentType.CENTER),
            headerCell('Kode', 8, AlignmentType.CENTER),
            headerCell('Pilihan Jawaban', 30, AlignmentType.LEFT)
          ]
        })
      ];

      for (let r = 0; r < maxRows; r++) {
        const kText = kiri[r];
        const rText = kanan[r];
        const rCode = rText !== undefined ? String.fromCharCode(65 + r) : '';

        matchTableRows.push(
          new TableRow({
            children: [
              new TableCell({
                width: { size: 7, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 50, right: 50 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 0 },
                    children: [
                      new TextRun({
                        text: kText !== undefined ? String(r + 1) : '',
                        font: FONT_DOC,
                        size: 20,
                        color: COLOR_DARK
                      })
                    ]
                  })
                ]
              }),
              new TableCell({
                width: { size: 43, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 90, right: 90 },
                children: [
                  new Paragraph({
                    spacing: { after: 0, line: 260 },
                    children: kText !== undefined ? buildInlineRuns(kText, { size: 20, color: COLOR_DARK }) : []
                  })
                ]
              }),
              new TableCell({
                width: { size: 12, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 50, right: 50 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 0 },
                    children: [
                      new TextRun({
                        text: kText !== undefined ? '( ...... )' : '',
                        font: FONT_DOC,
                        size: 19,
                        color: COLOR_MUTED
                      })
                    ]
                  })
                ]
              }),
              new TableCell({
                width: { size: 8, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 50, right: 50 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 0 },
                    children: [new TextRun({ text: rCode, font: FONT_DOC, size: 20, bold: true, color: COLOR_ACCENT })]
                  })
                ]
              }),
              new TableCell({
                width: { size: 30, type: WidthType.PERCENTAGE },
                borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
                margins: { top: 65, bottom: 65, left: 90, right: 90 },
                children: [
                  new Paragraph({
                    spacing: { after: 0, line: 260 },
                    children: rText !== undefined ? buildInlineRuns(rText, { size: 20, color: COLOR_DARK }) : []
                  })
                ]
              })
            ]
          })
        );
      }

      children.push(
        new Table({
          width: { size: 94, type: WidthType.PERCENTAGE },
          indent: { size: 420, type: WidthType.DXA },
          rows: matchTableRows
        })
      );
      children.push(new Paragraph({ spacing: { after: 140 } }));
    } else {
      // Uraian / Esai
      children.push(
        new Paragraph({
          indent: { left: 420 },
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: 'Jawab: ...........................................................................................................................',
              font: FONT_DOC,
              size: 20,
              color: COLOR_MUTED
            })
          ]
        }),
        new Paragraph({
          indent: { left: 420 },
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: '.......................................................................................................................................',
              font: FONT_DOC,
              size: 20,
              color: COLOR_MUTED
            })
          ]
        }),
        new Paragraph({
          indent: { left: 420 },
          spacing: { after: 160 },
          children: [
            new TextRun({
              text: '.......................................................................................................................................',
              font: FONT_DOC,
              size: 20,
              color: COLOR_MUTED
            })
          ]
        })
      );
    }
  }

  // --- HALAMAN KUNCI JAWABAN & PEDOMAN PENSKORAN ---
  if (includeAnswerKey && soalList.length > 0) {
    children.push(
      new Paragraph({
        pageBreakBefore: true,
        alignment: AlignmentType.CENTER,
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: 'KUNCI JAWABAN & PEDOMAN PENSKORAN',
            font: FONT_DOC,
            size: 24,
            bold: true,
            color: COLOR_DARK
          })
        ]
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: `${examTitle} — ${filterMapelLabel} (${filterTingkatLabel})`,
            font: FONT_DOC,
            size: 19,
            italics: true,
            color: COLOR_MUTED
          })
        ]
      })
    );

    const keyHeader = (text: string, w: number, align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT) =>
      new TableCell({
        width: { size: w, type: WidthType.PERCENTAGE },
        borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
        shading: { fill: COLOR_BG_HEADER, type: ShadingType.CLEAR },
        margins: { top: 70, bottom: 70, left: 90, right: 90 },
        children: [
          new Paragraph({
            alignment: align,
            spacing: { after: 0 },
            children: [new TextRun({ text, font: FONT_DOC, size: 19, bold: true, color: COLOR_DARK })]
          })
        ]
      });

    const keyRows: TableRow[] = [
      new TableRow({
        children: [
          keyHeader('No', 8, AlignmentType.CENTER),
          keyHeader('Mata Pelajaran', 22, AlignmentType.LEFT),
          keyHeader('Tipe Soal', 18, AlignmentType.LEFT),
          keyHeader('Bobot', 10, AlignmentType.CENTER),
          keyHeader('Kunci Jawaban', 42, AlignmentType.LEFT)
        ]
      })
    ];

    soalList.forEach((soal, idx) => {
      const keyText = formatKunciAnswerSummary(soal);
      keyRows.push(
        new TableRow({
          children: [
            new TableCell({
              width: { size: 8, type: WidthType.PERCENTAGE },
              borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
              margins: { top: 60, bottom: 60, left: 60, right: 60 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 0 },
                  children: [new TextRun({ text: String(idx + 1), font: FONT_DOC, size: 19, bold: true, color: COLOR_DARK })]
                })
              ]
            }),
            new TableCell({
              width: { size: 22, type: WidthType.PERCENTAGE },
              borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
              margins: { top: 60, bottom: 60, left: 90, right: 90 },
              children: [
                new Paragraph({
                  spacing: { after: 0 },
                  children: [new TextRun({ text: `${getMapelName(soal.mapelId)} (Kls ${soal.tingkat})`, font: FONT_DOC, size: 18, color: COLOR_DARK })]
                })
              ]
            }),
            new TableCell({
              width: { size: 18, type: WidthType.PERCENTAGE },
              borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
              margins: { top: 60, bottom: 60, left: 90, right: 90 },
              children: [
                new Paragraph({
                  spacing: { after: 0 },
                  children: [new TextRun({ text: formatTipeLabel(soal.tipe), font: FONT_DOC, size: 18, color: COLOR_MUTED })]
                })
              ]
            }),
            new TableCell({
              width: { size: 10, type: WidthType.PERCENTAGE },
              borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
              margins: { top: 60, bottom: 60, left: 60, right: 60 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 0 },
                  children: [new TextRun({ text: String(soal.bobot || 1), font: FONT_DOC, size: 19, color: COLOR_DARK })]
                })
              ]
            }),
            new TableCell({
              width: { size: 42, type: WidthType.PERCENTAGE },
              borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
              margins: { top: 60, bottom: 60, left: 90, right: 90 },
              children: [
                new Paragraph({
                  spacing: { after: 0 },
                  children: [new TextRun({ text: keyText, font: FONT_DOC, size: 19, bold: true, color: COLOR_ACCENT })]
                })
              ]
            })
          ]
        })
      );
    });

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: keyRows
      })
    );
  }

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906, // A4 width in twips
              height: 16838 // A4 height in twips
            },
            margin: {
              top: 1134,
              bottom: 1134,
              left: 1247,
              right: 1247
            }
          }
        },
        children
      }
    ]
  });
}

export async function exportSoalToWordDocx(
  soalList: Soal[],
  options: WordExportOptions
): Promise<void> {
  const doc = await buildSoalWordDocument(soalList, options);
  const blob = await Packer.toBlob(doc);
  const safeSlug = (str: string) =>
    str
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'Semua';
  const mapelSlug = options.filterMapelLabel ? safeSlug(options.filterMapelLabel) : 'Semua';
  const tingkatSlug = options.filterTingkatLabel ? safeSlug(options.filterTingkatLabel) : 'Semua';
  const dateSlug = new Date().toISOString().slice(0, 10);
  const filename = `Naskah_Soal_${mapelSlug}_${tingkatSlug}_${dateSlug}.docx`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

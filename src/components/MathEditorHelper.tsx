/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { Calculator, X, Check, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import { MathContent } from './MathContent';

export interface ActiveMathTarget {
  id: string;
  label: string;
  getValue: () => string;
  setValue: (nextVal: string) => void;
  getElement: () => HTMLInputElement | HTMLTextAreaElement | null;
}

interface QuickMathButton {
  label: string;
  title: string;
  latex: string;
  displayMode?: boolean;
  cursorBack?: number;
}

const QUICK_STRUCTURES: QuickMathButton[] = [
  { label: 'a/b', title: 'Pecahan biasa (\\frac{a}{b})', latex: '\\frac{}{}', cursorBack: 3 },
  { label: 'a b/c', title: 'Pecahan campuran', latex: '1\\frac{}{}', cursorBack: 3 },
  { label: 'xⁿ', title: 'Pangkat / Eksponen', latex: '^{}', cursorBack: 1 },
  { label: 'xₙ', title: 'Indeks bawah / Subskrip', latex: '_{}', cursorBack: 1 },
  { label: '√x', title: 'Akar kuadrat', latex: '\\sqrt{}', cursorBack: 1 },
  { label: 'ⁿ√x', title: 'Akar pangkat n', latex: '\\sqrt[]{}', cursorBack: 3 },
  { label: 'lim', title: 'Limit fungsi', latex: '\\lim_{x \\to 0} ', cursorBack: 0 },
  { label: '∑', title: 'Notasi Sigma', latex: '\\sum_{i=1}^{n} ', cursorBack: 0 },
  { label: '∫', title: 'Integral tentu', latex: '\\int_{a}^{b} \\, dx', cursorBack: 6 },
  { label: 'sin', title: 'Trigonometri sin(θ)', latex: '\\sin(\\theta)', cursorBack: 0 },
  { label: 'log', title: 'Logaritma basis', latex: '^{a}\\log b', cursorBack: 0 },
  {
    label: 'Matriks',
    title: 'Matriks 2×2 (Baris Baru)',
    latex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    displayMode: true,
    cursorBack: 0
  },
  {
    label: 'Sistem',
    title: 'Sistem Persamaan (Kurung Kurawal)',
    latex: '\\begin{cases} 2x + y = 5 \\\\ x - y = 1 \\end{cases}',
    displayMode: true,
    cursorBack: 0
  }
];

const QUICK_SYMBOLS: QuickMathButton[] = [
  { label: '×', title: 'Kali (\\times)', latex: '\\times ' },
  { label: '÷', title: 'Bagi (\\div)', latex: '\\div ' },
  { label: '±', title: 'Plus-Minus (\\pm)', latex: '\\pm ' },
  { label: '≤', title: 'Kurang dari sama dengan', latex: '\\le ' },
  { label: '≥', title: 'Lebih dari sama dengan', latex: '\\ge ' },
  { label: '≠', title: 'Tidak sama dengan', latex: '\\ne ' },
  { label: '≈', title: 'Kira-kira sama dengan', latex: '\\approx ' },
  { label: 'π', title: 'Pi (\\pi)', latex: '\\pi' },
  { label: '°', title: 'Derajat (^\\circ)', latex: '^\\circ' },
  { label: 'θ', title: 'Theta (\\theta)', latex: '\\theta' },
  { label: 'α', title: 'Alpha (\\alpha)', latex: '\\alpha' },
  { label: 'β', title: 'Beta (\\beta)', latex: '\\beta' },
  { label: '∞', title: 'Tak hingga (\\infty)', latex: '\\infty' },
  { label: '⇒', title: 'Jika maka (\\Rightarrow)', latex: '\\Rightarrow ' },
  { label: '∈', title: 'Anggota himpunan', latex: '\\in ' },
  { label: '∪', title: 'Gabungan himpunan', latex: '\\cup ' },
  { label: '∩', title: 'Irisan himpunan', latex: '\\cap ' }
];

/**
 * Checks if cursor position falls inside an already-open $...$ or $$...$$ math span
 * so clicking quick math tools does not double-wrap with extra $.
 */
function isInsideDollarMath(text: string, cursorPos: number): boolean {
  let inSingle = false;
  let inDouble = false;
  let i = 0;

  while (i < cursorPos && i < text.length) {
    if (text[i] === '\\' && (text[i + 1] === '$' || text[i + 1] === '\\')) {
      i += 2;
      continue;
    }
    if (text[i] === '$' && text[i + 1] === '$' && !inSingle) {
      inDouble = !inDouble;
      i += 2;
      continue;
    }
    if (text[i] === '$' && !inDouble) {
      inSingle = !inSingle;
      i += 1;
      continue;
    }
    if (text[i] === '\n' && inSingle) {
      inSingle = false;
    }
    i++;
  }

  return inSingle || inDouble;
}

export function insertLatexIntoTarget(
  target: ActiveMathTarget | null,
  rawLatex: string,
  options: { displayMode?: boolean; cursorBack?: number; wrapSelected?: boolean } = {}
): boolean {
  if (!target) return false;
  const { displayMode = false, cursorBack = 0, wrapSelected = false } = options;

  const el = target.getElement();
  const current = target.getValue() || '';
  const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : current.length;
  const end = el && typeof el.selectionEnd === 'number' ? el.selectionEnd : current.length;
  const selected = current.slice(start, end);

  let snippet = rawLatex;
  if (wrapSelected && selected) {
    if (rawLatex === '\\frac{}{}') snippet = `\\frac{${selected}}{}`;
    else if (rawLatex === '^{}') snippet = `{${selected}}^{}`;
    else if (rawLatex === '_{}') snippet = `{${selected}}_{}`;
    else if (rawLatex === '\\sqrt{}') snippet = `\\sqrt{${selected}}`;
  }

  const alreadyInside = isInsideDollarMath(current, start);
  let inserted = snippet;
  let deltaEndOffset = cursorBack;

  if (!alreadyInside) {
    if (displayMode) {
      const prefix = start > 0 && current[start - 1] !== '\n' ? '\n$$' : '$$';
      const suffix = '$$\n';
      inserted = `${prefix}${snippet}${suffix}`;
      deltaEndOffset = cursorBack > 0 ? cursorBack + suffix.length : 0;
    } else {
      inserted = `$${snippet}$`;
      deltaEndOffset = cursorBack > 0 ? cursorBack + 1 : 0;
    }
  }

  const nextValue = current.slice(0, start) + inserted + current.slice(end);
  target.setValue(nextValue);

  const nextCursor = start + inserted.length - deltaEndOffset;
  if (el) {
    requestAnimationFrame(() => {
      el.focus();
      try {
        el.setSelectionRange(nextCursor, nextCursor);
      } catch {
        // Ignore on unsupported input types
      }
    });
  }
  return true;
}

interface MathQuickBarProps {
  activeTarget: ActiveMathTarget | null;
  activeTargetLabel: string;
  onOpenVisualBuilder: () => void;
  compact?: boolean;
}

export const MathQuickBar: React.FC<MathQuickBarProps> = ({
  activeTarget,
  activeTargetLabel,
  onOpenVisualBuilder,
  compact = false
}) => {
  const [showMoreSymbols, setShowMoreSymbols] = useState(false);

  const handleQuickInsert = (item: QuickMathButton) => {
    insertLatexIntoTarget(activeTarget, item.latex, {
      displayMode: item.displayMode,
      cursorBack: item.cursorBack || 0,
      wrapSelected: true
    });
  };

  return (
    <div className={`bg-blue-50/60 border-b border-blue-100 ${compact ? 'px-3 py-2' : 'px-6 py-2.5'} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenVisualBuilder}
            className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold px-2.5 py-1.5 rounded-lg text-xs shadow-xs transition cursor-pointer"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Buat Rumus Visual</span>
          </button>

          <div className="w-[1px] h-5 bg-blue-200 mx-0.5 hidden sm:block" />

          {QUICK_STRUCTURES.map((btn) => (
            <button
              key={btn.label}
              type="button"
              title={btn.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleQuickInsert(btn)}
              className="px-2 py-1 text-xs font-bold text-slate-700 bg-white hover:bg-blue-100 hover:text-blue-800 border border-slate-200 rounded-md transition cursor-pointer"
            >
              {btn.label}
            </button>
          ))}

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShowMoreSymbols((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-blue-700 bg-blue-100/80 hover:bg-blue-200/80 rounded-md transition cursor-pointer"
          >
            <span>Simbol π θ ≤</span>
            {showMoreSymbols ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>

        <span className="text-[11px] font-semibold text-blue-900 bg-white border border-blue-200 px-2 py-0.5 rounded-md">
          Target sisip: <strong>{activeTargetLabel}</strong>
        </span>
      </div>

      {showMoreSymbols && (
        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-blue-100">
          {QUICK_SYMBOLS.map((sym) => (
            <button
              key={sym.label}
              type="button"
              title={sym.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleQuickInsert(sym)}
              className="min-w-[30px] px-2 py-1 text-xs font-bold text-slate-700 bg-white hover:bg-blue-100 hover:text-blue-800 border border-slate-200 rounded-md transition cursor-pointer"
            >
              {sym.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

interface TemplateField {
  key: string;
  label: string;
  defaultVal: string;
}

interface FormulaTemplate {
  id: string;
  category: 'pecahan' | 'aljabar' | 'kalkulus' | 'matriks';
  name: string;
  displayDefault?: boolean;
  fields: TemplateField[];
  buildLatex: (vals: Record<string, string>) => string;
}

const FORMULA_TEMPLATES: FormulaTemplate[] = [
  {
    id: 'frac',
    category: 'pecahan',
    name: 'Pecahan Biasa',
    fields: [
      { key: 'num', label: 'Pembilang (Atas)', defaultVal: '3x + 1' },
      { key: 'den', label: 'Penyebut (Bawah)', defaultVal: '2x - 5' }
    ],
    buildLatex: (v) => `\\frac{${v.num || 'a'}}{${v.den || 'b'}}`
  },
  {
    id: 'mixed_frac',
    category: 'pecahan',
    name: 'Pecahan Campuran',
    fields: [
      { key: 'whole', label: 'Bilangan Bulat', defaultVal: '2' },
      { key: 'num', label: 'Pembilang', defaultVal: '3' },
      { key: 'den', label: 'Penyebut', defaultVal: '4' }
    ],
    buildLatex: (v) => `${v.whole || '1'}\\frac{${v.num || 'a'}}{${v.den || 'b'}}`
  },
  {
    id: 'power',
    category: 'pecahan',
    name: 'Pangkat / Eksponen',
    fields: [
      { key: 'base', label: 'Basis', defaultVal: 'x' },
      { key: 'exp', label: 'Pangkat', defaultVal: '2n + 1' }
    ],
    buildLatex: (v) => `${v.base || 'x'}^{${v.exp || '2'}}`
  },
  {
    id: 'sqrt',
    category: 'pecahan',
    name: 'Akar Kuadrat',
    fields: [{ key: 'inner', label: 'Nilai di dalam akar', defaultVal: 'x^2 + 4' }],
    buildLatex: (v) => `\\sqrt{${v.inner || 'x'}}`
  },
  {
    id: 'nroot',
    category: 'pecahan',
    name: 'Akar Pangkat n',
    fields: [
      { key: 'n', label: 'Pangkat Akar (n)', defaultVal: '3' },
      { key: 'inner', label: 'Nilai di dalam akar', defaultVal: '27' }
    ],
    buildLatex: (v) => `\\sqrt[${v.n || 'n'}]{${v.inner || 'x'}}`
  },
  {
    id: 'quadratic',
    category: 'aljabar',
    name: 'Rumus ABC (Kuadrat)',
    displayDefault: true,
    fields: [
      { key: 'a', label: 'Koefisien a', defaultVal: 'a' },
      { key: 'b', label: 'Koefisien b', defaultVal: 'b' },
      { key: 'c', label: 'Konstanta c', defaultVal: 'c' }
    ],
    buildLatex: (v) =>
      `x_{1,2} = \\frac{-${v.b || 'b'} \\pm \\sqrt{${v.b || 'b'}^2 - 4${v.a || 'a'}${v.c || 'c'}}}{2${v.a || 'a'}}`
  },
  {
    id: 'log',
    category: 'aljabar',
    name: 'Logaritma',
    fields: [
      { key: 'base', label: 'Basis', defaultVal: '2' },
      { key: 'arg', label: 'Numerus', defaultVal: 'x + 3' }
    ],
    buildLatex: (v) => `^{${v.base || 'a'}}\\log(${v.arg || 'b'})`
  },
  {
    id: 'trig',
    category: 'aljabar',
    name: 'Trigonometri',
    fields: [
      { key: 'fn', label: 'Fungsi (sin / cos / tan)', defaultVal: 'sin' },
      { key: 'angle', label: 'Sudut', defaultVal: '30^\\circ' }
    ],
    buildLatex: (v) => `\\${(v.fn || 'sin').replace(/^\\/, '')}\\left(${v.angle || '\\theta'}\\right)`
  },
  {
    id: 'limit',
    category: 'kalkulus',
    name: 'Limit Fungsi',
    displayDefault: true,
    fields: [
      { key: 'varName', label: 'Variabel', defaultVal: 'x' },
      { key: 'target', label: 'Mendekati', defaultVal: '2' },
      { key: 'expr', label: 'Fungsi', defaultVal: '\\frac{x^2 - 4}{x - 2}' }
    ],
    buildLatex: (v) => `\\lim_{${v.varName || 'x'} \\to ${v.target || '0'}} ${v.expr || 'f(x)'}`
  },
  {
    id: 'sigma',
    category: 'kalkulus',
    name: 'Notasi Sigma',
    displayDefault: true,
    fields: [
      { key: 'low', label: 'Batas Bawah', defaultVal: 'i=1' },
      { key: 'high', label: 'Batas Atas', defaultVal: 'n' },
      { key: 'expr', label: 'Suku ke-i', defaultVal: '(2i + 1)' }
    ],
    buildLatex: (v) => `\\sum_{${v.low || 'i=1'}}^{${v.high || 'n'}} ${v.expr || 'a_i'}`
  },
  {
    id: 'integral',
    category: 'kalkulus',
    name: 'Integral Tentu',
    displayDefault: true,
    fields: [
      { key: 'low', label: 'Batas Bawah', defaultVal: '0' },
      { key: 'high', label: 'Batas Atas', defaultVal: '3' },
      { key: 'expr', label: 'Fungsi', defaultVal: '(3x^2 - 2x)' },
      { key: 'diff', label: 'Diferensial', defaultVal: 'dx' }
    ],
    buildLatex: (v) => `\\int_{${v.low || 'a'}}^{${v.high || 'b'}} ${v.expr || 'f(x)'} \\, ${v.diff || 'dx'}`
  },
  {
    id: 'matrix2',
    category: 'matriks',
    name: 'Matriks 2×2',
    displayDefault: true,
    fields: [
      { key: 'a11', label: 'Baris 1 Kolom 1', defaultVal: '2' },
      { key: 'a12', label: 'Baris 1 Kolom 2', defaultVal: '-1' },
      { key: 'a21', label: 'Baris 2 Kolom 1', defaultVal: '3' },
      { key: 'a22', label: 'Baris 2 Kolom 2', defaultVal: '4' }
    ],
    buildLatex: (v) =>
      `\\begin{pmatrix} ${v.a11 || 'a'} & ${v.a12 || 'b'} \\\\ ${v.a21 || 'c'} & ${v.a22 || 'd'} \\end{pmatrix}`
  },
  {
    id: 'matrix3',
    category: 'matriks',
    name: 'Matriks 3×3',
    displayDefault: true,
    fields: [
      { key: 'r1', label: 'Baris 1 (pisahkan spasi)', defaultVal: '1 0 2' },
      { key: 'r2', label: 'Baris 2 (pisahkan spasi)', defaultVal: '-1 3 1' },
      { key: 'r3', label: 'Baris 3 (pisahkan spasi)', defaultVal: '0 2 4' }
    ],
    buildLatex: (v) => {
      const formatRow = (s: string) => s.trim().split(/\s+/).join(' & ');
      return `\\begin{pmatrix} ${formatRow(v.r1 || '1 0 0')} \\\\ ${formatRow(v.r2 || '0 1 0')} \\\\ ${formatRow(v.r3 || '0 0 1')} \\end{pmatrix}`;
    }
  },
  {
    id: 'system',
    category: 'matriks',
    name: 'Sistem Persamaan (SPLDV / SPLTV)',
    displayDefault: true,
    fields: [
      { key: 'eq1', label: 'Persamaan 1', defaultVal: '2x + 3y = 12' },
      { key: 'eq2', label: 'Persamaan 2', defaultVal: 'x - y = 1' },
      { key: 'eq3', label: 'Persamaan 3 (Opsional)', defaultVal: '' }
    ],
    buildLatex: (v) => {
      const rows = [v.eq1, v.eq2, v.eq3].filter((s) => s && s.trim().length > 0);
      return `\\begin{cases} ${rows.join(' \\\\ ')} \\end{cases}`;
    }
  }
];

interface FormulaBuilderModalProps {
  open: boolean;
  targetLabel: string;
  onClose: () => void;
  onInsert: (latex: string, displayMode: boolean) => void;
}

export const FormulaBuilderModal: React.FC<FormulaBuilderModalProps> = ({
  open,
  targetLabel,
  onClose,
  onInsert
}) => {
  const [activeCategory, setActiveCategory] = useState<'pecahan' | 'aljabar' | 'kalkulus' | 'matriks'>('pecahan');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('frac');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [manualLatex, setManualLatex] = useState<string>('');
  const [displayMode, setDisplayMode] = useState<boolean>(false);

  const activeTemplate = useMemo(
    () => FORMULA_TEMPLATES.find((t) => t.id === selectedTemplateId) || FORMULA_TEMPLATES[0],
    [selectedTemplateId]
  );

  useEffect(() => {
    if (!open) return;
    const defaults: Record<string, string> = {};
    activeTemplate.fields.forEach((f) => {
      defaults[f.key] = f.defaultVal;
    });
    setFieldValues(defaults);
    setManualLatex(activeTemplate.buildLatex(defaults));
    setDisplayMode(Boolean(activeTemplate.displayDefault));
  }, [activeTemplate, open]);

  if (!open) return null;

  const handleFieldChange = (key: string, val: string) => {
    const next = { ...fieldValues, [key]: val };
    setFieldValues(next);
    setManualLatex(activeTemplate.buildLatex(next));
  };

  const previewWrapped = displayMode ? `$$${manualLatex}$$` : `$${manualLatex}$`;

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 bg-blue-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Calculator className="w-5 h-5 text-blue-200" />
            <div>
              <h3 className="text-sm font-bold font-display">Pembuat Rumus Matematika Visual</h3>
              <p className="text-[11px] text-blue-200">
                Isi kotak nilai tanpa perlu menghafal kode · Target: <strong>{targetLabel}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Category Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
            {[
              { id: 'pecahan', label: 'Pecahan & Akar' },
              { id: 'aljabar', label: 'Aljabar & Trig' },
              { id: 'kalkulus', label: 'Limit, Sigma & Integral' },
              { id: 'matriks', label: 'Matriks & Sistem' }
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  const cid = cat.id as 'pecahan' | 'aljabar' | 'kalkulus' | 'matriks';
                  setActiveCategory(cid);
                  const first = FORMULA_TEMPLATES.find((t) => t.category === cid);
                  if (first) setSelectedTemplateId(first.id);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeCategory === cat.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Template Picker */}
          <div className="flex flex-wrap gap-2">
            {FORMULA_TEMPLATES.filter((t) => t.category === activeCategory).map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelectedTemplateId(tpl.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  selectedTemplateId === tpl.id
                    ? 'bg-blue-50 border-blue-500 text-blue-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tpl.name}
              </button>
            ))}
          </div>

          {/* Guided Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            {activeTemplate.fields.map((field) => (
              <div key={field.key}>
                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                  {field.label}
                </label>
                <input
                  type="text"
                  value={fieldValues[field.key] ?? ''}
                  onChange={(e) => handleFieldChange(field.key, e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>
            ))}
          </div>

          {/* Fine-tune LaTeX & Inline/Block Toggle */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-bold text-slate-600 uppercase">
                Kode Rumus (Opsional untuk penyesuaian lanjutan)
              </label>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setDisplayMode(false)}
                  className={`px-2.5 py-1 rounded-md font-semibold border cursor-pointer ${
                    !displayMode
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  Sebaris ($...$)
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayMode(true)}
                  className={`px-2.5 py-1 rounded-md font-semibold border cursor-pointer ${
                    displayMode
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  Baris Baru Besar ($$...$$)
                </button>
              </div>
            </div>
            <textarea
              rows={2}
              value={manualLatex}
              onChange={(e) => setManualLatex(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono text-slate-800 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Live KaTeX Preview */}
          <div className="rounded-xl border-2 border-blue-200 bg-white p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-700 uppercase">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Pratinjau Tampilan di Layar Siswa</span>
            </div>
            <div className="min-h-[56px] flex items-center justify-center py-2 text-base text-slate-900">
              {manualLatex.trim() ? (
                <MathContent text={previewWrapped} allowHtml={false} />
              ) : (
                <span className="text-xs text-slate-400 italic">Rumus masih kosong</span>
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 text-xs font-bold cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!manualLatex.trim()}
            onClick={() => onInsert(manualLatex.trim(), displayMode)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Sisipkan ke {targetLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

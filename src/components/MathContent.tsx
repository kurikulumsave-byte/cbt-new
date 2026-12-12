/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import 'katex/dist/katex.min.css';
import { renderMathRichHtml } from '../utils/mathRender';

interface MathContentProps {
  text: string;
  allowHtml?: boolean;
  preserveNewlines?: boolean;
  inline?: boolean;
  className?: string;
}

export const MathContent: React.FC<MathContentProps> = ({
  text,
  allowHtml = false,
  preserveNewlines = false,
  inline = false,
  className = ''
}) => {
  const html = useMemo(() => {
    try {
      return renderMathRichHtml(text || '', { allowHtml, preserveNewlines });
    } catch {
      const safeText = String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return preserveNewlines ? safeText.replace(/\n/g, '<br/>') : safeText;
    }
  }, [text, allowHtml, preserveNewlines]);

  if (inline) {
    return (
      <span
        className={`cbt-math-content break-words ${className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <div
      className={`cbt-math-content break-words ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

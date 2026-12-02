(function () {
  'use strict';

  // Manual references are stored as the final part of the authored explanation.
  const sourceSuffix = /\s(\(Sursă:\s+\S[\s\S]*\)|Surs[ăa]:\s+\S[\s\S]*)$/u;

  window.BBRenderAnswerExplanation = function (text, escapeHtml) {
    const source = sourceSuffix.exec(text);
    if (!source) return escapeHtml(text);
    const start = source.index + 1;
    return escapeHtml(text.slice(0, start)) +
      '<span class="bb-answer-reference">' + escapeHtml(text.slice(start)) + '</span>';
  };
}());

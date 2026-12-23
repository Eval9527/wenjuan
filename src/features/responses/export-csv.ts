import { getAnswerKind, getBlockDisplayText, isQuestionBlock } from '@/features/block-library/definitions';
import type { SurveyResponseRecord, SurveyResponseValue } from '@/features/persistence/contracts';
import { DECIMAL_NUMBER_PATTERN } from '@/features/responses/validation';
import type { SurveyBlock, SurveyDocument } from '@/features/survey-schema/schema';

export type ExportCsvOptions = {
  hideTextAnswers?: boolean;
};

const FORMULA_PREFIX_PATTERN = /^[=+\-@]/;

function sanitizeFormulaCell(value: string): string {
  if (!value) {
    return value;
  }

  if (FORMULA_PREFIX_PATTERN.test(value) && !DECIMAL_NUMBER_PATTERN.test(value)) {
    return `'${value}`;
  }

  return value;
}

function escapeCsvCell(rawValue: string): string {
  const safeValue = sanitizeFormulaCell(rawValue);
  if (/[",\r\n]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

function formatAnswerCell(
  block: SurveyBlock,
  value: SurveyResponseValue | undefined,
  hideTextAnswers: boolean
): string {
  if (hideTextAnswers && getAnswerKind(block) === 'text') {
    return '（已隐藏）';
  }

  if (value === undefined) {
    return '';
  }

  if (Array.isArray(value)) {
    return value.join('、');
  }

  return value;
}

export function buildResponsesCsv(
  document: SurveyDocument,
  responses: SurveyResponseRecord[],
  options: ExportCsvOptions = {}
): string {
  const hideTextAnswers = Boolean(options.hideTextAnswers);
  const questions = document.blocks.filter(isQuestionBlock);

  const headerRow = ['提交时间', ...questions.map((block) => getBlockDisplayText(block))]
    .map(escapeCsvCell)
    .join(',');

  const dataRows = responses.map((response) => {
    const cells = [
      response.submittedAt,
      ...questions.map((block) => formatAnswerCell(block, response.answers[block.id], hideTextAnswers))
    ];
    return cells.map(escapeCsvCell).join(',');
  });

  return `\uFEFF${[headerRow, ...dataRows].join('\r\n')}`;
}

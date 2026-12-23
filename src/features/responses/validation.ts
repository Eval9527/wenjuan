import { DEFAULT_MAX_RATING, getAnswerKind, getBlockDisplayText, isQuestionBlock } from '@/features/block-library/definitions';
import type { SurveyResponseValue } from '@/features/persistence/contracts';
import { isBlockVisible } from '@/features/survey-schema/logic';
import type { NumberBlock, SurveyDocument } from '@/features/survey-schema/schema';

export const MAX_INPUT_ANSWER_LENGTH = 2000;
export const DECIMAL_NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export type AnswerValidationResult =
  | { ok: true; answers: Record<string, SurveyResponseValue> }
  | { ok: false; error: string };

function invalid(error: string): AnswerValidationResult {
  return { ok: false, error };
}

function toStringList(value: unknown): string[] | null {
  if (value === undefined || value === null) {
    return [];
  }

  if (typeof value === 'string') {
    return [value];
  }

  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value as string[];
  }

  return null;
}

export function parseRating(value: unknown, maxRating: number) {
  if (typeof value !== 'string') return null;
  const score = Number(value);
  return Number.isInteger(score) && score >= 1 && score <= maxRating && String(score) === value ? score : null;
}

export function parseNpsScore(value: unknown) {
  if (value === '0') return 0;
  return parseRating(value, 10);
}

export function parseDateAnswer(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

export function parseNumberAnswer(value: unknown, block: NumberBlock) {
  if (typeof value !== 'string' || !DECIMAL_NUMBER_PATTERN.test(value)) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  if (block.min !== undefined && number < block.min) return null;
  if (block.max !== undefined && number > block.max) return null;
  return number;
}

// Answers are keyed by block id; choice answers carry the option text, matching the
// published form fields. Anything outside the published snapshot is rejected.
export function validateSurveyAnswers(document: SurveyDocument, rawAnswers: unknown): AnswerValidationResult {
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) {
    return invalid('答卷格式不正确。');
  }

  const raw = rawAnswers as Record<string, unknown>;
  const questions = document.blocks.filter(isQuestionBlock);
  const questionIds = new Set(questions.map((block) => block.id));

  if (Object.keys(raw).some((key) => !questionIds.has(key))) {
    return invalid('答卷包含当前问卷中不存在的题目。');
  }

  const answers: Record<string, SurveyResponseValue> = {};

  for (const block of questions) {
    if (!isBlockVisible(block, answers, document)) continue;
    const kind = getAnswerKind(block);
    const label = getBlockDisplayText(block);
    const required = block.required;
    if (block.type === 'rating' || block.type === 'nps') {
      const value = raw[block.id];
      if (value === undefined || value === null || value === '') {
        if (required) return invalid(`请为「${label}」评分。`);
        continue;
      }

      const maxRating = block.type === 'rating' ? block.maxRating ?? DEFAULT_MAX_RATING : 10;
      const score = block.type === 'nps' ? parseNpsScore(value) : parseRating(value, maxRating);
      if (score === null) {
        return invalid(`「${label}」的评分必须是 ${block.type === 'nps' ? 0 : 1} 到 ${maxRating} 之间的整数。`);
      }
      answers[block.id] = String(score);
      continue;
    }

    if (block.type === 'date' || block.type === 'number') {
      const value = raw[block.id];
      if (value === undefined || value === null || value === '') {
        if (required) return invalid(`请填写「${label}」。`);
        continue;
      }
      if (block.type === 'date' && parseDateAnswer(value) === null) {
        return invalid(`「${label}」必须是有效的日期（YYYY-MM-DD）。`);
      }
      if (block.type === 'number' && parseNumberAnswer(value, block) === null) {
        const bounds = [
          block.min !== undefined && `不小于 ${block.min}`,
          block.max !== undefined && `不大于 ${block.max}`
        ].filter(Boolean);
        return invalid(`「${label}」必须是有效数字${bounds.length ? '，且' + bounds.join('、') : ''}。`);
      }
      answers[block.id] = String(value);
      continue;
    }

    const values = toStringList(raw[block.id]);

    if (!values) {
      return invalid(`「${label}」的答案格式不正确。`);
    }

    if (kind === 'text') {
      if (values.length > 1) {
        return invalid(`「${label}」的答案格式不正确。`);
      }

      const text = (values[0] ?? '').trim();

      if (text.length > MAX_INPUT_ANSWER_LENGTH) {
        return invalid(`「${label}」最多填写 ${MAX_INPUT_ANSWER_LENGTH} 个字。`);
      }

      if (!text) {
        if (required) {
          return invalid(`请填写「${label}」。`);
        }
        continue;
      }

      answers[block.id] = text;
      continue;
    }

    const optionTexts = new Set('options' in block ? block.options.map((option) => option.text) : []);
    // An untouched native select submits its placeholder as an empty string.
    const selected = block.type === 'select' && values.length === 1 && values[0] === '' ? [] : [...new Set(values)];

    if (selected.some((value) => !optionTexts.has(value))) {
      return invalid(`「${label}」包含无效选项。`);
    }

    if (kind === 'single' && selected.length > 1) {
      return invalid(`「${label}」只能选择一项。`);
    }

    if (selected.length === 0) {
      if (required) {
        return invalid(`请选择「${label}」。`);
      }
      continue;
    }

    answers[block.id] = kind === 'single' ? selected[0] : selected;
  }

  return { ok: true, answers };
}

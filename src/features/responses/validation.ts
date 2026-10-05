import { getAnswerKind, getBlockDisplayText, isQuestionBlock } from '@/features/block-library/definitions';
import type { SurveyResponseValue } from '@/features/persistence/contracts';
import type { SurveyDocument } from '@/features/survey-schema/schema';

export const MAX_INPUT_ANSWER_LENGTH = 2000;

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
    const kind = getAnswerKind(block);
    const label = getBlockDisplayText(block);
    const required = 'required' in block && block.required === true;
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
    const selected = [...new Set(values)];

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

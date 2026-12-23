import { DEFAULT_MAX_RATING, getAnswerKind, getBlockDisplayText } from '@/features/block-library/definitions';
import type { SurveyResponseRecord, SurveyResponseValue } from '@/features/persistence/contracts';
import { parseRating } from '@/features/responses/validation';
import type {
  InputBlock,
  MultiChoiceBlock,
  RatingBlock,
  SelectBlock,
  SingleChoiceBlock,
  SurveyDocument,
  TextareaBlock
} from '@/features/survey-schema/schema';

type OptionStat = {
  label: string;
  count: number;
  percentage: number;
};

type InputQuestionAnalytics = {
  blockId: string;
  type: 'input' | 'textarea';
  label: string;
  answerCount: number;
  emptyCount: number;
  answers: string[];
};

type ChoiceQuestionAnalytics = {
  blockId: string;
  type: 'singleChoice' | 'multiChoice' | 'select';
  label: string;
  answeredCount: number;
  emptyCount: number;
  options: OptionStat[];
  unknownOptions: OptionStat[];
};

export type RatingQuestionAnalytics = {
  blockId: string;
  type: 'rating';
  label: string;
  maxRating: number;
  answeredCount: number;
  emptyCount: number;
  average: number | null;
  distribution: Array<{ score: number; count: number; percentage: number }>;
};

export type QuestionAnalytics = InputQuestionAnalytics | ChoiceQuestionAnalytics | RatingQuestionAnalytics;

export type SurveyResponseAnalytics = {
  responseCount: number;
  questions: QuestionAnalytics[];
};

function percentage(count: number, total: number) {
  if (total <= 0 || count <= 0) {
    return 0;
  }

  return Math.round((count / total) * 100);
}

function normalizeAnswerValues(value: SurveyResponseValue | undefined) {
  const rawValues = Array.isArray(value) ? value : value === undefined ? [] : [value];
  const values = rawValues
    .map((item) => item.trim())
    .filter(Boolean);

  return [...new Set(values)];
}

function summarizeInput(block: InputBlock | TextareaBlock, responses: SurveyResponseRecord[]): InputQuestionAnalytics {
  const answers = responses
    .map((response) => response.answers[block.id])
    .map((value) => (typeof value === 'string' ? value.trim() : Array.isArray(value) ? value.join('、').trim() : ''))
    .filter(Boolean);

  return {
    blockId: block.id,
    type: block.type,
    label: getBlockDisplayText(block),
    answerCount: answers.length,
    emptyCount: Math.max(0, responses.length - answers.length),
    answers
  };
}

function summarizeRating(block: RatingBlock, responses: SurveyResponseRecord[]): RatingQuestionAnalytics {
  const maxRating = block.maxRating ?? DEFAULT_MAX_RATING;
  const counts = Array<number>(maxRating).fill(0);
  let answeredCount = 0;
  let total = 0;

  for (const response of responses) {
    const score = parseRating(response.answers[block.id], maxRating);
    if (score === null) continue;
    counts[score - 1] += 1;
    answeredCount += 1;
    total += score;
  }

  return {
    blockId: block.id,
    type: block.type,
    label: getBlockDisplayText(block),
    maxRating,
    answeredCount,
    emptyCount: responses.length - answeredCount,
    average: answeredCount ? total / answeredCount : null,
    distribution: counts.map((count, index) => ({
      score: index + 1,
      count,
      percentage: percentage(count, answeredCount)
    }))
  };
}

function summarizeChoice(
  block: SingleChoiceBlock | MultiChoiceBlock | SelectBlock,
  responses: SurveyResponseRecord[]
): ChoiceQuestionAnalytics {
  const optionLabels = block.options.map((option) => option.text);
  const optionLabelSet = new Set(optionLabels);
  const counts = new Map(optionLabels.map((label) => [label, 0]));
  const unknownCounts = new Map<string, number>();
  let answeredCount = 0;

  for (const response of responses) {
    const values = normalizeAnswerValues(response.answers[block.id]);

    if (!values.length) {
      continue;
    }

    answeredCount += 1;

    for (const value of values) {
      if (optionLabelSet.has(value)) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
        continue;
      }

      unknownCounts.set(value, (unknownCounts.get(value) ?? 0) + 1);
    }
  }

  return {
    blockId: block.id,
    type: block.type,
    label: block.label,
    answeredCount,
    emptyCount: Math.max(0, responses.length - answeredCount),
    options: optionLabels.map((label) => {
      const count = counts.get(label) ?? 0;
      return {
        label,
        count,
        percentage: percentage(count, responses.length)
      };
    }),
    unknownOptions: [...unknownCounts.entries()].map(([label, count]) => ({
      label,
      count,
      percentage: percentage(count, responses.length)
    }))
  };
}

export function buildSurveyResponseAnalytics(
  document: SurveyDocument,
  responses: SurveyResponseRecord[]
): SurveyResponseAnalytics {
  return {
    responseCount: responses.length,
    questions: document.blocks.flatMap((block): QuestionAnalytics[] => {
      const kind = getAnswerKind(block);

      if (kind === 'text' && (block.type === 'input' || block.type === 'textarea')) {
        return [summarizeInput(block, responses)];
      }

      if (kind === 'rating' && block.type === 'rating') {
        return [summarizeRating(block, responses)];
      }

      return kind !== 'none' && 'options' in block ? [summarizeChoice(block, responses)] : [];
    })
  };
}

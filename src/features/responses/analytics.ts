import { DEFAULT_MAX_RATING, getAnswerKind, getBlockDisplayText } from '@/features/block-library/definitions';
import type { SurveyResponseRecord, SurveyResponseValue } from '@/features/persistence/contracts';
import { parseDateAnswer, parseNpsScore, parseNumberAnswer, parseRating } from '@/features/responses/validation';
import type {
  DateBlock,
  InputBlock,
  MultiChoiceBlock,
  NpsBlock,
  NumberBlock,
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

export type DateQuestionAnalytics = Omit<InputQuestionAnalytics, 'type'> & { type: 'date' };

export type NumberQuestionAnalytics = {
  blockId: string;
  type: 'number';
  label: string;
  answeredCount: number;
  emptyCount: number;
  average: number | null;
  min: number | null;
  max: number | null;
  values: number[];
};

type NpsGroup = { count: number; percentage: number };

export type NpsQuestionAnalytics = Omit<RatingQuestionAnalytics, 'type' | 'maxRating'> & {
  type: 'nps';
  npsScore: number | null;
  detractors: NpsGroup;
  passives: NpsGroup;
  promoters: NpsGroup;
};

export type QuestionAnalytics =
  | InputQuestionAnalytics | ChoiceQuestionAnalytics | RatingQuestionAnalytics
  | DateQuestionAnalytics | NumberQuestionAnalytics | NpsQuestionAnalytics;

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

function summarizeDate(block: DateBlock, responses: SurveyResponseRecord[]): DateQuestionAnalytics {
  const answers = responses.map((response) => parseDateAnswer(response.answers[block.id])).filter((date) => date !== null);
  return {
    blockId: block.id, type: block.type, label: block.label,
    answerCount: answers.length, emptyCount: responses.length - answers.length, answers
  };
}

function summarizeNumber(block: NumberBlock, responses: SurveyResponseRecord[]): NumberQuestionAnalytics {
  const values: number[] = [];
  let average = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const response of responses) {
    const value = parseNumberAnswer(response.answers[block.id], block);
    if (value === null) continue;
    values.push(value);
    // Weight each term separately so even two very large finite answers have a finite mean.
    average = average * ((values.length - 1) / values.length) + value / values.length;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return {
    blockId: block.id,
    type: block.type,
    label: block.label,
    answeredCount: values.length,
    emptyCount: responses.length - values.length,
    average: values.length ? average : null,
    min: values.length ? min : null,
    max: values.length ? max : null,
    values
  };
}

function summarizeScores(block: RatingBlock | NpsBlock, responses: SurveyResponseRecord[]): RatingQuestionAnalytics | NpsQuestionAnalytics {
  const minimum = block.type === 'nps' ? 0 : 1;
  const maximum = block.type === 'nps' ? 10 : block.maxRating ?? DEFAULT_MAX_RATING;
  const counts = Array<number>(maximum - minimum + 1).fill(0);
  let answeredCount = 0;
  let total = 0;

  for (const response of responses) {
    const value = response.answers[block.id];
    const score = block.type === 'nps' ? parseNpsScore(value) : parseRating(value, maximum);
    if (score === null) continue;
    counts[score - minimum] += 1;
    answeredCount += 1;
    total += score;
  }

  const stats = {
    blockId: block.id,
    label: getBlockDisplayText(block),
    answeredCount,
    emptyCount: responses.length - answeredCount,
    average: answeredCount ? total / answeredCount : null,
    distribution: counts.map((count, index) => ({
      score: index + minimum,
      count,
      percentage: percentage(count, answeredCount)
    }))
  };
  if (block.type === 'rating') return { ...stats, type: 'rating', maxRating: maximum };

  const promoters = counts[9] + counts[10];
  const passives = counts[7] + counts[8];
  const detractors = answeredCount - promoters - passives;
  const group = (count: number) => ({ count, percentage: percentage(count, answeredCount) });
  return {
    ...stats,
    type: 'nps',
    npsScore: answeredCount ? Math.round(((promoters - detractors) / answeredCount) * 100) : null,
    detractors: group(detractors),
    passives: group(passives),
    promoters: group(promoters)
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

      if (block.type === 'rating' || block.type === 'nps') return [summarizeScores(block, responses)];
      if (block.type === 'date') return [summarizeDate(block, responses)];
      if (block.type === 'number') return [summarizeNumber(block, responses)];

      return kind !== 'none' && 'options' in block ? [summarizeChoice(block, responses)] : [];
    })
  };
}

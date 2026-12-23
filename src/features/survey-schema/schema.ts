import { z } from 'zod';
import { DEFAULT_MAX_RATING, MAX_RATING_STARS, MIN_RATING_STARS } from '@/features/block-library/definitions';

export const choiceOptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1)
});

export const titleBlockSchema = z.object({
  id: z.string().min(1),
  type: z.literal('title'),
  label: z.string().min(1),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  align: z.enum(['left', 'center', 'right']).optional()
});

export const paragraphBlockSchema = z.object({
  id: z.string().min(1),
  type: z.literal('paragraph'),
  content: z.string().min(1),
  align: z.enum(['left', 'center', 'right']).optional()
});

export const visibilityConditionSchema = z.object({
  blockId: z.string().min(1),
  operator: z.enum(['equals', 'notEquals', 'includes']),
  value: z.string().min(1)
});

const questionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  required: z.boolean().optional(),
  visibleWhen: visibilityConditionSchema.optional()
});

export const inputBlockSchema = questionSchema.extend({
  type: z.literal('input'),
  placeholder: z.string().optional()
});

export const textareaBlockSchema = inputBlockSchema.extend({
  type: z.literal('textarea')
});

export const maxRatingSchema = z.number().int().min(MIN_RATING_STARS).max(MAX_RATING_STARS);

export const ratingBlockSchema = questionSchema.extend({
  type: z.literal('rating'),
  maxRating: maxRatingSchema.optional().transform((value): number | undefined => value ?? DEFAULT_MAX_RATING)
});

export const singleChoiceBlockSchema = questionSchema.extend({
  type: z.literal('singleChoice'),
  options: z.array(choiceOptionSchema).min(1)
});

export const multiChoiceBlockSchema = singleChoiceBlockSchema.extend({
  type: z.literal('multiChoice')
});

export const selectBlockSchema = singleChoiceBlockSchema.extend({
  type: z.literal('select'),
  placeholder: z.string().optional()
});

export const dateBlockSchema = inputBlockSchema.extend({ type: z.literal('date') });

export const numberBlockSchema = inputBlockSchema.extend({
  type: z.literal('number'),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  unit: z.string().optional()
});

export const npsBlockSchema = questionSchema.extend({
  type: z.literal('nps'),
  minLabel: z.string().optional(),
  maxLabel: z.string().optional()
});

export const surveyBlockSchema = z.discriminatedUnion('type', [
  titleBlockSchema,
  paragraphBlockSchema,
  inputBlockSchema,
  textareaBlockSchema,
  singleChoiceBlockSchema,
  multiChoiceBlockSchema,
  selectBlockSchema,
  ratingBlockSchema,
  dateBlockSchema,
  numberBlockSchema,
  npsBlockSchema
]);

const surveyDocumentObjectSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  blocks: z.array(surveyBlockSchema),
  settings: z.object({
    submitLabel: z.string().min(1),
    theme: z.literal('light').optional()
  }),
  meta: z.object({
    version: z.number().int().positive(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1)
  })
});

function normalizeLegacyBlocks(input: unknown) {
  if (!input || typeof input !== 'object' || !('blocks' in input)) {
    return input;
  }

  const maybeDocument = input as { blocks?: unknown };

  if (!Array.isArray(maybeDocument.blocks)) {
    return input;
  }

  return {
    ...input,
    blocks: maybeDocument.blocks.map((block) => {
      if (
        block &&
        typeof block === 'object' &&
        'type' in block &&
        (block as { type?: unknown }).type === 'title' &&
        'level' in block &&
        (block as { level?: unknown }).level === 'p'
      ) {
        const legacyBlock = block as {
          id?: unknown;
          label?: unknown;
          align?: unknown;
        };

        return {
          id: typeof legacyBlock.id === 'string' ? legacyBlock.id : '',
          type: 'paragraph',
          content: typeof legacyBlock.label === 'string' && legacyBlock.label.trim() ? legacyBlock.label : '正文段落',
          align: legacyBlock.align
        };
      }

      return block;
    })
  };
}

export const surveyDocumentSchema = z.preprocess(normalizeLegacyBlocks, surveyDocumentObjectSchema);

export type ChoiceOption = z.infer<typeof choiceOptionSchema>;
export type VisibilityCondition = z.infer<typeof visibilityConditionSchema>;
export type DateBlock = z.infer<typeof dateBlockSchema>;
export type NumberBlock = z.infer<typeof numberBlockSchema>;
export type NpsBlock = z.infer<typeof npsBlockSchema>;
export type TitleBlock = z.infer<typeof titleBlockSchema>;
export type ParagraphBlock = z.infer<typeof paragraphBlockSchema>;
export type InputBlock = z.infer<typeof inputBlockSchema>;
export type TextareaBlock = z.infer<typeof textareaBlockSchema>;
export type RatingBlock = z.infer<typeof ratingBlockSchema>;
export type SelectBlock = z.infer<typeof selectBlockSchema>;
export type SingleChoiceBlock = z.infer<typeof singleChoiceBlockSchema>;
export type MultiChoiceBlock = z.infer<typeof multiChoiceBlockSchema>;
export type SurveyDocument = z.infer<typeof surveyDocumentSchema>;
export type SurveyBlock = z.infer<typeof surveyBlockSchema>;
export type SurveyBlockType = SurveyBlock['type'];

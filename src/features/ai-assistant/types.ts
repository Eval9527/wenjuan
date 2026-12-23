import { z } from 'zod';
import { surveyOperationSchema } from '@/features/editor-core/operations';
import { surveyDocumentSchema } from '@/features/survey-schema/schema';

// AI suggestions use the editor's own operation vocabulary; there is no separate AI format.
export const changeOperationSchema = surveyOperationSchema;

export const aiDraftChangeSetSchema = z.object({
  id: z.string().min(1),
  basedOnVersion: z.number().int().positive(),
  userIntent: z.string().min(1),
  summary: z.string().min(1),
  operations: z.array(changeOperationSchema).min(1),
  nextDocument: surveyDocumentSchema,
  source: z.enum(['ai', 'builtin']).optional(),
  notice: z.string().min(1).optional(),
  modelAlias: z.string().min(1).optional(),
  timedOutModels: z.array(z.string().min(1)).optional(),
  // Tool calls the model made that could not be turned into a valid operation.
  rejectedCount: z.number().int().nonnegative().optional()
});

export const aiConversationTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1)
});

export const aiReferencedBlockSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1)
});

export type AiReferencedBlock = z.infer<typeof aiReferencedBlockSchema>;

export type AiConversationTurn = z.infer<typeof aiConversationTurnSchema>;
export type ChangeOperation = z.infer<typeof changeOperationSchema>;
export type AiDraftChangeSet = z.infer<typeof aiDraftChangeSetSchema>;

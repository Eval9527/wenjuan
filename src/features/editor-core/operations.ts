import { z } from 'zod';
import { surveyBlockSchema, type SurveyBlock, type SurveyDocument } from '@/features/survey-schema/schema';

// The single vocabulary for changing a survey. Manual edits and AI suggestions both
// produce these operations, and applying them is the only way a document changes.
//
// Positions are expressed as "after block X" because that stays meaningful while a
// batch is applied in order: `afterBlockId: null` means first, omitted means last.
const positionSchema = z.string().min(1).nullable().optional();

export const surveyOperationSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('addBlock'),
    block: surveyBlockSchema,
    afterBlockId: positionSchema
  }),
  z.object({
    type: z.literal('removeBlock'),
    blockId: z.string().min(1)
  }),
  z.object({
    type: z.literal('moveBlock'),
    blockId: z.string().min(1),
    afterBlockId: positionSchema
  }),
  z.object({
    type: z.literal('updateBlock'),
    blockId: z.string().min(1),
    // A null value removes an optional field.
    changes: z.record(z.string(), z.unknown())
  }),
  z.object({
    type: z.literal('updateSurvey'),
    changes: z.object({
      title: z.string().optional(),
      description: z.string().nullable().optional(),
      submitLabel: z.string().optional()
    })
  })
]);

export type SurveyOperation = z.infer<typeof surveyOperationSchema>;

export type OperationResult =
  | { ok: true; document: SurveyDocument }
  | { ok: false; error: string };

export type OperationBatchResult =
  | { ok: true; document: SurveyDocument }
  | { ok: false; error: string; failedIndex: number };

function fail(error: string): OperationResult {
  return { ok: false, error };
}

function insertAfter(blocks: SurveyBlock[], block: SurveyBlock, afterBlockId: string | null | undefined) {
  if (afterBlockId === undefined) {
    return [...blocks, block];
  }

  if (afterBlockId === null) {
    return [block, ...blocks];
  }

  const anchorIndex = blocks.findIndex((item) => item.id === afterBlockId);
  if (anchorIndex === -1) {
    return null;
  }

  return [...blocks.slice(0, anchorIndex + 1), block, ...blocks.slice(anchorIndex + 1)];
}

// Operations guarantee structure (ids, field names, value types). Empty text is
// tolerated because a person may clear a field while typing; completeness is checked
// by surveyDocumentSchema where a document crosses a boundary (saving, AI output).
function hasValidStructure(block: unknown): block is SurveyBlock {
  const parsed = surveyBlockSchema.safeParse(block);

  return parsed.success || parsed.error.issues.every((issue) => issue.code === 'too_small' && issue.type === 'string');
}

function updateBlock(block: SurveyBlock, changes: Record<string, unknown>): SurveyBlock | string {
  if ('id' in changes || 'type' in changes) {
    return '不能修改题目的 id 或类型';
  }

  const allowedFields = new Set(
    Object.keys(surveyBlockSchema.optionsMap.get(block.type)?.shape ?? {})
  );
  const unknownField = Object.keys(changes).find((field) => !allowedFields.has(field));
  if (unknownField) {
    return `「${block.type}」题型没有字段 ${unknownField}`;
  }

  const next: Record<string, unknown> = { ...block };
  for (const [field, value] of Object.entries(changes)) {
    if (value === null || value === undefined) {
      delete next[field];
    } else {
      next[field] = value;
    }
  }

  return hasValidStructure(next) ? next : '修改后的题目不符合题型结构';
}

export function applyOperation(document: SurveyDocument, operation: SurveyOperation): OperationResult {
  switch (operation.type) {
    case 'addBlock': {
      if (document.blocks.some((block) => block.id === operation.block.id)) {
        return fail(`题目 ${operation.block.id} 已存在`);
      }

      if (!hasValidStructure(operation.block)) {
        return fail('新增的题目不符合题型结构');
      }

      const blocks = insertAfter(document.blocks, operation.block, operation.afterBlockId);
      return blocks ? { ok: true, document: { ...document, blocks } } : fail(`找不到题目 ${operation.afterBlockId}`);
    }
    case 'removeBlock': {
      if (!document.blocks.some((block) => block.id === operation.blockId)) {
        return fail(`找不到题目 ${operation.blockId}`);
      }

      return {
        ok: true,
        document: { ...document, blocks: document.blocks.filter((block) => block.id !== operation.blockId) }
      };
    }
    case 'moveBlock': {
      const block = document.blocks.find((item) => item.id === operation.blockId);
      if (!block) {
        return fail(`找不到题目 ${operation.blockId}`);
      }

      if (operation.afterBlockId === operation.blockId) {
        return fail('题目不能移动到自己后面');
      }

      const blocks = insertAfter(
        document.blocks.filter((item) => item.id !== operation.blockId),
        block,
        operation.afterBlockId
      );
      if (!blocks) {
        return fail(`找不到题目 ${operation.afterBlockId}`);
      }

      const unchanged = blocks.every((item, index) => item === document.blocks[index]);
      return { ok: true, document: unchanged ? document : { ...document, blocks } };
    }
    case 'updateBlock': {
      const index = document.blocks.findIndex((block) => block.id === operation.blockId);
      if (index === -1) {
        return fail(`找不到题目 ${operation.blockId}`);
      }

      const updated = updateBlock(document.blocks[index], operation.changes);
      if (typeof updated === 'string') {
        return fail(updated);
      }

      const blocks = [...document.blocks];
      blocks[index] = updated;
      return { ok: true, document: { ...document, blocks } };
    }
    case 'updateSurvey': {
      const { title, description, submitLabel } = operation.changes;
      const next: SurveyDocument = { ...document };

      if (title !== undefined) {
        next.title = title;
      }

      if (description === null) {
        delete next.description;
      } else if (description !== undefined) {
        next.description = description;
      }

      if (submitLabel !== undefined) {
        next.settings = { ...document.settings, submitLabel };
      }

      return { ok: true, document: next };
    }
    default:
      return operation satisfies never;
  }
}

// Applies a batch in order. A batch is atomic: if one operation fails the caller
// gets the failing index and the original document is left untouched.
export function applyOperations(document: SurveyDocument, operations: SurveyOperation[]): OperationBatchResult {
  let current = document;

  for (const [index, operation] of operations.entries()) {
    const result = applyOperation(current, operation);
    if (!result.ok) {
      return { ok: false, error: result.error, failedIndex: index };
    }
    current = result.document;
  }

  return { ok: true, document: current };
}

export type OperationSelectionStatus = 'applied' | 'skipped' | 'blocked';

// Applies the operations a reviewer kept. An operation that depended on a skipped
// one (for example "insert after" a block that was never added) is `blocked`
// rather than failing the whole batch.
export function applySelectedOperations(
  document: SurveyDocument,
  operations: SurveyOperation[],
  isSelected: (index: number) => boolean
) {
  let current = document;
  const applied: SurveyOperation[] = [];
  const statuses = operations.map((operation, index): OperationSelectionStatus => {
    if (!isSelected(index)) {
      return 'skipped';
    }

    const result = applyOperation(current, operation);
    if (!result.ok) {
      return 'blocked';
    }

    current = result.document;
    applied.push(operation);
    return 'applied';
  });

  return { document: current, statuses, applied };
}

function valuesEqual(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function diffFields(current: Record<string, unknown>, next: Record<string, unknown>, skip: string[] = []) {
  const changes: Record<string, unknown> = {};

  for (const field of new Set([...Object.keys(current), ...Object.keys(next)])) {
    if (!skip.includes(field) && !valuesEqual(current[field], next[field])) {
      changes[field] = next[field] ?? null;
    }
  }

  return changes;
}

// Ids of the kept blocks that can stay where they are: the longest run that is
// already in the target order. Everything else needs a move.
function findStableBlockIds(currentOrder: string[], targetOrder: string[]) {
  const targetIndex = new Map(targetOrder.map((id, index) => [id, index]));
  const sequence = currentOrder.map((id) => targetIndex.get(id) as number);
  const lengths = sequence.map(() => 1);
  const previous = sequence.map(() => -1);
  let best = -1;

  for (let i = 0; i < sequence.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      if (sequence[j] < sequence[i] && lengths[j] + 1 > lengths[i]) {
        lengths[i] = lengths[j] + 1;
        previous[i] = j;
      }
    }

    if (best === -1 || lengths[i] > lengths[best]) {
      best = i;
    }
  }

  const stable = new Set<string>();
  for (let i = best; i !== -1; i = previous[i]) {
    stable.add(currentOrder[i]);
  }

  return stable;
}

// Describes how to turn `current` into `target` as operations. Applying the result
// to `current` reproduces `target` (ignoring meta), with as few moves as possible.
export function diffSurveyDocuments(current: SurveyDocument, target: SurveyDocument): SurveyOperation[] {
  const operations: SurveyOperation[] = [];
  const surveyChanges = diffFields(
    { title: current.title, description: current.description, submitLabel: current.settings.submitLabel },
    { title: target.title, description: target.description, submitLabel: target.settings.submitLabel }
  );

  if (Object.keys(surveyChanges).length > 0) {
    operations.push({ type: 'updateSurvey', changes: surveyChanges });
  }

  // A block cannot change type in place, so a type change is a removal plus an addition.
  const currentById = new Map(current.blocks.map((block) => [block.id, block]));
  const targetById = new Map(target.blocks.map((block) => [block.id, block]));
  const isKept = (id: string) => currentById.get(id)?.type === targetById.get(id)?.type;

  for (const block of current.blocks) {
    if (!isKept(block.id)) {
      operations.push({ type: 'removeBlock', blockId: block.id });
    }
  }

  const stable = findStableBlockIds(
    current.blocks.map((block) => block.id).filter(isKept),
    target.blocks.map((block) => block.id).filter(isKept)
  );

  for (const [index, block] of target.blocks.entries()) {
    const afterBlockId = index === 0 ? null : target.blocks[index - 1].id;

    if (!isKept(block.id)) {
      operations.push({ type: 'addBlock', block, afterBlockId });
      continue;
    }

    if (!stable.has(block.id)) {
      operations.push({ type: 'moveBlock', blockId: block.id, afterBlockId });
    }

    const changes = diffFields(currentById.get(block.id) as SurveyBlock, block, ['id', 'type']);
    if (Object.keys(changes).length > 0) {
      operations.push({ type: 'updateBlock', blockId: block.id, changes });
    }
  }

  return operations;
}

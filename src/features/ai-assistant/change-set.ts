import { applyOperations, diffSurveyDocuments, type SurveyOperation } from '@/features/editor-core/operations';
import type { SurveyDocument } from '@/features/survey-schema/schema';

// Turns a proposed document into the operations that produce it. The preview
// document is derived by applying those operations, so what the user reviews is
// exactly what "apply" will do in the editor.
export function buildChangeSetFromTarget({
  prompt,
  currentDocument,
  targetDocument,
  summary
}: {
  prompt: string;
  currentDocument: SurveyDocument;
  targetDocument: SurveyDocument;
  summary?: string;
}) {
  const operations = diffSurveyDocuments(currentDocument, targetDocument);
  const applied = applyOperations(currentDocument, operations);

  if (!applied.ok) {
    throw new Error(`Change set operation ${applied.failedIndex} cannot be applied: ${applied.error}`);
  }

  return {
    id: `change-${crypto.randomUUID()}`,
    basedOnVersion: currentDocument.meta.version,
    userIntent: prompt,
    summary: summary?.trim() || summarizeOperations(operations),
    operations,
    nextDocument: {
      ...applied.document,
      meta: {
        ...currentDocument.meta,
        version: currentDocument.meta.version + 1,
        updatedAt: new Date().toISOString()
      }
    }
  };
}

export function summarizeOperations(operations: SurveyOperation[]) {
  const count = (type: SurveyOperation['type']) => operations.filter((operation) => operation.type === type).length;
  const segments = [
    count('addBlock') ? `新增 ${count('addBlock')} 个题目` : '',
    count('updateBlock') ? `修改 ${count('updateBlock')} 个题目` : '',
    count('moveBlock') ? `调整 ${count('moveBlock')} 个题目顺序` : '',
    count('removeBlock') ? `删除 ${count('removeBlock')} 个题目` : '',
    count('updateSurvey') ? '更新问卷设置' : ''
  ].filter(Boolean);

  return segments.length ? segments.join('，') : 'AI 生成修改建议';
}

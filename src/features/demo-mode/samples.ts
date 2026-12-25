import { getAnswerKind } from '@/features/block-library/definitions';
import { getDemoModeConfig } from '@/features/demo-mode/config';
import type { SurveyResponseRecord, SurveyResponseValue } from '@/features/persistence/contracts';
import {
  deleteSurveyResponses,
  insertSeedSurveyResponses,
  listSurveyDrafts,
  publishSurveyDraft,
  saveSurveyDraft
} from '@/features/persistence/repository';
import type { SurveyDocument } from '@/features/survey-schema/schema';
import { createSurveyFromTemplate, type SurveyTemplateKey } from '@/features/survey-schema/templates';

// Sample surveys belong to no visitor: everyone on the demo site can read, fill and
// copy them, nobody can edit them. Visitor ids always start with `vis_`, so this
// owner value cannot collide with a real visitor.
export const DEMO_SAMPLE_OWNER_ID = 'demo:samples';

const ROLLING_RESPONSE_LIMIT = 30;
const HOUR_MS = 60 * 60 * 1000;

type DemoSampleState =
  // Published and open; old responses roll off so anyone can always submit.
  | { kind: 'collecting'; seedResponses: number }
  // Published and already at the demo response limit, so the fill page is closed.
  | { kind: 'full' }
  | { kind: 'draft' };

export type DemoSampleDefinition = {
  surveyId: string;
  template: SurveyTemplateKey;
  state: DemoSampleState;
};

export const demoSampleCatalog: readonly DemoSampleDefinition[] = [
  { surveyId: 'wj-sample01', template: 'event-signup', state: { kind: 'collecting', seedResponses: 18 } },
  { surveyId: 'wj-sample02', template: 'satisfaction', state: { kind: 'full' } },
  { surveyId: 'wj-sample03', template: 'worker-sleep', state: { kind: 'collecting', seedResponses: 3 } },
  { surveyId: 'wj-sample04', template: 'lead-collection', state: { kind: 'draft' } }
];

export function isDemoSampleOwner(ownerVisitorId: string | null | undefined) {
  return ownerVisitorId === DEMO_SAMPLE_OWNER_ID;
}

function getRollingResponseLimit() {
  return Math.max(1, Math.min(ROLLING_RESPONSE_LIMIT, getDemoModeConfig().maxResponsesPerSurvey - 1));
}

export function getRollingSampleResponseLimit(surveyId: string): number | null {
  const sample = demoSampleCatalog.find((item) => item.surveyId === surveyId);
  return getDemoModeConfig().enabled && sample?.state.kind === 'collecting' ? getRollingResponseLimit() : null;
}

// Small deterministic generator so seeded answers are stable across deployments.
function createRandom(seed: number) {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSeedAnswers(document: SurveyDocument, index: number) {
  const random = createRandom(index * 7919 + document.blocks.length);
  const answers: Record<string, SurveyResponseValue> = {};

  for (const block of document.blocks) {
    const kind = getAnswerKind(block);
    const options = 'options' in block ? block.options : [];

    if (kind === 'text') {
      answers[block.id] = `示例答复 ${index + 1}`;
    } else if (kind === 'single') {
      // Squaring skews picks toward the first options so the charts are not flat.
      answers[block.id] = options[Math.floor(random() ** 2 * options.length)].text;
    } else if (kind === 'multiple') {
      const picked = options.filter(() => random() < 0.45).map((option) => option.text);
      answers[block.id] = picked.length ? picked : [options[0].text];
    }
  }

  return answers;
}

function buildSeedResponses(sample: DemoSampleDefinition, document: SurveyDocument, count: number, now: Date) {
  // Full samples finished collecting a few days ago; open ones have recent activity.
  const newestAgeMs = sample.state.kind === 'full' ? 72 * HOUR_MS : 2 * HOUR_MS;
  const stepMs = sample.state.kind === 'full' ? 6 * HOUR_MS : 5 * HOUR_MS;

  return Array.from({ length: count }, (_, index) => ({
    id: `resp-${sample.surveyId}-${String(index + 1).padStart(3, '0')}`,
    answers: buildSeedAnswers(document, index),
    submittedAt: new Date(now.getTime() - newestAgeMs - (count - 1 - index) * stepMs).toISOString()
  }));
}

async function seedSample(sample: DemoSampleDefinition, now: Date) {
  const document = createSurveyFromTemplate({ id: sample.surveyId, template: sample.template });

  await saveSurveyDraft({
    surveyId: sample.surveyId,
    version: document.meta.version,
    document,
    ownerVisitorId: DEMO_SAMPLE_OWNER_ID
  });

  if (sample.state.kind === 'draft') {
    return;
  }

  const published = await publishSurveyDraft(sample.surveyId);
  const count =
    sample.state.kind === 'full'
      ? getDemoModeConfig().maxResponsesPerSurvey
      : Math.min(sample.state.seedResponses, getRollingResponseLimit());

  await insertSeedSurveyResponses(
    sample.surveyId,
    published.version,
    buildSeedResponses(sample, published.document, count, now)
  );
}

let samplesReady: Promise<void> | null = null;

// Creates any missing sample survey. Existing ones are left alone so collected
// responses survive deployments; a wiped or replaced database is re-seeded.
export async function ensureDemoSamples(now = new Date()) {
  if (!getDemoModeConfig().enabled) {
    return;
  }

  samplesReady ??= (async () => {
    const existing = new Set(
      (await listSurveyDrafts({ ownerVisitorId: DEMO_SAMPLE_OWNER_ID })).map((survey) => survey.surveyId)
    );

    for (const sample of demoSampleCatalog) {
      if (!existing.has(sample.surveyId)) {
        await seedSample(sample, now);
      }
    }
  })();

  try {
    await samplesReady;
  } catch (error) {
    samplesReady = null;
    throw error;
  }
}

export function resetDemoSamplesForTests() {
  samplesReady = null;
}

// Keeps an open sample below the response limit by dropping its oldest responses.
export async function trimRollingSampleResponses(surveyId: string, responses: SurveyResponseRecord[]) {
  const limit = getRollingSampleResponseLimit(surveyId);
  if (limit === null) {
    return responses.length;
  }

  // listSurveyResponses returns newest first.
  const overflow = responses.slice(limit);
  await deleteSurveyResponses(overflow.map((response) => response.id));

  return responses.length - overflow.length;
}

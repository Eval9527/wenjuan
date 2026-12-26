'use client';

import Link from 'next/link';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useContext, useState } from 'react';
import type { SurveyTemplateKey } from '@/features/survey-schema/templates';

function createClientShortSurveyId() {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  return `wj-${random.slice(0, 8)}`;
}

// Lazy creation: allocate a short client-side ID and jump straight into the editor
// without writing an empty draft to the database before the user edits or saves.
export function buildLazyEditorHref(template?: SurveyTemplateKey, prompt = ''): string {
  const surveyId = createClientShortSurveyId();
  const editor = `/editor/${encodeURIComponent(surveyId)}`;
  if (prompt) {
    return `${editor}?aiPrompt=${encodeURIComponent(prompt)}`;
  }
  if (template) {
    return `${editor}?template=${encodeURIComponent(template)}`;
  }
  return editor;
}

export function HomeTemplateLinks({
  templates
}: {
  templates: Array<{ key: SurveyTemplateKey; title: string }>;
}) {
  const [loadingHref, setLoadingHref] = useState<string | null>(null);
  const router = useContext(AppRouterContext);

  return (
    <>
      {templates.map((template) => {
        const href = `/new?template=${template.key}`;
        const loading = loadingHref === href;

        return (
          <Link
            aria-busy={loading}
            className="home-template-pill"
            href={href}
            key={template.key}
            prefetch={false}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              if (router) event.preventDefault();
              if (loadingHref) return;
              setLoadingHref(href);
              if (router) router.push(buildLazyEditorHref(template.key));
            }}
          >
            {loading ? <span aria-hidden="true" className="home-loading-dot" /> : null}
            {loading ? '正在创建...' : template.title}
          </Link>
        );
      })}
    </>
  );
}

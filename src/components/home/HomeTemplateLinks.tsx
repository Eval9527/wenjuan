'use client';

import Link from 'next/link';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useContext, useState } from 'react';
import type { SurveyTemplateKey } from '@/features/survey-schema/templates';

export async function createSurveyFromHome(template: SurveyTemplateKey, prompt = ''): Promise<string> {
  try {
    const response = await fetch('/api/surveys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(prompt ? {} : { template })
    });
    if (!response.ok) throw new Error('Survey creation failed');
    const { surveyId } = await response.json();
    if (typeof surveyId !== 'string' || !surveyId) throw new Error('Missing survey ID');

    const editor = `/editor/${encodeURIComponent(surveyId)}`;
    return prompt ? `${editor}?aiPrompt=${encodeURIComponent(prompt)}` : editor;
  } catch {
    // The server-rendered creation page handles quota and database errors.
    const params = new URLSearchParams();
    if (prompt) params.set('prompt', prompt);
    params.set('template', template);
    return `/new?${params}`;
  }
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
            onClick={async (event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              if (router) event.preventDefault();
              if (loadingHref) return;
              setLoadingHref(href);
              if (router) router.push(await createSurveyFromHome(template.key));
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

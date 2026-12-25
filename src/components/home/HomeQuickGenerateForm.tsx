'use client';

import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { type FormEvent, type KeyboardEvent, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useShortcutModifier } from '@/hooks/useShortcutModifier';
import { surveyTemplateCatalog, type SurveyTemplateKey } from '@/features/survey-schema/templates';
import { createSurveyFromHome } from './HomeTemplateLinks';

const PLACEHOLDER_ROTATION_MS = 3200;
const HOME_PLACEHOLDER_ORDER: SurveyTemplateKey[] = [
  'worker-sleep',
  'event-signup',
  'satisfaction',
  'lead-collection'
];

const QUICK_PROMPT_SUGGESTIONS = [
  '员工满意度调研',
  '活动报名签到',
  '产品体验回访'
] as const;

export function HomeQuickGenerateForm() {
  const templates = useMemo(
    () =>
      HOME_PLACEHOLDER_ORDER.map((templateKey) =>
        surveyTemplateCatalog.find((template) => template.key === templateKey)
      ).filter((template): template is (typeof surveyTemplateCatalog)[number] => Boolean(template)),
    []
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [prompt, setPrompt] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const router = useContext(AppRouterContext);
  const shortcutModifier = useShortcutModifier();
  const activeTemplate = templates[activeIndex % templates.length] ?? surveyTemplateCatalog[0];

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % templates.length);
    }, PLACEHOLDER_ROTATION_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [templates.length]);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) {
      return;
    }

    element.style.height = 'auto';
    element.style.height = `${Math.min(Math.max(element.scrollHeight, 72), 160)}px`;
  }, [prompt]);

  function handleSuggestionClick(suggestion: string) {
    if (isSubmitting) {
      return;
    }

    setPrompt(suggestion);
    textareaRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !isSubmitting) {
      event.preventDefault();
      if (formRef.current?.requestSubmit) {
        formRef.current.requestSubmit();
      } else {
        setIsSubmitting(true);
        formRef.current?.submit();
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (isSubmitting) {
      event.preventDefault();
      return;
    }
    setIsSubmitting(true);

    if (!router) {
      return;
    }

    event.preventDefault();
    router.push(await createSurveyFromHome(activeTemplate.key, prompt.trim()));
  }

  return (
    <form
      action="/new"
      className="flex flex-col rounded-2xl border border-black/10 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.06)] transition-all duration-200 focus-within:border-[#4f46e5]/50 focus-within:ring-4 focus-within:ring-[#4f46e5]/10 hover:border-black/15"
      method="get"
      onSubmit={handleSubmit}
      ref={formRef}
    >
      <div className="flex items-start gap-3 px-4 pt-4 pb-2 md:px-5">
        <span aria-hidden="true" className="mt-1 shrink-0 text-[#4f46e5]">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
          </svg>
        </span>
        <textarea
          aria-label="问卷生成需求"
          className="min-h-[72px] w-full resize-none bg-transparent text-[16px] leading-relaxed text-[#141413] outline-none placeholder:text-[#9c9a92] disabled:opacity-60"
          disabled={isSubmitting}
          name="prompt"
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={activeTemplate.homePlaceholder}
          ref={textareaRef}
          rows={2}
          value={prompt}
        />
      </div>

      <input name="template" type="hidden" value={activeTemplate.key} />

      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-b-2xl border-t border-black/[0.06] bg-[#faf9f7]/70 px-3.5 py-2.5 md:px-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_PROMPT_SUGGESTIONS.map((suggestion) => (
            <button
              className="rounded-lg border border-black/[0.07] bg-white px-2.5 py-1 text-[12px] font-medium text-[#57534e] transition-colors hover:border-[#4f46e5]/30 hover:bg-[#eef2ff]/60 hover:text-[#141413] disabled:opacity-50"
              disabled={isSubmitting}
              key={suggestion}
              onClick={() => handleSuggestionClick(suggestion)}
              type="button"
            >
              {suggestion}
            </button>
          ))}
          <span className="ml-1.5 hidden text-[11px] font-medium text-[#8c8a84] sm:inline">
            {shortcutModifier} + Enter 快速生成
          </span>
        </div>

        <button
          className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#141413] px-5 text-sm font-medium text-white shadow-none transition-colors hover:bg-[#292927] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? <span aria-hidden="true" className="home-loading-dot home-loading-dot--light" /> : null}
          {isSubmitting ? '正在创建...' : '生成问卷'}
        </button>
      </div>
    </form>
  );
}

import React from 'react';
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/lib/i18n';
import { WalkthroughBlocker } from './WalkthroughBlocker';
import { useWalkthroughBlockedText } from './useWalkthroughBlockedText';

const TrustTextProbe = () => {
  const text = useWalkthroughBlockedText({ reason: 'trust-required', directory: '/work/project/nested-repo' });
  return <p>{text.title}|{text.description}</p>;
};

const NoModelTextProbe = () => {
  const text = useWalkthroughBlockedText({ reason: 'no-model' });
  return <p>{text.title}|{text.description}</p>;
};

test('trust-required names the folder that needs trust', () => {
  const markup = renderToStaticMarkup(
    <I18nProvider>
      <TrustTextProbe />
    </I18nProvider>,
  );

  expect(markup).toContain('Folder trust required');
  expect(markup).toContain('cannot read models in nested-repo until you trust its configuration');
});

test('no-model keeps its sign-in text', () => {
  const markup = renderToStaticMarkup(
    <I18nProvider>
      <NoModelTextProbe />
    </I18nProvider>,
  );

  expect(markup).toContain('No small model available');
  expect(markup).toContain('Sign in to a model provider to generate a review.');
});

test('the blocker offers the trust prompt for a trust-required reason', () => {
  const markup = renderToStaticMarkup(
    <I18nProvider>
      <TooltipProvider>
        <WalkthroughBlocker
          reason="trust-required"
          directory="/work/project/nested-repo"
          onRetry={() => {}}
          onModelSaved={() => {}}
        />
      </TooltipProvider>
    </I18nProvider>,
  );

  expect(markup).toContain('Folder trust required');
  expect(markup).toContain('Review and trust');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { formatGeographyCitationsMarkdown, type GeographyCitation } from './geographyAuditClient';

test('formats a numbered source sheet with claim links, evidence, date and a verification caveat', () => {
  const citations: GeographyCitation[] = [
    {
      claimId: 'population',
      claim: 'India estimate for 2024.',
      title: 'Population estimates',
      publisher: 'Official Statistics Office',
      url: 'https://example.org/population',
      evidence: 'The 2024 estimate is 1.4 billion.',
      publishedYear: 2025,
    },
  ];
  const markdown = formatGeographyCitationsMarkdown(
    citations,
    'India: people and places',
    new Date('2026-12-27T07:00:00.000Z'),
  );

  assert.match(markdown, /^# Sources: India: people and places/m);
  assert.match(markdown, /1\. \*\*Population estimates\*\* — Official Statistics Office/);
  assert.match(markdown, /Supports claim \(population\): India estimate for 2024\./);
  assert.match(markdown, /Source publication year: 2025/);
  assert.match(markdown, /Evidence excerpt: “The 2024 estimate is 1\.4 billion\.”/);
  assert.match(markdown, /does not independently verify/);
});

test('handles an empty citation list without inventing source details', () => {
  const markdown = formatGeographyCitationsMarkdown([], '', new Date('2026-01-01T00:00:00.000Z'));
  assert.match(markdown, /^# Sources: Geography video/m);
  assert.match(markdown, /Sources cited for 0 claims:/);
  assert.doesNotMatch(markdown, /\n1\./);
});

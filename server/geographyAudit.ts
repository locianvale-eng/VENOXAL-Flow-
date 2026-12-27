import { z } from 'zod';

const sourceSchema = z.object({
  title: z.string().trim().min(1).max(240),
  publisher: z.string().trim().min(1).max(160),
  url: z
    .string()
    .url()
    .refine((value) => ['http:', 'https:'].includes(new URL(value).protocol), {
      message: 'Source URLs must use HTTP or HTTPS.',
    }),
  evidence: z.string().trim().max(1200).optional(),
  publishedYear: z.number().int().min(1000).max(9999).optional(),
});

const timedRange = z.object({
  startSec: z.number().min(0),
  endSec: z.number().positive(),
});

const claimSchema = timedRange.extend({
  id: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(1000),
  kind: z.enum(['statistic', 'date', 'place', 'route', 'other']),
  mapPlaces: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  dataAsOfYear: z.number().int().min(1000).max(9999).optional(),
  sources: z.array(sourceSchema).max(10).default([]),
}).refine((claim) => claim.endSec > claim.startSec, {
  message: 'Claim endSec must be after startSec.',
  path: ['endSec'],
});

const sceneSchema = timedRange.extend({
  visiblePlaces: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
}).refine((scene) => scene.endSec > scene.startSec, {
  message: 'Scene endSec must be after startSec.',
  path: ['endSec'],
});

export const geoAuditInputShape = {
  claims: z.array(claimSchema).min(1).max(100),
  scenes: z.array(sceneSchema).max(200).default([]),
};

export const geoAuditInputSchema = z.object(geoAuditInputShape);
export type GeoAuditInput = z.infer<typeof geoAuditInputSchema>;

export interface GeoAuditIssue {
  claimId: string;
  severity: 'needs_attention' | 'warning';
  code: 'missing_source' | 'missing_evidence' | 'missing_data_year' | 'missing_map_target' | 'map_target_not_visible';
  message: string;
  suggestedFix: string;
}

const normalizePlace = (value: string) =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const overlaps = (a: { startSec: number; endSec: number }, b: { startSec: number; endSec: number }) =>
  a.startSec < b.endSec && b.startSec < a.endSec;

function sceneShowsPlace(
  place: string,
  claim: GeoAuditInput['claims'][number],
  scenes: GeoAuditInput['scenes'],
): boolean {
  const expected = ` ${normalizePlace(place)} `;
  return scenes.some((scene) =>
    overlaps(claim, scene) &&
    scene.visiblePlaces.some((shown) => ` ${normalizePlace(shown)} `.includes(expected))
  );
}

export function auditGeoClaims(input: GeoAuditInput) {
  const issues: GeoAuditIssue[] = [];
  const citations: Array<{
    claimId: string;
    claim: string;
    title: string;
    publisher: string;
    url: string;
    evidence?: string;
    publishedYear?: number;
  }> = [];
  let citedClaims = 0;
  let mapCheckedClaims = 0;
  let mapMatchedClaims = 0;
  let unmatchedMapTargets = 0;
  let statisticsWithoutYear = 0;

  for (const claim of input.claims) {
    if (claim.sources.length > 0) citedClaims++;
    else {
      issues.push({
        claimId: claim.id,
        severity: 'needs_attention',
        code: 'missing_source',
        message: 'This claim has no cited source.',
        suggestedFix: 'Add a reliable source title, publisher, URL, and a short supporting excerpt.',
      });
    }

    for (const source of claim.sources) {
      citations.push({
        claimId: claim.id,
        claim: claim.text,
        title: source.title,
        publisher: source.publisher,
        url: source.url,
        ...(source.evidence ? { evidence: source.evidence } : {}),
        ...(source.publishedYear ? { publishedYear: source.publishedYear } : {}),
      });
      if (!source.evidence) {
        issues.push({
          claimId: claim.id,
          severity: 'warning',
          code: 'missing_evidence',
          message: `The source "${source.title}" has no supporting excerpt attached.`,
          suggestedFix: 'Add the relevant sentence, table value, or passage from the cited source.',
        });
      }
    }

    if (claim.kind === 'statistic' && claim.dataAsOfYear == null) {
      statisticsWithoutYear++;
      issues.push({
        claimId: claim.id,
        severity: 'warning',
        code: 'missing_data_year',
        message: 'This statistic has no data year, so viewers cannot tell how current it is.',
        suggestedFix: 'Add the year the measurement describes, not just the page publication year.',
      });
    }

    if (claim.mapPlaces.length === 0) {
      issues.push({
        claimId: claim.id,
        severity: 'warning',
        code: 'missing_map_target',
        message: 'No expected map place was supplied, so scene-to-map alignment cannot be checked.',
        suggestedFix: 'List the place names that should be visible while this claim is spoken.',
      });
      continue;
    }

    mapCheckedClaims++;
    const missingPlaces = claim.mapPlaces.filter((place) => !sceneShowsPlace(place, claim, input.scenes));
    if (missingPlaces.length === 0) {
      mapMatchedClaims++;
      continue;
    }
    unmatchedMapTargets += missingPlaces.length;
    issues.push({
      claimId: claim.id,
      severity: 'needs_attention',
      code: 'map_target_not_visible',
      message: `Expected map place(s) not found in an overlapping scene: ${missingPlaces.join(', ')}.`,
      suggestedFix: 'Add or correct a scene whose time overlaps this narration and whose visiblePlaces include the expected place.',
    });
  }

  return {
    summary: {
      claims: input.claims.length,
      citedClaims,
      claimsWithMapTargets: mapCheckedClaims,
      mapMatchedClaims,
      unmatchedMapTargets,
      statisticsWithoutYear,
      needsAttention: issues.filter((issue) => issue.severity === 'needs_attention').length,
      warnings: issues.filter((issue) => issue.severity === 'warning').length,
    },
    issues,
    citations,
    limitation:
      'This checks supplied citation details, evidence excerpts, data years, and declared scene/place timing. It does not fetch sources or independently verify that a claim is true.',
  };
}

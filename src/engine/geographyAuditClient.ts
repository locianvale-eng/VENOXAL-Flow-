import type { StudioProject } from '../types/studio';

export interface GeographyClaim {
  id: string;
  text: string;
  kind: 'statistic' | 'date' | 'place' | 'route' | 'other';
  startSec: number;
  endSec: number;
  mapPlaces?: string[];
  dataAsOfYear?: number;
  sources?: Array<{
    title: string;
    publisher: string;
    url: string;
    evidence?: string;
    publishedYear?: number;
  }>;
}

export interface GeographyMapSceneOrder {
  use: 'map.place' | 'map.route' | 'map.tour';
  place?: string;
  from?: string;
  to?: string;
  via?: string[];
  places?: string[];
}

export function geographyMapSceneOrder(claim: GeographyClaim): GeographyMapSceneOrder {
  const places = [...new Set((claim.mapPlaces ?? []).map((place) => place.trim()).filter(Boolean))];
  if (places.length === 0) throw new Error(`Claim "${claim.id}" needs at least one map place before a scene can be added.`);
  if (claim.kind === 'route' && places.length >= 2) {
    return { use: 'map.route', from: places[0], to: places.at(-1)!, via: places.slice(1, -1) };
  }
  if (places.length === 1) return { use: 'map.place', place: places[0] };
  return { use: 'map.tour', places };
}

export interface GeographyAuditIssue {
  claimId: string;
  severity: 'needs_attention' | 'warning';
  code: string;
  message: string;
  suggestedFix: string;
}

export interface GeographyAuditReport {
  summary: {
    claims: number;
    citedClaims: number;
    claimsWithMapTargets: number;
    mapMatchedClaims: number;
    unmatchedMapTargets: number;
    statisticsWithoutYear: number;
    needsAttention: number;
    warnings: number;
  };
  issues: GeographyAuditIssue[];
  citations: Array<{
    claimId: string;
    claim: string;
    title: string;
    publisher: string;
    url: string;
    evidence?: string;
    publishedYear?: number;
  }>;
  limitation: string;
  projectSceneCheck: {
    enabled: boolean;
    mapScenesIncluded: number;
  };
}

export type GeographyCitation = GeographyAuditReport['citations'][number];

const markdownInline = (value: string) => value.replace(/\s+/g, ' ').replace(/[\\`*_{}\[\]<>|]/g, '\\$&');

export function formatGeographyCitationsMarkdown(
  citations: GeographyCitation[],
  projectTitle: string,
  createdAt = new Date()
): string {
  const title = markdownInline(projectTitle.trim() || 'Geography video');
  const lines = [
    `# Sources: ${title}`,
    '',
    `Prepared: ${createdAt.toISOString()}`,
    '',
    `Sources cited for ${citations.length} claim${citations.length === 1 ? '' : 's'}:`,
    '',
  ];

  citations.forEach((citation, index) => {
    lines.push(
      `${index + 1}. **${markdownInline(citation.title)}** — ${markdownInline(citation.publisher)}`,
      `   - URL: ${citation.url}`,
      `   - Supports claim (${markdownInline(citation.claimId)}): ${markdownInline(citation.claim)}`,
    );
    if (citation.publishedYear) lines.push(`   - Source publication year: ${citation.publishedYear}`);
    if (citation.evidence) lines.push(`   - Evidence excerpt: “${markdownInline(citation.evidence)}”`);
    lines.push('');
  });

  lines.push(
    '> Editorial note: This source list records citations and supplied evidence excerpts. The app does not independently verify the source content or the truth of the claims.',
    '',
  );
  return lines.join('\n');
}

export async function runGeographyAudit(
  claims: GeographyClaim[],
  project: StudioProject,
  checkCurrentProject: boolean
): Promise<GeographyAuditReport> {
  const response = await fetch('/api/geography/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claims, project: checkCurrentProject ? project : undefined, checkCurrentProject }),
  });
  const body = await response.json().catch(() => ({})) as GeographyAuditReport & { error?: string };
  if (!response.ok) throw new Error(body.error || `Geography audit failed (${response.status}).`);
  return body;
}

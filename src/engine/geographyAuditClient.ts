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

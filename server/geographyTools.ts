import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { auditGeoClaims, geoAuditInputShape } from './geographyAudit';

export function registerGeographyTools(server: McpServer): void {
  server.registerTool(
    'audit_geo_claims',
    {
      title: 'Audit geography claims and map scenes',
      description:
        'Checks a geography video outline for source coverage, supporting excerpts, data years, and whether expected places appear in map scenes during the matching narration times. Returns issues and a citation list. It does not browse the web or independently verify facts; supply the source details and scene/place timings yourself.',
      inputSchema: geoAuditInputShape,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const report = auditGeoClaims(z.object(geoAuditInputShape).parse(args));
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(report, null, 2) }],
        };
      } catch (error) {
        return {
          isError: true,
          content: [{
            type: 'text' as const,
            text: error instanceof Error ? error.message : String(error),
          }],
        };
      }
    },
  );
}

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { auditGeoClaims, geoAuditInputSchema, geoAuditInputShape, projectMapScenes } from './geographyAudit';
import { callBrowser } from './browserBridge';

export function registerGeographyTools(server: McpServer): void {
  server.registerTool(
    'audit_geo_claims',
    {
      title: 'Audit geography claims and map scenes',
      description:
        'Checks a geography video outline for source coverage, supporting excerpts, data years, and map-place coverage during narration. Set checkCurrentProject=true to include map scenes and declared places from the open editor project. Returns issues and a citation list. It does not browse the web or independently verify facts.',
      inputSchema: {
        ...geoAuditInputShape,
        checkCurrentProject: z.boolean().default(false).describe('Also inspect map scene specs and clip times in the open editor project.'),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const parsed = z.object({
          ...geoAuditInputShape,
          checkCurrentProject: z.boolean().default(false),
        }).parse(args);
        const { checkCurrentProject, ...auditInput } = parsed;
        let projectSceneCount = 0;
        let scenes = auditInput.scenes;
        if (checkCurrentProject) {
          const result = await callBrowser<{ project: unknown }>('get_project');
          const projectScenes = projectMapScenes(result.project);
          projectSceneCount = projectScenes.length;
          scenes = [...scenes, ...projectScenes];
        }
        const report = auditGeoClaims(geoAuditInputSchema.parse({ ...auditInput, scenes }));
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              ...report,
              projectSceneCheck: {
                enabled: checkCurrentProject,
                mapScenesIncluded: projectSceneCount,
                limitation: checkCurrentProject
                  ? 'Uses declared places in map scene specs and the overall clip time range; it does not inspect rendered pixels or the camera position at every instant.'
                  : undefined,
              },
            }, null, 2),
          }],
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

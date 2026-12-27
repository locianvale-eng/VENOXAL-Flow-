import type { Express } from 'express';
import express from 'express';
import { z } from 'zod';
import { localOnly } from './localOnly';
import { geoAuditInputSchema, auditGeoClaims, projectMapScenes } from './geographyAudit';

export function registerGeographyRoutes(app: Express): void {
  app.post('/api/geography/audit', localOnly, express.json({ limit: '2mb' }), async (req, res) => {
    try {
      const body = z.object({
        claims: geoAuditInputSchema.shape.claims,
        scenes: geoAuditInputSchema.shape.scenes.optional(),
        project: z.unknown().optional(),
        checkCurrentProject: z.boolean().default(false),
      }).parse(req.body);

      const projectScenes = body.checkCurrentProject && body.project
        ? projectMapScenes(body.project)
        : [];
      const report = auditGeoClaims({
        claims: body.claims,
        scenes: [...(body.scenes ?? []), ...projectScenes],
      });
      res.json({
        ...report,
        projectSceneCheck: {
          enabled: body.checkCurrentProject,
          mapScenesIncluded: projectScenes.length,
        },
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

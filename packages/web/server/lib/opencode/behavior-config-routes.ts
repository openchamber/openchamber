import { z } from 'zod';
import { isBoolean, isString } from '../shared/object-guards.js';
import type { Application } from '../shared/http-contracts.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import { readConfigLayers } from './config-files.js';
import { compactionUpdateSchema, parseWebSearchSelection, type ExperimentalConfigFlag } from './config-v2.js';
import { videoModelUpdateSchema } from './video-model-config.js';
import { applyExperimentalFlag } from './experimental-flag-apply.js';
import { errorFields, isConfigObject, routeInputFields } from './route-inputs.js';
import type { createSkillClientFactory } from './skill-body.js';
import { getVideoModel, getWebSearchSource, setCompactionSettings, setExperimentalFlag, setVideoModel, setWarmingEnabled, setWebSearchSelection } from './websearch-config.js';

export const registerBehaviorConfigRoutes = (
  app: Application,
  resolveProjectDirectory: ReturnType<typeof createProjectDirectoryRuntime>['resolveProjectDirectory'],
  clientFor: ReturnType<typeof createSkillClientFactory>,
) => {
  app.get('/api/config/websearch', async (req, res) => {
    try {
      if (req.query.scope === 'machine') {
        const config = readConfigLayers(null).mergedConfig.websearch;
        const selection = config === false ? false : isConfigObject(config) && isString(config.provider) ? config.provider : null;
        return res.json({ projectPath: null, selection });
      }
      const resolved = await resolveProjectDirectory(req);
      if (req.query.directory && !resolved.directory) return res.status(404).json({ error: 'The selected checkout is unavailable.' });
      const source = getWebSearchSource(resolved.directory || null);
      if (req.query.view !== 'selection') return res.json(source);
      const client = clientFor(resolved.directory || null);
      const entries = await client.config.get();
      const config = entries.flatMap((entry) => entry.type === 'document' && entry.info.websearch !== undefined ? [entry.info.websearch] : []).at(-1);
      return res.json({ ...source, selection: config === false ? false : config?.provider ?? null });
    } catch (error) {
      console.error('Failed to read the web search config source:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to read the web search config source' });
    }
  });

  app.put('/api/config/websearch', async (req, res) => {
    const selection = parseWebSearchSelection(routeInputFields(req.body)?.selection);
    if (selection === undefined) {
      return res.status(400).json({ error: 'selection must be false, null, "random" or a provider id' });
    }
    try {
      if (req.query.directory && req.query.scope !== 'machine') {
        const resolved = await resolveProjectDirectory(req);
        if (!resolved.directory) return res.status(404).json({ error: 'The selected checkout is unavailable.' });
        if (getWebSearchSource(resolved.directory).projectPath) return res.status(409).json({ error: 'The selected project overrides web search.' });
      }
      const result = setWebSearchSelection(selection);
      return res.json({ success: true, changed: result.changed });
    } catch (error) {
      console.error('Failed to save the web search choice:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to save the web search choice' });
    }
  });

  app.put('/api/config/warming', (req, res) => {
    const enabled = routeInputFields(req.body)?.enabled;
    if (!isBoolean(enabled)) {
      return res.status(400).json({ error: 'enabled must be a boolean' });
    }
    try {
      const result = setWarmingEnabled(enabled);
      return res.json({ success: true, changed: result.changed });
    } catch (error) {
      console.error('Failed to save session warming:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to save session warming' });
    }
  });

  const experimentalFlagRoutes: ReadonlyArray<[string, ExperimentalConfigFlag]> = [
    ['/api/config/skill-mcp', 'mcp_skills'],
    ['/api/config/mcp-apps', 'mcp_apps'],
  ];
  for (const [route, flag] of experimentalFlagRoutes) {
    app.get(route, (_req, res) => {
      try {
        const config = readConfigLayers(null).mergedConfig;
        return res.json({ enabled: z.object({ [flag]: z.literal(true) }).safeParse(config.experimental).success });
      } catch {
        return res.sendStatus(500);
      }
    });
    app.put(route, async (req, res) => {
      const enabled = routeInputFields(req.body)?.enabled;
      if (!isBoolean(enabled)) {
        return res.status(400).json({ error: 'enabled must be a boolean' });
      }
      try {
        const { changed, path: configPath } = setExperimentalFlag(flag, enabled);
        if (changed) await applyExperimentalFlag(clientFor, configPath, flag, enabled).catch((error) => console.warn(`OpenCode applies ${flag} on its next start:`, error));
        return res.json({ success: true, changed });
      } catch (error) {
        console.error(`Failed to save ${flag}:`, error);
        return res.status(500).json({ error: errorFields(error).message || `Failed to save ${flag}` });
      }
    });
  }

  app.get('/api/config/video-model', (_req, res) => {
    try {
      return res.json(getVideoModel());
    } catch {
      return res.status(500).json({ error: 'Failed to load the video model' });
    }
  });

  app.put('/api/config/video-model', (req, res) => {
    const parsed = videoModelUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Expected a providerID/modelID or null' });
    try {
      return res.json({ success: true, ...setVideoModel(parsed.data.model) });
    } catch {
      return res.status(500).json({ error: 'Failed to save the video model' });
    }
  });

  app.put('/api/config/compaction', (req, res) => {
    const parsed = compactionUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'buffer must be a token count, a share such as "20%" or null, keepTokens a token count or null, auto and background booleans' });
    }
    try {
      const result = setCompactionSettings(parsed.data);
      return res.json({ success: true, changed: result.changed });
    } catch (error) {
      console.error('Failed to save compaction settings:', error);
      return res.status(500).json({ error: errorFields(error).message || 'Failed to save compaction settings' });
    }
  });
};

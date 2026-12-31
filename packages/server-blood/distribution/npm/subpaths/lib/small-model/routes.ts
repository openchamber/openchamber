import { getTrustRefusal } from './client.js';
import { readTitleModel } from './title-model.js';
import { isRecord } from '../shared/object-guards.js';
import type { registerSmallModelRoutes as Register } from '../../../contracts/lib/small-model/routes.js';

const text = (value: unknown) => typeof value === 'string' ? value : undefined;

export const registerSmallModelRoutes: typeof Register = (app, { getSmallModelService }) => {
  app.get('/api/small-model', async (req, res) => {
    try {
      const { describeSmallModel, listAuthenticatedProviders } = await getSmallModelService();
      const directory = text(req.query.directory);
      const params = { directory, preferredProviderID: text(req.query.providerID), preferredModelID: text(req.query.modelID) };
      const model = await describeSmallModel(params);
      const override = model ? null : readTitleModel();
      const titles = override ? await describeSmallModel({ ...params, overrideModel: `${override.providerID}/${override.modelID}` }) : model;
      res.json({ available: !!model, titlesAvailable: !!titles, model, authenticatedProviders: await listAuthenticatedProviders(directory) });
    } catch (error) {
      const refusal = getTrustRefusal(error);
      if (refusal) return res.status(403).json({ error: refusal.message, code: refusal.code, directory: refusal.directory });
      console.error('Failed to resolve small model:', error);
      if (error == null) throw new TypeError(process.versions.bun
        ? `${error} is not an object (evaluating 'error.message')` : `Cannot read properties of ${error} (reading 'message')`);
      res.status(500).json({ error: (typeof error === 'object' && 'message' in error && error.message) || 'Failed to resolve small model' });
    }
  });
  app.post('/api/small-model/generate', async (req, res) => {
    try {
      const { generateSmallModelText } = await getSmallModelService();
      const data = isRecord(req.body) ? req.body : {};
      const { prompt, system, maxOutputTokens, directory, preferredProviderID, preferredModelID } = data;
      const title = data.purpose === 'session-title' ? readTitleModel() : null;
      res.json(await generateSmallModelText({
        prompt, system, maxOutputTokens, directory, preferredProviderID, preferredModelID,
        model: title ? `${title.providerID}/${title.modelID}` : data.model, variant: title?.variant,
      }));
    } catch (error) {
      const refusal = getTrustRefusal(error);
      if (refusal) return res.status(403).json({ error: refusal.message, code: refusal.code, directory: refusal.directory });
      const failure = isRecord(error) ? error : {};
      const status = Number(failure.statusCode) || 500;
      if (status >= 500) console.error('Small model generation failed:', error);
      const code = failure.code;
      const message = status === 404 || code === 'small-model-unavailable' || code === 'generation-timeout'
        ? failure.message || 'No small model is available'
        : 'The selected Small Model could not complete this action. Choose another model in Settings → Sessions → Small Model and try again.';
      res.status(status).json({ error: message, ...(code ? { code } : {}) });
    }
  });
};

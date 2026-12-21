import { Router } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import {
  deleteJobPreferencesHandler,
  getJobPreferencesHandler,
  saveJobPreferencesHandler,
} from './job-preferences.controller.js';

export const jobPreferencesRouter: Router = Router();

jobPreferencesRouter.use(requireAuth);

jobPreferencesRouter.get('/', getJobPreferencesHandler);
jobPreferencesRouter.post('/', saveJobPreferencesHandler);
jobPreferencesRouter.delete('/', deleteJobPreferencesHandler);

import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/app-error.js';
import {
  deleteJobPreferences,
  getJobPreferences,
  saveJobPreferences,
} from './job-preferences.service.js';
import { saveJobPreferencesSchema } from './job-preferences.validation.js';

/** The caller always comes from the verified session, never from the request body or URL. */
function currentUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user.id;
}

export const getJobPreferencesHandler: RequestHandler = async (req, res) => {
  const preferences = await getJobPreferences(currentUserId(req));
  res.status(200).json({ success: true, data: { preferences } });
};

export const saveJobPreferencesHandler: RequestHandler = async (req, res) => {
  const preferences = await saveJobPreferences(
    currentUserId(req),
    saveJobPreferencesSchema.parse(req.body),
  );
  res.status(200).json({ success: true, data: { preferences } });
};

export const deleteJobPreferencesHandler: RequestHandler = async (req, res) => {
  await deleteJobPreferences(currentUserId(req));
  res.status(200).json({ success: true, data: { deleted: true } });
};

import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/app-error.js';
import {
  createJob,
  deleteJob,
  getJob,
  getJobFilters,
  listExploreJobs,
  listMyJobs,
  updateJob,
} from './jobs.service.js';
import {
  createJobSchema,
  deleteJobQuerySchema,
  exploreJobsQuerySchema,
  jobIdParamsSchema,
  myJobsQuerySchema,
  updateJobSchema,
} from './jobs.validation.js';

/** The caller always comes from the verified session, never from the request body or URL. */
function currentUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user.id;
}

export const createJobHandler: RequestHandler = async (req, res) => {
  const job = await createJob(currentUserId(req), createJobSchema.parse(req.body));
  res.status(201).json({ success: true, data: { job } });
};

export const exploreJobsHandler: RequestHandler = async (req, res) => {
  const data = await listExploreJobs(currentUserId(req), exploreJobsQuerySchema.parse(req.query));
  res.status(200).json({ success: true, data });
};

export const jobFiltersHandler: RequestHandler = async (req, res) => {
  currentUserId(req);
  const filters = await getJobFilters(exploreJobsQuerySchema.parse(req.query));
  res.status(200).json({ success: true, data: { filters } });
};

export const myJobsHandler: RequestHandler = async (req, res) => {
  const data = await listMyJobs(currentUserId(req), myJobsQuerySchema.parse(req.query));
  res.status(200).json({ success: true, data });
};

export const getJobHandler: RequestHandler = async (req, res) => {
  const { id } = jobIdParamsSchema.parse(req.params);
  const job = await getJob(currentUserId(req), id);
  res.status(200).json({ success: true, data: { job } });
};

export const updateJobHandler: RequestHandler = async (req, res) => {
  const { id } = jobIdParamsSchema.parse(req.params);
  const job = await updateJob(currentUserId(req), id, updateJobSchema.parse(req.body));
  res.status(200).json({ success: true, data: { job } });
};

export const deleteJobHandler: RequestHandler = async (req, res) => {
  const { id } = jobIdParamsSchema.parse(req.params);
  const { reason } = deleteJobQuerySchema.parse(req.query);
  await deleteJob(currentUserId(req), id, reason);
  res.status(200).json({ success: true, data: { deleted: true } });
};

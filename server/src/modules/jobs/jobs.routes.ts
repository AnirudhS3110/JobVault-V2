import { Router } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import {
  createJobHandler,
  deleteJobHandler,
  exploreJobsHandler,
  getJobHandler,
  jobFiltersHandler,
  myJobsHandler,
  updateJobHandler,
} from './jobs.controller.js';

export const jobsRouter: Router = Router();

jobsRouter.use(requireAuth);

jobsRouter.post('/', createJobHandler);
jobsRouter.get('/', exploreJobsHandler);
// Must be registered before '/:id' so "mine" and "filters" are not parsed as a job id.
jobsRouter.get('/filters', jobFiltersHandler);
jobsRouter.get('/mine', myJobsHandler);
jobsRouter.get('/:id', getJobHandler);
jobsRouter.patch('/:id', updateJobHandler);
jobsRouter.delete('/:id', deleteJobHandler);

import { Router } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import {
  approveRequestHandler,
  createCommunityHandler,
  declineRequestHandler,
  deleteCommunityHandler,
  getCommunityHandler,
  getInviteHandler,
  leaveCommunityHandler,
  listCommunitiesHandler,
  listCommunityJobsHandler,
  listJoinRequestsHandler,
  listMembersHandler,
  removeCommunityJobHandler,
  removeMemberHandler,
  requestToJoinHandler,
  resetInviteCodeHandler,
  setMemberRoleHandler,
  transferAdminHandler,
  updateCommunityHandler,
} from './communities.controller.js';

export const communitiesRouter: Router = Router();

communitiesRouter.use(requireAuth);

communitiesRouter.post('/', createCommunityHandler);
communitiesRouter.get('/', listCommunitiesHandler);

// Before the '/:id' routes, so "invites" is never read as a community id.
communitiesRouter.get('/invites/:code', getInviteHandler);
communitiesRouter.post('/invites/:code/requests', requestToJoinHandler);

communitiesRouter.get('/:id', getCommunityHandler);
communitiesRouter.patch('/:id', updateCommunityHandler);
communitiesRouter.delete('/:id', deleteCommunityHandler);
communitiesRouter.post('/:id/invite-code', resetInviteCodeHandler);
communitiesRouter.post('/:id/admin', transferAdminHandler);

communitiesRouter.get('/:id/jobs', listCommunityJobsHandler);
communitiesRouter.delete('/:id/jobs/:jobId', removeCommunityJobHandler);

communitiesRouter.get('/:id/requests', listJoinRequestsHandler);
communitiesRouter.post('/:id/requests/:membershipId/approve', approveRequestHandler);
communitiesRouter.delete('/:id/requests/:membershipId', declineRequestHandler);

communitiesRouter.get('/:id/members', listMembersHandler);
// Before '/:membershipId', so "me" is not read as a membership id.
communitiesRouter.delete('/:id/members/me', leaveCommunityHandler);
communitiesRouter.patch('/:id/members/:membershipId', setMemberRoleHandler);
communitiesRouter.delete('/:id/members/:membershipId', removeMemberHandler);

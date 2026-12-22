import express, { Router, type RequestHandler } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { AppError } from '../../utils/app-error.js';
import {
  approveRequestHandler,
  createCommunityHandler,
  declineRequestHandler,
  deleteCommunityHandler,
  deleteCommunityPictureHandler,
  getCommunityHandler,
  getCommunityPictureHandler,
  getInviteHandler,
  leaveCommunityHandler,
  listCommunitiesHandler,
  listCommunityJobsHandler,
  listJoinRequestsHandler,
  listMembersHandler,
  markCommunityJobsSeenHandler,
  newJobsHandler,
  removeCommunityJobHandler,
  removeMemberHandler,
  requestToJoinHandler,
  resetInviteCodeHandler,
  setMemberRoleHandler,
  transferAdminHandler,
  updateCommunityHandler,
  uploadCommunityPictureHandler,
} from './communities.controller.js';
import {
  MAX_PICTURE_BYTES,
  PICTURE_CONTENT_TYPES,
} from './community-picture.js';
import { pictureContentTypeSchema } from './communities.validation.js';

function isTooLargeError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as { type?: unknown; status?: unknown };
  return candidate.type === 'entity.too.large' || candidate.status === 413;
}

const requirePictureContentType: RequestHandler = (req, _res, next) => {
  const declared = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!pictureContentTypeSchema.safeParse(declared).success) {
    next(
      new AppError(
        415,
        'PICTURE_TYPE_NOT_SUPPORTED',
        'Upload the picture as a JPEG, PNG or WebP image',
      ),
    );
    return;
  }
  next();
};

const pictureParser = express.raw({ type: [...PICTURE_CONTENT_TYPES], limit: MAX_PICTURE_BYTES });
const parsePictureBody: RequestHandler = (req, res, next) => {
  pictureParser(req, res, (error?: unknown) => {
    if (error && isTooLargeError(error)) {
      next(new AppError(413, 'PICTURE_TOO_LARGE', 'Picture must be at most 200 KB'));
      return;
    }
    if (error) {
      next(error);
      return;
    }
    next();
  });
};

export const communitiesRouter: Router = Router();

communitiesRouter.use(requireAuth);

communitiesRouter.post('/', createCommunityHandler);
communitiesRouter.get('/', listCommunitiesHandler);
// Before the '/:id' routes, so "new-jobs" is never read as a community id.
communitiesRouter.get('/new-jobs', newJobsHandler);

// Before the '/:id' routes, so "invites" is never read as a community id.
communitiesRouter.get('/invites/:code', getInviteHandler);
communitiesRouter.post('/invites/:code/requests', requestToJoinHandler);

communitiesRouter.get('/:id', getCommunityHandler);
communitiesRouter.patch('/:id', updateCommunityHandler);
communitiesRouter.delete('/:id', deleteCommunityHandler);
communitiesRouter.post('/:id/invite-code', resetInviteCodeHandler);
communitiesRouter.post('/:id/admin', transferAdminHandler);

communitiesRouter.get('/:id/jobs', listCommunityJobsHandler);
communitiesRouter.post('/:id/jobs/seen', markCommunityJobsSeenHandler);
communitiesRouter.delete('/:id/jobs/:jobId', removeCommunityJobHandler);

communitiesRouter.post(
  '/:id/picture',
  requirePictureContentType,
  parsePictureBody,
  uploadCommunityPictureHandler,
);
communitiesRouter.delete('/:id/picture', deleteCommunityPictureHandler);
communitiesRouter.get('/:id/picture', getCommunityPictureHandler);

communitiesRouter.get('/:id/requests', listJoinRequestsHandler);
communitiesRouter.post('/:id/requests/:membershipId/approve', approveRequestHandler);
communitiesRouter.delete('/:id/requests/:membershipId', declineRequestHandler);

communitiesRouter.get('/:id/members', listMembersHandler);
// Before '/:membershipId', so "me" is not read as a membership id.
communitiesRouter.delete('/:id/members/me', leaveCommunityHandler);
communitiesRouter.patch('/:id/members/:membershipId', setMemberRoleHandler);
communitiesRouter.delete('/:id/members/:membershipId', removeMemberHandler);

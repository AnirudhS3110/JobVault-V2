import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/app-error.js';
import { exploreQuerySchema } from '../jobs/jobs.validation.js';
import {
  approveRequest,
  createCommunity,
  declineRequest,
  deleteCommunity,
  getCommunity,
  getInvite,
  leaveCommunity,
  listCommunities,
  listCommunityJobs,
  listJoinRequests,
  listMembers,
  removeCommunityJob,
  removeMember,
  requestToJoin,
  resetInviteCode,
  setMemberRole,
  transferAdmin,
  updateCommunity,
} from './communities.service.js';
import {
  communityJobParamsSchema,
  communityParamsSchema,
  createCommunitySchema,
  inviteParamsSchema,
  memberListQuerySchema,
  membershipParamsSchema,
  transferAdminSchema,
  updateCommunitySchema,
  updateMemberSchema,
} from './communities.validation.js';

/** The caller always comes from the verified session, never from the request body or URL. */
function currentUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user.id;
}

export const createCommunityHandler: RequestHandler = async (req, res) => {
  const input = createCommunitySchema.parse(req.body);
  const community = await createCommunity(currentUserId(req), input);
  res.status(201).json({ success: true, data: { community } });
};

export const listCommunitiesHandler: RequestHandler = async (req, res) => {
  const data = await listCommunities(currentUserId(req));
  res.status(200).json({ success: true, data });
};

export const getCommunityHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  const community = await getCommunity(currentUserId(req), id);
  res.status(200).json({ success: true, data: { community } });
};

export const updateCommunityHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  const input = updateCommunitySchema.parse(req.body);
  const community = await updateCommunity(currentUserId(req), id, input);
  res.status(200).json({ success: true, data: { community } });
};

export const deleteCommunityHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  await deleteCommunity(currentUserId(req), id);
  res.status(200).json({ success: true, data: { deleted: true } });
};

export const resetInviteCodeHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  const data = await resetInviteCode(currentUserId(req), id);
  res.status(200).json({ success: true, data });
};

export const listCommunityJobsHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  const data = await listCommunityJobs(currentUserId(req), id, exploreQuerySchema.parse(req.query));
  res.status(200).json({ success: true, data });
};

export const removeCommunityJobHandler: RequestHandler = async (req, res) => {
  const { id, jobId } = communityJobParamsSchema.parse(req.params);
  await removeCommunityJob(currentUserId(req), id, jobId);
  res.status(200).json({ success: true, data: { removed: true } });
};

export const getInviteHandler: RequestHandler = async (req, res) => {
  const { code } = inviteParamsSchema.parse(req.params);
  const data = await getInvite(currentUserId(req), code);
  res.status(200).json({ success: true, data });
};

export const requestToJoinHandler: RequestHandler = async (req, res) => {
  const { code } = inviteParamsSchema.parse(req.params);
  const data = await requestToJoin(currentUserId(req), code);
  res.status(200).json({ success: true, data });
};

export const listJoinRequestsHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  const query = memberListQuerySchema.parse(req.query);
  const data = await listJoinRequests(currentUserId(req), id, query);
  res.status(200).json({ success: true, data });
};

export const approveRequestHandler: RequestHandler = async (req, res) => {
  const { id, membershipId } = membershipParamsSchema.parse(req.params);
  await approveRequest(currentUserId(req), id, membershipId);
  res.status(200).json({ success: true, data: { approved: true } });
};

export const declineRequestHandler: RequestHandler = async (req, res) => {
  const { id, membershipId } = membershipParamsSchema.parse(req.params);
  await declineRequest(currentUserId(req), id, membershipId);
  res.status(200).json({ success: true, data: { declined: true } });
};

export const listMembersHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  const query = memberListQuerySchema.parse(req.query);
  const data = await listMembers(currentUserId(req), id, query);
  res.status(200).json({ success: true, data });
};

export const leaveCommunityHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  await leaveCommunity(currentUserId(req), id);
  res.status(200).json({ success: true, data: { left: true } });
};

export const setMemberRoleHandler: RequestHandler = async (req, res) => {
  const { id, membershipId } = membershipParamsSchema.parse(req.params);
  const { role } = updateMemberSchema.parse(req.body);
  await setMemberRole(currentUserId(req), id, membershipId, role);
  res.status(200).json({ success: true, data: { role } });
};

export const removeMemberHandler: RequestHandler = async (req, res) => {
  const { id, membershipId } = membershipParamsSchema.parse(req.params);
  await removeMember(currentUserId(req), id, membershipId);
  res.status(200).json({ success: true, data: { removed: true } });
};

export const transferAdminHandler: RequestHandler = async (req, res) => {
  const { id } = communityParamsSchema.parse(req.params);
  const { membershipId } = transferAdminSchema.parse(req.body);
  const community = await transferAdmin(currentUserId(req), id, membershipId);
  res.status(200).json({ success: true, data: { community } });
};

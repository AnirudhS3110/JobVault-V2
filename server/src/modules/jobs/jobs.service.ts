import { Types, type QueryFilter } from 'mongoose';
import { AppError } from '../../utils/app-error.js';
import { Application, type ApplicationStatus } from '../applications/application.model.js';
import { User } from '../auth/user.model.js';
import { activeCommunityIds, assertCanShare } from '../communities/community-access.js';
import { Community } from '../communities/community.model.js';
import {
  indexJob,
  removeJobs,
  reportSearchIndexFailure,
} from '../embeddings/search-index.js';
import { toJobContent, type JobContent } from '../matching/matching.content.js';
import type { DepartmentCode } from './job-departments.js';
import { deriveJobFacets } from './job-facets.js';
import { buildExploreJobFilter, buildJobFilters, buildSearchFilter, type JobFiltersResult } from './job-filters.js';
import { siteOf, type JobSite } from './job-sites.js';
import { Job, type IJob, type IJobCommunityShare, type JobDeletionReason, type JobVisibility } from './job.model.js';
import type {
  CreateJobInput,
  ExploreJobsQuery,
  ExploreQuery,
  MyJobsQuery,
  UpdateJobInput,
} from './jobs.validation.js';

type LeanJob = IJob & { _id: Types.ObjectId };
type JobFilter = QueryFilter<IJob>;

export interface JobCreator {
  name: string;
  profilePicture: string | null;
}

export interface JobCommunity {
  id: string;
  name: string;
}

/** The caller's own tracking record for a job. Computed per viewer; the Job never stores it. */
export interface JobApplicationSummary {
  id: string;
  status: ApplicationStatus;
}

/** What the API returns for a job. Never includes deletedAt, creator id, email or Google id. */
export interface JobView {
  id: string;
  title: string;
  company: string;
  description?: string | null;
  sourceUrl: string;
  /** The website of the source address, from the one job-sites classifier. */
  site: JobSite;
  applicationUrl: string | null;
  location: string | null;
  employmentType: string | null;
  experience: string | null;
  salary: string | null;
  internshipDuration: string | null;
  skills: string[];
  contactEmails: string[];
  contactPhones: string[];
  closingDate: Date | null;
  department: DepartmentCode | null;
  visibility: JobVisibility;
  /** Where the job is shared: all of them for its creator, for others only the ones they are in. */
  communities: JobCommunity[];
  createdBy: JobCreator | null;
  isOwner: boolean;
  application: JobApplicationSummary | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface JobListResult {
  jobs: JobView[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface CommunityJobView extends JobView {
  /** When this job was shared in the community; null for jobs from before share times existed. */
  sharedAt: Date | null;
}

export interface CommunityJobListResult {
  jobs: CommunityJobView[];
  pagination: JobListResult['pagination'];
}

// --- who can see a job -----------------------------------------------------------------------

/**
 * The one visibility rule: PUBLIC, created by the viewer, or shared in a community the viewer
 * belongs to. Every read of a job by id goes through it.
 */
export async function visibleTo(viewerId: string): Promise<JobFilter> {
  return {
    $or: [
      { visibility: 'PUBLIC' },
      { createdBy: new Types.ObjectId(viewerId) },
      { visibility: 'COMMUNITY', communityIds: { $in: await activeCommunityIds(viewerId) } },
    ],
  };
}

// --- views ---------------------------------------------------------------------------------

async function loadCreators(jobs: LeanJob[]): Promise<Map<string, JobCreator>> {
  const ids = [...new Set(jobs.map((job) => job.createdBy.toString()))];
  const users = await User.find({ _id: { $in: ids } }, 'name profilePicture').lean();

  return new Map(
    users.map((user) => [
      user._id.toString(),
      { name: user.name, profilePicture: user.profilePicture },
    ]),
  );
}

/** The viewer's own Application for each job, keyed by job id. One indexed query for the page. */
async function loadApplicationSummaries(
  jobs: LeanJob[],
  viewerId: string,
): Promise<Map<string, JobApplicationSummary>> {
  const applications = await Application.find(
    { userId: viewerId, jobId: { $in: jobs.map((job) => job._id) } },
    'jobId status',
  ).lean<{ _id: Types.ObjectId; jobId: Types.ObjectId; status: ApplicationStatus }[]>();

  return new Map(
    applications.map((application) => [
      application.jobId.toString(),
      { id: application._id.toString(), status: application.status },
    ]),
  );
}

export interface JobCommunitySource {
  id: string;
  createdBy: string;
  visibility: JobVisibility;
  communityIds: readonly Types.ObjectId[];
}

/** The communities to name on each job, following the Job object's visibility rule. */
export async function loadJobCommunities(
  jobs: readonly JobCommunitySource[],
  viewerId: string,
): Promise<Map<string, JobCommunity[]>> {
  const shared = jobs.filter((job) => job.visibility === 'COMMUNITY');
  if (shared.length === 0) {
    return new Map();
  }
  const [mine, communities] = await Promise.all([
    activeCommunityIds(viewerId),
    Community.find({ _id: { $in: shared.flatMap((job) => job.communityIds) } }, 'name').lean(),
  ]);
  const myIds = new Set(mine.map((id) => id.toString()));
  const names = new Map(communities.map((item) => [item._id.toString(), item.name]));

  return new Map(
    shared.map((job) => {
      const isCreator = job.createdBy === viewerId;
      const visible = job.communityIds.map(String).flatMap((id) => {
        const name = names.get(id);
        return name !== undefined && (isCreator || myIds.has(id)) ? [{ id, name }] : [];
      });
      return [job.id, visible];
    }),
  );
}

/** The communities to name on each job, keyed by job id. No query when no job is in a community. */
async function loadCommunities(
  jobs: LeanJob[],
  viewerId: string,
): Promise<Map<string, JobCommunity[]>> {
  return loadJobCommunities(
    jobs.map((job) => ({
      id: job._id.toString(),
      createdBy: job.createdBy.toString(),
      visibility: job.visibility,
      communityIds: job.communityIds ?? [],
    })),
    viewerId,
  );
}

async function toJobViews(
  jobs: LeanJob[],
  viewerId: string,
  options: { includeDescription: boolean; applications?: Map<string, JobApplicationSummary> },
): Promise<JobView[]> {
  const [creators, applications, communities] = await Promise.all([
    loadCreators(jobs),
    options.applications ?? loadApplicationSummaries(jobs, viewerId),
    loadCommunities(jobs, viewerId),
  ]);

  return jobs.map((job) => {
    const creatorId = job.createdBy.toString();
    return {
      id: job._id.toString(),
      title: job.title,
      company: job.company,
      ...(options.includeDescription && { description: job.description }),
      sourceUrl: job.sourceUrl,
      site: siteOf(job.sourceUrl),
      applicationUrl: job.applicationUrl,
      location: job.location,
      employmentType: job.employmentType,
      experience: job.experience,
      salary: job.salary,
      internshipDuration: job.internshipDuration,
      skills: job.skills,
      contactEmails: job.contactEmails ?? [],
      contactPhones: job.contactPhones ?? [],
      closingDate: job.closingDate,
      department: job.department ?? null,
      visibility: job.visibility,
      communities: communities.get(job._id.toString()) ?? [],
      createdBy: creators.get(creatorId) ?? null,
      isOwner: creatorId === viewerId,
      application: applications.get(job._id.toString()) ?? null,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    };
  });
}

async function toDetailView(job: LeanJob, viewerId: string): Promise<JobView> {
  const [view] = await toJobViews([job], viewerId, { includeDescription: true });
  if (!view) {
    throw new Error('Job view could not be built');
  }
  return view;
}

// --- search and pagination -------------------------------------------------------------------

const CLOSING_SORT_PIPELINE_PROJECTION = {
  description: 0,
  _closingDate: 0,
  _closingGroup: 0,
  _upcomingDate: 0,
  _closedDate: 0,
} as const;

/** Upcoming closing dates soonest first, then jobs without one, then closed jobs (newest closed first). */
async function listJobsByClosing(
  filter: JobFilter,
  now: Date,
  page: number,
  limit: number,
): Promise<LeanJob[]> {
  const start = utcStartOfDay(now);
  return Job.aggregate<LeanJob>([
    { $match: filter },
    { $addFields: { _closingDate: { $ifNull: ['$closingDate', null] } } },
    {
      $addFields: {
        _closingGroup: {
          $switch: {
            branches: [
              { case: { $eq: ['$_closingDate', null] }, then: 1 },
              { case: { $gte: ['$_closingDate', start] }, then: 0 },
            ],
            default: 2,
          },
        },
      },
    },
    {
      $addFields: {
        _upcomingDate: { $cond: [{ $eq: ['$_closingGroup', 0] }, '$_closingDate', null] },
        _closedDate: { $cond: [{ $eq: ['$_closingGroup', 2] }, '$_closingDate', null] },
      },
    },
    {
      $sort: {
        _closingGroup: 1,
        _upcomingDate: 1,
        _closedDate: -1,
        createdAt: -1,
        _id: -1,
      },
    },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    { $project: CLOSING_SORT_PIPELINE_PROJECTION },
  ]);
}

async function listJobs(
  filter: JobFilter,
  viewerId: string,
  page: number,
  limit: number,
  options: { sort?: 'newest' | 'closing'; now?: Date } = {},
): Promise<JobListResult> {
  const now = options.now ?? new Date();
  const [jobs, total] = await Promise.all([
    options.sort === 'closing'
      ? listJobsByClosing(filter, now, page, limit)
      : Job.find(filter)
          .select('-description')
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean<LeanJob[]>(),
    Job.countDocuments(filter),
  ]);

  return {
    jobs: await toJobViews(jobs, viewerId, { includeDescription: false }),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

// --- queries -----------------------------------------------------------------------------------

function scheduleIndexUpdate(task: () => Promise<void>): void {
  // Never await indexing and never let a failure reach the caller.
  void Promise.resolve().then(task).catch(reportSearchIndexFailure);
}

/**
 * `options.id` lets a caller that must be idempotent (confirming an extraction) choose the id up
 * front: creating the same id twice fails with a duplicate-key error instead of a second Job.
 */
export async function createJob(
  userId: string,
  input: CreateJobInput,
  options: { id?: Types.ObjectId } = {},
): Promise<JobView> {
  await assertCanShare(userId, input.communityIds);
  const communityIds = input.communityIds.map((id) => new Types.ObjectId(id));
  const sharedAt = new Date();
  const job = await Job.create({
    ...input,
    communityIds,
    communityShares: communityIds.map((communityId) => ({ communityId, sharedAt })),
    createdBy: userId,
    facets: deriveJobFacets(input),
    ...(options.id && { _id: options.id }),
  });
  const stored = job.toObject<LeanJob>();
  scheduleIndexUpdate(() => indexJob(stored));
  return toDetailView(stored, userId);
}

/** Explore: PUBLIC, not deleted, with the filter panel's filters and sort. */
export async function listExploreJobs(
  userId: string,
  query: ExploreJobsQuery,
  options: { now?: Date } = {},
): Promise<JobListResult> {
  const now = options.now ?? new Date();
  const filter = buildExploreJobFilter(query, now);
  return listJobs(filter, userId, query.page, query.limit, { sort: query.sort, now });
}

/** Filter options and counts for Explore's filter panel. */
export async function getJobFilters(
  query: ExploreJobsQuery,
  options: { now?: Date } = {},
): Promise<JobFiltersResult> {
  return buildJobFilters(query, options);
}

type AggregatedCommunityJob = LeanJob & { sharedAt: Date | null };

/** The jobs of one community, newest shared first. The caller must already be a member of it. */
export async function listJobsInCommunity(
  memberId: string,
  communityId: string,
  query: ExploreQuery,
): Promise<CommunityJobListResult> {
  const id = new Types.ObjectId(communityId);
  const filter: JobFilter = {
    $and: [
      { visibility: 'COMMUNITY', communityIds: id, deletedAt: null },
      buildSearchFilter(query.q),
    ],
  };
  const [jobs, total] = await Promise.all([
    Job.aggregate<AggregatedCommunityJob>([
      { $match: filter },
      {
        $addFields: {
          sharedAt: {
            $let: {
              vars: {
                share: {
                  $arrayElemAt: [
                    {
                      $filter: {
                        input: { $ifNull: ['$communityShares', []] },
                        as: 'share',
                        cond: { $eq: ['$$share.communityId', id] },
                      },
                    },
                    0,
                  ],
                },
              },
              in: { $ifNull: ['$$share.sharedAt', null] },
            },
          },
        },
      },
      { $addFields: { _sortAt: { $ifNull: ['$sharedAt', '$createdAt'] } } },
      { $sort: { _sortAt: -1, _id: -1 } },
      { $skip: (query.page - 1) * query.limit },
      { $limit: query.limit },
      { $project: { description: 0, _sortAt: 0 } },
    ]),
    Job.countDocuments(filter),
  ]);
  const views = await toJobViews(jobs, memberId, { includeDescription: false });
  const sharedAtById = new Map(jobs.map((job) => [job._id.toString(), job.sharedAt]));
  return {
    jobs: views.map((view) => ({
      ...view,
      sharedAt: sharedAtById.get(view.id) ?? null,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export interface CommunityNewsTarget {
  communityId: Types.ObjectId;
  /** The caller's effective join-or-seen time in that community. */
  since: Date;
}

/** Counts new community jobs per community in one aggregation for all of the caller's targets. */
export async function countNewCommunityJobs(
  viewerId: string,
  targets: readonly CommunityNewsTarget[],
): Promise<Map<string, number>> {
  if (targets.length === 0) {
    return new Map();
  }
  const communityIds = targets.map((target) => target.communityId);
  const rows = await Job.aggregate<{ _id: Types.ObjectId; count: number }>([
    {
      $match: {
        visibility: 'COMMUNITY',
        deletedAt: null,
        createdBy: { $ne: new Types.ObjectId(viewerId) },
        // This runs on every poll: only jobs shared since the caller last looked are read.
        $or: targets.map(({ communityId, since }) => ({
          communityShares: { $elemMatch: { communityId, sharedAt: { $gt: since } } },
        })),
      },
    },
    { $project: { communityShares: 1 } },
    { $unwind: '$communityShares' },
    { $match: { 'communityShares.communityId': { $in: communityIds } } },
    {
      $addFields: {
        _target: {
          $arrayElemAt: [
            {
              $filter: {
                input: { $literal: targets },
                as: 'target',
                cond: { $eq: ['$$target.communityId', '$communityShares.communityId'] },
              },
            },
            0,
          ],
        },
      },
    },
    { $match: { $expr: { $gt: ['$communityShares.sharedAt', '$_target.since'] } } },
    { $group: { _id: '$_target.communityId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}

export interface CommunityLatestJob {
  title: string;
  company: string;
  sharedAt: Date;
}

/** Each community's latest non-deleted job by share time (or creation time), in one aggregation. */
export async function latestJobsByCommunity(
  communityIds: readonly Types.ObjectId[],
): Promise<Map<string, CommunityLatestJob>> {
  if (communityIds.length === 0) {
    return new Map();
  }
  const rows = await Job.aggregate<{
    _id: Types.ObjectId;
    title: string;
    company: string;
    sharedAt: Date;
  }>([
    {
      $match: {
        visibility: 'COMMUNITY',
        deletedAt: null,
        communityIds: { $in: communityIds },
      },
    },
    { $project: { title: 1, company: 1, communityIds: 1, communityShares: 1, createdAt: 1 } },
    { $unwind: '$communityIds' },
    { $match: { communityIds: { $in: communityIds } } },
    {
      $addFields: {
        _sharedAt: {
          $let: {
            vars: {
              share: {
                $arrayElemAt: [
                  {
                    $filter: {
                      input: { $ifNull: ['$communityShares', []] },
                      as: 'share',
                      cond: { $eq: ['$$share.communityId', '$communityIds'] },
                    },
                  },
                  0,
                ],
              },
            },
            in: { $ifNull: ['$$share.sharedAt', '$createdAt'] },
          },
        },
      },
    },
    { $sort: { _sharedAt: -1, _id: -1 } },
    {
      $group: {
        _id: '$communityIds',
        title: { $first: '$title' },
        company: { $first: '$company' },
        sharedAt: { $first: '$_sharedAt' },
      },
    },
  ]);
  return new Map(
    rows.map((row) => [
      row._id.toString(),
      { title: row.title, company: row.company, sharedAt: row.sharedAt },
    ]),
  );
}

/**
 * Takes one job, or every job, out of a community and answers how many it was. A job that was shared
 * nowhere else becomes PRIVATE. One update does both, so the two fields can never disagree.
 */
export async function removeJobsFromCommunity(
  communityId: string,
  jobId?: string,
): Promise<number> {
  const id = new Types.ObjectId(communityId);
  const filter: JobFilter = {
    communityIds: id,
    ...(jobId !== undefined && { _id: jobId, deletedAt: null }),
  };
  const affected = await Job.find(filter, '_id').lean<{ _id: Types.ObjectId }[]>();
  const result = await Job.updateMany(
    filter,
    [
      {
        $set: {
          communityIds: {
            $filter: { input: '$communityIds', cond: { $ne: ['$$this', id] } },
          },
          communityShares: {
            $filter: {
              input: { $ifNull: ['$communityShares', []] },
              cond: { $ne: ['$$this.communityId', id] },
            },
          },
        },
      },
      {
        $set: {
          visibility: {
            $cond: [{ $eq: [{ $size: '$communityIds' }, 0] }, 'PRIVATE', '$visibility'],
          },
        },
      },
    ],
    { updatePipeline: true },
  );
  if (affected.length > 0) {
    const updatedJobs = await Job.find({ _id: { $in: affected.map((job) => job._id) } }).lean<
      LeanJob[]
    >();
    for (const job of updatedJobs) {
      // Jobs that became PRIVATE lose their vector; the others keep theirs unchanged.
      scheduleIndexUpdate(() => indexJob(job));
    }
  }
  return result.matchedCount;
}

/** My Contributions: the caller's own non-deleted jobs, any visibility. */
export async function listMyJobs(userId: string, query: MyJobsQuery): Promise<JobListResult> {
  const filter: JobFilter = {
    $and: [
      {
        createdBy: userId,
        deletedAt: null,
        ...(query.visibility && { visibility: query.visibility }),
      },
      buildSearchFilter(query.q),
    ],
  };
  return listJobs(filter, userId, query.page, query.limit);
}

/** One caller's existing, non-deleted job with exactly this posting address. */
export async function hasOwnJobFrom(userId: string, sourceUrl: string): Promise<boolean> {
  const match = await Job.exists({ createdBy: userId, sourceUrl, deletedAt: null });
  return match !== null;
}

/** Missing, deleted and hidden from the viewer are all 404. */
export async function getJob(userId: string, jobId: string): Promise<JobView> {
  const job = await Job.findOne({
    _id: jobId,
    deletedAt: null,
    ...(await visibleTo(userId)),
  }).lean<LeanJob>();

  if (!job) {
    throw new AppError(404, 'NOT_FOUND', 'Job not found');
  }
  return toDetailView(job, userId);
}

export type TrackedJobState = 'AVAILABLE' | 'HIDDEN_BY_POSTER' | 'REMOVED';

/** What a user sees for a job they track. `job` is set only when the viewer may see the job. */
export interface TrackedJob {
  availability: { state: TrackedJobState; reason: JobDeletionReason | null };
  job: JobView | null;
}

export interface TrackedApplicationRef {
  id: string;
  jobId: string;
  status: ApplicationStatus;
}

/**
 * Resolves, in one batch, what the viewer sees for each job they track. The normal
 * visibility rule applies: a job the viewer can no longer see (made PRIVATE, or shared only in
 * communities they are not in) is HIDDEN_BY_POSTER and a soft-deleted job is REMOVED, and for both
 * no job content is read or returned. Holding an Application never grants access to a job.
 */
export async function resolveTrackedJobs(
  viewerId: string,
  tracked: TrackedApplicationRef[],
  options: { includeDescription: boolean },
): Promise<Map<string, TrackedJob>> {
  const jobIds = [...new Set(tracked.map((application) => application.jobId))];
  const visibleQuery = Job.find({
    _id: { $in: jobIds },
    deletedAt: null,
    ...(await visibleTo(viewerId)),
  });
  if (!options.includeDescription) {
    visibleQuery.select('-description');
  }
  const visibleJobs = await visibleQuery.lean<LeanJob[]>();

  const summaries = new Map(
    tracked.map((application) => [
      application.jobId,
      { id: application.id, status: application.status },
    ]),
  );
  const views = await toJobViews(visibleJobs, viewerId, {
    includeDescription: options.includeDescription,
    applications: summaries,
  });

  const result = new Map<string, TrackedJob>(
    views.map((view) => [
      view.id,
      { availability: { state: 'AVAILABLE', reason: null }, job: view },
    ]),
  );

  // Only the fields that decide the state are read for the rest; their content is never loaded.
  const otherIds = jobIds.filter((id) => !result.has(id));
  if (otherIds.length > 0) {
    const others = await Job.find({ _id: { $in: otherIds } }, 'deletedAt deletionReason').lean<
      { _id: Types.ObjectId; deletedAt: Date | null; deletionReason: JobDeletionReason | null }[]
    >();
    for (const other of others) {
      result.set(
        other._id.toString(),
        other.deletedAt
          ? {
              availability: { state: 'REMOVED', reason: other.deletionReason },
              job: null,
            }
          : { availability: { state: 'HIDDEN_BY_POSTER', reason: null }, job: null },
      );
    }
  }

  // A job document that no longer exists at all (not possible in V1: jobs are only soft-deleted).
  for (const id of jobIds) {
    if (!result.has(id)) {
      result.set(id, { availability: { state: 'REMOVED', reason: null }, job: null });
    }
  }
  return result;
}

type OwnedJob = Pick<
  LeanJob,
  | '_id'
  | 'createdBy'
  | 'communityIds'
  | 'communityShares'
  | 'title'
  | 'location'
  | 'employmentType'
  | 'experience'
  | 'salary'
  | 'internshipDuration'
  | 'skills'
>;

/**
 * The job, if it exists and the user created it. A non-creator gets 403 for a job they can see and
 * 404 for one they cannot, so private and community jobs never reveal their existence.
 */
async function requireCreator(userId: string, jobId: string): Promise<OwnedJob> {
  const job = await Job.findOne(
    { _id: jobId, deletedAt: null, ...(await visibleTo(userId)) },
    'createdBy communityIds communityShares title location employmentType experience salary internshipDuration skills',
  ).lean<OwnedJob>();

  if (!job) {
    throw new AppError(404, 'NOT_FOUND', 'Job not found');
  }
  if (job.createdBy.toString() !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the creator can modify this job');
  }
  return job;
}

/** Share times for a visibility update: kept communities keep theirs, added ones get now. */
function nextCommunityShares(
  job: Pick<OwnedJob, 'communityIds' | 'communityShares'>,
  communityIds: readonly string[],
): IJobCommunityShare[] {
  const previous = new Set((job.communityIds ?? []).map((id) => id.toString()));
  const existing = new Map(
    (job.communityShares ?? []).map((share) => [share.communityId.toString(), share.sharedAt]),
  );
  const sharedAt = new Date();
  const shares: IJobCommunityShare[] = [];
  for (const id of communityIds) {
    if (previous.has(id)) {
      const kept = existing.get(id);
      if (kept) {
        shares.push({ communityId: new Types.ObjectId(id), sharedAt: kept });
      }
      continue;
    }
    shares.push({ communityId: new Types.ObjectId(id), sharedAt });
  }
  return shares;
}

export async function updateJob(
  userId: string,
  jobId: string,
  input: UpdateJobInput,
): Promise<JobView> {
  const job = await requireCreator(userId, jobId);
  const { communityIds, ...fields } = input;
  const nextCommunityIds = communityIds ?? [];

  // Only communities being added are checked, so someone who has left one can still edit their job.
  // Jobs from before communities existed have no list.
  const current = new Set((job.communityIds ?? []).map((id) => id.toString()));
  await assertCanShare(userId, nextCommunityIds.filter((id) => !current.has(id)));

  // Validation sends the two together: any other visibility empties the list.
  const facetSourceFields = [
    'title',
    'location',
    'employmentType',
    'experience',
    'salary',
    'internshipDuration',
    'skills',
  ] as const;
  const changesSource = facetSourceFields.some((field) => field in fields);
  const changes = {
    ...fields,
    ...(changesSource && { facets: deriveJobFacets({ ...job, ...fields }) }),
    ...(fields.visibility !== undefined && {
      communityIds: nextCommunityIds.map((id) => new Types.ObjectId(id)),
      communityShares: nextCommunityShares(job, nextCommunityIds),
    }),
  };

  // The filter repeats the ownership check so a concurrent delete cannot be bypassed.
  const updated = await Job.findOneAndUpdate(
    { _id: jobId, createdBy: userId, deletedAt: null },
    { $set: changes },
    { returnDocument: 'after', runValidators: true },
  ).lean<LeanJob>();

  if (!updated) {
    throw new AppError(404, 'NOT_FOUND', 'Job not found');
  }
  scheduleIndexUpdate(() => indexJob(updated));
  return toDetailView(updated, userId);
}

/** Soft delete: the document stays, but every query excludes it. The reason is stored with it. */
export async function deleteJob(
  userId: string,
  jobId: string,
  reason: JobDeletionReason = 'REMOVED_BY_CREATOR',
): Promise<void> {
  await requireCreator(userId, jobId);

  const deleted = await Job.findOneAndUpdate(
    { _id: jobId, createdBy: userId, deletedAt: null },
    { $set: { deletedAt: new Date(), deletionReason: reason } },
  ).lean();

  if (!deleted) {
    throw new AppError(404, 'NOT_FOUND', 'Job not found');
  }
  scheduleIndexUpdate(() => removeJobs([deleted._id.toString()]));
}

// --- matching ----------------------------------------------------------------------------------

/** UTC midnight of the current day. A job closing today is still open. */
export function utcStartOfDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function openClosingFilter(now: Date): JobFilter {
  return {
    $or: [{ closingDate: null }, { closingDate: { $gte: utcStartOfDay(now) } }],
  };
}

export type MatchingCandidateJob = Pick<
  LeanJob,
  | '_id'
  | 'title'
  | 'company'
  | 'description'
  | 'location'
  | 'employmentType'
  | 'experience'
  | 'salary'
  | 'internshipDuration'
  | 'skills'
  | 'visibility'
  | 'createdAt'
>;

/** The visibility rule for matching candidates: PUBLIC or COMMUNITY they are an ACTIVE member of. */
async function matchingVisibilityFilter(userId: string): Promise<JobFilter> {
  const communityIds = await activeCommunityIds(userId);
  const visibilityOptions: JobFilter[] = [{ visibility: 'PUBLIC' }];
  if (communityIds.length > 0) {
    visibilityOptions.push({ visibility: 'COMMUNITY', communityIds: { $in: communityIds } });
  }
  return { $or: visibilityOptions };
}

function matchingCandidateFilter(
  userId: string,
  options: { excludeJobIds?: readonly string[]; now: Date },
): Promise<JobFilter> {
  const excluded = (options.excludeJobIds ?? []).map((id) => new Types.ObjectId(id));
  return matchingVisibilityFilter(userId).then((visibility) => {
    const conditions: JobFilter[] = [
      { deletedAt: null },
      openClosingFilter(options.now),
      visibility,
    ];
    if (excluded.length > 0) {
      conditions.push({ _id: { $nin: excluded } });
    }
    return { $and: conditions };
  });
}

export interface MatchingCandidateOptions {
  /** Jobs not to return, usually the ones the person already tracks. */
  excludeJobIds?: readonly string[];
  now?: Date;
}

const MATCHING_CANDIDATE_FIELDS =
  'title company description location employmentType experience salary internshipDuration skills visibility createdAt';

/**
 * Streams candidate jobs for matching: PUBLIC, or COMMUNITY in a community the person is an
 * ACTIVE member of. PRIVATE jobs are never candidates, not even the person's own. Deleted jobs,
 * jobs whose closing day passed (UTC) and excluded ids are left out. There is no number limit and
 * no word filter; the cursor yields one job at a time so descriptions are never all in memory.
 */
export async function* iterateMatchingCandidates(
  userId: string,
  options: MatchingCandidateOptions = {},
): AsyncGenerator<MatchingCandidateJob> {
  const now = options.now ?? new Date();
  const filter = await matchingCandidateFilter(userId, { ...options, now });
  const cursor = Job.find(filter)
    .select(MATCHING_CANDIDATE_FIELDS)
    .sort({ createdAt: -1, _id: -1 })
    .batchSize(500)
    .lean<MatchingCandidateJob[]>()
    .cursor();
  for await (const job of cursor) {
    yield job;
  }
}

/** Re-reads candidate documents by id for requesting missing vectors, in batches. */
export async function findMatchingJobsByIds(
  jobIds: readonly string[],
): Promise<MatchingCandidateJob[]> {
  if (jobIds.length === 0) {
    return [];
  }
  return Job.find({
    _id: { $in: jobIds.map((id) => new Types.ObjectId(id)) },
    deletedAt: null,
    visibility: { $in: ['PUBLIC', 'COMMUNITY'] },
  })
    .select(MATCHING_CANDIDATE_FIELDS)
    .lean<MatchingCandidateJob[]>();
}

export interface MatchingJobContent {
  jobId: string;
  content: JobContent;
}

/**
 * Loads the text of chosen matching jobs again with exactly the matching visibility rule:
 * not deleted, PUBLIC or COMMUNITY for an active member (never PRIVATE, not even the creator's
 * own), closing day not passed, and not tracked.
 */
export async function loadMatchingJobContents(
  userId: string,
  jobIds: readonly string[],
  options: MatchingCandidateOptions = {},
): Promise<MatchingJobContent[]> {
  if (jobIds.length === 0) {
    return [];
  }
  const now = options.now ?? new Date();
  const excluded = (options.excludeJobIds ?? []).map((id) => new Types.ObjectId(id));
  const conditions: JobFilter[] = [
    { _id: { $in: jobIds.map((id) => new Types.ObjectId(id)) } },
    { deletedAt: null },
    openClosingFilter(now),
    await matchingVisibilityFilter(userId),
  ];
  if (excluded.length > 0) {
    conditions.push({ _id: { $nin: excluded } });
  }
  const jobs = await Job.find({ $and: conditions }).lean<LeanJob[]>();
  return jobs.map((job) => ({ jobId: job._id.toString(), content: toJobContent(job) }));
}

export interface MatchingJobWithContent {
  job: JobView;
  content: JobContent;
}

/**
 * Job views (never including description) for the given ids, using the same visibility rule as
 * every other job read and leaving out deleted jobs and jobs whose closing day passed (UTC).
 * Passing `includeContent: true` also returns the exact text that was scored, for the outdated check.
 */
export async function findMatchingJobViews(
  viewerId: string,
  jobIds: readonly string[],
  options?: { now?: Date; includeContent?: false },
): Promise<JobView[]>;
export async function findMatchingJobViews(
  viewerId: string,
  jobIds: readonly string[],
  options: { now?: Date; includeContent: true },
): Promise<MatchingJobWithContent[]>;
export async function findMatchingJobViews(
  viewerId: string,
  jobIds: readonly string[],
  options: { now?: Date; includeContent?: boolean } = {},
): Promise<JobView[] | MatchingJobWithContent[]> {
  if (jobIds.length === 0) {
    return [];
  }
  const now = options.now ?? new Date();
  const query = Job.find({
    _id: { $in: jobIds },
    deletedAt: null,
    $and: [openClosingFilter(now), await visibleTo(viewerId)],
  });
  if (!options.includeContent) {
    // Polling never loads job descriptions unless they are needed for the outdated check.
    query.select('-description');
  }
  const jobs = await query.lean<LeanJob[]>();
  const views = await toJobViews(jobs, viewerId, { includeDescription: false });
  if (!options.includeContent) {
    return views;
  }
  const viewById = new Map(views.map((view) => [view.id, view]));
  const result: MatchingJobWithContent[] = [];
  for (const job of jobs) {
    const view = viewById.get(job._id.toString());
    if (view) {
      result.push({ job: view, content: toJobContent(job) });
    }
  }
  return result;
}

/** Loads the text of the given visible jobs, only for the matches that may have changed since scoring. */
export async function loadVisibleJobContents(
  viewerId: string,
  jobIds: readonly string[],
  options: { now?: Date } = {},
): Promise<Map<string, JobContent>> {
  const result = new Map<string, JobContent>();
  if (jobIds.length === 0) {
    return result;
  }
  const now = options.now ?? new Date();
  const jobs = await Job.find({
    _id: { $in: jobIds },
    deletedAt: null,
    $and: [openClosingFilter(now), await visibleTo(viewerId)],
  }).lean<LeanJob[]>();
  for (const job of jobs) {
    result.set(job._id.toString(), toJobContent(job));
  }
  return result;
}

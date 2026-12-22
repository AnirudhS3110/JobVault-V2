import type { QueryFilter, Types } from 'mongoose';
import { phoneDigits } from '../jobs/job-contacts.js';
import { Job, type IJob, type JobVisibility } from '../jobs/job.model.js';
import { loadJobCommunities, visibleTo } from '../jobs/jobs.service.js';
import type { ContactsQuery, ContactsResponse } from './contacts.validation.js';

interface CompanyJobRow {
  id: Types.ObjectId;
  title: string;
  visibility: JobVisibility;
  createdAt: Date;
  createdBy: Types.ObjectId;
  communityIds: Types.ObjectId[];
  contactEmails: string[];
  contactPhones: string[];
}

interface CompanyRow {
  _id: string;
  company: string;
  jobs: CompanyJobRow[];
  jobCount: number;
}

interface ContactsAggregateResult {
  companies: CompanyRow[];
  total: { count: number }[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The company name in lower case with single spaces, so "ACME  Labs" and "Acme Labs" are one company. */
function companyKeyExpression(): Record<string, unknown> {
  let text: unknown = '$company';
  for (const whitespace of ['\t', '\n', '\r', '\u000B', '\u000C', '\u00A0']) {
    text = { $replaceAll: { input: text, find: whitespace, replacement: ' ' } };
  }
  const words = {
    $filter: { input: { $split: [text, ' '] }, as: 'part', cond: { $ne: ['$$part', ''] } },
  };
  return {
    $toLower: {
      $trim: {
        input: {
          $reduce: { input: words, initialValue: '', in: { $concat: ['$$value', ' ', '$$this'] } },
        },
      },
    },
  };
}

function hasContactExpression(): Record<string, unknown> {
  return {
    $gt: [
      {
        $add: [
          { $size: { $ifNull: ['$contactEmails', []] } },
          { $size: { $ifNull: ['$contactPhones', []] } },
        ],
      },
      0,
    ],
  };
}

/**
 * Companies with contacts from the non-deleted jobs the caller can see. Grouping, ordering and
 * paging happen in MongoDB; the contacts of the selected page are merged here.
 */
export async function listContacts(
  viewerId: string,
  query: ContactsQuery,
): Promise<ContactsResponse> {
  const conditions: QueryFilter<IJob>[] = [
    { deletedAt: null },
    await visibleTo(viewerId),
    { $expr: hasContactExpression() },
  ];
  if (query.q !== undefined) {
    conditions.push({ company: new RegExp(escapeRegExp(query.q), 'i') });
  }
  const filter: QueryFilter<IJob> = { $and: conditions };

  const [result] = await Job.aggregate<ContactsAggregateResult>([
    { $match: filter },
    { $addFields: { _companyKey: companyKeyExpression() } },
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $group: {
        _id: '$_companyKey',
        company: { $first: '$company' },
        jobs: {
          $push: {
            id: '$_id',
            title: '$title',
            visibility: '$visibility',
            createdAt: '$createdAt',
            createdBy: '$createdBy',
            communityIds: { $ifNull: ['$communityIds', []] },
            contactEmails: { $ifNull: ['$contactEmails', []] },
            contactPhones: { $ifNull: ['$contactPhones', []] },
          },
        },
        jobCount: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
    {
      $facet: {
        companies: [
          { $skip: (query.page - 1) * query.limit },
          { $limit: query.limit },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ]);

  const rows = result?.companies ?? [];
  const total = result?.total[0]?.count ?? 0;
  const shownJobs = rows.flatMap((row) => row.jobs.slice(0, 3));
  const communities = await loadJobCommunities(
    shownJobs.map((job) => ({
      id: job.id.toString(),
      createdBy: job.createdBy.toString(),
      visibility: job.visibility,
      communityIds: job.communityIds,
    })),
    viewerId,
  );

  const companies = rows.map((row) => {
    const emails: string[] = [];
    const phones: string[] = [];
    const seenEmails = new Set<string>();
    const seenPhones = new Set<string>();
    for (const job of row.jobs) {
      for (const email of job.contactEmails ?? []) {
        const key = email.toLowerCase();
        if (!seenEmails.has(key)) {
          seenEmails.add(key);
          emails.push(email);
        }
      }
      for (const phone of job.contactPhones ?? []) {
        const key = phoneDigits(phone);
        if (!seenPhones.has(key)) {
          seenPhones.add(key);
          phones.push(phone);
        }
      }
    }
    return {
      company: row.company,
      emails,
      phones,
      jobs: row.jobs.slice(0, 3).map((job) => ({
        id: job.id.toString(),
        title: job.title,
        visibility: job.visibility,
        communities: communities.get(job.id.toString()) ?? [],
      })),
      jobCount: row.jobCount,
    };
  });

  return {
    companies,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

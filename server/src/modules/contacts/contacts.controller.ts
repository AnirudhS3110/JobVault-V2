import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/app-error.js';
import { listContacts } from './contacts.service.js';
import { contactsQuerySchema, contactsResponseSchema } from './contacts.validation.js';

/** The caller always comes from the verified session, never from the request body or URL. */
function currentUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user.id;
}

export const contactsHandler: RequestHandler = async (req, res) => {
  const userId = currentUserId(req);
  const query = contactsQuerySchema.parse(req.query);
  const data = contactsResponseSchema.parse(await listContacts(userId, query));
  res.status(200).json({ success: true, data });
};

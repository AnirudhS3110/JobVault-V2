import { Router } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { contactsHandler } from './contacts.controller.js';

export const contactsRouter: Router = Router();

contactsRouter.use(requireAuth);

contactsRouter.get('/', contactsHandler);

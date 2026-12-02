import { Router } from 'express';
import { authenticate } from '../../core/middleware/authenticate.js';
import { validate } from '../../core/middleware/validate.js';
import { userController } from './user.controller.js';
import { updateProfileSchema } from './user.schemas.js';

export function createUserRouter() {
  const router = Router();

  router.use(authenticate);

  router.get('/me', userController.getMe);
  router.patch('/me', validate(updateProfileSchema), userController.updateMe);
  router.get('/me/organizations', userController.getMyOrganizations);

  return router;
}

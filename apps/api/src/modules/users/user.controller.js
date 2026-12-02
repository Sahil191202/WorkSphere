import { sendSuccess } from '../../core/utils/response.js';
import { userService } from './user.service.js';

export const userController = {
  async getMe(req, res) {
    const user = await userService.getProfile(req.user.id);
    sendSuccess(res, { data: { user } });
  },

  async updateMe(req, res) {
    const user = await userService.updateProfile(req.user.id, req.validated.body);
    sendSuccess(res, { data: { user } });
  },

  async getMyOrganizations(req, res) {
    const organizations = await userService.listUserOrganizations(req.user.id);
    sendSuccess(res, { data: { organizations } });
  },
};

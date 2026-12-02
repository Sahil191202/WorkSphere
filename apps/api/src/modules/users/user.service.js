import { NotFoundError } from '../../core/errors/AppError.js';
import { userRepository } from './user.repository.js';

export const userService = {
  async getProfile(userId) {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    }
    return user;
  },

  async updateProfile(userId, updates) {
    const allowedUpdates = {};
    if (updates.name !== undefined) allowedUpdates.name = updates.name;
    if (updates.avatarUrl !== undefined) allowedUpdates.avatarUrl = updates.avatarUrl;

    const user = await userRepository.updateById(userId, { $set: allowedUpdates });
    if (!user) {
      throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    }
    return user;
  },

  async listUserOrganizations(_userId) {
    // Populated by tenants/memberships module in Milestone 3.2
    return [];
  },
};

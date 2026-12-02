import { UserModel } from './user.model.js';

export const userRepository = {
  create(data, session) {
    if (session) {
      return UserModel.create([data], { session }).then((docs) => docs[0]);
    }
    return UserModel.create(data);
  },

  findById(userId) {
    return UserModel.findById(userId).exec();
  },

  findByEmail(email, { includeSecrets = false } = {}) {
    const query = UserModel.findOne({ email: email.toLowerCase().trim() });
    if (includeSecrets) {
      query.select('+passwordHash');
    }
    return query.exec();
  },

  findByVerificationTokenHash(tokenHash) {
    return UserModel.findOne({
      emailVerificationTokenHash: tokenHash,
      emailVerificationExpiresAt: { $gt: new Date() },
    })
      .select('+emailVerificationTokenHash +emailVerificationExpiresAt')
      .exec();
  },

  findByResetTokenHash(tokenHash) {
    return UserModel.findOne({
      passwordResetTokenHash: tokenHash,
      passwordResetExpiresAt: { $gt: new Date() },
    })
      .select('+passwordResetTokenHash +passwordResetExpiresAt')
      .exec();
  },

  updateById(userId, update) {
    return UserModel.findByIdAndUpdate(userId, update, {
      new: true,
      runValidators: true,
    }).exec();
  },
};

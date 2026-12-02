import { z } from 'zod';

export const updateProfileSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(80).optional(),
      avatarUrl: z.string().url().max(500).nullable().optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one updatable field is required',
    }),
};

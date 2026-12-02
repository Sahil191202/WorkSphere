import { z } from 'zod';

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid ID format');

export const registerSchema = {
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
    email: z.string().trim().email('Valid email is required').max(255),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password must be at most 128 characters'),
  }),
};

export const loginSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email is required'),
    password: z.string().min(1, 'Password is required').max(128),
  }),
};

export const verifyEmailSchema = {
  body: z.object({
    token: z.string().trim().min(10, 'Invalid verification token'),
  }),
};

export const forgotPasswordSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email is required'),
  }),
};

export const resetPasswordSchema = {
  body: z.object({
    token: z.string().trim().min(10, 'Invalid reset token'),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password must be at most 128 characters'),
  }),
};

export const sessionIdParamSchema = {
  params: z.object({
    sessionId: objectIdString,
  }),
};

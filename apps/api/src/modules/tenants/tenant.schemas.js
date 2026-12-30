import { z } from 'zod';
import { INVITABLE_ROLES } from './invitation.model.js';

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid ID format');

export const createOrgSchema = {
  body: z.object({
    name: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(100),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers, and hyphens')
      .min(2)
      .max(60)
      .optional(),
  }),
};

export const updateOrgSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(100).optional(),
      logoUrl: z.string().url().max(500).nullable().optional(),
      settings: z
        .object({
          allowPublicProjects: z.boolean().optional(),
        })
        .optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided',
    }),
};

export const listMembersSchema = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    role: z.enum(['OWNER', ...INVITABLE_ROLES]).optional(),
  }),
};

export const createInvitationSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email is required').max(255),
    role: z.enum(INVITABLE_ROLES).default('EMPLOYEE'),
  }),
};

export const invitationTokenSchema = {
  body: z.object({
    token: z.string().trim().min(10, 'Invalid invitation token'),
  }),
};

export const updateMemberRoleSchema = {
  params: z.object({
    orgId: objectIdString,
    userId: objectIdString,
  }),
  body: z.object({
    role: z.enum(INVITABLE_ROLES),
  }),
};

export const memberUserParamSchema = {
  params: z.object({
    orgId: objectIdString,
    userId: objectIdString,
  }),
};

export const invitationIdParamSchema = {
  params: z.object({
    orgId: objectIdString,
    invitationId: objectIdString,
  }),
};

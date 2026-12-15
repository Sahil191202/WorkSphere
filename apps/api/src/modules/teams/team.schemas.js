import { z } from 'zod';

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid ID format');

export const teamIdParamSchema = {
  params: z.object({
    orgId: objectIdString,
    teamId: objectIdString,
  }),
};

export const createTeamSchema = {
  body: z.object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).optional().default(''),
    leadId: objectIdString.nullable().optional(),
    memberIds: z.array(objectIdString).max(200).optional().default([]),
  }),
};

export const listTeamsSchema = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    memberId: objectIdString.optional(),
    search: z.string().trim().max(80).optional(),
  }),
};

export const updateTeamSchema = {
  params: teamIdParamSchema.params,
  body: z
    .object({
      name: z.string().trim().min(2).max(80).optional(),
      description: z.string().trim().max(500).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided',
    }),
};

export const manageTeamMembersSchema = {
  params: teamIdParamSchema.params,
  body: z
    .object({
      leadId: objectIdString.nullable().optional(),
      addMemberIds: z.array(objectIdString).max(100).optional().default([]),
      removeMemberIds: z.array(objectIdString).max(100).optional().default([]),
    })
    .refine(
      (data) =>
        data.leadId !== undefined ||
        data.addMemberIds.length > 0 ||
        data.removeMemberIds.length > 0,
      { message: 'Provide leadId, addMemberIds, or removeMemberIds' }
    ),
};

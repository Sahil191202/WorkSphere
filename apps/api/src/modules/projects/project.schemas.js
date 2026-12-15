import { z } from 'zod';
import {
  PROJECT_PRIORITIES,
  PROJECT_STATUSES,
  PROJECT_VISIBILITIES,
} from './project.model.js';

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid ID format');

export const projectIdParamSchema = {
  params: z.object({
    orgId: objectIdString,
    projectId: objectIdString,
  }),
};

export const createProjectSchema = {
  body: z.object({
    name: z.string().trim().min(2).max(100),
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,10}$/, 'Project key must be 2-10 uppercase letters or digits'),
    description: z.string().trim().max(2000).optional().default(''),
    visibility: z.enum(PROJECT_VISIBILITIES).optional().default('PUBLIC'),
    status: z.enum(PROJECT_STATUSES).optional().default('ACTIVE'),
    priority: z.enum(PROJECT_PRIORITIES).optional().default('MEDIUM'),
    managerId: objectIdString.nullable().optional(),
    teamIds: z.array(objectIdString).max(50).optional().default([]),
    memberIds: z.array(objectIdString).max(200).optional().default([]),
    deadline: z.coerce.date().nullable().optional(),
  }),
};

export const listProjectsSchema = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(PROJECT_STATUSES).optional(),
    priority: z.enum(PROJECT_PRIORITIES).optional(),
    visibility: z.enum(PROJECT_VISIBILITIES).optional(),
    search: z.string().trim().max(100).optional(),
  }),
};

export const updateProjectSchema = {
  params: projectIdParamSchema.params,
  body: z
    .object({
      name: z.string().trim().min(2).max(100).optional(),
      description: z.string().trim().max(2000).optional(),
      visibility: z.enum(PROJECT_VISIBILITIES).optional(),
      status: z.enum(PROJECT_STATUSES).optional(),
      priority: z.enum(PROJECT_PRIORITIES).optional(),
      managerId: objectIdString.nullable().optional(),
      deadline: z.coerce.date().nullable().optional(),
      version: z.number().int().min(1).optional(),
    })
    .refine(
      (data) => Object.keys(data).some((k) => k !== 'version'),
      { message: 'At least one updatable field is required' }
    ),
};

export const manageProjectMembersSchema = {
  params: projectIdParamSchema.params,
  body: z
    .object({
      addMemberIds: z.array(objectIdString).max(100).optional().default([]),
      removeMemberIds: z.array(objectIdString).max(100).optional().default([]),
      addTeamIds: z.array(objectIdString).max(50).optional().default([]),
      removeTeamIds: z.array(objectIdString).max(50).optional().default([]),
    })
    .refine(
      (data) =>
        data.addMemberIds.length > 0 ||
        data.removeMemberIds.length > 0 ||
        data.addTeamIds.length > 0 ||
        data.removeTeamIds.length > 0,
      { message: 'Provide member or team updates' }
    ),
};

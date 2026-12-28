import { z } from 'zod';
import { TASK_PRIORITIES, TASK_STATUSES } from './task.model.js';

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid ID format');

export const projectTasksParamSchema = {
  params: z.object({
    orgId: objectIdString,
    projectId: objectIdString,
  }),
};

export const taskIdParamSchema = {
  params: z.object({
    orgId: objectIdString,
    taskId: objectIdString,
  }),
};

export const commentIdParamSchema = {
  params: z.object({
    orgId: objectIdString,
    taskId: objectIdString,
    commentId: objectIdString,
  }),
};

export const createTaskSchema = {
  params: projectTasksParamSchema.params,
  body: z.object({
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().max(10000).optional().default(''),
    status: z.enum(TASK_STATUSES).optional().default('TODO'),
    priority: z.enum(TASK_PRIORITIES).optional().default('MEDIUM'),
    order: z.number().finite().optional().default(1000),
    parentTaskId: objectIdString.nullable().optional().default(null),
    assigneeIds: z.array(objectIdString).max(25).optional().default([]),
    labels: z.array(z.string().trim().min(1).max(32)).max(20).optional().default([]),
    dueDate: z.coerce.date().nullable().optional().default(null),
  }),
};

export const listTasksSchema = {
  params: projectTasksParamSchema.params,
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    assigneeId: objectIdString.optional(),
    label: z.string().trim().max(32).optional(),
    includeSubtasks: z.coerce.boolean().optional().default(false),
    search: z.string().trim().max(100).optional(),
  }),
};

export const updateTaskSchema = {
  params: taskIdParamSchema.params,
  body: z
    .object({
      title: z.string().trim().min(2).max(200).optional(),
      description: z.string().trim().max(10000).optional(),
      status: z.enum(TASK_STATUSES).optional(),
      priority: z.enum(TASK_PRIORITIES).optional(),
      order: z.number().finite().optional(),
      assigneeIds: z.array(objectIdString).max(25).optional(),
      labels: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
      dueDate: z.coerce.date().nullable().optional(),
      version: z.number().int().min(1, 'version is required for optimistic locking'),
    })
    .refine((data) => Object.keys(data).some((k) => k !== 'version'), {
      message: 'At least one updatable field is required',
    }),
};

export const bulkUpdateTasksSchema = {
  body: z
    .object({
      taskIds: z.array(objectIdString).min(1).max(50),
      status: z.enum(TASK_STATUSES).optional(),
      priority: z.enum(TASK_PRIORITIES).optional(),
      assigneeIds: z.array(objectIdString).max(25).optional(),
    })
    .refine(
      (data) =>
        data.status !== undefined ||
        data.priority !== undefined ||
        data.assigneeIds !== undefined,
      { message: 'Provide status, priority, or assigneeIds to update' }
    ),
};

export const createCommentSchema = {
  params: taskIdParamSchema.params,
  body: z.object({
    body: z.string().trim().min(1).max(5000),
    mentions: z.array(objectIdString).max(25).optional().default([]),
  }),
};

export const listCommentsSchema = {
  params: taskIdParamSchema.params,
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }),
};

export const updateCommentSchema = {
  params: commentIdParamSchema.params,
  body: z.object({
    body: z.string().trim().min(1).max(5000),
  }),
};

import { z } from 'zod';
import { ALL_BUNDLE, ICON_MAX_PADDING, SLUG_PATTERN, SUBJECT_TYPES, TARGET_TYPES, USERNAME_PATTERN } from './constants.js';

const id = z.string().min(1).max(64);
const slug = z.string().trim().toLowerCase().regex(SLUG_PATTERN, 'Use lowercase letters, numbers and dashes.');
const name = z.string().trim().min(1, 'Required.').max(80);
const description = z.string().trim().max(300).nullable().optional();
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #rrggbb colour.');

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_PATTERN, '2–32 characters: letters, numbers, dot, dash, underscore.');
export const passwordSchema = z.string().min(8, 'At least 8 characters.').max(200);

export const loginSchema = z.object({ login: z.string().trim().min(1).max(200), password: z.string().min(1).max(200) });
export const changePasswordSchema = z.object({ currentPassword: z.string().max(200).optional(), newPassword: passwordSchema });

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1, 'Required.').max(80).optional(),
  email: z.email().trim().toLowerCase().nullable().optional(),
});

export const createUserSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().max(80).optional(),
  email: z.email().trim().toLowerCase().optional(),
  isAdmin: z.boolean().default(false),
  groupIds: z.array(id).default([]),
});
export const updateUserSchema = z.object({
  displayName: z.string().trim().max(80).optional(),
  email: z.email().trim().toLowerCase().nullable().optional(),
  isAdmin: z.boolean().optional(),
  groupIds: z.array(id).optional(),
});

export const iconParamsSchema = z.object({
  background: hexColor,
  padding: z.number().min(0).max(ICON_MAX_PADDING),
});

export const clipInputSchema = z.object({
  name,
  slug: slug.optional(),
  url: z
    .url({ protocol: /^https?$/, message: 'Use an http(s) URL.' })
    .trim()
    .max(2000),
  description,
  fullScreen: z.boolean().default(true),
  isRemovable: z.boolean().default(true),
  iconId: id.nullable().optional(),
  suggestedApp: z
    .object({
      name: z.string().trim().min(1, 'Required.').max(80),
      url: z
        .url({ protocol: /^(https?|itms-apps)$/, message: 'Use an App Store link (https:// or itms-apps://).' })
        .trim()
        .max(2000),
      note: z.string().trim().max(200).nullable().optional(),
    })
    .nullable()
    .optional(),
});
export const clipUpdateSchema = clipInputSchema.partial();

export const bundleInputSchema = z.object({
  name,
  slug: slug.refine((s) => s !== ALL_BUNDLE, `"${ALL_BUNDLE}" is reserved.`).optional(),
  description,
  clipIds: z.array(id).default([]),
});
export const bundleUpdateSchema = bundleInputSchema.partial();

export const groupInputSchema = z.object({ name, userIds: z.array(id).default([]) });
export const groupUpdateSchema = groupInputSchema.partial();

export const grantInputSchema = z.object({
  subjectType: z.enum(SUBJECT_TYPES),
  subjectId: id,
  targetType: z.enum(TARGET_TYPES),
  targetId: id,
});

/** Replaces every grant of one subject (user or group) at once — what the admin UI edits. */
export const subjectGrantsSchema = z.object({
  clipIds: z.array(id).default([]),
  bundleIds: z.array(id).default([]),
});

export const selectionSchema = z.object({
  bundles: z.array(z.string().max(64)).max(200),
  optOut: z.array(id).max(2000),
  optIn: z.array(id).max(2000).default([]),
});

export const settingsSchema = z.object({
  organization: z.string().trim().min(1).max(80),
  consentText: z.string().trim().max(500),
  profileName: z.string().trim().min(1).max(120),
  profileDescription: z.string().trim().max(300),
  identifierPrefix: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/, 'Use reverse-DNS, e.g. dev.example.homeclip'),
});

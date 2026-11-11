import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import {
  bundleInputSchema,
  bundleUpdateSchema,
  clipInputSchema,
  clipUpdateSchema,
  createUserSchema,
  groupInputSchema,
  groupUpdateSchema,
  type Settings,
  settingsSchema,
  subjectGrantsSchema,
  updateUserSchema,
} from '@homeclip/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { GrantsService } from '../access/grants.service.js';
import { BundlesService } from '../bundles/bundles.service.js';
import { ClipsService, toClipView } from '../clips/clips.service.js';
import { AdminOnly, Auth, type AuthContext, ZodPipe } from '../common/http.js';
import { GroupsService } from '../groups/groups.service.js';
import { ProfilesService } from '../profiles/profiles.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { UsersService } from '../users/users.service.js';

const accessSchema = z.object({ userIds: z.array(z.string().max(64)).default([]), groupIds: z.array(z.string().max(64)).default([]) });
type Access = z.infer<typeof accessSchema>;
type SubjectGrantsInput = z.infer<typeof subjectGrantsSchema>;

@Controller('admin/clips')
@AdminOnly()
export class AdminClipsController {
  constructor(
    private readonly clips: ClipsService,
    private readonly grants: GrantsService,
  ) {}

  @Get()
  async list() {
    return (await this.clips.all()).map(toClipView);
  }

  @Post()
  create(@Body(new ZodPipe(clipInputSchema)) body: z.infer<typeof clipInputSchema>) {
    return this.clips.create(body);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body(new ZodPipe(clipUpdateSchema)) body: z.infer<typeof clipUpdateSchema>) {
    return this.clips.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.clips.remove(id);
  }

  /** Who the clip is granted to directly (not via bundles). */
  @Get(':id/access')
  async access(@Param('id') id: string) {
    await this.clips.get(id);
    return this.grants.forTarget('clip', id);
  }

  @Put(':id/access')
  async setAccess(@Param('id') id: string, @Body(new ZodPipe(accessSchema)) body: Access) {
    await this.clips.get(id);
    await this.grants.setForTarget('clip', id, body);
    return this.grants.forTarget('clip', id);
  }
}

@Controller('admin/bundles')
@AdminOnly()
export class AdminBundlesController {
  constructor(
    private readonly bundles: BundlesService,
    private readonly grants: GrantsService,
  ) {}

  @Get()
  list() {
    return this.bundles.all();
  }

  @Post()
  create(@Body(new ZodPipe(bundleInputSchema)) body: z.infer<typeof bundleInputSchema>) {
    return this.bundles.create(body);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body(new ZodPipe(bundleUpdateSchema)) body: z.infer<typeof bundleUpdateSchema>) {
    return this.bundles.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.bundles.remove(id);
  }

  @Get(':id/access')
  async access(@Param('id') id: string) {
    await this.bundles.get(id);
    return this.grants.forTarget('bundle', id);
  }

  @Put(':id/access')
  async setAccess(@Param('id') id: string, @Body(new ZodPipe(accessSchema)) body: Access) {
    await this.bundles.get(id);
    await this.grants.setForTarget('bundle', id, body);
    return this.grants.forTarget('bundle', id);
  }
}

@Controller('admin/users')
@AdminOnly()
export class AdminUsersController {
  constructor(
    private readonly users: UsersService,
    private readonly grants: GrantsService,
    private readonly profiles: ProfilesService,
  ) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@Body(new ZodPipe(createUserSchema)) body: z.infer<typeof createUserSchema>) {
    return this.users.createWithTempPassword(body);
  }

  @Patch(':id')
  update(@Auth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(updateUserSchema)) body: z.infer<typeof updateUserSchema>) {
    return this.users.update(auth.user.id, id, body);
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  resetPassword(@Param('id') id: string) {
    return this.users.resetPassword(id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.users.remove(auth.user.id, id);
  }

  @Get(':id/grants')
  async getGrants(@Param('id') id: string) {
    await this.users.byId(id);
    return this.grants.forSubject('user', id);
  }

  @Put(':id/grants')
  async setGrants(@Param('id') id: string, @Body(new ZodPipe(subjectGrantsSchema)) body: SubjectGrantsInput) {
    await this.users.byId(id);
    return this.grants.setForSubject('user', id, body);
  }

  /** What this user sees (catalog) — lets the admin check visibility rules. */
  @Get(':id/catalog')
  async catalog(@Param('id') id: string) {
    return this.profiles.catalog(await this.users.byId(id));
  }

  /** The raw .mobileconfig this user's current selection produces. `?download=1` saves it as a file. */
  @Get(':id/profile')
  async preview(@Param('id') id: string, @Query('download') download: string | undefined, @Res() res: Response) {
    const user = await this.users.byId(id);
    const xml = await this.profiles.render(user);
    if (download === '1') {
      res.setHeader('Content-Type', 'application/x-apple-aspen-config; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${await this.profiles.filename(user)}"`);
    } else {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    }
    res.send(xml);
  }
}

@Controller('admin/groups')
@AdminOnly()
export class AdminGroupsController {
  constructor(
    private readonly groups: GroupsService,
    private readonly grants: GrantsService,
  ) {}

  @Get()
  list() {
    return this.groups.list();
  }

  @Post()
  create(@Body(new ZodPipe(groupInputSchema)) body: z.infer<typeof groupInputSchema>) {
    return this.groups.create(body);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body(new ZodPipe(groupUpdateSchema)) body: z.infer<typeof groupUpdateSchema>) {
    return this.groups.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.groups.remove(id);
  }

  @Get(':id/grants')
  async getGrants(@Param('id') id: string) {
    await this.groups.get(id);
    return this.grants.forSubject('group', id);
  }

  @Put(':id/grants')
  async setGrants(@Param('id') id: string, @Body(new ZodPipe(subjectGrantsSchema)) body: SubjectGrantsInput) {
    await this.groups.get(id);
    return this.grants.setForSubject('group', id, body);
  }
}

@Controller('admin/settings')
@AdminOnly()
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get() {
    return this.settings.get();
  }

  @Put()
  update(@Body(new ZodPipe(settingsSchema)) body: Settings) {
    return this.settings.update(body);
  }
}

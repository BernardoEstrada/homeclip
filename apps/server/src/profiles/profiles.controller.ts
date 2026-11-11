import { Body, Controller, Get, HttpCode, Param, Post, Put, Res } from '@nestjs/common';
import { type Selection, selectionSchema } from '@homeclip/shared';
import type { Response } from 'express';
import { Auth, type AuthContext, Public, ZodPipe } from '../common/http.js';
import { ProfilesService } from './profiles.service.js';

@Controller()
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get('me/catalog')
  catalog(@Auth() auth: AuthContext) {
    return this.profiles.catalog(auth.user);
  }

  @Put('me/selection')
  saveSelection(@Auth() auth: AuthContext, @Body(new ZodPipe(selectionSchema)) body: Selection) {
    return this.profiles.saveSelection(auth.user, body);
  }

  @Post('me/install')
  @HttpCode(200)
  install(@Auth() auth: AuthContext) {
    return this.profiles.install(auth.user);
  }

  /**
   * The profile download. Public because the signed token in the path is the credential: Safari
   * hands the file to iOS Settings, which must be able to fetch it without extra headers.
   */
  @Get('profiles/:token/:filename')
  @Public()
  async download(@Param('token') token: string, @Res() res: Response) {
    const { xml, filename } = await this.profiles.download(token);
    res.setHeader('Content-Type', 'application/x-apple-aspen-config; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(xml);
  }
}

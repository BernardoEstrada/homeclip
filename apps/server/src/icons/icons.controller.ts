import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ICON_MAX_UPLOAD_BYTES, iconParamsSchema } from '@homeclip/shared';
import type { Response } from 'express';
import { AdminOnly, ZodPipe } from '../common/http.js';
import { IconsService, toIconView } from './icons.service.js';

@Controller('icons')
export class IconsController {
  constructor(private readonly icons: IconsService) {}

  /** Content-addressed icon files (originals and renders). Any signed-in user. */
  @Get('file/:name')
  async file(@Param('name') name: string, @Res() res: Response) {
    const buf = await this.icons.readFile(name.replace(/\.png$/, ''));
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.send(buf);
  }

  @Get(':id')
  @AdminOnly()
  async get(@Param('id') id: string) {
    return toIconView(await this.icons.get(id));
  }

  /** Upload a PNG (multipart field "file"). Returns the icon with suggested editor settings applied. */
  @Post()
  @AdminOnly()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: ICON_MAX_UPLOAD_BYTES, files: 1 } }))
  upload(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose a PNG file.');
    return this.icons.upload(file.buffer);
  }

  @Patch(':id')
  @AdminOnly()
  update(@Param('id') id: string, @Body(new ZodPipe(iconParamsSchema)) body: { background: string; padding: number }) {
    return this.icons.update(id, body);
  }
}

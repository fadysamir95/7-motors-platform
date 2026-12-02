import { BadRequestException, Controller, Get, Post, Patch, Delete, Body, Param, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { VehiclesService } from './vehicles.service';
import { MAX_IMAGE_BYTES } from './vehicle-images';
import { CreateVehicleModelDto, UpdateVehicleModelDto } from './dto/vehicle-model.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('vehicles')
export class VehiclesController {
  constructor(private service: VehiclesService) {}

  @Get()
  list(@Query('active') active?: string, @Query('topLevel') topLevel?: string) {
    return this.service.list(active === 'true', topLevel === 'true');
  }

  /** Staff upload one photo (multipart field "file"); the answer is its address, which the version form then saves. Declared before ':id' routes. */
  @Post('images')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 } }))
  uploadGalleryImage(@UploadedFile() file?: { buffer: Buffer }) {
    if (!file) throw new BadRequestException('Send the photo in a "file" field');
    return this.service.uploadImage(file);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.service.get(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  create(@Body() dto: CreateVehicleModelDto) {
    return this.service.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  update(@Param('id') id: string, @Body() dto: UpdateVehicleModelDto) {
    return this.service.update(id, dto);
  }

  /** Multipart upload, field name "file". The type is decided from the file's bytes, not from what the client claims. */
  @Post(':id/image')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 } }))
  uploadImage(@Param('id') id: string, @UploadedFile() file?: { buffer: Buffer }) {
    if (!file) throw new BadRequestException('Send the photo in a "file" field');
    return this.service.setImage(id, file);
  }

  @Delete(':id/image')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  clearImage(@Param('id') id: string) {
    return this.service.clearImage(id);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}

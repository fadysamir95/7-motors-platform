import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVehicleModelDto, UpdateVehicleModelDto } from './dto/vehicle-model.dto';
import { IMAGE_FILE_RE, IMAGE_URL_PREFIX, MAX_IMAGE_BYTES, sniffImage, uploadDir } from './vehicle-images';

@Injectable()
export class VehiclesService {
  constructor(private prisma: PrismaService) {}

  list(activeOnly = false) {
    return this.prisma.vehicleModel.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { generations: true },
    });
  }

  async get(id: string) {
    const m = await this.prisma.vehicleModel.findUnique({
      where: { id },
      include: { generations: true, variants: true },
    });
    if (!m) throw new NotFoundException('Vehicle model not found');
    return m;
  }

  /** A short name that is already taken answers 409 instead of a server error. */
  private rethrowTaken(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('A model with this short name already exists');
    throw e;
  }

  async create(dto: CreateVehicleModelDto) {
    try {
      return await this.prisma.vehicleModel.create({ data: dto });
    } catch (e) {
      this.rethrowTaken(e);
    }
  }

  async update(id: string, dto: UpdateVehicleModelDto) {
    await this.get(id);
    try {
      return await this.prisma.vehicleModel.update({ where: { id }, data: dto });
    } catch (e) {
      this.rethrowTaken(e);
    }
  }

  async remove(id: string) {
    await this.get(id);
    // The database would quietly detach listings/bookings and drop part compatibility, so refuse instead.
    const [listings, bookings, compatible] = await Promise.all([
      this.prisma.carListing.count({ where: { modelId: id } }),
      this.prisma.serviceBooking.count({ where: { modelId: id } }),
      this.prisma.productVehicleCompatibility.count({ where: { modelId: id } }),
    ]);
    if (listings + bookings + compatible > 0) {
      throw new ConflictException('This model is used by parts, bookings or listings and cannot be deleted; hide it instead');
    }
    const deleted = await this.prisma.vehicleModel.delete({ where: { id } });
    await this.removeFile(deleted.imageUrl);
    return deleted;
  }

  /** Stores an uploaded photo for the model and returns the updated model. The previous uploaded photo, if any, is deleted. */
  async setImage(id: string, file: { buffer: Buffer }) {
    const model = await this.get(id);
    if (!file.buffer?.length || file.buffer.length > MAX_IMAGE_BYTES) throw new BadRequestException('The image is empty or too large');
    const kind = sniffImage(file.buffer);
    if (!kind) throw new BadRequestException('Only PNG, JPEG or WebP images are accepted');
    const name = `${randomUUID()}.${kind.ext}`;
    await mkdir(uploadDir(), { recursive: true });
    await writeFile(join(uploadDir(), name), file.buffer);
    try {
      const updated = await this.prisma.vehicleModel.update({ where: { id }, data: { imageUrl: `${IMAGE_URL_PREFIX}${name}` } });
      await this.removeFile(model.imageUrl);
      return updated;
    } catch (e) {
      await this.removeFile(`${IMAGE_URL_PREFIX}${name}`);
      throw e;
    }
  }

  async clearImage(id: string) {
    const model = await this.get(id);
    const updated = await this.prisma.vehicleModel.update({ where: { id }, data: { imageUrl: null } });
    await this.removeFile(model.imageUrl);
    return updated;
  }

  /** Deletes a file this service stored. Links to other places, and anything that is not one of our generated names, are left alone. */
  private async removeFile(url?: string | null) {
    if (!url?.startsWith(IMAGE_URL_PREFIX)) return;
    const name = url.slice(IMAGE_URL_PREFIX.length);
    if (!IMAGE_FILE_RE.test(name)) return;
    await unlink(join(uploadDir(), name)).catch(() => undefined);
  }
}

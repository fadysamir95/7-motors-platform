import { randomUUID } from 'crypto';
import { mkdir, stat, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVehicleModelDto, MIN_VEHICLE_YEAR, UpdateVehicleModelDto } from './dto/vehicle-model.dto';
import { IMAGE_FILE_RE, IMAGE_URL_PREFIX, MAX_IMAGE_BYTES, sniffImage, uploadDir } from './vehicle-images';

@Injectable()
export class VehiclesService {
  constructor(private prisma: PrismaService) {}

  /**
   * Every model (or only the active ones). `topLevel` leaves out the models that sit under another one, which is what the
   * browse page shows first. Each row carries `childCount` (its active subcategories) so the page knows whether to ask for one.
   */
  async list(activeOnly = false, topLevel = false) {
    const rows = await this.prisma.vehicleModel.findMany({
      where: { ...(activeOnly ? { isActive: true } : {}), ...(topLevel ? { parentId: null } : {}) },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { generations: true, children: { where: activeOnly ? { isActive: true } : undefined, select: { id: true } } },
    });
    return rows.map(({ children, ...m }) => ({ ...m, childCount: children.length }));
  }

  async get(id: string) {
    const m = await this.prisma.vehicleModel.findUnique({
      where: { id },
      include: {
        generations: true,
        variants: true,
        images: { orderBy: { position: 'asc' } },
        parent: { select: { id: true, name: true, slug: true } },
        children: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] },
      },
    });
    if (!m) throw new NotFoundException('Vehicle model not found');
    return m;
  }

  /**
   * A model may sit under one top-level model: the parent must exist and have no parent itself, and a model that already
   * has subcategories cannot be put under another one. That keeps the tree one level deep, so it can never loop.
   */
  private async assertValidParent(modelId: string | null, parentId: string | null | undefined) {
    if (!parentId) return;
    if (parentId === modelId) throw new BadRequestException('A model cannot be its own parent');
    const parent = await this.prisma.vehicleModel.findUnique({ where: { id: parentId }, select: { parentId: true } });
    if (!parent) throw new BadRequestException('The parent model does not exist');
    if (parent.parentId) throw new BadRequestException('Subcategories can only go under a top-level model');
    if (modelId && (await this.prisma.vehicleModel.count({ where: { parentId: modelId } })) > 0) {
      throw new BadRequestException('This model has subcategories of its own, so it cannot go under another model');
    }
  }

  /** A short name that is already taken answers 409 instead of a server error. */
  private rethrowTaken(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('A model with this short name already exists');
    throw e;
  }

  /** First year from MIN_VEHICLE_YEAR to next year; last year (empty = still produced) not before the first and not later than next year. */
  private assertYears(from: number | null | undefined, to: number | null | undefined) {
    const max = new Date().getFullYear() + 1;
    if (from != null && (from < MIN_VEHICLE_YEAR || from > max)) throw new BadRequestException(`The first production year must be between ${MIN_VEHICLE_YEAR} and ${max}`);
    if (to != null && (to < MIN_VEHICLE_YEAR || to > max)) throw new BadRequestException(`The last production year must be between ${MIN_VEHICLE_YEAR} and ${max}`);
    if (from != null && to != null && from > to) throw new BadRequestException('The first production year cannot be after the last one');
  }

  /** Each photo must be a file the upload endpoint really stored (an address alone proves nothing). */
  private async assertImagesExist(urls: string[]) {
    for (const url of urls) {
      const name = url.slice(IMAGE_URL_PREFIX.length);
      const ok = url.startsWith(IMAGE_URL_PREFIX) && IMAGE_FILE_RE.test(name) && (await stat(join(uploadDir(), name)).then((s) => s.isFile(), () => false));
      if (!ok) throw new BadRequestException('One of the photos was not uploaded; upload it again');
    }
  }

  /** Photos of this gallery (and the old single photo) that no model shows any more are deleted from disk. */
  private async removeUnusedFiles(urls: (string | null | undefined)[]) {
    for (const url of new Set(urls)) {
      if (!url?.startsWith(IMAGE_URL_PREFIX)) continue;
      const [inGallery, asPrimary] = await Promise.all([this.prisma.vehicleModelImage.count({ where: { url } }), this.prisma.vehicleModel.count({ where: { imageUrl: url } })]);
      if (inGallery + asPrimary === 0) await this.removeFile(url);
    }
  }

  async create(dto: CreateVehicleModelDto) {
    await this.assertValidParent(null, dto.parentId);
    this.assertYears(dto.yearFrom, dto.yearTo);
    await this.assertImagesExist(dto.images);
    const { images, ...fields } = dto;
    try {
      const created = await this.prisma.vehicleModel.create({
        data: { ...fields, imageUrl: images[0], images: { create: images.map((url, position) => ({ url, position })) } },
        select: { id: true },
      });
      return await this.get(created.id);
    } catch (e) {
      this.rethrowTaken(e);
    }
  }

  async update(id: string, dto: UpdateVehicleModelDto) {
    const current = await this.get(id);
    await this.assertValidParent(id, dto.parentId);
    // The years are checked as they will be after the change, so moving only one of them cannot cross the other.
    if (dto.yearFrom !== undefined || dto.yearTo !== undefined) {
      this.assertYears(dto.yearFrom !== undefined ? dto.yearFrom : current.yearFrom, dto.yearTo !== undefined ? dto.yearTo : current.yearTo);
    }
    const { images, ...fields } = dto;
    if (images) await this.assertImagesExist(images);
    try {
      await this.prisma.$transaction(async (tx) => {
        if (images) {
          await tx.vehicleModelImage.deleteMany({ where: { modelId: id } });
          await tx.vehicleModelImage.createMany({ data: images.map((url, position) => ({ modelId: id, url, position })) });
        }
        await tx.vehicleModel.update({ where: { id }, data: { ...fields, ...(images ? { imageUrl: images[0] } : {}) } });
      });
    } catch (e) {
      this.rethrowTaken(e);
    }
    if (images) await this.removeUnusedFiles([...current.images.map((i) => i.url), current.imageUrl]);
    return this.get(id);
  }

  /**
   * Stores one uploaded photo and returns its address (the editor then saves the five addresses with the version).
   * Nothing is attached to a model here; a photo that is never saved stays on disk (no cleanup job yet).
   */
  async uploadImage(file: { buffer: Buffer }) {
    if (!file.buffer?.length || file.buffer.length > MAX_IMAGE_BYTES) throw new BadRequestException('The image is empty or too large');
    const kind = sniffImage(file.buffer);
    if (!kind) throw new BadRequestException('Only PNG, JPEG or WebP images are accepted');
    const name = `${randomUUID()}.${kind.ext}`;
    await mkdir(uploadDir(), { recursive: true });
    await writeFile(join(uploadDir(), name), file.buffer);
    return { url: `${IMAGE_URL_PREFIX}${name}` };
  }

  async remove(id: string) {
    await this.get(id);
    // The database would quietly detach listings/bookings and drop part compatibility, so refuse instead.
    const subcategories = await this.prisma.vehicleModel.count({ where: { parentId: id } });
    if (subcategories > 0) throw new ConflictException('This model has subcategories; move or delete them first');
    const [listings, bookings, compatible] = await Promise.all([
      this.prisma.carListing.count({ where: { modelId: id } }),
      this.prisma.serviceBooking.count({ where: { modelId: id } }),
      this.prisma.productVehicleCompatibility.count({ where: { modelId: id } }),
    ]);
    if (listings + bookings + compatible > 0) {
      throw new ConflictException('This model is used by parts, bookings or listings and cannot be deleted; hide it instead');
    }
    const gallery = (await this.prisma.vehicleModelImage.findMany({ where: { modelId: id }, select: { url: true } })).map((i) => i.url);
    const deleted = await this.prisma.vehicleModel.delete({ where: { id } }); // the gallery rows go with it
    await this.removeUnusedFiles([...gallery, deleted.imageUrl]);
    return deleted;
  }

  /** The single-photo calls would let the primary photo drift away from the gallery's first image, so they stop once a gallery exists. */
  private assertNoGallery(model: { images: unknown[] }) {
    if (model.images.length > 0) throw new ConflictException('This version has a photo gallery; replace its images instead');
  }

  /** Stores an uploaded photo for the model and returns the updated model. The previous uploaded photo, if any, is deleted. */
  async setImage(id: string, file: { buffer: Buffer }) {
    const model = await this.get(id);
    this.assertNoGallery(model);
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
    this.assertNoGallery(model);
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

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVehicleModelDto, UpdateVehicleModelDto } from './dto/vehicle-model.dto';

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
    return this.prisma.vehicleModel.delete({ where: { id } });
  }
}

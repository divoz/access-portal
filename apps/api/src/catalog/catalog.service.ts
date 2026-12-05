import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Active systems with their active access levels. A system with no active
   * level is left out: there is nothing to request. Systems by name; levels
   * by risk (low, medium, high, the enum's order) then name.
   *
   * Levels not requestable by contractors are included, flagged, for everyone:
   * the rule itself is a hard check when a request is created.
   */
  async systems() {
    const systems = await this.prisma.system.findMany({
      where: { active: true, levels: { some: { active: true } } },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        key: true,
        name: true,
        description: true,
        levels: {
          where: { active: true },
          orderBy: [{ riskLevel: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            key: true,
            name: true,
            description: true,
            riskLevel: true,
            maxDurationDays: true,
            requiresSecuritySignoff: true,
            requestableByContractors: true,
          },
        },
      },
    });
    return { systems };
  }
}

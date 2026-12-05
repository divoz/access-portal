import { Controller, Get } from '@nestjs/common';
import { RequirePermission } from '../access/access.decorators.js';
import { CatalogService } from './catalog.service.js';

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('systems')
  @RequirePermission('catalog:read')
  systems() {
    return this.catalog.systems();
  }
}

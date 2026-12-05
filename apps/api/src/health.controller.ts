import { Controller, Get } from '@nestjs/common';
import { Public } from './access/access.decorators.js';

@Controller('healthz')
export class HealthController {
  @Get()
  @Public()
  check() {
    return { status: 'ok' };
  }
}

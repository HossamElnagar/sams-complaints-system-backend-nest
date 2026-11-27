import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { BranchesService } from './branches.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guards.js';
import { RolesGuard } from '../auth/guards/roles.guards.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';

@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  async findAll(@Query('active') active?: string) {
    const onlyActive = active !== 'false';
    return this.branchesService.findAll(onlyActive);
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    return this.branchesService.findById(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(AdminRole.SUPER_ADMIN)
  async create(@Body() data: { name: string; code: string; isActive?: boolean }) {
    return this.branchesService.create(data);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(AdminRole.SUPER_ADMIN)
  async update(
    @Param('id') id: string,
    @Body() data: Partial<{ name: string; code: string; isActive: boolean }>,
  ) {
    return this.branchesService.update(id, data);
  }
}

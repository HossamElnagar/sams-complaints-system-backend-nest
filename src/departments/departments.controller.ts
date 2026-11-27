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
import { DepartmentsService } from './departments.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guards.js';
import { RolesGuard } from '../auth/guards/roles.guards.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';

@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departmentsService: DepartmentsService) {}

  @Get('branch/:branchId')
  async findByBranch(
    @Param('branchId') branchId: string,
    @Query('active') active?: string,
  ) {
    const onlyActive = active !== 'false';
    return this.departmentsService.findByBranch(branchId, onlyActive);
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    return this.departmentsService.findById(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(AdminRole.SUPER_ADMIN)
  async create(
    @Body() data: { name: string; code: string; branchId: string; isActive?: boolean },
  ) {
    return this.departmentsService.create(data);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(AdminRole.SUPER_ADMIN)
  async update(
    @Param('id') id: string,
    @Body() data: Partial<{ name: string; code: string; isActive: boolean }>,
  ) {
    return this.departmentsService.update(id, data);
  }
}

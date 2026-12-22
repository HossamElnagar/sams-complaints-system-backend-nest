import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AnalyticsService } from './analytics.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guards.js';
import { RolesGuard } from '../auth/guards/roles.guards.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';
import { AuthenticatedUser } from '../common/scopers/tenancy.scoper.js';

@Controller('analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('summary')
  @Roles(AdminRole.ACADEMY_PRESIDENT, AdminRole.CENTRAL_COMPLAINTS_HEAD)
  async getSummary(@Query('range') range?: string) {
    return this.analyticsService.getExecutiveSummary(range);
  }

  @Get('branches')
  @Roles(AdminRole.ACADEMY_PRESIDENT, AdminRole.CENTRAL_COMPLAINTS_HEAD)
  async getBranchBreakdown(@Query('range') range?: string) {
    return this.analyticsService.getBranchBreakdown(range);
  }

  @Get('branches/:branchId')
  @Roles(
    AdminRole.ACADEMY_PRESIDENT,
    AdminRole.CENTRAL_COMPLAINTS_HEAD,
    AdminRole.BRANCH_DEAN,
  )
  async getBranchScorecard(
    @Param('branchId') branchId: string,
    @Req() req: any,
    @Query('range') range?: string,
  ) {
    const user: AuthenticatedUser = req.user;
    return this.analyticsService.getBranchScorecard(branchId, user, range);
  }

  @Get('staff-reopen')
  @Roles(AdminRole.ACADEMY_PRESIDENT, AdminRole.CENTRAL_COMPLAINTS_HEAD)
  async getStaffReopenRates(@Query('range') range?: string) {
    return this.analyticsService.getStaffReopenRates(range);
  }

  @Get('categories')
  @Roles(AdminRole.ACADEMY_PRESIDENT, AdminRole.CENTRAL_COMPLAINTS_HEAD)
  async getCategoryBreakdown(@Query('range') range?: string) {
    return this.analyticsService.getCategoryBreakdown(range);
  }

  @Get('escalations')
  @Roles(AdminRole.ACADEMY_PRESIDENT)
  async getRecentEscalations(
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    const parsed = limit !== undefined ? Number(limit) : 20;
    const numLimit =
      Number.isFinite(parsed) && parsed > 0
        ? Math.min(Math.floor(parsed), 20)
        : 20;
    return this.analyticsService.getRecentEscalations(numLimit, cursor);
  }

  @Get('export/csv')
  @Roles(AdminRole.ACADEMY_PRESIDENT, AdminRole.CENTRAL_COMPLAINTS_HEAD)
  async exportCsv(
    @Res() res: Response,
    @Query('range') range?: string,
    @Req() req?: any,
  ) {
    const excludePresidentEscalations =
      req?.user?.role === AdminRole.CENTRAL_COMPLAINTS_HEAD;
    const csvContent = await this.analyticsService.generateCsvReport(
      range,
      excludePresidentEscalations,
    );

    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `sams-complaints-report-${dateStr}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(csvContent);
  }
}

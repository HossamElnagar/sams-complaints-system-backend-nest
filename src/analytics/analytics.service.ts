import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ClosureType,
  Ticket,
  TicketDocument,
  TicketStatus,
} from '../tickets/schemas/ticket.schema.js';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema.js';
import { Department, DepartmentDocument } from '../departments/schemas/department.schema.js';
import { Admin, AdminDocument } from '../admins/schemas/admin.schema.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';
import {
  AuthenticatedUser,
  TenancyScoper,
} from '../common/scopers/tenancy.scoper.js';

export type AnalyticsRange = '7d' | '30d' | '90d' | 'all';
export type BranchHealthStatus = 'excellent' | 'warning' | 'critical' | 'no_data';

export interface ExecutiveSummaryDto {
  range: AnalyticsRange;
  totalTickets: number;
  openTickets: number;
  inProgressTickets: number;
  resolvedTickets: number;
  pendingConfirmationTickets: number;
  closedTickets: number;
  reopenedTickets: number;
  everReopenedTickets: number;
  centralEscalatedReopens: number;
  rejectedTickets: number;
  overdueTickets: number;
  escalatedCount: number;
  resolutionRate: number;
  reopenRate: number;
  slaComplianceRate: number | null;
  averageResolutionHours: number;
  averageStudentRating: number | null;
  ratedTicketsCount: number;
}

export interface BranchAnalyticsDto {
  branchId: string;
  name: string;
  code: string;
  total: number;
  resolved: number;
  closed: number;
  inProgress: number;
  reopened: number;
  rejected: number;
  overdueCount: number;
  everReopened: number;
  escalated: number;
  resolutionRate: number;
  rejectionRate: number;
  reopenRate: number;
  avgResponseHours: number | null;
  slaComplianceRate: number | null;
  healthStatus: BranchHealthStatus;
}

export interface DepartmentAnalyticsDto {
  departmentId: string;
  name: string;
  code: string;
  total: number;
  resolved: number;
  inProgress: number;
  reopened: number;
  rejected: number;
  overdueCount: number;
  resolutionRate: number;
  reopenRate: number;
  avgResponseHours: number | null;
  slaComplianceRate: number | null;
}

export interface StalledTicketDto {
  _id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  departmentName: string;
  createdAt: string;
  dispatchedAt: string | null;
  elapsedHours: number;
  isOverdue: boolean;
  reopenCount: number;
}

export interface BranchScorecardDto {
  range: AnalyticsRange;
  branch: {
    branchId: string;
    name: string;
    code: string;
  };
  kpis: {
    total: number;
    resolved: number;
    closed: number;
    inProgress: number;
    reopened: number;
    rejected: number;
    overdueCount: number;
    everReopened: number;
    escalated: number;
    resolutionRate: number;
    rejectionRate: number;
    reopenRate: number;
    avgResponseHours: number | null;
    academyAvgResponseHours: number | null;
    benchmarkDeltaPercent: number | null;
    slaComplianceRate: number | null;
    averageStudentRating: number | null;
    ratedTicketsCount: number;
    healthStatus: BranchHealthStatus;
  };
  departmentBreakdown: DepartmentAnalyticsDto[];
  categoryBreakdown: CategoryAnalyticsDto[];
  stalledTickets: StalledTicketDto[];
}

export interface StaffReopenAnalyticsDto {
  staffId: string;
  fullName: string;
  email: string;
  role: string;
  branchName: string;
  totalResolutions: number;
  confirmedOrActiveResolutions: number;
  reopenedCount: number;
  reopenRate: number;
  averageRating: number | null;
  ratedCount: number;
}

export interface CategoryAnalyticsDto {
  category: string;
  count: number;
  percentage: number;
}

const SLA_THRESHOLD_HOURS = 48;
const SLA_THRESHOLD_MS = SLA_THRESHOLD_HOURS * 60 * 60 * 1000;
const MS_PER_HOUR = 1000 * 60 * 60;
const VALID_RANGES: readonly AnalyticsRange[] = ['7d', '30d', '90d', 'all'];

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectModel(Ticket.name)
    private readonly ticketModel: Model<TicketDocument>,
    @InjectModel(Branch.name)
    private readonly branchModel: Model<BranchDocument>,
    @Optional()
    @InjectModel(Admin.name)
    private readonly adminModel?: Model<AdminDocument>,
    @Optional()
    @InjectModel(Department.name)
    private readonly departmentModel?: Model<DepartmentDocument>,
  ) {}

  private parseRange(rawRange?: string): AnalyticsRange {
    if (!rawRange || rawRange.trim() === '') return 'all';
    const normalized = rawRange.trim().toLowerCase() as AnalyticsRange;
    if (!VALID_RANGES.includes(normalized)) {
      throw new BadRequestException(
        'الفترة الزمنية غير صالحة. القيم المتاحة هي: 7d, 30d, 90d, all',
      );
    }
    return normalized;
  }

  private buildDateFilter(range: AnalyticsRange, now: Date): Record<string, any> {
    if (range === 'all') return {};
    const daysMap: Record<Exclude<AnalyticsRange, 'all'>, number> = {
      '7d': 7,
      '30d': 30,
      '90d': 90,
    };
    const cutoff = new Date(now.getTime() - daysMap[range] * 24 * MS_PER_HOUR);
    return { createdAt: { $gte: cutoff } };
  }

  private computeHealthStatus(metrics: {
    total: number;
    resolutionRate: number;
    slaComplianceRate: number | null;
    reopenRate: number;
    overdueCount: number;
  }): BranchHealthStatus {
    if (metrics.total === 0) return 'no_data';
    if (
      (metrics.slaComplianceRate !== null && metrics.slaComplianceRate < 65) ||
      metrics.reopenRate >= 25 ||
      metrics.overdueCount >= 3 ||
      metrics.resolutionRate < 40
    ) {
      return 'critical';
    }
    if (
      (metrics.slaComplianceRate !== null && metrics.slaComplianceRate < 85) ||
      metrics.reopenRate > 10 ||
      metrics.overdueCount >= 1 ||
      metrics.resolutionRate < 70
    ) {
      return 'warning';
    }
    return 'excellent';
  }

  private buildBranchStartExpr() {
    return { $ifNull: ['$routing.dispatchedAt', '$createdAt'] };
  }

  private buildOverdueCond(cutoffDate: Date) {
    return {
      $and: [
        { $in: ['$status', [TicketStatus.InProgress, TicketStatus.Reopened]] },
        { $lte: [this.buildBranchStartExpr(), cutoffDate] },
      ],
    };
  }

  private buildResolvedWithTimestampCond() {
    return {
      $and: [
        { $in: ['$status', [TicketStatus.Resolved, TicketStatus.Closed]] },
        { $ne: ['$resolution.resolvedAt', null] },
      ],
    };
  }

  private buildResponseDurationMsExpr() {
    return {
      $max: [
        0,
        {
          $subtract: ['$resolution.resolvedAt', this.buildBranchStartExpr()],
        },
      ],
    };
  }

  private buildBasePerformanceGroupFields(slaCutoff: Date): Record<string, any> {
    return {
      total: { $sum: 1 },
      resolved: {
        $sum: {
          $cond: [
            { $in: ['$status', [TicketStatus.Resolved, TicketStatus.Closed]] },
            1,
            0,
          ],
        },
      },
      inProgress: {
        $sum: { $cond: [{ $eq: ['$status', TicketStatus.InProgress] }, 1, 0] },
      },
      reopened: {
        $sum: { $cond: [{ $eq: ['$status', TicketStatus.Reopened] }, 1, 0] },
      },
      rejected: {
        $sum: { $cond: [{ $eq: ['$status', TicketStatus.Rejected] }, 1, 0] },
      },
      overdueCount: {
        $sum: { $cond: [this.buildOverdueCond(slaCutoff), 1, 0] },
      },
      everReopened: {
        $sum: {
          $cond: [{ $gt: [{ $ifNull: ['$reopenCount', 0] }, 0] }, 1, 0],
        },
      },
      everResolved: {
        $sum: {
          $cond: [
            {
              $or: [
                { $in: ['$status', [TicketStatus.Resolved, TicketStatus.Closed]] },
                { $gt: [{ $ifNull: ['$reopenCount', 0] }, 0] },
              ],
            },
            1,
            0,
          ],
        },
      },
      responseHoursSum: {
        $sum: {
          $cond: [
            this.buildResolvedWithTimestampCond(),
            { $divide: [this.buildResponseDurationMsExpr(), MS_PER_HOUR] },
            0,
          ],
        },
      },
      resolvedWithTsCount: {
        $sum: { $cond: [this.buildResolvedWithTimestampCond(), 1, 0] },
      },
      withinSlaCount: {
        $sum: {
          $cond: [
            {
              $and: [
                this.buildResolvedWithTimestampCond(),
                { $lte: [this.buildResponseDurationMsExpr(), SLA_THRESHOLD_MS] },
              ],
            },
            1,
            0,
          ],
        },
      },
    };
  }

  private buildBranchExtrasGroupFields(): Record<string, any> {
    return {
      closed: {
        $sum: { $cond: [{ $eq: ['$status', TicketStatus.Closed] }, 1, 0] },
      },
      escalated: {
        $sum: { $cond: [{ $eq: ['$routing.isEscalatedToPresident', true] }, 1, 0] },
      },
    };
  }

  private computePerformanceRates(row: any) {
    const total = row?.total ?? 0;
    const resolved = row?.resolved ?? 0;
    const rejected = row?.rejected ?? 0;
    const overdueCount = row?.overdueCount ?? 0;
    const everResolved = row?.everResolved ?? resolved;
    const everReopened = row?.everReopened ?? 0;
    const resolvedWithTs = row?.resolvedWithTsCount ?? 0;
    const evaluatedSla = resolvedWithTs + overdueCount;

    const resolutionRate = total > 0 ? Math.round((resolved / total) * 100) : 0;
    const rejectionRate = total > 0 ? Math.round((rejected / total) * 100) : 0;
    const reopenRate =
      everResolved > 0 ? Math.round((everReopened / everResolved) * 100) : 0;
    const avgResponseHours =
      resolvedWithTs > 0
        ? Math.round(((row?.responseHoursSum ?? 0) / resolvedWithTs) * 10) / 10
        : null;
    const slaComplianceRate =
      evaluatedSla > 0
        ? Math.round(((row?.withinSlaCount ?? 0) / evaluatedSla) * 100)
        : null;
    const healthStatus = this.computeHealthStatus({
      total,
      resolutionRate,
      slaComplianceRate,
      reopenRate,
      overdueCount,
    });

    return {
      total,
      resolved,
      rejected,
      overdueCount,
      everReopened,
      resolutionRate,
      rejectionRate,
      reopenRate,
      avgResponseHours,
      slaComplianceRate,
      healthStatus,
    };
  }

  /**
   * 1. Overview KPIs for Executive Management (President & High Leadership)
   */
  async getExecutiveSummary(rawRange?: string): Promise<ExecutiveSummaryDto> {
    const range = this.parseRange(rawRange);
    const now = new Date();
    const dateFilter = this.buildDateFilter(range, now);
    const slaCutoff = new Date(now.getTime() - SLA_THRESHOLD_MS);

    const totalTickets = await this.ticketModel.countDocuments(dateFilter).exec();

    const [
      openCount,
      inProgressCount,
      pendingConfirmationCount,
      closedCount,
      reopenedCount,
      everReopenedCount,
      everResolvedCount,
      centralEscalatedReopens,
      rejectedCount,
      escalatedCount,
      resolvedDurations,
      ratingStats,
      slaOverview,
    ] = await Promise.all([
      this.ticketModel
        .countDocuments({
          ...dateFilter,
          status: { $in: [TicketStatus.Open, 'مفتوحة' as any, 'قيد الانتظار' as any] },
        })
        .exec(),
      this.ticketModel
        .countDocuments({ ...dateFilter, status: TicketStatus.InProgress })
        .exec(),
      this.ticketModel
        .countDocuments({ ...dateFilter, status: TicketStatus.Resolved })
        .exec(),
      this.ticketModel
        .countDocuments({ ...dateFilter, status: TicketStatus.Closed })
        .exec(),
      this.ticketModel
        .countDocuments({ ...dateFilter, status: TicketStatus.Reopened })
        .exec(),
      this.ticketModel
        .countDocuments({ ...dateFilter, reopenCount: { $gt: 0 } })
        .exec(),
      this.ticketModel
        .countDocuments({
          ...dateFilter,
          $or: [
            { status: { $in: [TicketStatus.Resolved, TicketStatus.Closed] } },
            { reopenCount: { $gt: 0 } },
          ],
        })
        .exec(),
      this.ticketModel
        .countDocuments({ ...dateFilter, 'routing.isEscalatedToCentralHead': true })
        .exec(),
      this.ticketModel
        .countDocuments({ ...dateFilter, status: TicketStatus.Rejected })
        .exec(),
      this.ticketModel
        .countDocuments({ ...dateFilter, 'routing.isEscalatedToPresident': true })
        .exec(),
      this.ticketModel
        .aggregate([
          {
            $match: {
              ...dateFilter,
              status: { $in: [TicketStatus.Resolved, TicketStatus.Closed] },
              'resolution.resolvedAt': { $exists: true, $ne: null },
            },
          },
          {
            $project: {
              durationHours: {
                $divide: [
                  { $max: [0, { $subtract: ['$resolution.resolvedAt', '$createdAt'] }] },
                  MS_PER_HOUR,
                ],
              },
            },
          },
          {
            $group: {
              _id: null,
              avgHours: { $avg: '$durationHours' },
            },
          },
        ])
        .exec(),
      this.ticketModel
        .aggregate([
          {
            $match: {
              ...dateFilter,
              'resolution.studentRating': { $gte: 1, $lte: 5 },
            },
          },
          {
            $group: {
              _id: null,
              avgRating: { $avg: '$resolution.studentRating' },
              ratedCount: { $sum: 1 },
            },
          },
        ])
        .exec(),
      this.ticketModel
        .aggregate([
          ...(Object.keys(dateFilter).length > 0 ? [{ $match: dateFilter }] : []),
          {
            $group: {
              _id: null,
              overdueTickets: {
                $sum: { $cond: [this.buildOverdueCond(slaCutoff), 1, 0] },
              },
              withinSlaCount: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        this.buildResolvedWithTimestampCond(),
                        { $lte: [this.buildResponseDurationMsExpr(), SLA_THRESHOLD_MS] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              resolvedWithTsCount: {
                $sum: { $cond: [this.buildResolvedWithTimestampCond(), 1, 0] },
              },
            },
          },
        ])
        .exec(),
    ]);

    const resolvedTickets = pendingConfirmationCount + closedCount;
    const resolutionRate =
      totalTickets > 0 ? Math.round((resolvedTickets / totalTickets) * 100) : 0;
    const reopenRate =
      everResolvedCount > 0 ? Math.round((everReopenedCount / everResolvedCount) * 100) : 0;
    const avgHours =
      resolvedDurations.length > 0 && resolvedDurations[0].avgHours
        ? Math.round(resolvedDurations[0].avgHours * 10) / 10
        : 0;
    const avgRating =
      ratingStats.length > 0 && typeof ratingStats[0].avgRating === 'number'
        ? Math.round(ratingStats[0].avgRating * 10) / 10
        : null;
    const ratedTicketsCount =
      ratingStats.length > 0 && typeof ratingStats[0].ratedCount === 'number'
        ? ratingStats[0].ratedCount
        : 0;

    const slaRow = slaOverview[0] || {
      overdueTickets: 0,
      withinSlaCount: 0,
      resolvedWithTsCount: 0,
    };
    const overdueTickets = slaRow.overdueTickets ?? 0;
    const evaluatedSla = (slaRow.resolvedWithTsCount ?? 0) + overdueTickets;
    const slaComplianceRate =
      evaluatedSla > 0 ? Math.round(((slaRow.withinSlaCount ?? 0) / evaluatedSla) * 100) : null;

    return {
      range,
      totalTickets,
      openTickets: openCount,
      inProgressTickets: inProgressCount,
      resolvedTickets,
      pendingConfirmationTickets: pendingConfirmationCount,
      closedTickets: closedCount,
      reopenedTickets: reopenedCount,
      everReopenedTickets: everReopenedCount,
      centralEscalatedReopens,
      rejectedTickets: rejectedCount,
      overdueTickets,
      escalatedCount,
      resolutionRate,
      reopenRate,
      slaComplianceRate,
      averageResolutionHours: avgHours,
      averageStudentRating: avgRating,
      ratedTicketsCount,
    };
  }

  /**
   * 2. Enhanced Branch Comparison Leaderboard metrics across all active branches
   */
  async getBranchBreakdown(rawRange?: string): Promise<BranchAnalyticsDto[]> {
    const range = this.parseRange(rawRange);
    const now = new Date();
    const dateFilter = this.buildDateFilter(range, now);
    const slaCutoff = new Date(now.getTime() - SLA_THRESHOLD_MS);

    const branches = await this.branchModel.find({ isActive: true }).sort({ name: 1 }).exec();

    const pipeline: any[] = [];
    if (Object.keys(dateFilter).length > 0) {
      pipeline.push({ $match: dateFilter });
    }
    pipeline.push({
      $group: {
        _id: {
          $ifNull: ['$routing.assignedBranchId', '$branchId'],
        },
        ...this.buildBasePerformanceGroupFields(slaCutoff),
        ...this.buildBranchExtrasGroupFields(),
      },
    });

    const branchAgg = await this.ticketModel.aggregate(pipeline).exec();

    const aggMap = new Map<string, any>();
    for (const item of branchAgg) {
      if (item._id) {
        aggMap.set(item._id.toString(), item);
      }
    }

    return branches.map((branch) => {
      const stats = aggMap.get(branch._id.toString()) || {};
      const metrics = this.computePerformanceRates(stats);

      return {
        branchId: branch._id.toString(),
        name: branch.name,
        code: branch.code,
        total: metrics.total,
        resolved: metrics.resolved,
        closed: stats.closed ?? 0,
        inProgress: stats.inProgress ?? 0,
        reopened: stats.reopened ?? 0,
        rejected: metrics.rejected,
        overdueCount: metrics.overdueCount,
        everReopened: metrics.everReopened,
        escalated: stats.escalated ?? 0,
        resolutionRate: metrics.resolutionRate,
        rejectionRate: metrics.rejectionRate,
        reopenRate: metrics.reopenRate,
        avgResponseHours: metrics.avgResponseHours,
        slaComplianceRate: metrics.slaComplianceRate,
        healthStatus: metrics.healthStatus,
      };
    });
  }

  /**
   * 2A. Detailed Branch Scorecard + Department Breakdown + Stalled Tickets
   * Accessible by President, Central Complaints Head (any branch), and Branch Dean (strictly own branch).
   */
  async getBranchScorecard(
    branchId: string,
    user: AuthenticatedUser,
    rawRange?: string,
  ): Promise<BranchScorecardDto> {
    if (!Types.ObjectId.isValid(branchId)) {
      throw new BadRequestException('معرف الفرع غير صالح');
    }

    TenancyScoper.assertCanViewBranchAnalytics(user, branchId);

    const range = this.parseRange(rawRange);
    const now = new Date();
    const dateFilter = this.buildDateFilter(range, now);
    const slaCutoff = new Date(now.getTime() - SLA_THRESHOLD_MS);
    const branchObjectId = new Types.ObjectId(branchId);

    const branch = await this.branchModel.findById(branchObjectId).exec();
    if (!branch) {
      throw new NotFoundException('الفرع المطلوب غير موجود');
    }

    const branchMatch: Record<string, any> = {
      ...dateFilter,
      $or: [
        { 'routing.assignedBranchId': branchObjectId },
        { 'routing.assignedBranchId': null, branchId: branchObjectId },
        { 'routing.assignedBranchId': { $exists: false }, branchId: branchObjectId },
      ],
    };

    const [
      branchStatsArr,
      academyAvgArr,
      deptAgg,
      categoryAgg,
      stalledDocs,
      departments,
    ] = await Promise.all([
      this.ticketModel
        .aggregate([
          { $match: branchMatch },
          {
            $group: {
              _id: null,
              ...this.buildBasePerformanceGroupFields(slaCutoff),
              ...this.buildBranchExtrasGroupFields(),
              ratingSum: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $gte: ['$resolution.studentRating', 1] },
                        { $lte: ['$resolution.studentRating', 5] },
                      ],
                    },
                    '$resolution.studentRating',
                    0,
                  ],
                },
              },
              ratedCount: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $gte: ['$resolution.studentRating', 1] },
                        { $lte: ['$resolution.studentRating', 5] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ])
        .exec(),
      this.ticketModel
        .aggregate([
          {
            $match: {
              ...dateFilter,
              status: { $in: [TicketStatus.Resolved, TicketStatus.Closed] },
              'resolution.resolvedAt': { $exists: true, $ne: null },
            },
          },
          {
            $project: {
              responseHours: {
                $divide: [this.buildResponseDurationMsExpr(), MS_PER_HOUR],
              },
            },
          },
          {
            $group: {
              _id: null,
              avgHours: { $avg: '$responseHours' },
            },
          },
        ])
        .exec(),
      this.ticketModel
        .aggregate([
          { $match: branchMatch },
          {
            $group: {
              _id: '$routing.assignedDepartmentId',
              ...this.buildBasePerformanceGroupFields(slaCutoff),
            },
          },
        ])
        .exec(),
      this.ticketModel
        .aggregate([
          { $match: branchMatch },
          {
            $group: {
              _id: '$category',
              count: { $sum: 1 },
            },
          },
          { $sort: { count: -1 } },
        ])
        .exec(),
      this.ticketModel
        .find({
          ...branchMatch,
          status: {
            $in: [TicketStatus.InProgress, TicketStatus.Reopened, TicketStatus.Open],
          },
          ...(user.role !== AdminRole.ACADEMY_PRESIDENT
            ? { 'routing.isEscalatedToPresident': { $ne: true } }
            : {}),
        })
        .populate('routing.assignedDepartmentId', 'name code')
        .sort({ 'routing.dispatchedAt': 1, createdAt: 1 })
        .limit(5)
        .exec(),
      this.departmentModel
        ? this.departmentModel
            .find({ branchId: branchObjectId, isActive: true })
            .sort({ name: 1 })
            .exec()
        : Promise.resolve([]),
    ]);

    const bStats = branchStatsArr[0] || {};
    const {
      total,
      resolved,
      rejected,
      overdueCount,
      everReopened,
      resolutionRate,
      rejectionRate,
      reopenRate,
      avgResponseHours,
      slaComplianceRate,
      healthStatus,
    } = this.computePerformanceRates(bStats);

    const academyAvgResponseHours =
      academyAvgArr.length > 0 && typeof academyAvgArr[0].avgHours === 'number'
        ? Math.round(academyAvgArr[0].avgHours * 10) / 10
        : null;

    const benchmarkDeltaPercent =
      avgResponseHours !== null &&
      academyAvgResponseHours !== null &&
      academyAvgResponseHours > 0
        ? Math.round(
            ((academyAvgResponseHours - avgResponseHours) / academyAvgResponseHours) * 100,
          )
        : null;

    const ratedTicketsCount = bStats.ratedCount ?? 0;
    const averageStudentRating =
      ratedTicketsCount > 0
        ? Math.round(((bStats.ratingSum ?? 0) / ratedTicketsCount) * 10) / 10
        : null;

    // Build Department Breakdown
    const deptAggMap = new Map<string, any>();
    let unassignedStats: any = null;
    for (const row of deptAgg) {
      if (row._id) {
        deptAggMap.set(row._id.toString(), row);
      } else {
        unassignedStats = row;
      }
    }

    const formatDeptRow = (
      departmentId: string,
      name: string,
      code: string,
      row: any,
    ): DepartmentAnalyticsDto => {
      const m = this.computePerformanceRates(row);

      return {
        departmentId,
        name,
        code,
        total: m.total,
        resolved: m.resolved,
        inProgress: row?.inProgress ?? 0,
        reopened: row?.reopened ?? 0,
        rejected: m.rejected,
        overdueCount: m.overdueCount,
        resolutionRate: m.resolutionRate,
        reopenRate: m.reopenRate,
        avgResponseHours: m.avgResponseHours,
        slaComplianceRate: m.slaComplianceRate,
      };
    };

    const departmentBreakdown: DepartmentAnalyticsDto[] = departments.map((dept) =>
      formatDeptRow(
        dept._id.toString(),
        dept.name,
        dept.code,
        deptAggMap.get(dept._id.toString()),
      ),
    );

    if (unassignedStats && unassignedStats.total > 0) {
      departmentBreakdown.push(
        formatDeptRow('unassigned', 'بانتظار التوجيه لقسم', 'PENDING', unassignedStats),
      );
    }

    departmentBreakdown.sort((a, b) => {
      if (b.overdueCount !== a.overdueCount) return b.overdueCount - a.overdueCount;
      return b.total - a.total;
    });

    const categoryBreakdown: CategoryAnalyticsDto[] = categoryAgg.map((item) => ({
      category: item._id || 'أخرى',
      count: item.count,
      percentage: total > 0 ? Math.round((item.count / total) * 100) : 0,
    }));

    const stalledTickets: StalledTicketDto[] = stalledDocs.map((doc: any) => {
      const startTime = doc.routing?.dispatchedAt || doc.createdAt;
      const elapsedMs = Math.max(0, now.getTime() - new Date(startTime).getTime());
      const elapsedHours = Math.round((elapsedMs / MS_PER_HOUR) * 10) / 10;
      const isActiveAssigned =
        doc.status === TicketStatus.InProgress || doc.status === TicketStatus.Reopened;

      return {
        _id: doc._id.toString(),
        ticketNumber: doc.ticketNumber,
        subject: doc.subject,
        category: doc.category,
        priority: doc.priority,
        status: doc.status,
        departmentName: doc.routing?.assignedDepartmentId?.name || 'بانتظار التوجيه',
        createdAt: new Date(doc.createdAt).toISOString(),
        dispatchedAt: doc.routing?.dispatchedAt
          ? new Date(doc.routing.dispatchedAt).toISOString()
          : null,
        elapsedHours,
        isOverdue: isActiveAssigned && elapsedHours > SLA_THRESHOLD_HOURS,
        reopenCount: doc.reopenCount ?? 0,
      };
    });

    return {
      range,
      branch: {
        branchId: branch._id.toString(),
        name: branch.name,
        code: branch.code,
      },
      kpis: {
        total,
        resolved,
        closed: bStats.closed ?? 0,
        inProgress: bStats.inProgress ?? 0,
        reopened: bStats.reopened ?? 0,
        rejected,
        overdueCount,
        everReopened,
        escalated: bStats.escalated ?? 0,
        resolutionRate,
        rejectionRate,
        reopenRate,
        avgResponseHours,
        academyAvgResponseHours,
        benchmarkDeltaPercent,
        slaComplianceRate,
        averageStudentRating,
        ratedTicketsCount,
        healthStatus,
      },
      departmentBreakdown,
      categoryBreakdown,
      stalledTickets,
    };
  }

  /**
   * 2B. Staff Reopen Rate KPI — detects premature/fake closures per staff member
   */
  async getStaffReopenRates(rawRange?: string): Promise<StaffReopenAnalyticsDto[]> {
    const range = this.parseRange(rawRange);
    const dateFilter = this.buildDateFilter(range, new Date());

    const [resolvedAgg, reopenedAgg] = await Promise.all([
      this.ticketModel
        .aggregate([
          {
            $match: {
              ...dateFilter,
              status: { $in: [TicketStatus.Resolved, TicketStatus.Closed] },
              'resolution.resolvedBy': { $exists: true, $ne: null },
            },
          },
          {
            $group: {
              _id: '$resolution.resolvedBy',
              confirmedOrActiveResolutions: { $sum: 1 },
              ratingSum: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $gte: ['$resolution.studentRating', 1] },
                        { $lte: ['$resolution.studentRating', 5] },
                      ],
                    },
                    '$resolution.studentRating',
                    0,
                  ],
                },
              },
              ratedCount: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $gte: ['$resolution.studentRating', 1] },
                        { $lte: ['$resolution.studentRating', 5] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ])
        .exec(),
      this.ticketModel
        .aggregate([
          {
            $match: {
              ...dateFilter,
              'reopenHistory.0': { $exists: true },
            },
          },
          { $unwind: '$reopenHistory' },
          { $match: { 'reopenHistory.previousResolvedBy': { $exists: true, $ne: null } } },
          {
            $group: {
              _id: '$reopenHistory.previousResolvedBy',
              reopenedCount: { $sum: 1 },
            },
          },
        ])
        .exec(),
    ]);

    const staffMap = new Map<
      string,
      {
        confirmedOrActiveResolutions: number;
        reopenedCount: number;
        ratingSum: number;
        ratedCount: number;
      }
    >();

    for (const row of resolvedAgg) {
      if (!row._id) continue;
      const id = row._id.toString();
      staffMap.set(id, {
        confirmedOrActiveResolutions: row.confirmedOrActiveResolutions ?? 0,
        reopenedCount: 0,
        ratingSum: row.ratingSum ?? 0,
        ratedCount: row.ratedCount ?? 0,
      });
    }

    for (const row of reopenedAgg) {
      if (!row._id) continue;
      const id = row._id.toString();
      const existing = staffMap.get(id) || {
        confirmedOrActiveResolutions: 0,
        reopenedCount: 0,
        ratingSum: 0,
        ratedCount: 0,
      };
      existing.reopenedCount += row.reopenedCount ?? 0;
      staffMap.set(id, existing);
    }

    if (staffMap.size === 0) {
      return [];
    }

    const staffIds = Array.from(staffMap.keys());
    const validObjectIds = staffIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));

    const adminInfoMap = new Map<
      string,
      { fullName: string; email: string; role: string; branchName: string }
    >();

    if (this.adminModel && validObjectIds.length > 0) {
      const admins = await this.adminModel
        .find({ _id: { $in: validObjectIds } })
        .populate('branchId', 'name code')
        .exec();

      for (const admin of admins) {
        const branchObj = admin.branchId as any;
        adminInfoMap.set(admin._id.toString(), {
          fullName: admin.fullName,
          email: admin.email,
          role: admin.role,
          branchName: branchObj?.name || 'الإدارة المركزية',
        });
      }
    }

    const results: StaffReopenAnalyticsDto[] = [];
    for (const [staffId, metrics] of staffMap.entries()) {
      const totalResolutions = metrics.confirmedOrActiveResolutions + metrics.reopenedCount;
      const reopenRate =
        totalResolutions > 0
          ? Math.round((metrics.reopenedCount / totalResolutions) * 100)
          : 0;
      const averageRating =
        metrics.ratedCount > 0
          ? Math.round((metrics.ratingSum / metrics.ratedCount) * 10) / 10
          : null;

      const info = adminInfoMap.get(staffId) || {
        fullName: 'موظف غير معروف',
        email: '',
        role: 'DEPARTMENT_STAFF',
        branchName: 'غير محدد',
      };

      results.push({
        staffId,
        fullName: info.fullName,
        email: info.email,
        role: info.role,
        branchName: info.branchName,
        totalResolutions,
        confirmedOrActiveResolutions: metrics.confirmedOrActiveResolutions,
        reopenedCount: metrics.reopenedCount,
        reopenRate,
        averageRating,
        ratedCount: metrics.ratedCount,
      });
    }

    return results.sort((a, b) => {
      if (b.reopenRate !== a.reopenRate) return b.reopenRate - a.reopenRate;
      if (b.reopenedCount !== a.reopenedCount) return b.reopenedCount - a.reopenedCount;
      return b.totalResolutions - a.totalResolutions;
    });
  }

  /**
   * 3. Distribution of complaints by category
   */
  async getCategoryBreakdown(rawRange?: string): Promise<CategoryAnalyticsDto[]> {
    const range = this.parseRange(rawRange);
    const dateFilter = this.buildDateFilter(range, new Date());

    const total = await this.ticketModel.countDocuments(dateFilter).exec();

    const pipeline: any[] = [];
    if (Object.keys(dateFilter).length > 0) {
      pipeline.push({ $match: dateFilter });
    }
    pipeline.push(
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
    );

    const agg = await this.ticketModel.aggregate(pipeline).exec();

    return agg.map((item) => ({
      category: item._id || 'أخرى',
      count: item.count,
      percentage: total > 0 ? Math.round((item.count / total) * 100) : 0,
    }));
  }

  /**
   * 4. Retrieve recent cases escalated to the President with cursor pagination (max 20 per page)
   */
  async getRecentEscalations(limit = 20, cursor?: string | null) {
    const rawLimit = Number(limit);
    const safeLimit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 20)
        : 20;

    const andConditions: Record<string, any>[] = [
      { 'routing.isEscalatedToPresident': true },
    ];

    if (cursor) {
      const [dateStr, idStr] = cursor.split('|');
      const cursorDate = new Date(dateStr);

      if (
        !dateStr ||
        !idStr ||
        Number.isNaN(cursorDate.getTime()) ||
        !Types.ObjectId.isValid(idStr)
      ) {
        throw new BadRequestException(
          'مؤشر الصفحة غير صالح. يرجى التحقق من الرابط أو إعادة تحميل الصفحة.',
        );
      }

      andConditions.push({
        $or: [
          { updatedAt: { $lt: cursorDate } },
          { updatedAt: cursorDate, _id: { $lt: new Types.ObjectId(idStr) } },
        ],
      });
    }

    const query = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

    const docs = await this.ticketModel
      .find(query)
      .populate('branchId', 'name code')
      .populate('routing.assignedBranchId', 'name code')
      .populate('routing.assignedDepartmentId', 'name code')
      .sort({ updatedAt: -1, _id: -1 })
      .limit(safeLimit + 1)
      .exec();

    const hasMore = docs.length > safeLimit;
    const items = hasMore ? docs.slice(0, safeLimit) : docs;
    const lastItem = items.length > 0 ? items[items.length - 1] : null;
    const nextCursor =
      hasMore && lastItem
        ? `${new Date((lastItem as any).updatedAt ?? (lastItem as any).createdAt).toISOString()}|${lastItem._id.toString()}`
        : null;

    return {
      items,
      nextCursor,
      hasMore,
      limit: safeLimit,
    };
  }

  /**
   * 5. Generate UTF-8 encoded Arabic CSV report with Branch Performance Summary + Detailed Tickets
   */
  async generateCsvReport(
    rawRange?: string,
    excludePresidentEscalations = false,
  ): Promise<string> {
    const range = this.parseRange(rawRange);
    const dateFilter = this.buildDateFilter(range, new Date());
    const ticketFilter = excludePresidentEscalations
      ? { ...dateFilter, 'routing.isEscalatedToPresident': { $ne: true } }
      : dateFilter;

    const [branchSummary, tickets] = await Promise.all([
      this.getBranchBreakdown(range),
      this.ticketModel
        .find(ticketFilter)
        .populate('branchId', 'name code')
        .populate('routing.assignedBranchId', 'name code')
        .populate('routing.assignedDepartmentId', 'name code')
        .sort({ createdAt: -1 })
        .exec(),
    ]);

    const healthArabicLabel: Record<BranchHealthStatus, string> = {
      excellent: 'ممتاز',
      warning: 'متابعة',
      critical: 'يحتاج تدخل',
      no_data: 'لا توجد بيانات',
    };

    // UTF-8 BOM to guarantee proper Arabic display in MS Excel
    let csv = '\uFEFF';

    // Section 1: Branch Performance Summary
    csv += 'ملخص مؤشرات أداء الفروع\n';
    csv +=
      'الفرع,الكود,الإجمالي,تم الحل,قيد المعالجة,متأخرة (>48س),مرفوضة,نسبة الحل %,نسبة الرفض %,متوسط زمن الفرع (ساعة),التزام SLA %,نسبة إعادة الفتح %,التقييم العام\n';

    for (const b of branchSummary) {
      csv +=
        [
          this.escapeCsv(b.name),
          this.escapeCsv(b.code),
          String(b.total),
          String(b.resolved),
          String(b.inProgress),
          String(b.overdueCount),
          String(b.rejected),
          `${b.resolutionRate}%`,
          `${b.rejectionRate}%`,
          b.avgResponseHours !== null ? String(b.avgResponseHours) : '-',
          b.slaComplianceRate !== null ? `${b.slaComplianceRate}%` : '-',
          `${b.reopenRate}%`,
          this.escapeCsv(healthArabicLabel[b.healthStatus]),
        ].join(',') + '\n';
    }

    csv += '\nسجل الشكاوى التفصيلي\n';
    csv +=
      'رقم الشكوى,تاريخ التقديم,اسم الطالب,الرقم الجامعي,البريد الجامعي,رقم الهاتف,الفرع,القسم,التصنيف,الأولوية,الحالة,مصعدة للرئيس,مبررات التصعيد,قرار البت,تاريخ البت,عدد مرات إعادة الفتح,نوع الإغلاق,تقييم الطالب\n';

    for (const t of tickets) {
      const branchName =
        (t as any).routing?.assignedBranchId?.name ||
        (t as any).branchId?.name ||
        t.branch ||
        'غير محدد';
      const deptName = (t as any).routing?.assignedDepartmentId?.name || 'غير محدد';
      const createdDate = (t as any).createdAt
        ? new Date((t as any).createdAt).toLocaleDateString('ar-EG')
        : '';
      const resolvedDate = t.resolution?.resolvedAt
        ? new Date(t.resolution.resolvedAt).toLocaleDateString('ar-EG')
        : '';
      const isEscalated = t.routing?.isEscalatedToPresident ? 'نعم' : 'لا';
      const escalationReason = this.escapeCsv(t.routing?.escalationReason || '');
      const justification = this.escapeCsv(t.resolution?.justification || '');
      const reopenCount = String(t.reopenCount ?? 0);
      let closureLabel = '';
      if (t.resolution?.closureType === ClosureType.StudentConfirmed) {
        closureLabel = 'تأكيد الطالب';
      } else if (t.resolution?.closureType === ClosureType.AutoClosed) {
        closureLabel = 'إغلاق تلقائي';
      }
      const studentRating = t.resolution?.studentRating
        ? `${t.resolution.studentRating}/5`
        : '';

      const row = [
        t.ticketNumber || t._id.toString(),
        createdDate,
        this.escapeCsv(t.studentName),
        this.escapeCsv(t.studentPhone || ''),
        this.escapeCsv(t.studentEmail),
        this.escapeCsv(t.studentPhone),
        this.escapeCsv(branchName),
        this.escapeCsv(deptName),
        this.escapeCsv(t.category),
        this.escapeCsv(t.priority),
        this.escapeCsv(t.status),
        isEscalated,
        escalationReason,
        justification,
        resolvedDate,
        reopenCount,
        this.escapeCsv(closureLabel),
        this.escapeCsv(studentRating),
      ].join(',');

      csv += row + '\n';
    }

    return csv;
  }

  private escapeCsv(value: string): string {
    if (!value) return '""';
    const clean = String(value).replace(/"/g, '""').replace(/\r?\n/g, ' ');
    return `"${clean}"`;
  }
}

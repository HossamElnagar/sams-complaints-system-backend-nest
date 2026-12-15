import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ClosureType, Ticket, TicketDocument, TicketStatus } from '../tickets/schemas/ticket.schema.js';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema.js';
import { Admin, AdminDocument } from '../admins/schemas/admin.schema.js';

export interface ExecutiveSummaryDto {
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
  escalatedCount: number;
  resolutionRate: number;
  reopenRate: number;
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
  everReopened: number;
  escalated: number;
  resolutionRate: number;
  reopenRate: number;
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
  ) {}

  /**
   * 1. Overview KPIs for Executive Management (President & High Leadership)
   */
  async getExecutiveSummary(): Promise<ExecutiveSummaryDto> {
    const totalTickets = await this.ticketModel.countDocuments().exec();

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
    ] = await Promise.all([
      this.ticketModel
        .countDocuments({
          status: { $in: [TicketStatus.Open, 'مفتوحة' as any, 'قيد الانتظار' as any] },
        })
        .exec(),
      this.ticketModel.countDocuments({ status: TicketStatus.InProgress }).exec(),
      this.ticketModel.countDocuments({ status: TicketStatus.Resolved }).exec(),
      this.ticketModel.countDocuments({ status: TicketStatus.Closed }).exec(),
      this.ticketModel.countDocuments({ status: TicketStatus.Reopened }).exec(),
      this.ticketModel.countDocuments({ reopenCount: { $gt: 0 } }).exec(),
      this.ticketModel
        .countDocuments({
          $or: [
            { status: { $in: [TicketStatus.Resolved, TicketStatus.Closed] } },
            { reopenCount: { $gt: 0 } },
          ],
        })
        .exec(),
      this.ticketModel.countDocuments({ 'routing.isEscalatedToCentralHead': true }).exec(),
      this.ticketModel.countDocuments({ status: TicketStatus.Rejected }).exec(),
      this.ticketModel.countDocuments({ 'routing.isEscalatedToPresident': true }).exec(),
      this.ticketModel
        .aggregate([
          {
            $match: {
              status: { $in: [TicketStatus.Resolved, TicketStatus.Closed] },
              'resolution.resolvedAt': { $exists: true, $ne: null },
            },
          },
          {
            $project: {
              durationHours: {
                $divide: [
                  { $subtract: ['$resolution.resolvedAt', '$createdAt'] },
                  1000 * 60 * 60,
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

    return {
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
      escalatedCount,
      resolutionRate,
      reopenRate,
      averageResolutionHours: avgHours,
      averageStudentRating: avgRating,
      ratedTicketsCount,
    };
  }

  /**
   * 2. Performance, volume, and Reopen Rate metrics aggregated across all active branches
   */
  async getBranchBreakdown(): Promise<BranchAnalyticsDto[]> {
    const branches = await this.branchModel.find({ isActive: true }).sort({ name: 1 }).exec();

    const branchAgg = await this.ticketModel
      .aggregate([
        {
          $group: {
            _id: {
              $ifNull: ['$routing.assignedBranchId', '$branchId'],
            },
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
            closed: {
              $sum: {
                $cond: [{ $eq: ['$status', TicketStatus.Closed] }, 1, 0],
              },
            },
            inProgress: {
              $sum: {
                $cond: [{ $eq: ['$status', TicketStatus.InProgress] }, 1, 0],
              },
            },
            reopened: {
              $sum: {
                $cond: [{ $eq: ['$status', TicketStatus.Reopened] }, 1, 0],
              },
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
            escalated: {
              $sum: {
                $cond: [{ $eq: ['$routing.isEscalatedToPresident', true] }, 1, 0],
              },
            },
          },
        },
      ])
      .exec();

    const aggMap = new Map<string, any>();
    for (const item of branchAgg) {
      if (item._id) {
        aggMap.set(item._id.toString(), item);
      }
    }

    return branches.map((branch) => {
      const stats = aggMap.get(branch._id.toString()) || {
        total: 0,
        resolved: 0,
        closed: 0,
        inProgress: 0,
        reopened: 0,
        everReopened: 0,
        everResolved: 0,
        escalated: 0,
      };

      const rate = stats.total > 0 ? Math.round((stats.resolved / stats.total) * 100) : 0;
      const everResolved = stats.everResolved ?? stats.resolved ?? 0;
      const everReopened = stats.everReopened ?? 0;
      const reopenRate =
        everResolved > 0 ? Math.round((everReopened / everResolved) * 100) : 0;

      return {
        branchId: branch._id.toString(),
        name: branch.name,
        code: branch.code,
        total: stats.total,
        resolved: stats.resolved,
        closed: stats.closed ?? 0,
        inProgress: stats.inProgress,
        reopened: stats.reopened ?? 0,
        everReopened,
        escalated: stats.escalated,
        resolutionRate: rate,
        reopenRate,
      };
    });
  }

  /**
   * 2B. Staff Reopen Rate KPI — detects premature/fake closures per staff member
   */
  async getStaffReopenRates(): Promise<StaffReopenAnalyticsDto[]> {
    const [resolvedAgg, reopenedAgg] = await Promise.all([
      this.ticketModel
        .aggregate([
          {
            $match: {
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
          { $match: { 'reopenHistory.0': { $exists: true } } },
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
  async getCategoryBreakdown(): Promise<CategoryAnalyticsDto[]> {
    const total = await this.ticketModel.countDocuments().exec();

    const agg = await this.ticketModel
      .aggregate([
        {
          $group: {
            _id: '$category',
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
      ])
      .exec();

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
   * 5. Generate UTF-8 encoded Arabic CSV report for institutional recordkeeping
   */
  async generateCsvReport(): Promise<string> {
    const tickets = await this.ticketModel
      .find()
      .populate('branchId', 'name code')
      .populate('routing.assignedBranchId', 'name code')
      .populate('routing.assignedDepartmentId', 'name code')
      .sort({ createdAt: -1 })
      .exec();

    // UTF-8 BOM to guarantee proper Arabic display in MS Excel
    let csv = '\uFEFF';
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

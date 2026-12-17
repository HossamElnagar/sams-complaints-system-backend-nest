import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { AnalyticsService } from './analytics.service.js';
import { ClosureType, Ticket, TicketStatus } from '../tickets/schemas/ticket.schema.js';
import { Branch } from '../branches/schemas/branch.schema.js';
import { Department } from '../departments/schemas/department.schema.js';
import { Admin } from '../admins/schemas/admin.schema.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';
import { AuthenticatedUser } from '../common/scopers/tenancy.scoper.js';

describe('AnalyticsService', () => {
  let service: AnalyticsService;

  const branchId1 = new Types.ObjectId();
  const branchId2 = new Types.ObjectId();
  const deptId1 = new Types.ObjectId();
  const deptId2 = new Types.ObjectId();
  const staffId1 = new Types.ObjectId();
  const staffId2 = new Types.ObjectId();

  const mockBranchList = [
    { _id: branchId1, name: 'فرع القاهرة', code: 'CAI', isActive: true },
    { _id: branchId2, name: 'فرع الإسكندرية', code: 'ALX', isActive: true },
  ];

  const mockDeptList = [
    { _id: deptId1, name: 'شؤون التعليم والطلاب', code: 'STU', branchId: branchId1, isActive: true },
    { _id: deptId2, name: 'الشؤون المالية والمصروفات', code: 'FIN', branchId: branchId1, isActive: true },
  ];

  const mockTicketModel = {
    countDocuments: vi.fn(),
    aggregate: vi.fn(),
    find: vi.fn(),
  };

  const mockBranchModel = {
    find: vi.fn(),
    findById: vi.fn(),
  };

  const mockDepartmentModel = {
    find: vi.fn(),
  };

  const mockAdminModel = {
    find: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    mockBranchModel.find.mockReturnValue({
      sort: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue(mockBranchList),
      }),
    });

    mockBranchModel.findById.mockReturnValue({
      exec: vi.fn().mockResolvedValue(mockBranchList[0]),
    });

    mockDepartmentModel.find.mockReturnValue({
      sort: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue(mockDeptList),
      }),
    });

    mockAdminModel.find.mockReturnValue({
      populate: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue([
          {
            _id: staffId1,
            fullName: 'أ/ سلمى حسام الدين',
            email: 'staff.cairo@academy.edu',
            role: 'DEPARTMENT_STAFF',
            branchId: { name: 'القاهرة', code: 'CAI' },
          },
          {
            _id: staffId2,
            fullName: 'أ/ كريم محمد الشناوي',
            email: 'staff.alex@academy.edu',
            role: 'DEPARTMENT_STAFF',
            branchId: { name: 'الإسكندرية', code: 'ALX' },
          },
        ]),
      }),
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AnalyticsService,
        { provide: getModelToken(Ticket.name), useValue: mockTicketModel },
        { provide: getModelToken(Branch.name), useValue: mockBranchModel },
        { provide: getModelToken(Admin.name), useValue: mockAdminModel },
        { provide: getModelToken(Department.name), useValue: mockDepartmentModel },
      ],
    }).compile();

    service = module.get<AnalyticsService>(AnalyticsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getExecutiveSummary()', () => {
    it('should aggregate and calculate executive KPIs including reopenRate, SLA compliance, and averageStudentRating', async () => {
      mockTicketModel.countDocuments
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(10) }) // total
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(2) })  // open
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(2) })  // inProgress
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(1) })  // pendingConfirmation
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(3) })  // closed
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(1) })  // reopened
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(1) })  // everReopened
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(5) })  // everResolved
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(1) })  // centralEscalatedReopens
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(1) })  // rejected
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(2) }); // escalated

      mockTicketModel.aggregate
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([{ _id: null, avgHours: 24.5 }]),
        })
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([{ _id: null, avgRating: 4.5, ratedCount: 2 }]),
        })
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([
            { _id: null, overdueTickets: 1, withinSlaCount: 3, resolvedWithTsCount: 4 },
          ]),
        });

      const summary = await service.getExecutiveSummary('30d');

      expect(summary.range).toBe('30d');
      expect(summary.totalTickets).toBe(10);
      expect(summary.openTickets).toBe(2);
      expect(summary.inProgressTickets).toBe(2);
      expect(summary.resolvedTickets).toBe(4);
      expect(summary.pendingConfirmationTickets).toBe(1);
      expect(summary.closedTickets).toBe(3);
      expect(summary.reopenedTickets).toBe(1);
      expect(summary.everReopenedTickets).toBe(1);
      expect(summary.reopenRate).toBe(20);
      expect(summary.overdueTickets).toBe(1);
      expect(summary.slaComplianceRate).toBe(60); // 3 / (4 + 1) * 100
      expect(summary.rejectedTickets).toBe(1);
      expect(summary.escalatedCount).toBe(2);
      expect(summary.resolutionRate).toBe(40);
      expect(summary.averageResolutionHours).toBe(24.5);
      expect(summary.averageStudentRating).toBe(4.5);
      expect(summary.ratedTicketsCount).toBe(2);
    });

    it('should reject invalid range parameters', async () => {
      await expect(service.getExecutiveSummary('invalid-range')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should return 0 resolutionRate and reopenRate when totalTickets is 0', async () => {
      mockTicketModel.countDocuments.mockReturnValue({
        exec: vi.fn().mockResolvedValue(0),
      });
      mockTicketModel.aggregate.mockReturnValue({
        exec: vi.fn().mockResolvedValue([]),
      });

      const summary = await service.getExecutiveSummary();
      expect(summary.totalTickets).toBe(0);
      expect(summary.resolutionRate).toBe(0);
      expect(summary.reopenRate).toBe(0);
      expect(summary.slaComplianceRate).toBeNull();
      expect(summary.averageResolutionHours).toBe(0);
      expect(summary.averageStudentRating).toBeNull();
    });
  });

  describe('getBranchBreakdown()', () => {
    it('should return enhanced branch leaderboard metrics including SLA compliance, overdue count, and health status', async () => {
      mockTicketModel.aggregate.mockReturnValue({
        exec: vi.fn().mockResolvedValue([
          {
            _id: branchId1,
            total: 10,
            resolved: 8,
            closed: 6,
            inProgress: 1,
            reopened: 0,
            rejected: 1,
            overdueCount: 0,
            everReopened: 0,
            everResolved: 8,
            escalated: 1,
            responseHoursSum: 160,
            resolvedWithTsCount: 8,
            withinSlaCount: 8,
          },
        ]),
      });

      const result = await service.getBranchBreakdown('30d');

      expect(result).toHaveLength(2);
      const cairo = result.find((b) => b.code === 'CAI');
      expect(cairo).toBeDefined();
      expect(cairo?.total).toBe(10);
      expect(cairo?.resolved).toBe(8);
      expect(cairo?.resolutionRate).toBe(80);
      expect(cairo?.rejectionRate).toBe(10);
      expect(cairo?.avgResponseHours).toBe(20);
      expect(cairo?.slaComplianceRate).toBe(100);
      expect(cairo?.healthStatus).toBe('excellent');

      const alex = result.find((b) => b.code === 'ALX');
      expect(alex).toBeDefined();
      expect(alex?.total).toBe(0);
      expect(alex?.healthStatus).toBe('no_data');
      expect(alex?.slaComplianceRate).toBeNull();
    });
  });

  describe('getBranchScorecard()', () => {
    const cairoDean: AuthenticatedUser = {
      userId: new Types.ObjectId().toString(),
      email: 'dean.cairo@academy.edu',
      role: AdminRole.BRANCH_DEAN,
      branchId: branchId1.toString(),
    };

    it('should forbid a Branch Dean from viewing another branch scorecard', async () => {
      await expect(
        service.getBranchScorecard(branchId2.toString(), cairoDean, '30d'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should return full Branch Scorecard with benchmark delta, department breakdown, and stalled tickets', async () => {
      mockTicketModel.aggregate
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([
            {
              _id: null,
              total: 5,
              resolved: 4,
              closed: 3,
              inProgress: 1,
              reopened: 0,
              rejected: 0,
              overdueCount: 1,
              everReopened: 0,
              everResolved: 4,
              escalated: 0,
              responseHoursSum: 80,
              resolvedWithTsCount: 4,
              withinSlaCount: 4,
              ratingSum: 14,
              ratedCount: 3,
            },
          ]),
        })
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([{ _id: null, avgHours: 25 }]), // Academy avg 25h vs branch 20h -> 20% faster
        })
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([
            {
              _id: deptId1,
              total: 4,
              resolved: 3,
              inProgress: 1,
              reopened: 0,
              rejected: 0,
              overdueCount: 1,
              everReopened: 0,
              everResolved: 3,
              responseHoursSum: 60,
              resolvedWithTsCount: 3,
              withinSlaCount: 3,
            },
          ]),
        })
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([{ _id: 'أكاديمي', count: 5 }]),
        });

      const oldDate = new Date(Date.now() - 60 * 60 * 60 * 1000);
      mockTicketModel.find.mockReturnValue({
        populate: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              exec: vi.fn().mockResolvedValue([
                {
                  _id: new Types.ObjectId(),
                  ticketNumber: 'TCK-STALL-1',
                  subject: 'شكوى متعثرة اختبارية',
                  category: 'أكاديمي',
                  priority: 'عالية',
                  status: TicketStatus.InProgress,
                  routing: {
                    dispatchedAt: oldDate,
                    assignedDepartmentId: { name: 'شؤون التعليم والطلاب', code: 'STU' },
                  },
                  createdAt: oldDate,
                  reopenCount: 0,
                },
              ]),
            }),
          }),
        }),
      });

      const scorecard = await service.getBranchScorecard(
        branchId1.toString(),
        cairoDean,
        '30d',
      );

      expect(scorecard.branch.code).toBe('CAI');
      expect(scorecard.kpis.avgResponseHours).toBe(20);
      expect(scorecard.kpis.academyAvgResponseHours).toBe(25);
      expect(scorecard.kpis.benchmarkDeltaPercent).toBe(20); // 20% faster than academy avg
      expect(scorecard.kpis.slaComplianceRate).toBe(80); // 4 / (4 + 1)
      expect(scorecard.departmentBreakdown).toHaveLength(2);
      expect(scorecard.departmentBreakdown[0].code).toBe('STU');
      expect(scorecard.departmentBreakdown[0].overdueCount).toBe(1);
      expect(scorecard.categoryBreakdown[0].percentage).toBe(100);
      expect(scorecard.stalledTickets).toHaveLength(1);
      expect(scorecard.stalledTickets[0].isOverdue).toBe(true);
    });
  });

  describe('getStaffReopenRates()', () => {
    it('should calculate per-staff reopen rate sorted from highest fake-closure risk to lowest', async () => {
      mockTicketModel.aggregate
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([
            { _id: staffId1, confirmedOrActiveResolutions: 3, ratingSum: 14, ratedCount: 3 },
            { _id: staffId2, confirmedOrActiveResolutions: 1, ratingSum: 0, ratedCount: 0 },
          ]),
        })
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValue([
            { _id: staffId1, reopenedCount: 1 },
            { _id: staffId2, reopenedCount: 3 },
          ]),
        });

      const result = await service.getStaffReopenRates();

      expect(result).toHaveLength(2);
      // staffId2: 3 reopened / (1 + 3) total = 75% (first!)
      expect(result[0].staffId).toBe(staffId2.toString());
      expect(result[0].reopenRate).toBe(75);
      expect(result[0].reopenedCount).toBe(3);
      expect(result[0].totalResolutions).toBe(4);

      // staffId1: 1 reopened / (3 + 1) total = 25%, avgRating = 4.7
      expect(result[1].staffId).toBe(staffId1.toString());
      expect(result[1].reopenRate).toBe(25);
      expect(result[1].averageRating).toBe(4.7);
      expect(result[1].branchName).toBe('القاهرة');
    });
  });

  describe('getCategoryBreakdown()', () => {
    it('should group tickets by category and compute percentage', async () => {
      mockTicketModel.countDocuments.mockReturnValue({
        exec: vi.fn().mockResolvedValue(100),
      });

      mockTicketModel.aggregate.mockReturnValue({
        exec: vi.fn().mockResolvedValue([
          { _id: 'أكاديمي', count: 60 },
          { _id: 'مالي', count: 40 },
        ]),
      });

      const result = await service.getCategoryBreakdown();

      expect(result).toHaveLength(2);
      expect(result[0].category).toBe('أكاديمي');
      expect(result[0].count).toBe(60);
      expect(result[0].percentage).toBe(60);

      expect(result[1].category).toBe('مالي');
      expect(result[1].percentage).toBe(40);
    });
  });

  describe('getRecentEscalations()', () => {
    const setupEscalationFindMock = (resolvedDocs: any[]) => {
      const mockExec = vi.fn().mockResolvedValue(resolvedDocs);
      const mockLimit = vi.fn().mockReturnValue({ exec: mockExec });
      const mockSort = vi.fn().mockReturnValue({ limit: mockLimit });
      const mockPopulate3 = vi.fn().mockReturnValue({ sort: mockSort });
      const mockPopulate2 = vi.fn().mockReturnValue({ populate: mockPopulate3 });
      const mockPopulate1 = vi.fn().mockReturnValue({ populate: mockPopulate2 });
      mockTicketModel.find.mockReturnValue({ populate: mockPopulate1 });
      return { mockLimit, mockSort };
    };

    it('should return paginated escalations capped at limit 20', async () => {
      const mockEscalatedTickets = [
        {
          _id: new Types.ObjectId(),
          updatedAt: new Date('2026-11-30T10:00:00.000Z'),
          routing: { isEscalatedToPresident: true },
        },
      ];
      const { mockLimit, mockSort } = setupEscalationFindMock(mockEscalatedTickets);

      const result = await service.getRecentEscalations(99);
      expect(mockTicketModel.find).toHaveBeenCalledWith({ 'routing.isEscalatedToPresident': true });
      expect(mockSort).toHaveBeenCalledWith({ updatedAt: -1, _id: -1 });
      expect(mockLimit).toHaveBeenCalledWith(21);
      expect(result.items).toHaveLength(1);
      expect(result.limit).toBe(20);
      expect(result.hasMore).toBe(false);
      expect(result.nextCursor).toBeNull();
    });

    it('should return 20 items and nextCursor when 21 escalated docs exist', async () => {
      const baseTime = new Date('2026-11-30T10:00:00.000Z').getTime();
      const twentyOneDocs = Array.from({ length: 21 }, (_, idx) => ({
        _id: new Types.ObjectId(),
        updatedAt: new Date(baseTime - idx * 1000),
        routing: { isEscalatedToPresident: true },
      }));
      setupEscalationFindMock(twentyOneDocs);

      const result = await service.getRecentEscalations(20);
      expect(result.items).toHaveLength(20);
      expect(result.hasMore).toBe(true);
      expect(result.nextCursor).toBe(
        `${twentyOneDocs[19].updatedAt.toISOString()}|${twentyOneDocs[19]._id.toString()}`,
      );
    });

    it('should apply updatedAt|_id $or condition when valid cursor is provided', async () => {
      const cursorId = new Types.ObjectId().toString();
      const cursorDate = '2026-11-30T09:50:00.000Z';
      setupEscalationFindMock([]);

      await service.getRecentEscalations(20, `${cursorDate}|${cursorId}`);

      expect(mockTicketModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            { 'routing.isEscalatedToPresident': true },
            expect.objectContaining({ $or: expect.any(Array) }),
          ]),
        }),
      );
    });

    it('should throw BadRequestException when cursor is malformed', async () => {
      await expect(service.getRecentEscalations(10, 'invalid-cursor')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('generateCsvReport()', () => {
    it('should generate properly formatted UTF-8 Arabic CSV string with Branch Summary section', async () => {
      const mockTickets = [
        {
          _id: new Types.ObjectId(),
          ticketNumber: 'TCK-001',
          createdAt: new Date('2026-11-01'),
          studentName: 'أحمد محمود',
          studentPhone: '01012345678',
          studentEmail: 'ahmed@academy.edu',
          category: 'أكاديمي',
          priority: 'عاجلة',
          status: 'تم الحل',
          branch: 'القاهرة',
          routing: { isEscalatedToPresident: false },
          resolution: {
            justification: 'تمت معالجة الطلب بالكامل',
            resolvedAt: new Date('2026-11-02'),
            closureType: ClosureType.StudentConfirmed,
            studentRating: 5,
          },
          reopenCount: 1,
        },
      ];

      mockTicketModel.aggregate.mockReturnValue({
        exec: vi.fn().mockResolvedValue([]),
      });

      mockTicketModel.find.mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnValue({
            populate: vi.fn().mockReturnValue({
              sort: vi.fn().mockReturnValue({
                exec: vi.fn().mockResolvedValue(mockTickets),
              }),
            }),
          }),
        }),
      });

      const csv = await service.generateCsvReport();

      // Check UTF-8 BOM and Branch Summary + Detailed Tickets sections
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('ملخص مؤشرات أداء الفروع');
      expect(csv).toContain('رقم الشكوى');
      expect(csv).toContain('عدد مرات إعادة الفتح');
      expect(csv).toContain('TCK-001');
      expect(csv).toContain('أحمد محمود');
      expect(csv).toContain('تمت معالجة الطلب بالكامل');
      expect(csv).toContain('تأكيد الطالب');
      expect(csv).toContain('5/5');
    });

    it('should exclude presidential-escalated tickets when excludePresidentEscalations is true', async () => {
      mockTicketModel.aggregate.mockReturnValue({
        exec: vi.fn().mockResolvedValue([]),
      });
      mockTicketModel.find.mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnValue({
            populate: vi.fn().mockReturnValue({
              sort: vi.fn().mockReturnValue({
                exec: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });

      await service.generateCsvReport('all', true);

      expect(mockTicketModel.find).toHaveBeenCalledWith({
        'routing.isEscalatedToPresident': { $ne: true },
      });
    });
  });
});

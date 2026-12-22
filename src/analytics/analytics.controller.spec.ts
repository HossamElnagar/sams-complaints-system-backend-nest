import { Test, TestingModule } from '@nestjs/testing';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';
import { ROLES_KEY } from '../auth/decorators/roles.decorator.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';

describe('AnalyticsController', () => {
  let controller: AnalyticsController;
  let analyticsService: AnalyticsService;

  const mockAnalyticsService = {
    getExecutiveSummary: vi.fn(),
    getBranchBreakdown: vi.fn(),
    getBranchScorecard: vi.fn(),
    getStaffReopenRates: vi.fn(),
    getCategoryBreakdown: vi.fn(),
    getRecentEscalations: vi.fn(),
    generateCsvReport: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AnalyticsController],
      providers: [
        { provide: AnalyticsService, useValue: mockAnalyticsService },
      ],
    }).compile();

    controller = module.get<AnalyticsController>(AnalyticsController);
    analyticsService = module.get<AnalyticsService>(AnalyticsService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('GET /analytics/summary', () => {
    it('should return executive summary KPIs', async () => {
      const mockSummary = {
        totalTickets: 50,
        openTickets: 10,
        inProgressTickets: 15,
        resolvedTickets: 20,
        rejectedTickets: 5,
        escalatedCount: 3,
        resolutionRate: 40,
        averageResolutionHours: 18.5,
      };
      mockAnalyticsService.getExecutiveSummary.mockResolvedValue(mockSummary);

      const result = await controller.getSummary();
      expect(analyticsService.getExecutiveSummary).toHaveBeenCalledOnce();
      expect(result.totalTickets).toBe(50);
      expect(result.resolutionRate).toBe(40);
    });
  });

  describe('GET /analytics/branches', () => {
    it('should return branch breakdown list', async () => {
      const mockBranches = [
        { branchId: '1', name: 'فرع القاهرة', code: 'CAI', total: 30, resolved: 25, closed: 20, inProgress: 5, reopened: 1, everReopened: 2, escalated: 1, resolutionRate: 83, reopenRate: 8 },
      ];
      mockAnalyticsService.getBranchBreakdown.mockResolvedValue(mockBranches);

      const result = await controller.getBranchBreakdown('30d');
      expect(analyticsService.getBranchBreakdown).toHaveBeenCalledWith('30d');
      expect(result).toHaveLength(1);
      expect(result[0].code).toBe('CAI');
      expect(result[0].reopenRate).toBe(8);
    });
  });

  describe('GET /analytics/branches/:branchId', () => {
    it('should forward branchId, authenticated user, and range to getBranchScorecard', async () => {
      const mockScorecard = {
        range: '30d',
        branch: { branchId: 'b1', name: 'القاهرة', code: 'CAI' },
        kpis: { total: 12, overdueCount: 1, resolutionRate: 75 },
        departmentBreakdown: [],
        categoryBreakdown: [],
        stalledTickets: [],
      };
      mockAnalyticsService.getBranchScorecard.mockResolvedValue(mockScorecard);
      const mockReq = { user: { userId: 'u1', role: 'BRANCH_DEAN', branchId: 'b1' } };

      const result = await controller.getBranchScorecard('b1', mockReq, '30d');
      expect(analyticsService.getBranchScorecard).toHaveBeenCalledWith('b1', mockReq.user, '30d');
      expect(result.branch.code).toBe('CAI');
    });
  });

  describe('GET /analytics/staff-reopen', () => {
    it('should return per-staff reopen rates', async () => {
      const mockStaff = [
        {
          staffId: 's1',
          fullName: 'أ/ سلمى حسام الدين',
          email: 'staff.cairo@academy.edu',
          role: 'DEPARTMENT_STAFF',
          branchName: 'القاهرة',
          totalResolutions: 5,
          confirmedOrActiveResolutions: 4,
          reopenedCount: 1,
          reopenRate: 20,
          averageRating: 4.5,
          ratedCount: 2,
        },
      ];
      mockAnalyticsService.getStaffReopenRates.mockResolvedValue(mockStaff);

      const result = await controller.getStaffReopenRates();
      expect(analyticsService.getStaffReopenRates).toHaveBeenCalledOnce();
      expect(result).toHaveLength(1);
      expect(result[0].reopenRate).toBe(20);
    });
  });

  describe('GET /analytics/categories', () => {
    it('should return category breakdown list', async () => {
      const mockCats = [
        { category: 'أكاديمي', count: 35, percentage: 70 },
        { category: 'مالي', count: 15, percentage: 30 },
      ];
      mockAnalyticsService.getCategoryBreakdown.mockResolvedValue(mockCats);

      const result = await controller.getCategoryBreakdown();
      expect(analyticsService.getCategoryBreakdown).toHaveBeenCalledOnce();
      expect(result).toHaveLength(2);
    });
  });

  describe('GET /analytics/escalations', () => {
    it('should return paginated escalations with default limit of 20', async () => {
      mockAnalyticsService.getRecentEscalations.mockResolvedValue({
        items: [{ _id: 'e1' }],
        nextCursor: null,
        hasMore: false,
        limit: 20,
      });

      const result = await controller.getRecentEscalations(undefined, undefined);
      expect(analyticsService.getRecentEscalations).toHaveBeenCalledWith(20, undefined);
      expect(result.items).toHaveLength(1);
      expect(result.limit).toBe(20);
      expect(result.hasMore).toBe(false);
    });

    it('should cap custom limit at 20 and forward cursor parameter', async () => {
      const cursor = '2026-11-30T10:00:00.000Z|674a1b2c3d4e5f6789012345';
      mockAnalyticsService.getRecentEscalations.mockResolvedValue({
        items: [],
        nextCursor: null,
        hasMore: false,
        limit: 5,
      });

      await controller.getRecentEscalations('5', cursor);
      expect(analyticsService.getRecentEscalations).toHaveBeenCalledWith(5, cursor);

      await controller.getRecentEscalations('100', undefined);
      expect(analyticsService.getRecentEscalations).toHaveBeenCalledWith(20, undefined);
    });

    it('should restrict /analytics/escalations strictly to ACADEMY_PRESIDENT (excluding CENTRAL_COMPLAINTS_HEAD)', () => {
      const roles = Reflect.getMetadata(
        ROLES_KEY,
        AnalyticsController.prototype.getRecentEscalations,
      );
      expect(roles).toEqual([AdminRole.ACADEMY_PRESIDENT]);
      expect(roles).not.toContain(AdminRole.CENTRAL_COMPLAINTS_HEAD);
    });
  });

  describe('GET /analytics/export/csv', () => {
    it('should set headers and stream CSV text to response', async () => {
      const mockCsv = '\uFEFFرقم الشكوى,تاريخ التقديم\nTCK-01,2026-11-12\n';
      mockAnalyticsService.generateCsvReport.mockResolvedValue(mockCsv);

      const mockResponse: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        send: vi.fn(),
      };

      await controller.exportCsv(mockResponse);

      expect(analyticsService.generateCsvReport).toHaveBeenCalledWith(undefined, false);
      expect(mockResponse.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
      expect(mockResponse.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        expect.stringContaining('attachment; filename='),
      );
      expect(mockResponse.status).toHaveBeenCalledWith(200);
      expect(mockResponse.send).toHaveBeenCalledWith(mockCsv);
    });

    it('should exclude presidential escalations from CSV export for CENTRAL_COMPLAINTS_HEAD', async () => {
      mockAnalyticsService.generateCsvReport.mockResolvedValue('\uFEFFcsv');
      const mockResponse: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        send: vi.fn(),
      };

      await controller.exportCsv(mockResponse, '30d', {
        user: { userId: 'u-central', role: AdminRole.CENTRAL_COMPLAINTS_HEAD },
      });

      expect(analyticsService.generateCsvReport).toHaveBeenCalledWith('30d', true);
    });
  });
});

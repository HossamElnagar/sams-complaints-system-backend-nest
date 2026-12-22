import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException, ForbiddenException, HttpException } from '@nestjs/common';
import { Types } from 'mongoose';
import { TicketsService } from './tickets.service.js';
import { ClosureType, Ticket, TicketPriority, TicketStatus } from './schemas/ticket.schema.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';
import { AuthenticatedUser } from '../common/scopers/tenancy.scoper.js';

describe('TicketsService', () => {
  let service: TicketsService;

  const mockTicketInstance = {
    _id: new Types.ObjectId(),
    ticketNumber: 'TCK-M3TEST123',
    studentName: 'أحمد محمود',
    studentEmail: 'ahmed@sams.edu.eg',
    studentPhone: '+201012345678',
    subject: 'موضوع الشكوى',
    description: 'تفاصيل الشكوى',
    category: 'أكاديمي',
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    aiAnalysis: undefined as any,
    routing: { isEscalatedToPresident: false } as any,
    timeline: [] as any[],
    resolution: {} as any,
    reopenCount: 0,
    reopenHistory: [] as any[],
    branchId: undefined as any,
    save: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
      return Promise.resolve(this);
    }),
    populate: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
      return Promise.resolve(this);
    }),
  };

  const mockExec = vi.fn().mockResolvedValue([mockTicketInstance]);
  const mockLimit = vi.fn().mockReturnValue({ exec: mockExec });
  const mockSort = vi.fn().mockReturnValue({ limit: mockLimit, exec: mockExec });
  const mockPopulate = vi.fn();
  const mockQueryChain = {
    populate: mockPopulate,
    sort: mockSort,
    limit: mockLimit,
    exec: mockExec,
  };
  mockPopulate.mockReturnValue(mockQueryChain);

  const mockFindOneExec = vi.fn().mockResolvedValue(mockTicketInstance);
  const mockFindOneChain: any = {
    populate: vi.fn(),
    exec: mockFindOneExec,
  };
  mockFindOneChain.populate.mockReturnValue(mockFindOneChain);

  const mockFindByIdChain: any = {
    populate: vi.fn(),
    exec: vi.fn().mockResolvedValue(mockTicketInstance),
  };
  mockFindByIdChain.populate.mockReturnValue(mockFindByIdChain);

  const mockTicketModel = Object.assign(
    vi.fn(function (this: Record<string, unknown>, data: Record<string, unknown>) {
      return { ...mockTicketInstance, ...data };
    }),
    {
      find: vi.fn().mockReturnValue(mockQueryChain),
      findOne: vi.fn().mockReturnValue(mockFindOneChain),
      findById: vi.fn().mockReturnValue(mockFindByIdChain),
      aggregate: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue([]) }),
    },
  );

  const mockOutboxService = {
    persistTicketWithJobs: vi.fn().mockImplementation((ticket: any) => Promise.resolve(ticket)),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockTicketInstance.ticketNumber = 'TCK-M3TEST123';
    mockTicketInstance.priority = TicketPriority.Medium;
    mockTicketInstance.status = TicketStatus.Open;
    mockTicketInstance.aiAnalysis = undefined;
    mockTicketInstance.routing = { isEscalatedToPresident: false };
    mockTicketInstance.resolution = {};
    mockTicketInstance.reopenCount = 0;
    mockTicketInstance.reopenHistory = [];
    mockTicketInstance.timeline = [];
    mockPopulate.mockReturnValue(mockQueryChain);
    mockFindOneChain.populate.mockReturnValue(mockFindOneChain);
    mockFindByIdChain.populate.mockReturnValue(mockFindByIdChain);
    mockFindOneExec.mockResolvedValue(mockTicketInstance);
    mockFindByIdChain.exec.mockResolvedValue(mockTicketInstance);
    mockExec.mockResolvedValue([mockTicketInstance]);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TicketsService,
        {
          provide: getModelToken(Ticket.name),
          useValue: mockTicketModel,
        },
        {
          provide: OutboxService,
          useValue: mockOutboxService,
        },
      ],
    }).compile();

    service = module.get<TicketsService>(TicketsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('create should always enforce Medium priority regardless of student payload', async () => {
    const created = await service.create({
      studentName: 'أحمد محمود حسن',
      studentEmail: 'ahmed@sams.edu.eg',
      studentPhone: '+201012345678',
      subject: 'طلب مراجعة نتيجة مادة',
      description: 'أرجو مراجعة رصد درجات امتحان نهاية الفصل الدراسي',
      priority: TicketPriority.Urgent,
    } as any);

    expect(created.priority).toBe(TicketPriority.Medium);
    expect(created.status).toBe(TicketStatus.Open);
    expect(mockOutboxService.persistTicketWithJobs).toHaveBeenCalledTimes(1);
  });

  it('Central Complaints Head should dispatch ticket to branch and department and set official priority', async () => {
    const centralHead: AuthenticatedUser = {
      userId: new Types.ObjectId().toString(),
      email: 'head@academy.edu',
      role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
    };

    const targetBranch = new Types.ObjectId().toString();
    const targetDept = new Types.ObjectId().toString();

    const updated = await service.dispatch(
      mockTicketInstance._id.toString(),
      {
        assignedBranchId: targetBranch,
        assignedDepartmentId: targetDept,
        priority: TicketPriority.Urgent,
        dispatchNote: 'توجيه للمتابعة العاجلة',
      },
      centralHead,
    );

    expect(updated.status).toBe(TicketStatus.InProgress);
    expect(updated.priority).toBe(TicketPriority.Urgent);
    expect(updated.routing?.assignedBranchId?.toString()).toBe(targetBranch);
    expect(updated.routing?.assignedDepartmentId?.toString()).toBe(targetDept);
    expect(updated.timeline[0]?.note).toContain('الأولوية المعتمدة: عاجلة');
    expect(updated.save).toHaveBeenCalled();
  });

  it('Central Complaints Head should escalate ticket to President Office and set official priority', async () => {
    const centralHead: AuthenticatedUser = {
      userId: new Types.ObjectId().toString(),
      email: 'head@academy.edu',
      role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
    };

    const updated = await service.dispatch(
      mockTicketInstance._id.toString(),
      {
        isEscalatedToPresident: true,
        escalationReason: 'قضية سيادية تستوجب قرار رئيس الأكاديمية مباشرة',
        priority: TicketPriority.High,
      },
      centralHead,
    );

    expect(updated.status).toBe(TicketStatus.InProgress);
    expect(updated.priority).toBe(TicketPriority.High);
    expect(updated.routing?.isEscalatedToPresident).toBe(true);
    expect(updated.routing?.escalationReason).toContain('قضية سيادية');
    expect(updated.timeline[0]?.note).toContain('الأولوية المعتمدة: عالية');
  });

  it('dispatch should reject invalid priority values', async () => {
    const centralHead: AuthenticatedUser = {
      userId: new Types.ObjectId().toString(),
      email: 'head@academy.edu',
      role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
    };

    await expect(
      service.dispatch(
        mockTicketInstance._id.toString(),
        {
          assignedBranchId: new Types.ObjectId().toString(),
          assignedDepartmentId: new Types.ObjectId().toString(),
          priority: 'طارئة جداً' as any,
        },
        centralHead,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('Staff resolution should succeed when user belongs to assigned branch and department', async () => {
    const branchId = new Types.ObjectId();
    const deptId = new Types.ObjectId();

    mockTicketInstance.routing = {
      assignedBranchId: branchId,
      assignedDepartmentId: deptId,
      isEscalatedToPresident: false,
    } as any;

    const staffUser: AuthenticatedUser = {
      userId: new Types.ObjectId().toString(),
      email: 'staff@academy.edu',
      role: AdminRole.DEPARTMENT_STAFF,
      branchId: branchId.toString(),
      departmentId: deptId.toString(),
    };

    const resolved = await service.resolve(
      mockTicketInstance._id.toString(),
      {
        status: TicketStatus.Resolved,
        justification: 'تمت مراجعة كراسة الإجابة وتعديل الدرجة رسمياً في السجل الأكاديمي.',
      },
      staffUser,
    );

    expect(resolved.status).toBe(TicketStatus.Resolved);
    expect(resolved.resolution?.justification).toContain('تمت مراجعة كراسة الإجابة');
    expect(resolved.resolution?.resolvedBy?.toString()).toBe(staffUser.userId);
    expect(resolved.resolution?.confirmationDeadline).toBeInstanceOf(Date);
    expect(mockTicketInstance.populate).toHaveBeenCalledWith({
      path: 'resolution.resolvedBy',
      select: 'fullName email role branchId',
      populate: { path: 'branchId', select: 'name code' },
    });
  });

  describe('Two-Step Closure, Student Verification & Reopen Cap', () => {
    it('findOneByStudent masks student PII, strips internal aiAnalysis, and lazily auto-closes expired confirmation windows', async () => {
      mockTicketInstance.status = TicketStatus.Resolved;
      mockTicketInstance.aiAnalysis = {
        summary: 'ملخص داخلي استشاري',
        recommendedBranch: 'القاهرة',
        recommendedDepartment: 'شؤون التعليم والطلاب',
        confidence: 0.93,
      };
      mockTicketInstance.resolution = {
        justification: 'تمت المعالجة بالكامل',
        resolvedAt: new Date(Date.now() - 80 * 60 * 60 * 1000),
        confirmationDeadline: new Date(Date.now() - 1000),
      };

      const view = await service.findOneByStudent('TCK-M3TEST123');

      expect(view.status).toBe(TicketStatus.Closed);
      expect(view.resolution?.closureType).toBe(ClosureType.AutoClosed);
      expect(view.studentPhone).toBeUndefined();
      expect(view.studentEmail).toBeUndefined();
      expect(view.aiAnalysis).toBeUndefined();
      expect(view.verificationHints?.maskedPhone).not.toContain('5678');
      expect(view.verificationHints?.maskedEmail).toContain('a***@');
    });

    it('confirmResolution closes ticket with 1-5 star rating when verified via last 4 phone digits (including Arabic numerals)', async () => {
      mockTicketInstance.status = TicketStatus.Resolved;
      mockTicketInstance.resolution = {
        justification: 'تم حل المشكلة',
        resolvedAt: new Date(),
        confirmationDeadline: new Date(Date.now() + 72 * 60 * 60 * 1000),
      };

      const res = await service.confirmResolution({
        ticketNumber: 'TCK-M3TEST123',
        verification: '٥٦٧٨', // Arabic-Indic numerals for 5678
        rating: 5,
        feedback: 'خدمة ممتازة وسريعة',
      });

      expect(res.ticket.status).toBe(TicketStatus.Closed);
      expect(res.ticket.resolution?.closureType).toBe(ClosureType.StudentConfirmed);
      expect(res.ticket.resolution?.studentRating).toBe(5);
      expect(res.ticket.resolution?.studentFeedback).toBe('خدمة ممتازة وسريعة');
    });

    it('confirmResolution verifies via registered email and rejects mismatched verification', async () => {
      mockTicketInstance.status = TicketStatus.Resolved;
      mockTicketInstance.resolution = {
        justification: 'تم حل المشكلة',
        resolvedAt: new Date(),
        confirmationDeadline: new Date(Date.now() + 72 * 60 * 60 * 1000),
      };

      await expect(
        service.confirmResolution({
          ticketNumber: 'TCK-M3TEST123',
          verification: '0000',
          rating: 4,
        }),
      ).rejects.toThrow(ForbiddenException);

      const res = await service.confirmResolution({
        ticketNumber: 'TCK-M3TEST123',
        verification: 'AHMED@SAMS.EDU.EG',
        rating: 4,
      });
      expect(res.ticket.status).toBe(TicketStatus.Closed);
      expect(res.ticket.resolution?.studentRating).toBe(4);
    });

    it('reopenTicket #1 returns Reopened with previousResolvedBy preserved for Branch Dean warning', async () => {
      const staffId = new Types.ObjectId();
      mockTicketInstance.status = TicketStatus.Resolved;
      mockTicketInstance.reopenCount = 0;
      mockTicketInstance.resolution = {
        justification: 'تم اتخاذ اللازم',
        resolvedBy: staffId,
        resolvedAt: new Date(),
        confirmationDeadline: new Date(Date.now() + 72 * 60 * 60 * 1000),
      };

      const res = await service.reopenTicket({
        ticketNumber: 'TCK-M3TEST123',
        verification: '5678',
        reason: 'المشكلة لم يتم حلها فعلياً وما زالت الدرجة خاطئة على البوابة',
      });

      expect(res.reopenCount).toBe(1);
      expect(res.escalatedToCentralHead).toBe(false);
      expect(mockTicketInstance.status).toBe(TicketStatus.Reopened);
      expect(mockTicketInstance.reopenHistory).toHaveLength(1);
      expect(mockTicketInstance.reopenHistory[0].previousResolvedBy?.toString()).toBe(
        staffId.toString(),
      );
      expect(mockTicketInstance.routing.isEscalatedToCentralHead).toBeFalsy();
    });

    it('reopenTicket #2 auto-escalates to Central Complaints Head and blocks a 3rd reopen', async () => {
      const staffId = new Types.ObjectId();
      mockTicketInstance.status = TicketStatus.Resolved;
      mockTicketInstance.reopenCount = 1;
      mockTicketInstance.reopenHistory = [
        {
          reopenNumber: 1,
          reason: 'الاعتراض الأول على الإغلاق',
          previousResolvedBy: staffId,
          escalatedToCentralHead: false,
          reopenedAt: new Date(),
        },
      ];
      mockTicketInstance.resolution = {
        justification: 'تمت المراجعة مرة أخرى',
        resolvedBy: staffId,
        resolvedAt: new Date(),
        confirmationDeadline: new Date(Date.now() + 72 * 60 * 60 * 1000),
      };

      const res = await service.reopenTicket({
        ticketNumber: 'TCK-M3TEST123',
        verification: '5678',
        reason: 'تم إغلاق الشكوى للمرة الثانية دون أي تغيير فعلي في الحساب',
      });

      expect(res.reopenCount).toBe(2);
      expect(res.escalatedToCentralHead).toBe(true);
      expect(mockTicketInstance.status).toBe(TicketStatus.Reopened);
      expect(mockTicketInstance.routing.isEscalatedToCentralHead).toBe(true);
      expect(mockTicketInstance.reopenHistory).toHaveLength(2);

      // Simulate Central Head resolving it, then student attempting a 3rd reopen
      mockTicketInstance.status = TicketStatus.Resolved;
      mockTicketInstance.resolution.confirmationDeadline = new Date(Date.now() + 72 * 60 * 60 * 1000);

      await expect(
        service.reopenTicket({
          ticketNumber: 'TCK-M3TEST123',
          verification: '5678',
          reason: 'محاولة ثالثة لإعادة فتح الشكوى بعد الحد الأقصى',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('reopenTicket enforces rate limiting after 5 failed verification attempts', async () => {
      mockTicketInstance.ticketNumber = 'TCK-RATELIMIT';
      mockTicketInstance.status = TicketStatus.Resolved;
      mockTicketInstance.resolution = {
        justification: 'تم الحل',
        resolvedAt: new Date(),
        confirmationDeadline: new Date(Date.now() + 72 * 60 * 60 * 1000),
      };

      for (let i = 0; i < 5; i++) {
        await expect(
          service.confirmResolution({
            ticketNumber: 'TCK-RATELIMIT',
            verification: '9999',
            rating: 5,
          }),
        ).rejects.toThrow(ForbiddenException);
      }

      await expect(
        service.confirmResolution({
          ticketNumber: 'TCK-RATELIMIT',
          verification: '5678',
          rating: 5,
        }),
      ).rejects.toThrow(HttpException);
    });
  });

  it('Staff resolution should fail if user does not belong to assigned branch or department', async () => {
    const staffWrongBranch: AuthenticatedUser = {
      userId: new Types.ObjectId().toString(),
      email: 'wrong@academy.edu',
      role: AdminRole.DEPARTMENT_STAFF,
      branchId: new Types.ObjectId().toString(),
      departmentId: new Types.ObjectId().toString(),
    };

    await expect(
      service.resolve(
        mockTicketInstance._id.toString(),
        {
          status: TicketStatus.Resolved,
          justification: 'مبرر غير مصرح به',
        },
        staffWrongBranch,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  describe('findScoped cursor pagination', () => {
    const centralHead: AuthenticatedUser = {
      userId: new Types.ObjectId().toString(),
      email: 'head@academy.edu',
      role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
    };

    it('should cap limit at 20 even if a larger limit is requested', async () => {
      mockExec.mockResolvedValueOnce([mockTicketInstance]);

      const result = await service.findScoped(centralHead, { limit: 99 });

      expect(mockLimit).toHaveBeenCalledWith(21);
      expect(result.limit).toBe(20);
      expect(result.items).toHaveLength(1);
      expect(result.hasMore).toBe(false);
      expect(result.nextCursor).toBeNull();
    });

    it('should return 20 items and nextCursor when 21 docs exist', async () => {
      const baseTime = new Date('2026-11-30T10:00:00.000Z').getTime();
      const twentyOneDocs = Array.from({ length: 21 }, (_, idx) => ({
        _id: new Types.ObjectId(),
        createdAt: new Date(baseTime - idx * 1000),
      }));
      mockExec.mockResolvedValueOnce(twentyOneDocs);

      const result = await service.findScoped(centralHead, { limit: 20 });

      expect(result.items).toHaveLength(20);
      expect(result.hasMore).toBe(true);
      expect(result.nextCursor).toBe(
        `${twentyOneDocs[19].createdAt.toISOString()}|${twentyOneDocs[19]._id.toString()}`,
      );
    });

    it('should build $and + $or cursor condition when valid cursor is passed', async () => {
      const cursorId = new Types.ObjectId().toString();
      const cursorDate = '2026-11-30T09:50:00.000Z';
      mockExec.mockResolvedValueOnce([]);

      await service.findScoped(centralHead, {
        status: TicketStatus.Open,
        cursor: `${cursorDate}|${cursorId}`,
      });

      expect(mockTicketModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            expect.objectContaining({ status: TicketStatus.Open }),
            expect.objectContaining({ $or: expect.any(Array) }),
          ]),
        }),
      );
    });

    it('should throw BadRequestException when cursor is malformed', async () => {
      await expect(
        service.findScoped(centralHead, { cursor: 'not-a-valid-cursor' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should filter by priority when priority filter is provided', async () => {
      mockExec.mockResolvedValueOnce([]);

      await service.findScoped(centralHead, { priority: 'عالية' });

      expect(mockTicketModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            expect.objectContaining({ priority: 'عالية' }),
          ]),
        }),
      );
    });

    it('should query routing.isEscalatedToPresident when status is مصعدة للرئيس', async () => {
      mockExec.mockResolvedValueOnce([]);

      await service.findScoped(centralHead, { status: 'مصعدة للرئيس' });

      expect(mockTicketModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            expect.objectContaining({ 'routing.isEscalatedToPresident': true }),
          ]),
        }),
      );
    });

    it('should query routing.isEscalatedToCentralHead when status is مصعدة مركزياً لتكرار الفتح', async () => {
      mockExec.mockResolvedValueOnce([]);

      await service.findScoped(centralHead, { status: 'مصعدة مركزياً لتكرار الفتح' });

      expect(mockTicketModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            expect.objectContaining({ 'routing.isEscalatedToCentralHead': true }),
          ]),
        }),
      );
    });

    it('should escape regex special characters in search filter', async () => {
      mockExec.mockResolvedValueOnce([]);

      await service.findScoped(centralHead, { search: 'TCK-[10]+' });

      const queryArg = mockTicketModel.find.mock.calls[0][0];
      const searchCond = queryArg.$and.find((c: any) => Array.isArray(c.$or));
      expect(searchCond).toBeDefined();
      expect(searchCond.$or[0].ticketNumber).toBeInstanceOf(RegExp);
      expect(searchCond.$or[0].ticketNumber.source).toBe('TCK-\\[10\\]\\+');
    });

    it('should sort ascending and use $gt cursor operator when sortBy is oldest', async () => {
      const cursorId = new Types.ObjectId().toString();
      const cursorDate = '2026-11-30T09:50:00.000Z';
      mockExec.mockResolvedValueOnce([]);

      await service.findScoped(centralHead, {
        sortBy: 'oldest',
        cursor: `${cursorDate}|${cursorId}`,
      });

      expect(mockSort).toHaveBeenCalledWith({ createdAt: 1, _id: 1 });
      const queryArg = mockTicketModel.find.mock.calls[0][0];
      const cursorCond = queryArg.$and.find((c: any) => Array.isArray(c.$or));
      expect(cursorCond.$or[0].createdAt).toHaveProperty('$gt');
    });
  });

  describe('getScopedStats()', () => {
    it('should aggregate database-wide counts across all statuses for CENTRAL_COMPLAINTS_HEAD', async () => {
      mockTicketModel.aggregate.mockReturnValueOnce({
        exec: vi.fn().mockResolvedValue([
          { _id: TicketStatus.Open, count: 12 },
          { _id: 'مفتوحة', count: 2 },
          { _id: TicketStatus.InProgress, count: 18 },
          { _id: TicketStatus.Reopened, count: 5 },
          { _id: TicketStatus.Resolved, count: 7 },
          { _id: TicketStatus.Closed, count: 11 },
          { _id: TicketStatus.Rejected, count: 4 },
        ]),
      });

      const centralHead: AuthenticatedUser = {
        userId: new Types.ObjectId().toString(),
        email: 'central.head@academy.edu',
        role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
      };

      const stats = await service.getScopedStats(centralHead);

      expect(mockTicketModel.aggregate).toHaveBeenCalledWith([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]);
      expect(stats).toEqual({
        total: 59,
        open: 14,
        inProgress: 18,
        reopened: 5,
        resolved: 18,
        rejected: 4,
      });
    });

    it('should scope aggregation by branchId for BRANCH_DEAN', async () => {
      const branchId = new Types.ObjectId().toString();
      mockTicketModel.aggregate.mockReturnValueOnce({
        exec: vi.fn().mockResolvedValue([
          { _id: TicketStatus.InProgress, count: 6 },
          { _id: TicketStatus.Closed, count: 9 },
        ]),
      });

      const branchDean: AuthenticatedUser = {
        userId: new Types.ObjectId().toString(),
        email: 'dean.cairo@academy.edu',
        role: AdminRole.BRANCH_DEAN,
        branchId,
      };

      const stats = await service.getScopedStats(branchDean);

      expect(mockTicketModel.aggregate).toHaveBeenCalledWith([
        { $match: { 'routing.assignedBranchId': new Types.ObjectId(branchId) } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]);
      expect(stats).toEqual({
        total: 15,
        open: 0,
        inProgress: 6,
        reopened: 0,
        resolved: 9,
        rejected: 0,
      });
    });
  });

  describe('Admin ticket lookup helpers', () => {
    it('findAll caps limit at 20 and sorts newest first', async () => {
      mockExec.mockResolvedValueOnce([mockTicketInstance]);
      const result = await service.findAll(100);
      expect(mockLimit).toHaveBeenCalledWith(20);
      expect(result).toHaveLength(1);
    });

    it('findOneById returns ticket for valid ObjectId and rejects invalid IDs', async () => {
      await expect(service.findOneById('not-an-id')).rejects.toThrow(BadRequestException);

      const validId = mockTicketInstance._id.toString();
      mockFindByIdChain.exec.mockResolvedValueOnce(mockTicketInstance);
      const found = await service.findOneById(validId);
      expect(found.ticketNumber).toBe('TCK-M3TEST123');
    });

    it('findByBranch rejects null branch and queries by branch name or ObjectId', async () => {
      await expect(service.findByBranch(null)).rejects.toThrow(ForbiddenException);

      const branchObjId = new Types.ObjectId().toString();
      mockExec.mockResolvedValueOnce([mockTicketInstance]);
      const res = await service.findByBranch(branchObjId, 10);
      expect(mockLimit).toHaveBeenCalledWith(10);
      expect(res).toHaveLength(1);
    });
  });
});

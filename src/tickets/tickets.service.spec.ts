import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { TicketsService } from './tickets.service.js';
import { Ticket, TicketStatus } from './schemas/ticket.schema.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';
import { AuthenticatedUser } from '../common/scopers/tenancy.scoper.js';

describe('TicketsService', () => {
  let service: TicketsService;

  const mockTicketInstance = {
    _id: new Types.ObjectId(),
    ticketNumber: 'TCK-M3TEST123',
    subject: 'موضوع الشكوى',
    description: 'تفاصيل الشكوى',
    category: 'أكاديمي',
    status: TicketStatus.Open,
    routing: { isEscalatedToPresident: false },
    timeline: [] as any[],
    resolution: {} as any,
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

  const mockTicketModel = {
    new: vi.fn(),
    find: vi.fn().mockReturnValue(mockQueryChain),
    findOne: vi.fn().mockReturnValue({
      populate: vi.fn().mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue(mockTicketInstance),
          }),
        }),
      }),
    }),
    findById: vi.fn().mockReturnValue({
      populate: vi.fn().mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnValue({
            populate: vi.fn().mockReturnValue({
              exec: vi.fn().mockResolvedValue(mockTicketInstance),
            }),
          }),
        }),
      }),
      exec: vi.fn().mockResolvedValue(mockTicketInstance),
    }),
  };

  const mockOutboxService = {
    persistTicketWithJobs: vi.fn().mockResolvedValue(mockTicketInstance),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockPopulate.mockReturnValue(mockQueryChain);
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

  it('Central Complaints Head should dispatch ticket to branch and department', async () => {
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
        dispatchNote: 'توجيه للمتابعة العاجلة',
      },
      centralHead,
    );

    expect(updated.status).toBe(TicketStatus.InProgress);
    expect(updated.routing?.assignedBranchId?.toString()).toBe(targetBranch);
    expect(updated.routing?.assignedDepartmentId?.toString()).toBe(targetDept);
    expect(updated.save).toHaveBeenCalled();
  });

  it('Central Complaints Head should escalate ticket to President Office', async () => {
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
      },
      centralHead,
    );

    expect(updated.status).toBe(TicketStatus.InProgress);
    expect(updated.routing?.isEscalatedToPresident).toBe(true);
    expect(updated.routing?.escalationReason).toContain('قضية سيادية');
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
    expect(mockTicketInstance.populate).toHaveBeenCalledWith(
      'resolution.resolvedBy',
      'fullName email role',
    );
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
});

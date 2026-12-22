import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';
import { TicketPriority, TicketStatus } from './schemas/ticket.schema.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { DispatchTicketDto } from './dto/dispatch-ticket.dto.js';
import { ConfirmResolutionDto } from './dto/confirm-resolution.dto.js';
import { ReopenTicketDto } from './dto/reopen-ticket.dto.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';
import { AuthenticatedUser } from '../common/scopers/tenancy.scoper.js';

describe('TicketsController', () => {
  let controller: TicketsController;
  let ticketsService: TicketsService;

  const ticketId = new Types.ObjectId();
  const branchId = new Types.ObjectId();
  const deptId = new Types.ObjectId();

  const mockTicket = {
    _id: ticketId,
    ticketNumber: 'TCK-CTRL001',
    subject: 'موضوع الشكوى',
    description: 'تفاصيل الشكوى الاختبارية',
    category: 'أكاديمي',
    status: TicketStatus.Open,
    routing: { isEscalatedToPresident: false },
    timeline: [],
    resolution: {},
  };

  const mockTicketsService = {
    create: vi.fn(),
    findOneByStudent: vi.fn(),
    confirmResolution: vi.fn(),
    reopenTicket: vi.fn(),
    findAll: vi.fn(),
    findByBranch: vi.fn(),
    findOneById: vi.fn(),
    findScoped: vi.fn(),
    getScopedStats: vi.fn(),
    dispatch: vi.fn(),
    resolve: vi.fn(),
  };

  const makeCentralHeadReq = (): { user: AuthenticatedUser } => ({
    user: {
      userId: new Types.ObjectId().toString(),
      email: 'head@academy.edu',
      role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
    },
  });

  const makeStaffReq = (): { user: AuthenticatedUser } => ({
    user: {
      userId: new Types.ObjectId().toString(),
      email: 'staff@branch.edu',
      role: AdminRole.DEPARTMENT_STAFF,
      branchId: branchId.toString(),
      departmentId: deptId.toString(),
    },
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TicketsController],
      providers: [
        { provide: TicketsService, useValue: mockTicketsService },
      ],
    }).compile();

    controller = module.get<TicketsController>(TicketsController);
    ticketsService = module.get<TicketsService>(TicketsService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('POST /tickets (create)', () => {
    it('should create a ticket and return ticketNumber and status', async () => {
      mockTicketsService.create.mockResolvedValue(mockTicket);

      const result = await controller.create({
        studentName: 'محمد أحمد',
        studentEmail: 'student@academy.edu',
        studentPhone: '+201012345678',
        subject: 'موضوع الشكوى',
        description: 'تفاصيل الشكوى',
        category: 'أكاديمي',
      } as any);

      expect(ticketsService.create).toHaveBeenCalledOnce();
      expect(result.message).toContain('تم إنشاء الشكوى');
      expect(result.ticketNumber).toBe('TCK-CTRL001');
      expect(result.status).toBe(TicketStatus.Open);
    });

    it('CreateTicketDto should reject student-supplied priority under forbidNonWhitelisted validation', async () => {
      const dto = plainToInstance(CreateTicketDto, {
        studentName: 'محمد أحمد علي',
        studentEmail: 'student@academy.edu',
        studentPhone: '+201012345678',
        subject: 'موضوع الشكوى الاختبارية',
        description: 'تفاصيل الشكوى الاختبارية الكاملة',
        priority: TicketPriority.Urgent,
      });

      const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
      expect(errors.some((err) => err.property === 'priority')).toBe(true);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('GET /tickets/track (trackTicket)', () => {
    it('should return ticket details for a valid ticket number', async () => {
      mockTicketsService.findOneByStudent.mockResolvedValue(mockTicket);

      const result = await controller.trackTicket('TCK-CTRL001');
      expect(ticketsService.findOneByStudent).toHaveBeenCalledWith('TCK-CTRL001');
      expect(result.ticketNumber).toBe('TCK-CTRL001');
    });

    it('should propagate NotFoundException for an unknown ticket number', async () => {
      mockTicketsService.findOneByStudent.mockRejectedValue(new NotFoundException('الشكوى غير موجودة'));

      await expect(controller.trackTicket('TCK-UNKNOWN')).rejects.toThrow(NotFoundException);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('POST /tickets/track/confirm & /tickets/track/reopen', () => {
    it('confirmResolution delegates to service and validates 1-5 rating DTO', async () => {
      mockTicketsService.confirmResolution.mockResolvedValue({
        message: 'تم إغلاق الشكوى نهائياً',
        ticket: { ...mockTicket, status: TicketStatus.Closed },
      });

      const dto = plainToInstance(ConfirmResolutionDto, {
        ticketNumber: 'TCK-CTRL001',
        verification: '5678',
        rating: 5,
      });
      expect(await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).toHaveLength(0);

      const invalidRatingDto = plainToInstance(ConfirmResolutionDto, {
        ticketNumber: 'TCK-CTRL001',
        verification: '5678',
        rating: 7,
      });
      const ratingErrors = await validate(invalidRatingDto);
      expect(ratingErrors.some((e) => e.property === 'rating')).toBe(true);

      const res = await controller.confirmResolution(dto);
      expect(ticketsService.confirmResolution).toHaveBeenCalledWith(dto);
      expect(res.ticket.status).toBe(TicketStatus.Closed);
    });

    it('reopenTicket delegates to service and enforces 15-char minimum reason DTO', async () => {
      mockTicketsService.reopenTicket.mockResolvedValue({
        message: 'تمت إعادة فتح الشكوى',
        escalatedToCentralHead: false,
        reopenCount: 1,
        ticket: { ...mockTicket, status: TicketStatus.Reopened },
      });

      const shortDto = plainToInstance(ReopenTicketDto, {
        ticketNumber: 'TCK-CTRL001',
        verification: '5678',
        reason: 'لم تحل',
      });
      const shortErrors = await validate(shortDto);
      expect(shortErrors.some((e) => e.property === 'reason')).toBe(true);

      const validDto = plainToInstance(ReopenTicketDto, {
        ticketNumber: 'TCK-CTRL001',
        verification: '5678',
        reason: 'المشكلة ما زالت قائمة ولم يتغير شيء في السجل الأكاديمي',
      });
      expect(await validate(validDto, { whitelist: true, forbidNonWhitelisted: true })).toHaveLength(0);

      const res = await controller.reopenTicket(validDto);
      expect(ticketsService.reopenTicket).toHaveBeenCalledWith(validDto);
      expect(res.reopenCount).toBe(1);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('GET /tickets/admin/scoped-stats (getScopedStats)', () => {
    it('should return database-wide scoped status counts for the authenticated user', async () => {
      const mockStats = {
        total: 59,
        open: 10,
        inProgress: 20,
        reopened: 5,
        resolved: 20,
        rejected: 4,
      };
      mockTicketsService.getScopedStats.mockResolvedValue(mockStats);
      const req = makeCentralHeadReq();

      const result = await controller.getScopedStats(req as any);
      expect(ticketsService.getScopedStats).toHaveBeenCalledWith(req.user);
      expect(result).toEqual(mockStats);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('GET /tickets/admin/scoped (findScoped)', () => {
    it('should return paginated scoped tickets for the authenticated user', async () => {
      mockTicketsService.findScoped.mockResolvedValue({
        items: [mockTicket],
        nextCursor: null,
        hasMore: false,
        limit: 20,
      });
      const req = makeCentralHeadReq();

      const result = await controller.findScoped(
        req as any,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      );
      expect(ticketsService.findScoped).toHaveBeenCalledWith(req.user, {
        status: undefined,
        category: undefined,
        priority: undefined,
        search: undefined,
        sortBy: undefined,
        cursor: undefined,
        limit: undefined,
      });
      expect(result.items).toHaveLength(1);
      expect(result.limit).toBe(20);
      expect(result.hasMore).toBe(false);
    });

    it('should pass status, category, priority, search, sortBy, cursor, and numeric limit filters to service', async () => {
      mockTicketsService.findScoped.mockResolvedValue({
        items: [],
        nextCursor: null,
        hasMore: false,
        limit: 5,
      });
      const req = makeStaffReq();
      const cursor = '2026-11-30T10:00:00.000Z|674a1b2c3d4e5f6789012345';

      await controller.findScoped(
        req as any,
        'مفتوحة',
        'أكاديمي',
        'عاجل',
        'TCK-10',
        'oldest',
        cursor,
        5,
      );
      expect(ticketsService.findScoped).toHaveBeenCalledWith(req.user, {
        status: 'مفتوحة',
        category: 'أكاديمي',
        priority: 'عاجل',
        search: 'TCK-10',
        sortBy: 'oldest',
        cursor,
        limit: 5,
      });
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('PATCH /tickets/:id/dispatch (dispatch)', () => {
    it('should dispatch a ticket to a branch with official priority and return success message', async () => {
      const dispatchedTicket = {
        ...mockTicket,
        status: TicketStatus.InProgress,
        priority: TicketPriority.Urgent,
      };
      mockTicketsService.dispatch.mockResolvedValue(dispatchedTicket);
      const req = makeCentralHeadReq();

      const dto = {
        assignedBranchId: branchId.toString(),
        assignedDepartmentId: deptId.toString(),
        priority: TicketPriority.Urgent,
      } as any;

      const result = await controller.dispatch(ticketId.toString(), dto, req as any);
      expect(ticketsService.dispatch).toHaveBeenCalledWith(ticketId.toString(), dto, req.user);
      expect(result.message).toContain('تم توجيه الشكوى');
    });

    it('DispatchTicketDto should accept valid official priority and reject invalid values', async () => {
      const validDto = plainToInstance(DispatchTicketDto, {
        assignedBranchId: branchId.toString(),
        assignedDepartmentId: deptId.toString(),
        priority: TicketPriority.High,
      });
      const validErrors = await validate(validDto, { whitelist: true, forbidNonWhitelisted: true });
      expect(validErrors).toHaveLength(0);

      const invalidDto = plainToInstance(DispatchTicketDto, {
        assignedBranchId: branchId.toString(),
        assignedDepartmentId: deptId.toString(),
        priority: 'أولوية غير موجودة',
      });
      const invalidErrors = await validate(invalidDto, { whitelist: true, forbidNonWhitelisted: true });
      expect(invalidErrors.some((err) => err.property === 'priority')).toBe(true);
    });

    it('should return escalation success message when isEscalatedToPresident=true', async () => {
      const escalatedTicket = { ...mockTicket, routing: { isEscalatedToPresident: true } };
      mockTicketsService.dispatch.mockResolvedValue(escalatedTicket);
      const req = makeCentralHeadReq();

      const dto = {
        isEscalatedToPresident: true,
        escalationReason: 'قضية سيادية',
      } as any;

      const result = await controller.dispatch(ticketId.toString(), dto, req as any);
      expect(result.message).toContain('تصعيد الشكوى بنجاح');
    });

    it('should propagate ForbiddenException if unauthorized role attempts dispatch', async () => {
      mockTicketsService.dispatch.mockRejectedValue(
        new ForbiddenException('غير مصرح بهذا الإجراء'),
      );
      const req = makeStaffReq(); // Staff cannot dispatch

      await expect(
        controller.dispatch(ticketId.toString(), {} as any, req as any),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('PATCH /tickets/:id/resolve (resolve)', () => {
    it('should resolve a ticket and return resolution confirmation message', async () => {
      const resolvedTicket = { ...mockTicket, status: TicketStatus.Resolved };
      mockTicketsService.resolve.mockResolvedValue(resolvedTicket);
      const req = makeStaffReq();

      const dto = {
        status: 'تم الحل',
        justification: 'تمت مراجعة الطعن والبت فيه من قبل لجنة الامتحانات.',
      } as any;

      const result = await controller.resolve(ticketId.toString(), dto, req as any);
      expect(ticketsService.resolve).toHaveBeenCalledWith(ticketId.toString(), dto, req.user);
      expect(result.message).toContain('اعتماد حل الشكوى');
    });

    it('should return rejection message when status is مرفوضة', async () => {
      const rejectedTicket = { ...mockTicket, status: TicketStatus.Rejected };
      mockTicketsService.resolve.mockResolvedValue(rejectedTicket);
      const req = makeStaffReq();

      const dto = {
        status: 'مرفوضة',
        justification: 'لا يوجد سند قانوني للطعن المقدم.',
      } as any;

      const result = await controller.resolve(ticketId.toString(), dto, req as any);
      expect(result.message).toContain('رفض الشكوى رسمياً');
    });

    it('should propagate ForbiddenException when staff resolves out-of-scope ticket', async () => {
      mockTicketsService.resolve.mockRejectedValue(
        new ForbiddenException('غير مصرح بالبت في هذه الشكوى'),
      );
      const req = makeStaffReq();

      await expect(
        controller.resolve(ticketId.toString(), { status: 'تم الحل', justification: 'x'.repeat(15) } as any, req as any),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('GET /tickets/admin/all (findAllForAdmin)', () => {
    it('should return all tickets for super admin', async () => {
      mockTicketsService.findAll.mockResolvedValue([mockTicket]);

      const result = await controller.findAllForAdmin();
      expect(ticketsService.findAll).toHaveBeenCalledOnce();
      expect(result).toHaveLength(1);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  describe('GET /tickets/admin/:id (findOneForAdmin)', () => {
    it('should return ticket details by id', async () => {
      mockTicketsService.findOneById.mockResolvedValue(mockTicket);

      const result = await controller.findOneForAdmin(ticketId.toString());
      expect(ticketsService.findOneById).toHaveBeenCalledWith(ticketId.toString());
      expect(result.ticketNumber).toBe('TCK-CTRL001');
    });

    it('should propagate NotFoundException for nonexistent ticket id', async () => {
      mockTicketsService.findOneById.mockRejectedValue(new NotFoundException('الشكوى غير موجودة'));

      await expect(controller.findOneForAdmin(new Types.ObjectId().toString())).rejects.toThrow(NotFoundException);
    });
  });
});

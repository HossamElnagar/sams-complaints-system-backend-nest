import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Ticket, TicketDocument, TicketStatus } from './schemas/ticket.schema.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { DispatchTicketDto } from './dto/dispatch-ticket.dto.js';
import { ResolveTicketDto } from './dto/resolve-ticket.dto.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { TenancyScoper, AuthenticatedUser } from '../common/scopers/tenancy.scoper.js';

@Injectable()
export class TicketsService {
  constructor(
    @InjectModel(Ticket.name)
    private readonly ticketmodel: Model<TicketDocument>,
    private readonly outboxService: OutboxService,
  ) {}

  /**
   * Enhanced create ticket flow:
   * Preserves existing fields & cryptographic ticketNumber generation,
   * while persisting atomically with AI outbox jobs.
   */
  async create(createTicketDto: CreateTicketDto): Promise<TicketDocument> {
    const ticketData: any = {
      ...createTicketDto,
      status: TicketStatus.Open,
      timeline: [
        {
          action: 'إنشاء الشكوى',
          note: 'تم استلام الشكوى بنجاح وبدء معالجتها آلياً',
          timestamp: new Date(),
        },
      ],
    };

    if (createTicketDto.branchId && Types.ObjectId.isValid(createTicketDto.branchId)) {
      ticketData.branchId = new Types.ObjectId(createTicketDto.branchId);
    }

    const ticket = new this.ticketmodel(ticketData);

    // Atomically persist ticket along with decoupled AI outbox jobs
    return this.outboxService.persistTicketWithJobs(ticket);
  }

  /**
   * Milestone 3: Dispatch or Escalate a Ticket.
   * Central Complaints Head retains sole authority to inspect AI predictions and dispatch/escalate.
   */
  async dispatch(id: string, dto: DispatchTicketDto, user: AuthenticatedUser): Promise<TicketDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('معرف الشكوى غير صالح');
    }
    TenancyScoper.assertCanDispatch(user);

    const ticket = await this.ticketmodel.findById(id).exec();
    if (!ticket) {
      throw new NotFoundException('الشكوى غير موجودة');
    }

    if (!ticket.routing) {
      ticket.routing = { isEscalatedToPresident: false };
    }

    const adminObjectId = new Types.ObjectId(user.userId);
    const now = new Date();

    if (dto.isEscalatedToPresident) {
      ticket.routing.isEscalatedToPresident = true;
      ticket.routing.escalationReason = dto.escalationReason;
      ticket.routing.dispatchedBy = adminObjectId;
      ticket.routing.dispatchedAt = now;
      ticket.status = TicketStatus.InProgress;

      ticket.timeline.push({
        action: 'تصعيد الشكوى لرئيس الأكاديمية',
        note: dto.escalationReason ? `سبب التصعيد: ${dto.escalationReason}` : 'تم التصعيد لمكتب رئيس الأكاديمية للبت المباشر',
        performedBy: adminObjectId,
        timestamp: now,
      });
    } else {
      if (!dto.assignedBranchId || !dto.assignedDepartmentId) {
        throw new ForbiddenException('يجب تحديد الفرع والقسم المستهدف للتوجيه');
      }

      const branchObjectId = new Types.ObjectId(dto.assignedBranchId);
      const deptObjectId = new Types.ObjectId(dto.assignedDepartmentId);

      ticket.branchId = branchObjectId;
      ticket.routing.assignedBranchId = branchObjectId;
      ticket.routing.assignedDepartmentId = deptObjectId;
      ticket.routing.isEscalatedToPresident = false;
      ticket.routing.dispatchedBy = adminObjectId;
      ticket.routing.dispatchedAt = now;
      ticket.status = TicketStatus.InProgress;

      ticket.timeline.push({
        action: 'توجيه الشكوى للفرع المختص',
        note: dto.dispatchNote || 'تم توجيه الشكوى رسمياً إلى الفرع والقسم المعني لاتخاذ اللازم',
        performedBy: adminObjectId,
        timestamp: now,
      });
    }

    return ticket.save();
  }

  /**
   * Milestone 3: Staff Resolution or Rejection.
   * Requires mandatory written human justification.
   */
  async resolve(id: string, dto: ResolveTicketDto, user: AuthenticatedUser): Promise<TicketDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('معرف الشكوى غير صالح');
    }
    if (!dto.justification || dto.justification.trim().length < 10) {
      throw new BadRequestException('مبرر القرار إلزامي ويجب ألا يقل عن 10 أحرف');
    }

    const ticket = await this.ticketmodel.findById(id).exec();
    if (!ticket) {
      throw new NotFoundException('الشكوى غير موجودة');
    }

    // Verify user has authority to resolve this specific ticket
    TenancyScoper.assertCanResolve(user, ticket);

    const adminObjectId = new Types.ObjectId(user.userId);
    const now = new Date();

    ticket.status = dto.status;
    ticket.resolution = {
      justification: dto.justification.trim(),
      resolvedBy: adminObjectId,
      resolvedAt: now,
    };

    const actionText = dto.status === TicketStatus.Resolved ? 'اعتماد حل الشكوى' : 'رفض الشكوى رسمياً';
    ticket.timeline.push({
      action: actionText,
      note: `القرار: ${dto.justification.trim()}`,
      performedBy: adminObjectId,
      timestamp: now,
    });

    const saved = await ticket.save();
    if (typeof (saved as any).populate === 'function') {
      await saved.populate('resolution.resolvedBy', 'fullName email role');
    }
    return saved;
  }

  /**
   * Returns tickets strictly filtered by authenticated user's tenancy scope.
   */
async findScoped(
  user: AuthenticatedUser,
  filters?: { status?: string; category?: string; 
    cursor?: string; limit?: number; priority?: string; 
    search?: string; sortBy?: 'newest' | 'oldest' },
) {
  const baseScope = TenancyScoper.getTicketQueryScope(user);
  const andConditions: Record<string, any>[] = [baseScope];

  if (filters?.status === 'مصعدة للرئيس') {
    andConditions.push({  'routing.isEscalatedToPresident': true });
  }else if (filters?.status) {
    andConditions.push({ status: filters.status });
  }


  if (filters?.category) {
    andConditions.push({ category: filters.category });
  }

  if (filters?.priority) {
    andConditions.push({ priority: filters.priority });
  }


  if (filters?.search && filters.search.trim()) {
    const escaped = filters?.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    andConditions.push({
      $or: [
        { ticketNumber: regex},
        { studentName: regex },
        { studentEmail: regex },
        { studentPhone: regex },
        { subject: regex },
      ],
    });
  }

  const rawLimit = Number(filters?.limit);
  const safeLimit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 20)
      : 20;
  const isOldest = filters?.sortBy === 'oldest';  //store boolean value
  
  const sortOrder: Record<string, 1 | -1> = isOldest 
   ? { createdAt: 1, _id:1}
   : {createdAt: -1, _id: -1};

  if (filters?.cursor) {
    const [dateStr, idStr] = filters.cursor.split('|');
    const cursorDate = new Date(dateStr);

    if (!dateStr || !idStr || Number.isNaN(cursorDate.getTime()) || !Types.ObjectId.isValid(idStr)) {
      throw new BadRequestException('مؤشر الصفحة غير صالح');
    }  // curser validation

    const op = isOldest ? '$gt' : '$lt';
    andConditions.push({
      $or: [
        {createdAt:{ [op]: cursorDate}},
        {createdAt: cursorDate, _id:{ [op]: new Types.ObjectId(idStr) }},
      ]
    });

  }
   // single MongoDB query db level
  const mongoQuery = andConditions.length === 1 ? andConditions[0] : { $and:andConditions};

  const docs = await this.ticketmodel
    .find(mongoQuery)
    .populate('branchId', 'name code')
    .populate('routing.assignedBranchId', 'name code')
    .populate('routing.assignedDepartmentId', 'name code')
    .populate('resolution.resolvedBy', 'fullName email role')
    .sort(sortOrder)
    .limit(safeLimit + 1)
    .exec();

  const hasMore = docs.length > safeLimit;
  const items = hasMore ? docs.slice(0, safeLimit) : docs;
  const lastItem = items.length > 0 ? items[items.length - 1] : null;
  const nextCursor =
    hasMore && lastItem
      ? `${new Date((lastItem as any).createdAt).toISOString()}|${lastItem._id.toString()}`
      : null;

  return {
    items,
    nextCursor,
    hasMore,
    limit: safeLimit,
  };
}
  
  


  // Admin: get all tickets for admin dashboard
  async findAll(limit = 20) {
    const safeLimit = Math.min(Math.max(limit, 1), 20); // Ensure limit is between 1 and 20
    return this.ticketmodel.find().sort({ createdAt: -1, _id: -1 }).limit(safeLimit).exec();
  }

  // Get ticket by student
  async findOneByStudent(ticketNumber: string) {
    if (!ticketNumber || !ticketNumber.trim()) {
      throw new BadRequestException('يرجى تقديم رقم الشكوى');
    }
    const ticket = await this.ticketmodel
      .findOne({ ticketNumber: ticketNumber.trim().toUpperCase() })
      .populate('branchId', 'name code')
      .populate('routing.assignedBranchId', 'name code')
      .populate('routing.assignedDepartmentId', 'name code')
      .exec();

    if (!ticket) {
      throw new NotFoundException('الشكوى غير موجودة أو رمز الوصول غير صحيح');
    }

    return ticket;
  }

  // Admin: get one ticket
  async findOneById(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('معرف الشكوى غير صالح');
    }
    const ticket = await this.ticketmodel
      .findById(id)
      .populate('branchId', 'name code')
      .populate('routing.assignedBranchId', 'name code')
      .populate('routing.assignedDepartmentId', 'name code')
      .populate('resolution.resolvedBy', 'fullName email role')
      .exec();

    if (!ticket) {
      throw new NotFoundException('الشكوى غير موجودة');
    }

    return ticket;
  }




  
 

  // Admin: get all tickets for a specific branch
  async findByBranch(branch: string | null, limit = 20) {
    if (!branch) {
      throw new ForbiddenException('الحساب غير مرتبط بفرع');
    }

    const safeLimit = Math.min(Math.max(limit, 1), 20);
    return this.ticketmodel
      .find({
        $or: [
          { branch },
          ...(Types.ObjectId.isValid(branch) ? [{ branchId: new Types.ObjectId(branch) }] : []),
        ],
      })
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit)
      .exec();
  }
}

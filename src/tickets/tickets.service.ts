import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as crypto from 'crypto';
import { Model, Types } from 'mongoose';
import {
  ClosureType,
  Ticket,
  TicketDocument,
  TicketPriority,
  TicketStatus,
} from './schemas/ticket.schema.js';
import { Admin, AdminDocument } from '../admins/schemas/admin.schema.js';
import { AdminRole } from '../admins/enums/admin-role.enum.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { DispatchTicketDto } from './dto/dispatch-ticket.dto.js';
import { ResolveTicketDto } from './dto/resolve-ticket.dto.js';
import { ConfirmResolutionDto } from './dto/confirm-resolution.dto.js';
import { ReopenTicketDto } from './dto/reopen-ticket.dto.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { TenancyScoper, AuthenticatedUser } from '../common/scopers/tenancy.scoper.js';

@Injectable()
export class TicketsService {
  static readonly MAX_REOPEN_COUNT = 2;
  static readonly DEFAULT_CONFIRMATION_WINDOW_HOURS = 72;
  private static readonly MAX_VERIFICATION_ATTEMPTS = 5;
  private static readonly VERIFICATION_WINDOW_MS = 15 * 60 * 1000;

  private readonly verificationAttempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    @InjectModel(Ticket.name)
    private readonly ticketmodel: Model<TicketDocument>,
    private readonly outboxService: OutboxService,
    @Optional()
    @InjectModel(Admin.name)
    private readonly adminModel?: Model<AdminDocument>,
  ) {}

  private extractBranchIdString(ticket: any): string | null {
    const candidate = ticket?.routing?.assignedBranchId ?? ticket?.branchId;
    if (!candidate) return null;
    if (typeof candidate === 'object' && candidate._id) {
      return candidate._id.toString();
    }
    const str = candidate.toString();
    return Types.ObjectId.isValid(str) ? str : null;
  }

  private async attachBranchDeans<T extends Record<string, any>>(tickets: T[]): Promise<T[]> {
    if (!this.adminModel || tickets.length === 0) return tickets;

    const branchIdSet = new Set<string>();
    for (const t of tickets) {
      const bid = this.extractBranchIdString(t);
      if (bid) branchIdSet.add(bid);
    }

    if (branchIdSet.size === 0) return tickets;

    const branchObjectIds = Array.from(branchIdSet).map((id) => new Types.ObjectId(id));
    const deans = await this.adminModel
      .find({
        role: AdminRole.BRANCH_DEAN,
        isActive: true,
        branchId: { $in: branchObjectIds },
      })
      .select('fullName email role branchId')
      .populate('branchId', 'name code')
      .exec();

    const deanByBranch = new Map<string, any>();
    for (const dean of deans) {
      const deanPlain: any =
        typeof (dean as any).toObject === 'function' ? (dean as any).toObject() : { ...dean };
      const bObj = deanPlain.branchId;
      const bKey = bObj && typeof bObj === 'object' && bObj._id ? bObj._id.toString() : bObj?.toString();
      if (bKey && !deanByBranch.has(bKey)) {
        deanByBranch.set(bKey, {
          _id: deanPlain._id,
          fullName: deanPlain.fullName,
          email: deanPlain.email,
          role: deanPlain.role,
          branchId: bObj ?? null,
        });
      }
    }

    return tickets.map((t) => {
      const bid = this.extractBranchIdString(t);
      const plain: any = typeof (t as any).toObject === 'function' ? (t as any).toObject() : { ...t };
      plain.branchDean = bid ? deanByBranch.get(bid) ?? null : null;
      return plain as T;
    });
  }

  private getConfirmationWindowHours(): number {
    const configured = Number(process.env.TICKET_CONFIRMATION_WINDOW_HOURS);
    if (Number.isFinite(configured) && configured > 0) {
      return configured;
    }
    return TicketsService.DEFAULT_CONFIRMATION_WINDOW_HOURS;
  }

  private normalizeDigits(input: string): string {
    return input
      .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));
  }

  private hashForTimingSafe(value: string): Buffer {
    return crypto.createHash('sha256').update(value, 'utf8').digest();
  }

  private checkVerificationRateLimit(ticketKey: string): void {
    const now = Date.now();
    const record = this.verificationAttempts.get(ticketKey);
    if (record && record.resetAt > now && record.count >= TicketsService.MAX_VERIFICATION_ATTEMPTS) {
      throw new HttpException(
        'تم تجاوز عدد محاولات التحقق المسموح بها مؤقتاً. يرجى المحاولة مرة أخرى بعد 15 دقيقة.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private recordFailedVerification(ticketKey: string): void {
    const now = Date.now();
    if (this.verificationAttempts.size > 1000) {
      for (const [k, v] of this.verificationAttempts.entries()) {
        if (v.resetAt <= now) {
          this.verificationAttempts.delete(k);
        }
      }
    }

    const existing = this.verificationAttempts.get(ticketKey);
    if (!existing || existing.resetAt <= now) {
      this.verificationAttempts.set(ticketKey, {
        count: 1,
        resetAt: now + TicketsService.VERIFICATION_WINDOW_MS,
      });
    } else {
      existing.count += 1;
    }
  }

  private verifyStudentOwnership(ticket: TicketDocument, rawVerification: string): boolean {
    const trimmed = (rawVerification || '').trim();
    if (!trimmed) return false;

    if (ticket.studentEmail) {
      const normalizedStoredEmail = ticket.studentEmail.trim().toLowerCase();
      const normalizedInputEmail = trimmed.toLowerCase();
      if (
        crypto.timingSafeEqual(
          this.hashForTimingSafe(normalizedStoredEmail),
          this.hashForTimingSafe(normalizedInputEmail),
        )
      ) {
        return true;
      }
    }

    const normalizedDigitsInput = this.normalizeDigits(trimmed).replace(/[\s-]/g, '');
    const storedDigits = this.normalizeDigits(ticket.studentPhone || '').replace(/\D/g, '');
    if (/^\d{4}$/.test(normalizedDigitsInput) && storedDigits.length >= 4) {
      const lastFour = storedDigits.slice(-4);
      if (
        crypto.timingSafeEqual(
          this.hashForTimingSafe(lastFour),
          this.hashForTimingSafe(normalizedDigitsInput),
        )
      ) {
        return true;
      }
    }

    return false;
  }

  private maskEmail(email?: string): string | null {
    if (!email || !email.includes('@')) return null;
    const [local, domain] = email.split('@');
    const localPrefix = local.length > 0 ? `${local[0]}***` : '***';
    const domainParts = domain.split('.');
    const domainPrefix = domainParts[0] ? `${domainParts[0][0]}***` : '***';
    const tld = domainParts.slice(1).join('.');
    return tld ? `${localPrefix}@${domainPrefix}.${tld}` : `${localPrefix}@${domainPrefix}`;
  }

  private maskPhone(phone?: string): string | null {
    if (!phone) return null;
    const digits = this.normalizeDigits(phone).replace(/\D/g, '');
    if (digits.length < 4) return '****';
    const prefixLength = Math.min(4, Math.max(0, digits.length - 4));
    return `${digits.slice(0, prefixLength)}******`;
  }

  private async autoCloseIfExpired(ticket: TicketDocument): Promise<boolean> {
    if (ticket.status !== TicketStatus.Resolved) return false;
    const deadlineRaw = ticket.resolution?.confirmationDeadline;
    if (!deadlineRaw) return false;

    const deadline = new Date(deadlineRaw);
    const now = new Date();
    if (Number.isNaN(deadline.getTime()) || deadline.getTime() > now.getTime()) {
      return false;
    }

    ticket.status = TicketStatus.Closed;
    ticket.resolution = {
      ...ticket.resolution,
      closedAt: now,
      closureType: ClosureType.AutoClosed,
    };
    ticket.timeline = ticket.timeline || [];
    ticket.timeline.push({
      action: 'إغلاق تلقائي للشكوى',
      note: 'تم الإغلاق النهائي تلقائياً لانقضاء نافذة تأكيد الطالب دون اعتراض',
      performedBy: null,
      timestamp: now,
    });
    await ticket.save();
    return true;
  }

  private toPublicTrackingView(ticket: TicketDocument): Record<string, any> {
    const plain: Record<string, any> =
      typeof (ticket as any).toObject === 'function' ? (ticket as any).toObject() : { ...(ticket as any) };

    const maskedEmail = this.maskEmail(plain.studentEmail);
    const maskedPhone = this.maskPhone(plain.studentPhone);
    delete plain.studentEmail;
    delete plain.studentPhone;
    delete plain.aiAnalysis;

    const reopenCount = typeof plain.reopenCount === 'number' ? plain.reopenCount : 0;

    let publicResolution = plain.resolution;
    if (plain.resolution && typeof plain.resolution === 'object') {
      const resolvedByObj =
        plain.resolution.resolvedBy && typeof plain.resolution.resolvedBy === 'object'
          ? {
              fullName: plain.resolution.resolvedBy.fullName,
              role: plain.resolution.resolvedBy.role,
            }
          : null;
      publicResolution = {
        justification: plain.resolution.justification,
        resolvedAt: plain.resolution.resolvedAt,
        confirmationDeadline: plain.resolution.confirmationDeadline,
        closedAt: plain.resolution.closedAt,
        closureType: plain.resolution.closureType,
        studentRating: plain.resolution.studentRating,
        studentFeedback: plain.resolution.studentFeedback,
        resolvedBy: resolvedByObj,
      };
    }

    const publicReopenHistory = Array.isArray(plain.reopenHistory)
      ? plain.reopenHistory.map((entry: any) => ({
          reopenNumber: entry.reopenNumber,
          reason: entry.reason,
          escalatedToCentralHead: Boolean(entry.escalatedToCentralHead),
          reopenedAt: entry.reopenedAt,
        }))
      : [];

    return {
      ...plain,
      resolution: publicResolution,
      reopenCount,
      reopenHistory: publicReopenHistory,
      maxReopenCount: TicketsService.MAX_REOPEN_COUNT,
      canStudentConfirm: plain.status === TicketStatus.Resolved,
      canStudentReopen:
        plain.status === TicketStatus.Resolved && reopenCount < TicketsService.MAX_REOPEN_COUNT,
      verificationHints: {
        maskedEmail,
        maskedPhone,
      },
    };
  }

  /**
   * Enhanced create ticket flow:
   * Preserves existing fields & cryptographic ticketNumber generation,
   * while persisting atomically with AI outbox jobs.
   */
  async create(createTicketDto: CreateTicketDto): Promise<TicketDocument> {
    const ticketData: any = {
      ...createTicketDto,
      priority: TicketPriority.Medium,
      status: TicketStatus.Open,
      reopenCount: 0,
      reopenHistory: [],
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

    if (ticket.status === TicketStatus.Closed || ticket.status === TicketStatus.Rejected) {
      throw new BadRequestException('لا يمكن إعادة توجيه شكوى مغلقة نهائياً أو مرفوضة');
    }

    if (!ticket.routing) {
      ticket.routing = { isEscalatedToPresident: false };
    }

    const adminObjectId = new Types.ObjectId(user.userId);
    const now = new Date();

    if (dto.priority !== undefined && !Object.values(TicketPriority).includes(dto.priority)) {
      throw new BadRequestException('أولوية الشكوى غير صالحة');
    }

    const prioritySuffix = dto.priority ? ` • الأولوية المعتمدة: ${dto.priority}` : '';

    if (dto.isEscalatedToPresident) {
      ticket.routing.isEscalatedToPresident = true;
      ticket.routing.escalationReason = dto.escalationReason;
      ticket.routing.isEscalatedToCentralHead = false;
      ticket.routing.dispatchedBy = adminObjectId;
      ticket.routing.dispatchedAt = now;
      ticket.status = TicketStatus.InProgress;

      ticket.timeline.push({
        action: 'تصعيد الشكوى لرئيس الأكاديمية',
        note: `${dto.escalationReason ? `سبب التصعيد: ${dto.escalationReason}` : 'تم التصعيد لمكتب رئيس الأكاديمية للبت المباشر'}${prioritySuffix}`,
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
      ticket.routing.isEscalatedToCentralHead = false;
      ticket.routing.dispatchedBy = adminObjectId;
      ticket.routing.dispatchedAt = now;
      ticket.status = TicketStatus.InProgress;

      ticket.timeline.push({
        action: 'توجيه الشكوى للفرع المختص',
        note: `${dto.dispatchNote || 'تم توجيه الشكوى رسمياً إلى الفرع والقسم المعني لاتخاذ اللازم'}${prioritySuffix}`,
        performedBy: adminObjectId,
        timestamp: now,
      });
    }

    if (dto.priority !== undefined) {
      ticket.priority = dto.priority;
    }

    return ticket.save();
  }

  /**
   * Milestone 3 + Two-Step Closure: Staff Resolution or Rejection.
   * Requires mandatory written human justification.
   * When resolved, enters a confirmation window (default 72h) before final closure.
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

    if (ticket.status === TicketStatus.Closed || ticket.status === TicketStatus.Rejected) {
      throw new BadRequestException('لا يمكن تعديل قرار شكوى مغلقة نهائياً أو مرفوضة');
    }

    if (ticket.status === TicketStatus.Resolved) {
      throw new BadRequestException('تم تسجيل حل هذه الشكوى بالفعل وهي بانتظار تأكيد الطالب');
    }

    // Verify user has authority to resolve this specific ticket
    TenancyScoper.assertCanResolve(user, ticket);

    const adminObjectId = new Types.ObjectId(user.userId);
    const now = new Date();
    const windowHours = this.getConfirmationWindowHours();
    const isResolved = dto.status === TicketStatus.Resolved;
    const confirmationDeadline = isResolved
      ? new Date(now.getTime() + windowHours * 60 * 60 * 1000)
      : null;

    ticket.status = dto.status;
    ticket.resolution = {
      justification: dto.justification.trim(),
      resolvedBy: adminObjectId,
      resolvedAt: now,
      confirmationDeadline,
      closedAt: null,
      closureType: null,
      studentRating: null,
      studentFeedback: undefined,
    };

    const actionText = isResolved
      ? 'اعتماد حل الشكوى (بانتظار تأكيد الطالب)'
      : 'رفض الشكوى رسمياً';
    const noteText = isResolved
      ? `القرار: ${dto.justification.trim()} • مهلة تأكيد الطالب: ${windowHours} ساعة`
      : `القرار: ${dto.justification.trim()}`;

    ticket.timeline.push({
      action: actionText,
      note: noteText,
      performedBy: adminObjectId,
      timestamp: now,
    });

    const saved = await ticket.save();
    if (typeof (saved as any).populate === 'function') {
      await saved.populate({
        path: 'resolution.resolvedBy',
        select: 'fullName email role branchId',
        populate: { path: 'branchId', select: 'name code' },
      });
      await saved.populate({
        path: 'reopenHistory.previousResolvedBy',
        select: 'fullName email role branchId',
        populate: { path: 'branchId', select: 'name code' },
      });
    }
    return saved;
  }

  private applyAdminTicketPopulates<T extends { populate: (...args: any[]) => T }>(query: T): T {
    return query
      .populate('branchId', 'name code')
      .populate('routing.assignedBranchId', 'name code')
      .populate('routing.assignedDepartmentId', 'name code')
      .populate({
        path: 'resolution.resolvedBy',
        select: 'fullName email role branchId',
        populate: { path: 'branchId', select: 'name code' },
      })
      .populate({
        path: 'reopenHistory.previousResolvedBy',
        select: 'fullName email role branchId',
        populate: { path: 'branchId', select: 'name code' },
      });
  }

  private async loadAndVerifyStudentTicket(
    normalizedTicketNumber: string,
    rawVerification: string,
  ): Promise<TicketDocument> {
    this.checkVerificationRateLimit(normalizedTicketNumber);

    const ticket = await this.ticketmodel
      .findOne({ ticketNumber: normalizedTicketNumber })
      .populate('branchId', 'name code')
      .populate('routing.assignedBranchId', 'name code')
      .populate('routing.assignedDepartmentId', 'name code')
      .populate('resolution.resolvedBy', 'fullName role')
      .exec();

    if (!ticket) {
      throw new NotFoundException('الشكوى غير موجودة أو رمز الوصول غير صحيح');
    }

    if (!this.verifyStudentOwnership(ticket, rawVerification)) {
      this.recordFailedVerification(normalizedTicketNumber);
      throw new ForbiddenException(
        'بيانات التحقق غير مطابقة للبيانات المسجلة في الشكوى (يرجى إدخال آخر 4 أرقام من الهاتف أو البريد الإلكتروني المسجل)',
      );
    }

    this.verificationAttempts.delete(normalizedTicketNumber);
    return ticket;
  }

  /**
   * Two-Step Closure — Step 2A: Student confirms resolution and rates service (1–5 stars).
   * Requires identity verification via last 4 phone digits OR registered email.
   */
  async confirmResolution(dto: ConfirmResolutionDto) {
    const normalizedTicketNumber = (dto.ticketNumber || '').trim().toUpperCase();
    if (!normalizedTicketNumber) {
      throw new BadRequestException('يرجى تقديم رقم الشكوى');
    }

    const ticket = await this.loadAndVerifyStudentTicket(normalizedTicketNumber, dto.verification);

    await this.autoCloseIfExpired(ticket);

    if (ticket.status === TicketStatus.Closed) {
      throw new BadRequestException('تم إغلاق هذه الشكوى نهائياً بالفعل');
    }

    if (ticket.status !== TicketStatus.Resolved) {
      throw new BadRequestException('لا يمكن تأكيد الحل إلا للشكاوى التي تم اعتماد حلها وتنتظر التأكيد');
    }

    const now = new Date();
    const feedback = dto.feedback?.trim() || undefined;
    ticket.status = TicketStatus.Closed;
    ticket.resolution = {
      ...ticket.resolution,
      closedAt: now,
      closureType: ClosureType.StudentConfirmed,
      studentRating: dto.rating,
      studentFeedback: feedback,
    };

    ticket.timeline = ticket.timeline || [];
    ticket.timeline.push({
      action: 'تأكيد الطالب لحل الشكوى وإغلاقها نهائياً',
      note: `تقييم الطالب: ${dto.rating}/5 نجوم${feedback ? ` • ملاحظة: ${feedback}` : ''}`,
      performedBy: null,
      timestamp: now,
    });

    const saved = await ticket.save();
    return {
      message: 'شكراً لتأكيدك! تم إغلاق الشكوى نهائياً وتسجيل تقييمك بنجاح.',
      ticket: this.toPublicTrackingView(saved),
    };
  }

  /**
   * Two-Step Closure — Step 2B: Student objects to premature/false resolution and reopens ticket.
   * Rules:
   * - Requires identity verification (last 4 phone digits or registered email).
   * - Requires mandatory clear reason (>= 15 characters).
   * - Max reopen cap = 2.
   * - Reopen #1: Returns to Reopened status with warning for BRANCH_DEAN and preserves previous resolvedBy.
   * - Reopen #2 (max): Auto-escalates to CENTRAL_COMPLAINTS_HEAD to stop ping-pong loops.
   */
  async reopenTicket(dto: ReopenTicketDto) {
    const normalizedTicketNumber = (dto.ticketNumber || '').trim().toUpperCase();
    if (!normalizedTicketNumber) {
      throw new BadRequestException('يرجى تقديم رقم الشكوى');
    }
    const cleanReason = (dto.reason || '').trim();
    if (cleanReason.length < 15) {
      throw new BadRequestException('سبب إعادة الفتح إلزامي ويجب ألا يقل عن 15 حرفاً');
    }

    const ticket = await this.loadAndVerifyStudentTicket(normalizedTicketNumber, dto.verification);

    const wasAutoClosed = await this.autoCloseIfExpired(ticket);
    if (wasAutoClosed) {
      throw new BadRequestException(
        'انتهت نافذة الاعتراض المحددة وتم إغلاق الشكوى تلقائياً. يمكنك تقديم شكوى جديدة إذا استمرت المشكلة.',
      );
    }

    if (ticket.status !== TicketStatus.Resolved) {
      throw new BadRequestException('لا يمكن إعادة فتح الشكوى إلا أثناء نافذة تأكيد الحل');
    }

    const currentReopenCount = typeof ticket.reopenCount === 'number' ? ticket.reopenCount : 0;
    if (currentReopenCount >= TicketsService.MAX_REOPEN_COUNT) {
      throw new BadRequestException(
        'تم بلوغ الحد الأقصى المسموح به لإعادة فتح الشكوى (مرتين). الشكوى محالة للإدارة المركزية.',
      );
    }

    const nextReopenNumber = currentReopenCount + 1;
    const escalatedToCentralHead = nextReopenNumber >= TicketsService.MAX_REOPEN_COUNT;
    const now = new Date();

    const prevResolver = ticket.resolution?.resolvedBy as any;
    const prevResolverId =
      prevResolver && typeof prevResolver === 'object' && prevResolver._id
        ? prevResolver._id
        : prevResolver ?? null;

    ticket.reopenHistory = ticket.reopenHistory || [];
    ticket.reopenHistory.push({
      reason: cleanReason,
      previousResolvedBy: prevResolverId,
      previousJustification: ticket.resolution?.justification,
      previousResolvedAt: ticket.resolution?.resolvedAt ?? null,
      reopenNumber: nextReopenNumber,
      escalatedToCentralHead,
      reopenedAt: now,
    });

    ticket.reopenCount = nextReopenNumber;
    ticket.status = TicketStatus.Reopened;
    if (ticket.resolution) {
      ticket.resolution.confirmationDeadline = null;
    }

    if (escalatedToCentralHead) {
      if (!ticket.routing) {
        ticket.routing = { isEscalatedToPresident: false };
      }
      ticket.routing.isEscalatedToCentralHead = true;
      ticket.routing.centralEscalationReason = `تصعيد تلقائي للإدارة المركزية بعد إعادة فتح الشكوى للمرة الثانية — سبب الطالب: ${cleanReason}`;
      ticket.routing.centralEscalatedAt = now;

      ticket.timeline = ticket.timeline || [];
      ticket.timeline.push({
        action: 'إعادة فتح الشكوى وتصعيدها تلقائياً للإدارة المركزية (المرة الثانية - الحد الأقصى)',
        note: `سبب الاعتراض: ${cleanReason} • تم التصعيد تلقائياً لرئيسة الإدارة المركزية للمتابعة المباشرة`,
        performedBy: null,
        timestamp: now,
      });
    } else {
      ticket.timeline = ticket.timeline || [];
      ticket.timeline.push({
        action: 'إعادة فتح الشكوى بواسطة الطالب (المرة الأولى)',
        note: `سبب الاعتراض: ${cleanReason} • تم إرسال تنبيه لعميد الفرع لمراجعة سبب عدم اكتمال الحل`,
        performedBy: null,
        timestamp: now,
      });
    }

    const saved = await ticket.save();

    return {
      message: escalatedToCentralHead
        ? 'تمت إعادة فتح الشكوى للمرة الثانية (الحد الأقصى) وتصعيدها تلقائياً إلى الإدارة المركزية للشكاوى للمتابعة الحاسمة.'
        : 'تمت إعادة فتح الشكوى بنجاح وتم إرسال إشعار تحذيري إلى عميد الفرع لمراجعة القرار السابق وحل المشكلة فعلياً.',
      escalatedToCentralHead,
      reopenCount: nextReopenNumber,
      ticket: this.toPublicTrackingView(saved),
    };
  }

  /**
   * Returns tickets strictly filtered by authenticated user's tenancy scope.
   */
  async findScoped(
    user: AuthenticatedUser,
    filters?: {
      status?: string;
      category?: string;
      cursor?: string;
      limit?: number;
      priority?: string;
      search?: string;
      sortBy?: 'newest' | 'oldest';
    },
  ) {
    const baseScope = TenancyScoper.getTicketQueryScope(user);
    const andConditions: Record<string, any>[] = [baseScope];

    if (filters?.status === 'مصعدة للرئيس') {
      andConditions.push({ 'routing.isEscalatedToPresident': true });
    } else if (
      filters?.status === 'مصعدة مركزياً لتكرار الفتح' ||
      filters?.status === 'مصعدة مركزيا لتكرار الفتح' ||
      filters?.status === 'تصعيد مركزي'
    ) {
      andConditions.push({ 'routing.isEscalatedToCentralHead': true });
    } else if (filters?.status) {
      andConditions.push({ status: filters.status });
    }

    if (filters?.category) {
      andConditions.push({ category: filters.category });
    }

    if (filters?.priority) {
      andConditions.push({ priority: filters.priority });
    }

    if (filters?.search && filters.search.trim()) {
      const escaped = filters.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      andConditions.push({
        $or: [
          { ticketNumber: regex },
          { studentName: regex },
          { studentEmail: regex },
          { studentPhone: regex },
          { subject: regex },
        ],
      });
    }

    const rawLimit = Number(filters?.limit);
    const safeLimit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 20) : 20;
    const isOldest = filters?.sortBy === 'oldest';

    const sortOrder: Record<string, 1 | -1> = isOldest
      ? { createdAt: 1, _id: 1 }
      : { createdAt: -1, _id: -1 };

    if (filters?.cursor) {
      const [dateStr, idStr] = filters.cursor.split('|');
      const cursorDate = new Date(dateStr);

      if (
        !dateStr ||
        !idStr ||
        Number.isNaN(cursorDate.getTime()) ||
        !Types.ObjectId.isValid(idStr)
      ) {
        throw new BadRequestException('مؤشر الصفحة غير صالح');
      }

      const op = isOldest ? '$gt' : '$lt';
      andConditions.push({
        $or: [
          { createdAt: { [op]: cursorDate } },
          { createdAt: cursorDate, _id: { [op]: new Types.ObjectId(idStr) } },
        ],
      });
    }

    const mongoQuery = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

    const docs = await this.applyAdminTicketPopulates(this.ticketmodel.find(mongoQuery))
      .sort(sortOrder)
      .limit(safeLimit + 1)
      .exec();

    const hasMore = docs.length > safeLimit;
    const slicedItems = hasMore ? docs.slice(0, safeLimit) : docs;
    const lastItem = slicedItems.length > 0 ? slicedItems[slicedItems.length - 1] : null;
    const nextCursor =
      hasMore && lastItem
        ? `${new Date((lastItem as any).createdAt).toISOString()}|${lastItem._id.toString()}`
        : null;

    const items = await this.attachBranchDeans(slicedItems);

    return {
      items,
      nextCursor,
      hasMore,
      limit: safeLimit,
    };
  }

  /**
   * Database-wide status counters within the authenticated user's Tenancy Scope.
   * Independent of cursor pagination or active table filters.
   */
  async getScopedStats(user: AuthenticatedUser): Promise<{
    total: number;
    open: number;
    inProgress: number;
    reopened: number;
    resolved: number;
    rejected: number;
  }> {
    const scope = TenancyScoper.getTicketQueryScope(user);
    const pipeline: any[] = [];
    if (Object.keys(scope).length > 0) {
      pipeline.push({ $match: scope });
    }
    pipeline.push({
      $group: {
        _id: '$status',
        count: { $sum: 1 },
      },
    });

    const rows: Array<{ _id: string | null; count: number }> =
      await this.ticketmodel.aggregate(pipeline).exec();

    const stats = {
      total: 0,
      open: 0,
      inProgress: 0,
      reopened: 0,
      resolved: 0,
      rejected: 0,
    };

    for (const row of rows) {
      const count = Number(row.count) || 0;
      stats.total += count;
      switch (row._id) {
        case TicketStatus.Open:
        case 'مفتوحة':
          stats.open += count;
          break;
        case TicketStatus.InProgress:
          stats.inProgress += count;
          break;
        case TicketStatus.Reopened:
          stats.reopened += count;
          break;
        case TicketStatus.Resolved:
        case TicketStatus.Closed:
          stats.resolved += count;
          break;
        case TicketStatus.Rejected:
          stats.rejected += count;
          break;
        default:
          break;
      }
    }

    return stats;
  }

  // Admin: get all tickets for admin dashboard
  async findAll(limit = 20) {
    const safeLimit = Math.min(Math.max(limit, 1), 20);
    return this.ticketmodel.find().sort({ createdAt: -1, _id: -1 }).limit(safeLimit).exec();
  }

  // Get ticket by student (public tracking — masks student PII and lazily auto-closes expired windows)
  async findOneByStudent(ticketNumber: string) {
    if (!ticketNumber || !ticketNumber.trim()) {
      throw new BadRequestException('يرجى تقديم رقم الشكوى');
    }
    const ticket = await this.ticketmodel
      .findOne({ ticketNumber: ticketNumber.trim().toUpperCase() })
      .populate('branchId', 'name code')
      .populate('routing.assignedBranchId', 'name code')
      .populate('routing.assignedDepartmentId', 'name code')
      .populate('resolution.resolvedBy', 'fullName role')
      .exec();

    if (!ticket) {
      throw new NotFoundException('الشكوى غير موجودة أو رمز الوصول غير صحيح');
    }

    await this.autoCloseIfExpired(ticket);

    return this.toPublicTrackingView(ticket);
  }

  // Admin: get one ticket
  async findOneById(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('معرف الشكوى غير صالح');
    }
    const ticket = await this.applyAdminTicketPopulates(this.ticketmodel.findById(id)).exec();

    if (!ticket) {
      throw new NotFoundException('الشكوى غير موجودة');
    }

    const [enriched] = await this.attachBranchDeans([ticket]);
    return enriched;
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

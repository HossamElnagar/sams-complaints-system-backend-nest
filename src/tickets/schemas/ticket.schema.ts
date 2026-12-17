import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import * as crypto from 'crypto';

export type TicketDocument = HydratedDocument<Ticket>;

export enum TicketCategory {
  Academic = 'أكاديمي',
  Financial = 'مالي',
  Administrative = 'إداري',
  Services = 'خدمات وتجهيزات',
  Other = 'أخرى',
}

export enum TicketPriority {
  Low = 'منخفضة',
  Medium = 'متوسطة',
  High = 'عالية',
  Urgent = 'عاجلة',
}

export enum TicketStatus {
  Open = 'قيد الانتظار',
  InProgress = 'قيد المعالجة',
  Resolved = 'تم الحل',
  Reopened = 'مُعاد فتحها',
  Closed = 'مغلقة نهائياً',
  Rejected = 'مرفوضة',
}

export enum ClosureType {
  StudentConfirmed = 'STUDENT_CONFIRMED',
  AutoClosed = 'AUTO_CLOSED',
}

@Schema({ _id: false })
export class AiAnalysis {
  @Prop({ trim: true, type: String })
  summary?: string;

  @Prop({ trim: true, type: String })
  recommendedBranch?: string;

  @Prop({ trim: true, type: String })
  recommendedDepartment?: string;

  @Prop({ type: Number, min: 0, max: 1 })
  confidence?: number;

  @Prop({ type: Date })
  analyzedAt?: Date;
}

@Schema({ _id: false })
export class TicketRouting {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Branch', default: null })
  assignedBranchId?: Types.ObjectId | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Department', default: null })
  assignedDepartmentId?: Types.ObjectId | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Admin', default: null })
  dispatchedBy?: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  dispatchedAt?: Date | null;

  @Prop({ default: false, type: Boolean })
  isEscalatedToPresident: boolean;

  @Prop({ trim: true, type: String })
  escalationReason?: string;

  @Prop({ default: false, type: Boolean })
  isEscalatedToCentralHead?: boolean;

  @Prop({ trim: true, type: String })
  centralEscalationReason?: string;

  @Prop({ type: Date, default: null })
  centralEscalatedAt?: Date | null;
}

export const TicketRoutingSchema = SchemaFactory.createForClass(TicketRouting);

@Schema({ _id: false })
export class TicketResolution {
  @Prop({ trim: true, type: String })
  justification?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Admin', default: null })
  resolvedBy?: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  resolvedAt?: Date | null;

  @Prop({ type: Date, default: null })
  confirmationDeadline?: Date | null;

  @Prop({ type: Date, default: null })
  closedAt?: Date | null;

  @Prop({ type: String, enum: ClosureType, default: null })
  closureType?: ClosureType | null;

  @Prop({ type: Number, min: 1, max: 5, default: null })
  studentRating?: number | null;

  @Prop({ trim: true, maxLength: 500, type: String })
  studentFeedback?: string;
}

export const TicketResolutionSchema = SchemaFactory.createForClass(TicketResolution);

@Schema({ _id: false })
export class TicketReopenEntry {
  @Prop({ required: true, trim: true, maxLength: 1000, type: String })
  reason: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Admin', default: null })
  previousResolvedBy?: Types.ObjectId | null;

  @Prop({ trim: true, type: String })
  previousJustification?: string;

  @Prop({ type: Date, default: null })
  previousResolvedAt?: Date | null;

  @Prop({ required: true, type: Number, min: 1 })
  reopenNumber: number;

  @Prop({ required: true, type: Boolean, default: false })
  escalatedToCentralHead: boolean;

  @Prop({ default: Date.now, type: Date })
  reopenedAt: Date;
}

export const TicketReopenEntrySchema = SchemaFactory.createForClass(TicketReopenEntry);

@Schema({ _id: false })
export class TicketTimelineEntry {
  @Prop({ required: true, trim: true, type: String })
  action: string;

  @Prop({ trim: true, type: String })
  note?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Admin', default: null })
  performedBy?: Types.ObjectId | null;

  @Prop({ default: Date.now, type: Date })
  timestamp: Date;
}

export const TicketTimelineEntrySchema = SchemaFactory.createForClass(TicketTimelineEntry);

@Schema({ timestamps: true })
export class Ticket {
  @Prop({
    unique: true,
    index: true,
    default: () => `TCK-${crypto.randomBytes(8).toString('hex').toUpperCase()}`,
  })
  ticketNumber: string;

  @Prop({ required: true, trim: true, maxLength: 100, type: String })
  studentName: string;

  @Prop({ required: true, trim: true, lowercase: true, maxLength: 100, type: String, index: true })
  studentEmail: string;

  @Prop({ required: true, trim: true, maxLength: 50, type: String })
  studentPhone: string;

  @Prop({ required: true, trim: true, maxLength: 120, type: String })
  subject: string;

  @Prop({ required: true, trim: true, maxLength: 2000, type: String })
  description: string;

  @Prop({
    type: String,
    enum: TicketCategory,
    default: TicketCategory.Other,
  })
  category: TicketCategory;

  @Prop({
    type: String,
    enum: TicketPriority,
    default: TicketPriority.Medium,
  })
  priority: TicketPriority;

  @Prop({
    type: String,
    enum: TicketStatus,
    default: TicketStatus.Open,
    index: true,
  })
  status: TicketStatus;

  // Preserved branch string field for backward compatibility
  @Prop({ type: String, required: false, default: 'القاهرة' })
  branch?: string;

  // New dynamic branch reference
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Branch', required: false, index: true })
  branchId?: Types.ObjectId;

  // Advisory AI Analysis subdocument
  @Prop({ type: AiAnalysis, default: () => ({}) })
  aiAnalysis?: AiAnalysis;

  // Administrative Routing subdocument
  @Prop({ type: TicketRoutingSchema, default: () => ({ isEscalatedToPresident: false }) })
  routing?: TicketRouting;

  // Staff Resolution subdocument
  @Prop({ type: TicketResolutionSchema, default: () => ({}) })
  resolution?: TicketResolution;

  // Student Reopen Audit Trail (Two-Step Closure + Reopen Cap)
  @Prop({ type: Number, default: 0, min: 0 })
  reopenCount: number;

  @Prop({ type: [TicketReopenEntrySchema], default: [] })
  reopenHistory: TicketReopenEntry[];

  // Lifecycle Timeline History
  @Prop({ type: [TicketTimelineEntrySchema], default: [] })
  timeline: TicketTimelineEntry[];
}

export const TicketSchema = SchemaFactory.createForClass(Ticket);
TicketSchema.index({ ticketNumber: 1 }, { unique: true });
TicketSchema.index({ createdAt: -1, _id: -1 });
TicketSchema.index({ 'routing.isEscalatedToPresident': 1, updatedAt: -1, _id: -1 });
TicketSchema.index({ status: 1, 'resolution.confirmationDeadline': 1 });
TicketSchema.index({ 'routing.isEscalatedToCentralHead': 1, updatedAt: -1 });
TicketSchema.index({ 'routing.assignedBranchId': 1, createdAt: -1 });
TicketSchema.index({ 'routing.assignedBranchId': 1, 'routing.assignedDepartmentId': 1, status: 1 });

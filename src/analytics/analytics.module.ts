import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AnalyticsService } from './analytics.service.js';
import { AnalyticsController } from './analytics.controller.js';
import { Ticket, TicketSchema } from '../tickets/schemas/ticket.schema.js';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema.js';
import { Department, DepartmentSchema } from '../departments/schemas/department.schema.js';
import { Admin, AdminSchema } from '../admins/schemas/admin.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Ticket.name, schema: TicketSchema },
      { name: Branch.name, schema: BranchSchema },
      { name: Department.name, schema: DepartmentSchema },
      { name: Admin.name, schema: AdminSchema },
    ]),
  ],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}

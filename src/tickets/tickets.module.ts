import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Ticket, TicketSchema } from './schemas/ticket.schema.js';
import { Admin, AdminSchema } from '../admins/schemas/admin.schema.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';
import { TicketAutoCloseService } from './ticket-auto-close.service.js';
import { OutboxModule } from '../outbox/outbox.module.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Ticket.name, schema: TicketSchema },
      { name: Admin.name, schema: AdminSchema },
    ]),
    OutboxModule,
  ],
  controllers: [TicketsController],
  providers: [TicketsService, TicketAutoCloseService],
  exports: [TicketsService, TicketAutoCloseService, MongooseModule],
})
export class TicketsModule {}

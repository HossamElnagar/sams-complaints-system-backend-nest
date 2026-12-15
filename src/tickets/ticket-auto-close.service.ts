import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ClosureType, Ticket, TicketDocument, TicketStatus } from './schemas/ticket.schema.js';

@Injectable()
export class TicketAutoCloseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TicketAutoCloseService.name);
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private readonly INTERVAL_MS = 15 * 60 * 1000; // Check every 15 minutes

  constructor(
    @InjectModel(Ticket.name)
    private readonly ticketModel: Model<TicketDocument>,
  ) {}

  onModuleInit() {
    this.startWorker();
  }

  onModuleDestroy() {
    this.stopWorker();
  }

  startWorker() {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      try {
        await this.runAutoCloseCycle();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`Auto-close cycle failed: ${message}`);
      }
    }, this.INTERVAL_MS);
    this.logger.log('Ticket auto-close background worker initialized (every 15 minutes).');
  }

  stopWorker() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Finds tickets whose confirmation window has expired and atomically transitions them
   * from Resolved -> Closed (AUTO_CLOSED) to prevent stale tickets and race conditions.
   */
  async runAutoCloseCycle(now = new Date()): Promise<{ closedCount: number }> {
    if (this.isRunning) {
      return { closedCount: 0 };
    }
    this.isRunning = true;

    try {
      const expiredTickets = await this.ticketModel
        .find({
          status: TicketStatus.Resolved,
          'resolution.confirmationDeadline': { $ne: null, $lte: now },
        })
        .select('_id ticketNumber')
        .limit(200)
        .exec();

      let closedCount = 0;

      for (const ticket of expiredTickets) {
        const updated = await this.ticketModel
          .findOneAndUpdate(
            {
              _id: ticket._id,
              status: TicketStatus.Resolved,
              'resolution.confirmationDeadline': { $ne: null, $lte: now },
            },
            {
              $set: {
                status: TicketStatus.Closed,
                'resolution.closedAt': now,
                'resolution.closureType': ClosureType.AutoClosed,
              },
              $push: {
                timeline: {
                  action: 'إغلاق تلقائي للشكوى',
                  note: 'تم الإغلاق النهائي تلقائياً لانقضاء مهلة تأكيد الطالب دون اعتراض',
                  performedBy: null,
                  timestamp: now,
                },
              },
            },
            { new: true },
          )
          .exec();

        if (updated) {
          closedCount += 1;
        }
      }

      if (closedCount > 0) {
        this.logger.log(`Auto-closed ${closedCount} ticket(s) after confirmation window expiry.`);
      }

      return { closedCount };
    } finally {
      this.isRunning = false;
    }
  }
}

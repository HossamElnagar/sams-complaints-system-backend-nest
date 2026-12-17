import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { TicketAutoCloseService } from './ticket-auto-close.service.js';
import { ClosureType, Ticket, TicketStatus } from './schemas/ticket.schema.js';

describe('TicketAutoCloseService', () => {
  let service: TicketAutoCloseService;

  const mockTicketModel = {
    find: vi.fn(),
    findOneAndUpdate: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TicketAutoCloseService,
        { provide: getModelToken(Ticket.name), useValue: mockTicketModel },
      ],
    }).compile();

    service = module.get<TicketAutoCloseService>(TicketAutoCloseService);
  });

  afterEach(() => {
    service.stopWorker();
  });

  it('should atomically auto-close expired resolved tickets', async () => {
    const expiredId1 = new Types.ObjectId();
    const expiredId2 = new Types.ObjectId();
    const now = new Date('2026-12-15T12:00:00.000Z');

    mockTicketModel.find.mockReturnValue({
      select: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          exec: vi.fn().mockResolvedValue([
            { _id: expiredId1, ticketNumber: 'TCK-EXP-1' },
            { _id: expiredId2, ticketNumber: 'TCK-EXP-2' },
          ]),
        }),
      }),
    });

    mockTicketModel.findOneAndUpdate
      .mockReturnValueOnce({
        exec: vi.fn().mockResolvedValue({ _id: expiredId1, status: TicketStatus.Closed }),
      })
      .mockReturnValueOnce({
        exec: vi.fn().mockResolvedValue(null), // Simulates concurrent student reopen winning the race
      });

    const result = await service.runAutoCloseCycle(now);

    expect(result.closedCount).toBe(1);
    expect(mockTicketModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(mockTicketModel.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: expiredId1,
        status: TicketStatus.Resolved,
        'resolution.confirmationDeadline': { $ne: null, $lte: now },
      }),
      expect.objectContaining({
        $set: expect.objectContaining({
          status: TicketStatus.Closed,
          'resolution.closedAt': now,
          'resolution.closureType': ClosureType.AutoClosed,
        }),
      }),
      { new: true },
    );
  });

  it('should return closedCount 0 when no expired tickets exist', async () => {
    mockTicketModel.find.mockReturnValue({
      select: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          exec: vi.fn().mockResolvedValue([]),
        }),
      }),
    });

    const result = await service.runAutoCloseCycle();
    expect(result.closedCount).toBe(0);
    expect(mockTicketModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('should start and stop the background interval cleanly via lifecycle hooks and guard re-entrancy', async () => {
    vi.useFakeTimers();
    try {
      mockTicketModel.find.mockReturnValue({
        select: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      service.onModuleInit();
      // Calling startWorker twice is a safe no-op
      service.startWorker();

      // Advance 15 minutes so interval executes once
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
      expect(mockTicketModel.find).toHaveBeenCalledTimes(1);

      // Simulate error in scheduled cycle (must be caught and logged without crashing)
      mockTicketModel.find.mockReturnValueOnce({
        select: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            exec: vi.fn().mockRejectedValue(new Error('transient db timeout')),
          }),
        }),
      });
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
      expect(mockTicketModel.find).toHaveBeenCalledTimes(2);

      // Re-entrancy guard returns 0 while a cycle is already running
      (service as any).isRunning = true;
      const skipped = await service.runAutoCloseCycle();
      expect(skipped.closedCount).toBe(0);
      (service as any).isRunning = false;

      service.onModuleDestroy();
    } finally {
      vi.useRealTimers();
    }
  });
});

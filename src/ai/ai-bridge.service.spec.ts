import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { AiBridgeService } from './ai-bridge.service.js';

describe('AiBridgeService', () => {
  let service: AiBridgeService;

  const mockConfigService = {
    get: vi.fn((key: string) => {
      if (key === 'AI_SERVICE_MOCK') return 'true';
      if (key === 'AI_CLASSIFY_MOCK') return 'true';
      if (key === 'AI_SUMMARIZE_URL') return 'http://127.0.0.1:8001/summarize';
      if (key === 'AI_CLASSIFY_ROUTE_URL') return 'http://127.0.0.1:8002/classify-route';
      return null;
    }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiBridgeService,
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<AiBridgeService>(AiBridgeService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should call summarize endpoint with complaint_text and return Arabic summary', async () => {
    const complaintText = 'أود الاستفسار عن سبب تأخر إعلان نتيجة أعمال السنة لمادة الإحصاء بالفرع';
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        summary: 'استفسار عن تأخر إعلان نتيجة أعمال السنة لمادة الإحصاء',
        original_text: complaintText,
        status: 'success',
      }),
    });
    vi.stubGlobal('fetch', mockFetch);

    const res = await service.summarize({
      complaint_text: complaintText,
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8001/summarize',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ complaint_text: complaintText }),
      }),
    );
    expect(res.summary).toBeDefined();
    expect(res.summary).toContain('مادة الإحصاء');
  });

  it('should generate classification and routing with confidence score in mock mode', async () => {
    const res = await service.classifyRoute({
      ticketId: '123',
      subject: 'طلب مراجعة نتيجة امتحان',
      description: 'أرغب في تقديم التماس لإعادة رصد درجات مادة الإدارة العامة',
      category: 'أكاديمي',
    });

    expect(res.recommendedBranch).toBe('القاهرة');
    expect(res.recommendedDepartment).toBe('شؤون التعليم والطلاب');
    expect(res.confidence).toBeGreaterThan(0.8);
    expect(res.confidence).toBeLessThanOrEqual(1.0);
  });
});

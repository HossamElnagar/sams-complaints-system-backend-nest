import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminsController } from './admins.controller.js';
import { AdminsService } from './admins.service.js';
import { AdminRole } from './enums/admin-role.enum.js';

describe('AdminsController', () => {
  let controller: AdminsController;
  let adminsService: AdminsService;

  const mockAdminsService = {
    getStats: vi.fn(),
    findAll: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    toggleActive: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminsController],
      providers: [{ provide: AdminsService, useValue: mockAdminsService }],
    }).compile();

    controller = module.get<AdminsController>(AdminsController);
    adminsService = module.get<AdminsService>(AdminsService);
  });

  it('should delegate all CRUD, stats, and toggleActive routes to AdminsService', async () => {
    mockAdminsService.getStats.mockResolvedValue({ totalAdmins: 20, activeAdmins: 20 });
    mockAdminsService.findAll.mockResolvedValue([{ email: 'admin@academy.edu' }]);
    mockAdminsService.findById.mockResolvedValue({ email: 'admin@academy.edu' });
    mockAdminsService.create.mockResolvedValue({ email: 'new@academy.edu' });
    mockAdminsService.update.mockResolvedValue({ fullName: 'Updated' });
    mockAdminsService.toggleActive.mockResolvedValue({ isActive: false });

    expect(await controller.getStats()).toEqual({ totalAdmins: 20, activeAdmins: 20 });
    expect(await controller.findAll({ role: AdminRole.BRANCH_DEAN })).toHaveLength(1);
    expect(await controller.findById('id-1')).toEqual({ email: 'admin@academy.edu' });
    expect(
      await controller.create({
        fullName: 'New Admin',
        email: 'new@academy.edu',
        password: 'Password123!',
        role: AdminRole.SUPER_ADMIN,
      }),
    ).toEqual({ email: 'new@academy.edu' });
    expect(await controller.update('id-1', { fullName: 'Updated' })).toEqual({
      fullName: 'Updated',
    });
    expect(await controller.toggleActive('id-1')).toEqual({ isActive: false });

    expect(adminsService.getStats).toHaveBeenCalledOnce();
    expect(adminsService.findAll).toHaveBeenCalledWith({ role: AdminRole.BRANCH_DEAN });
    expect(adminsService.findById).toHaveBeenCalledWith('id-1');
    expect(adminsService.create).toHaveBeenCalledOnce();
    expect(adminsService.update).toHaveBeenCalledWith('id-1', { fullName: 'Updated' });
    expect(adminsService.toggleActive).toHaveBeenCalledWith('id-1');
  });
});

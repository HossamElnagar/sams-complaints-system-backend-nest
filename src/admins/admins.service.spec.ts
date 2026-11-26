import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminsService } from './admins.service.js';
import { Admin } from './schemas/admin.schema.js';
import { Branch } from '../branches/schemas/branch.schema.js';
import { Department } from '../departments/schemas/department.schema.js';
import { AdminRole } from './enums/admin-role.enum.js';

describe('AdminsService', () => {
  let service: AdminsService;

  const adminId = new Types.ObjectId();
  const branchId = new Types.ObjectId();
  const departmentId = new Types.ObjectId();

  const mockAdminDoc = {
    _id: adminId,
    fullName: 'أحمد محمود',
    email: 'ahmed@academy.edu',
    role: AdminRole.DEPARTMENT_STAFF,
    branchId,
    departmentId,
    isActive: true,
    save: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
      return Promise.resolve(this);
    }),
  };

  const mockAdminModel = {
    findOne: vi.fn(),
    find: vi.fn(),
    findById: vi.fn(),
    countDocuments: vi.fn(),
  };

  const MockableAdminModel = function (data: any) {
    return {
      ...mockAdminDoc,
      ...data,
      save: vi.fn().mockResolvedValue({ ...mockAdminDoc, ...data }),
    };
  };
  Object.assign(MockableAdminModel, mockAdminModel);

  const mockBranchModel = {
    findById: vi.fn(),
    countDocuments: vi.fn(),
  };

  const mockDeptModel = {
    findById: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminsService,
        {
          provide: getModelToken(Admin.name),
          useValue: MockableAdminModel,
        },
        {
          provide: getModelToken(Branch.name),
          useValue: mockBranchModel,
        },
        {
          provide: getModelToken(Department.name),
          useValue: mockDeptModel,
        },
      ],
    }).compile();

    service = module.get<AdminsService>(AdminsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('create should reject duplicate email with ConflictException', async () => {
    mockAdminModel.findOne.mockReturnValue({
      exec: vi.fn().mockResolvedValue(mockAdminDoc),
    });

    await expect(
      service.create({
        fullName: 'أحمد علي',
        email: 'ahmed@academy.edu',
        password: 'password123',
        role: AdminRole.SUPER_ADMIN,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('findAll should query and return admins', async () => {
    const chain: any = {
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([mockAdminDoc]),
    };
    mockAdminModel.find.mockReturnValue(chain);

    const result = await service.findAll({});
    expect(result).toHaveLength(1);
    expect(result[0].email).toBe('ahmed@academy.edu');
  });

  it('findById should return admin or throw NotFoundException', async () => {
    const chain: any = {
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue(null),
    };
    mockAdminModel.findById.mockReturnValue(chain);

    await expect(service.findById(adminId.toString())).rejects.toThrow(NotFoundException);
  });

  it('getStats should calculate correct aggregations', async () => {
    mockAdminModel.countDocuments
      .mockResolvedValueOnce(5) // total
      .mockResolvedValueOnce(4); // active
    mockBranchModel.countDocuments.mockResolvedValueOnce(3); // branches
    mockAdminModel.find.mockReturnValue({
      exec: vi.fn().mockResolvedValue([
        { role: AdminRole.SUPER_ADMIN },
        { role: AdminRole.CENTRAL_COMPLAINTS_HEAD },
        { role: AdminRole.BRANCH_DEAN },
      ]),
    });

    const stats = await service.getStats();
    expect(stats.totalAdmins).toBe(5);
    expect(stats.activeAdmins).toBe(4);
    expect(stats.activeBranches).toBe(3);
    expect(stats.roleBreakdown[AdminRole.SUPER_ADMIN]).toBe(1);
  });
});

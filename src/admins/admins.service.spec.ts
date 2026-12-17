import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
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
  const otherBranchId = new Types.ObjectId();
  const departmentId = new Types.ObjectId();

  const makeMockAdminDoc = (overrides: Record<string, any> = {}) => ({
    _id: adminId,
    fullName: 'أحمد محمود',
    email: 'ahmed@academy.edu',
    passwordHash: '$2b$12$existinghash',
    role: AdminRole.DEPARTMENT_STAFF,
    branchId,
    departmentId,
    isActive: true,
    save: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
      return Promise.resolve(this);
    }),
    ...overrides,
  });

  const makeFindByIdPopulateChain = (resolvedValue: any) => ({
    select: vi.fn().mockReturnThis(),
    populate: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue(resolvedValue),
  });

  const mockAdminModel = {
    findOne: vi.fn(),
    find: vi.fn(),
    findById: vi.fn(),
    countDocuments: vi.fn(),
  };

  const MockableAdminModel = function (data: any) {
    return {
      ...makeMockAdminDoc(),
      ...data,
      save: vi.fn().mockResolvedValue({ ...makeMockAdminDoc(), ...data }),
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

  describe('create()', () => {
    it('should reject duplicate email with ConflictException', async () => {
      mockAdminModel.findOne.mockReturnValue({
        exec: vi.fn().mockResolvedValue(makeMockAdminDoc()),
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

    it('should validate invalid or missing branch and department references and mismatches', async () => {
      mockAdminModel.findOne.mockReturnValue({ exec: vi.fn().mockResolvedValue(null) });

      await expect(
        service.create({
          fullName: 'موظف',
          email: 'new1@academy.edu',
          password: 'Password123!',
          role: AdminRole.BRANCH_DEAN,
          branchId: 'invalid-id',
        }),
      ).rejects.toThrow(BadRequestException);

      mockBranchModel.findById.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(null) });
      await expect(
        service.create({
          fullName: 'موظف',
          email: 'new2@academy.edu',
          password: 'Password123!',
          role: AdminRole.BRANCH_DEAN,
          branchId: branchId.toString(),
        }),
      ).rejects.toThrow(NotFoundException);

      mockBranchModel.findById.mockReturnValue({ exec: vi.fn().mockResolvedValue({ _id: branchId }) });
      await expect(
        service.create({
          fullName: 'موظف',
          email: 'new3@academy.edu',
          password: 'Password123!',
          role: AdminRole.DEPARTMENT_STAFF,
          branchId: branchId.toString(),
          departmentId: 'invalid-dept',
        }),
      ).rejects.toThrow(BadRequestException);

      mockDeptModel.findById.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(null) });
      await expect(
        service.create({
          fullName: 'موظف',
          email: 'new4@academy.edu',
          password: 'Password123!',
          role: AdminRole.DEPARTMENT_STAFF,
          branchId: branchId.toString(),
          departmentId: departmentId.toString(),
        }),
      ).rejects.toThrow(NotFoundException);

      mockDeptModel.findById.mockReturnValueOnce({
        exec: vi.fn().mockResolvedValue({ _id: departmentId, branchId: otherBranchId }),
      });
      await expect(
        service.create({
          fullName: 'موظف',
          email: 'new5@academy.edu',
          password: 'Password123!',
          role: AdminRole.DEPARTMENT_STAFF,
          branchId: branchId.toString(),
          departmentId: departmentId.toString(),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should enforce role-specific required branch/department and create valid staff account', async () => {
      mockAdminModel.findOne.mockReturnValue({ exec: vi.fn().mockResolvedValue(null) });

      await expect(
        service.create({
          fullName: 'عميد بدون فرع',
          email: 'dean.no.branch@academy.edu',
          password: 'Password123!',
          role: AdminRole.BRANCH_DEAN,
        }),
      ).rejects.toThrow(BadRequestException);

      mockBranchModel.findById.mockReturnValue({ exec: vi.fn().mockResolvedValue({ _id: branchId }) });
      await expect(
        service.create({
          fullName: 'موظف بدون قسم',
          email: 'staff.no.dept@academy.edu',
          password: 'Password123!',
          role: AdminRole.DEPARTMENT_STAFF,
          branchId: branchId.toString(),
        }),
      ).rejects.toThrow(BadRequestException);

      mockDeptModel.findById.mockReturnValue({
        exec: vi.fn().mockResolvedValue({ _id: departmentId, branchId }),
      });
      const createdDoc = makeMockAdminDoc({ email: 'valid.staff@academy.edu' });
      mockAdminModel.findById.mockReturnValueOnce(makeFindByIdPopulateChain(createdDoc));

      const created = await service.create({
        fullName: ' موظف شؤون طلاب ',
        email: 'VALID.STAFF@ACADEMY.EDU',
        password: 'Password123!',
        role: AdminRole.DEPARTMENT_STAFF,
        branchId: branchId.toString(),
        departmentId: departmentId.toString(),
      });

      expect(created.email).toBe('valid.staff@academy.edu');
    });
  });

  describe('findAll() & findById()', () => {
    it('findAll should apply branch, department, role, isActive, and search filters', async () => {
      const chain: any = {
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        sort: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([makeMockAdminDoc()]),
      };
      mockAdminModel.find.mockReturnValue(chain);

      const result = await service.findAll({
        branchId: branchId.toString(),
        departmentId: departmentId.toString(),
        role: AdminRole.DEPARTMENT_STAFF,
        isActive: 'true',
        search: 'أحمد',
      });

      expect(result).toHaveLength(1);
      expect(mockAdminModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId,
          departmentId,
          role: AdminRole.DEPARTMENT_STAFF,
          isActive: true,
          $or: expect.any(Array),
        }),
      );
    });

    it('findById should reject invalid IDs, throw NotFoundException when missing, and return admin when found', async () => {
      await expect(service.findById('bad-id')).rejects.toThrow(BadRequestException);

      mockAdminModel.findById.mockReturnValueOnce(makeFindByIdPopulateChain(null));
      await expect(service.findById(adminId.toString())).rejects.toThrow(NotFoundException);

      const doc = makeMockAdminDoc();
      mockAdminModel.findById.mockReturnValueOnce(makeFindByIdPopulateChain(doc));
      const found = await service.findById(adminId.toString());
      expect(found.email).toBe('ahmed@academy.edu');
    });
  });

  describe('update()', () => {
    it('should reject invalid ID, missing admin, and duplicate email on update', async () => {
      await expect(service.update('bad-id', {})).rejects.toThrow(BadRequestException);

      mockAdminModel.findById.mockReturnValueOnce({
        select: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(null) }),
      });
      await expect(service.update(adminId.toString(), {})).rejects.toThrow(NotFoundException);

      const doc = makeMockAdminDoc();
      mockAdminModel.findById.mockReturnValueOnce({
        select: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(doc) }),
      });
      mockAdminModel.findOne.mockReturnValueOnce({
        exec: vi.fn().mockResolvedValue(makeMockAdminDoc({ _id: new Types.ObjectId() })),
      });
      await expect(
        service.update(adminId.toString(), { email: 'taken@academy.edu' }),
      ).rejects.toThrow(ConflictException);
    });

    it('should validate branchId and departmentId during update and persist valid updates', async () => {
      const docForInvalidBranch = makeMockAdminDoc();
      mockAdminModel.findById.mockReturnValueOnce({
        select: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(docForInvalidBranch) }),
      });
      await expect(
        service.update(adminId.toString(), { branchId: 'bad-branch' }),
      ).rejects.toThrow(BadRequestException);

      const docForMissingBranch = makeMockAdminDoc();
      mockAdminModel.findById.mockReturnValueOnce({
        select: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(docForMissingBranch) }),
      });
      mockBranchModel.findById.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(null) });
      await expect(
        service.update(adminId.toString(), { branchId: branchId.toString() }),
      ).rejects.toThrow(NotFoundException);

      const docForInvalidDept = makeMockAdminDoc();
      mockAdminModel.findById.mockReturnValueOnce({
        select: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(docForInvalidDept) }),
      });
      await expect(
        service.update(adminId.toString(), { departmentId: 'bad-dept' }),
      ).rejects.toThrow(BadRequestException);

      const docForMissingDept = makeMockAdminDoc();
      mockAdminModel.findById.mockReturnValueOnce({
        select: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(docForMissingDept) }),
      });
      mockDeptModel.findById.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(null) });
      await expect(
        service.update(adminId.toString(), { departmentId: departmentId.toString() }),
      ).rejects.toThrow(NotFoundException);

      // Valid full update (including clearing branch/dept then setting valid ones)
      const editableDoc = makeMockAdminDoc();
      mockAdminModel.findById
        .mockReturnValueOnce({
          select: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(editableDoc) }),
        })
        .mockReturnValueOnce(makeFindByIdPopulateChain(editableDoc));
      mockAdminModel.findOne.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(null) });
      mockBranchModel.findById.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue({ _id: branchId }) });
      mockDeptModel.findById.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue({ _id: departmentId }) });

      await service.update(adminId.toString(), {
        fullName: 'اسم محدث',
        email: 'updated@academy.edu',
        password: 'NewPassword123!',
        role: AdminRole.BRANCH_DEAN,
        branchId: branchId.toString(),
        departmentId: departmentId.toString(),
        isActive: false,
      });

      expect(editableDoc.fullName).toBe('اسم محدث');
      expect(editableDoc.email).toBe('updated@academy.edu');
      expect(editableDoc.isActive).toBe(false);
      expect(editableDoc.save).toHaveBeenCalled();

      // Clearing branchId and departmentId with empty strings
      const clearDoc = makeMockAdminDoc();
      mockAdminModel.findById
        .mockReturnValueOnce({
          select: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(clearDoc) }),
        })
        .mockReturnValueOnce(makeFindByIdPopulateChain(clearDoc));
      await service.update(adminId.toString(), { branchId: '', departmentId: '' });
      expect(clearDoc.branchId).toBeNull();
      expect(clearDoc.departmentId).toBeNull();
    });
  });

  describe('toggleActive()', () => {
    it('should reject invalid ID, missing admin, and freezing the last active SUPER_ADMIN', async () => {
      await expect(service.toggleActive('bad-id')).rejects.toThrow(BadRequestException);

      mockAdminModel.findById.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(null) });
      await expect(service.toggleActive(adminId.toString())).rejects.toThrow(NotFoundException);

      const lastSuperAdmin = makeMockAdminDoc({ role: AdminRole.SUPER_ADMIN, isActive: true });
      mockAdminModel.findById.mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(lastSuperAdmin) });
      mockAdminModel.countDocuments.mockResolvedValueOnce(1);
      await expect(service.toggleActive(adminId.toString())).rejects.toThrow(BadRequestException);
    });

    it('should toggle isActive status for non-protected staff accounts', async () => {
      const staffDoc = makeMockAdminDoc({ isActive: true });
      mockAdminModel.findById
        .mockReturnValueOnce({ exec: vi.fn().mockResolvedValue(staffDoc) })
        .mockReturnValueOnce(makeFindByIdPopulateChain({ ...staffDoc, isActive: false }));

      const updated = await service.toggleActive(adminId.toString());
      expect(staffDoc.isActive).toBe(false);
      expect(staffDoc.save).toHaveBeenCalled();
      expect(updated.isActive).toBe(false);
    });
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

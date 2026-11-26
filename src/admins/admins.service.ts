import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { Admin, AdminDocument } from './schemas/admin.schema.js';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema.js';
import { Department, DepartmentDocument } from '../departments/schemas/department.schema.js';
import { AdminRole } from './enums/admin-role.enum.js';
import { CreateAdminDto } from './dto/create-admin.dto.js';
import { UpdateAdminDto } from './dto/update-admin.dto.js';
import { AdminQueryDto } from './dto/admin-query.dto.js';

@Injectable()
export class AdminsService {
  private readonly SALT_ROUNDS = 12;

  constructor(
    @InjectModel(Admin.name)
    private readonly adminModel: Model<AdminDocument>,

    @InjectModel(Branch.name)
    private readonly branchModel: Model<BranchDocument>,

    @InjectModel(Department.name)
    private readonly departmentModel: Model<DepartmentDocument>,
  ) {}

  async create(dto: CreateAdminDto): Promise<AdminDocument> {
    const email = dto.email.trim().toLowerCase();

    const existing = await this.adminModel.findOne({ email }).exec();
    if (existing) {
      throw new ConflictException('البريد الإلكتروني مسجل بالفعل لموظف آخر');
    }

    let branchObjectId: Types.ObjectId | null = null;
    let departmentObjectId: Types.ObjectId | null = null;

    if (dto.branchId) {
      if (!Types.ObjectId.isValid(dto.branchId)) {
        throw new BadRequestException('معرف الفرع غير صالح');
      }
      const branchExists = await this.branchModel.findById(dto.branchId).exec();
      if (!branchExists) {
        throw new NotFoundException('الفرع المحدد غير موجود');
      }
      branchObjectId = new Types.ObjectId(dto.branchId);
    }

    if (dto.departmentId) {
      if (!Types.ObjectId.isValid(dto.departmentId)) {
        throw new BadRequestException('معرف القسم غير صالح');
      }
      const deptExists = await this.departmentModel.findById(dto.departmentId).exec();
      if (!deptExists) {
        throw new NotFoundException('القسم المحدد غير موجود');
      }
      if (branchObjectId && deptExists.branchId.toString() !== branchObjectId.toString()) {
        throw new BadRequestException('القسم المحدد لا يتبع الفرع المختار');
      }
      departmentObjectId = new Types.ObjectId(dto.departmentId);
    }

    // Role-specific validation
    if (dto.role === AdminRole.BRANCH_DEAN && !branchObjectId) {
      throw new BadRequestException('يجب تحديد الفرع لعميد الفرع');
    }
    if (dto.role === AdminRole.DEPARTMENT_STAFF && (!branchObjectId || !departmentObjectId)) {
      throw new BadRequestException('يجب تحديد الفرع والقسم لموظف القسم');
    }

    const passwordHash = await bcrypt.hash(dto.password, this.SALT_ROUNDS);

    const admin = new this.adminModel({
      fullName: dto.fullName.trim(),
      email,
      passwordHash,
      role: dto.role,
      branchId: branchObjectId,
      departmentId: departmentObjectId,
      isActive: dto.isActive ?? true,
    });

    const saved = await admin.save();
    return this.findById(saved._id.toString());
  }

  async findAll(query: AdminQueryDto): Promise<any[]> {
    const filter: Record<string, any> = {};

    if (query.branchId && Types.ObjectId.isValid(query.branchId)) {
      filter.branchId = new Types.ObjectId(query.branchId);
    }

    if (query.departmentId && Types.ObjectId.isValid(query.departmentId)) {
      filter.departmentId = new Types.ObjectId(query.departmentId);
    }

    if (query.role) {
      filter.role = query.role;
    }

    if (query.isActive !== undefined && query.isActive !== '') {
      filter.isActive = query.isActive === 'true';
    }

    if (query.search && query.search.trim()) {
      const searchRegex = new RegExp(query.search.trim(), 'i');
      filter.$or = [{ fullName: searchRegex }, { email: searchRegex }];
    }

    return this.adminModel
      .find(filter)
      .select('-passwordHash')
      .populate('branchId', 'name code')
      .populate('departmentId', 'name code')
      .sort({ createdAt: -1 })
      .exec();
  }

  async findById(id: string): Promise<AdminDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('معرف الموظف غير صالح');
    }

    const admin = await this.adminModel
      .findById(id)
      .select('-passwordHash')
      .populate('branchId', 'name code')
      .populate('departmentId', 'name code')
      .exec();

    if (!admin) {
      throw new NotFoundException('الموظف غير موجود');
    }

    return admin;
  }

  async update(id: string, dto: UpdateAdminDto): Promise<AdminDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('معرف الموظف غير صالح');
    }

    const admin = await this.adminModel.findById(id).select('+passwordHash').exec();
    if (!admin) {
      throw new NotFoundException('الموظف غير موجود');
    }

    if (dto.email) {
      const normalizedEmail = dto.email.trim().toLowerCase();
      if (normalizedEmail !== admin.email) {
        const existing = await this.adminModel.findOne({ email: normalizedEmail }).exec();
        if (existing) {
          throw new ConflictException('البريد الإلكتروني مسجل بالفعل لموظف آخر');
        }
        admin.email = normalizedEmail;
      }
    }

    if (dto.fullName) {
      admin.fullName = dto.fullName.trim();
    }

    if (dto.password) {
      admin.passwordHash = await bcrypt.hash(dto.password, this.SALT_ROUNDS);
    }

    if (dto.role) {
      admin.role = dto.role;
    }

    if (dto.branchId !== undefined) {
      if (dto.branchId === null || dto.branchId === '') {
        admin.branchId = null;
      } else {
        if (!Types.ObjectId.isValid(dto.branchId)) {
          throw new BadRequestException('معرف الفرع غير صالح');
        }
        const branchExists = await this.branchModel.findById(dto.branchId).exec();
        if (!branchExists) {
          throw new NotFoundException('الفرع غير موجود');
        }
        admin.branchId = new Types.ObjectId(dto.branchId);
      }
    }

    if (dto.departmentId !== undefined) {
      if (dto.departmentId === null || dto.departmentId === '') {
        admin.departmentId = null;
      } else {
        if (!Types.ObjectId.isValid(dto.departmentId)) {
          throw new BadRequestException('معرف القسم غير صالح');
        }
        const deptExists = await this.departmentModel.findById(dto.departmentId).exec();
        if (!deptExists) {
          throw new NotFoundException('القسم غير موجود');
        }
        admin.departmentId = new Types.ObjectId(dto.departmentId);
      }
    }

    if (dto.isActive !== undefined) {
      admin.isActive = dto.isActive;
    }

    await admin.save();
    return this.findById(id);
  }

  async toggleActive(id: string): Promise<AdminDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('معرف الموظف غير صالح');
    }

    const admin = await this.adminModel.findById(id).exec();
    if (!admin) {
      throw new NotFoundException('الموظف غير موجود');
    }

    if (admin.role === AdminRole.SUPER_ADMIN && admin.isActive) {
      const activeSuperAdmins = await this.adminModel.countDocuments({
        role: AdminRole.SUPER_ADMIN,
        isActive: true,
      });
      if (activeSuperAdmins <= 1) {
        throw new BadRequestException('لا يمكن تجميد حساب المسؤول الرئيسي الوحيد في المنظومة');
      }
    }

    admin.isActive = !admin.isActive;
    await admin.save();
    return this.findById(id);
  }

  async getStats(): Promise<{
    totalAdmins: number;
    activeAdmins: number;
    activeBranches: number;
    roleBreakdown: Record<string, number>;
  }> {
    const [totalAdmins, activeAdmins, activeBranches, admins] = await Promise.all([
      this.adminModel.countDocuments(),
      this.adminModel.countDocuments({ isActive: true }),
      this.branchModel.countDocuments({ isActive: true }),
      this.adminModel.find({}, 'role').exec(),
    ]);

    const roleBreakdown: Record<string, number> = {};
    for (const r of Object.values(AdminRole)) {
      roleBreakdown[r] = 0;
    }
    for (const a of admins) {
      if (roleBreakdown[a.role] !== undefined) {
        roleBreakdown[a.role]++;
      }
    }

    return {
      totalAdmins,
      activeAdmins,
      activeBranches,
      roleBreakdown,
    };
  }
}

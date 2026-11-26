import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminsController } from './admins.controller.js';
import { AdminsService } from './admins.service.js';
import { Admin, AdminSchema } from './schemas/admin.schema.js';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema.js';
import { Department, DepartmentSchema } from '../departments/schemas/department.schema.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Admin.name, schema: AdminSchema },
      { name: Branch.name, schema: BranchSchema },
      { name: Department.name, schema: DepartmentSchema },
    ]),
    AuthModule,
  ],
  controllers: [AdminsController],
  providers: [AdminsService],
  exports: [AdminsService],
})
export class AdminsModule {}

import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AdminRole } from '../../admins/enums/admin-role.enum.js';

export interface AuthenticatedUser {
  userId: string;
  email: string;
  role: AdminRole;
  branchId?: string | null;
  departmentId?: string | null;
}

export class TenancyScoper {
  /**
   * Builds the MongoDB query filter matching the authenticated user's authorization scope.
   */
  static getTicketQueryScope(user: AuthenticatedUser): Record<string, any> {
    switch (user.role) {
      case AdminRole.SUPER_ADMIN:
      case AdminRole.CENTRAL_COMPLAINTS_HEAD:
        // Full nationwide scope
        return {};

      case AdminRole.ACADEMY_PRESIDENT:
        // Only tickets explicitly escalated to the President's office
        return { 'routing.isEscalatedToPresident': true };

      case AdminRole.BRANCH_DEAN:
        if (!user.branchId) {
          throw new ForbiddenException('الحساب غير مرتبط بفرع مصرح به');
        }
        return {
          'routing.assignedBranchId': new Types.ObjectId(user.branchId),
        };

      case AdminRole.DEPARTMENT_STAFF:
        if (!user.branchId || !user.departmentId) {
          throw new ForbiddenException('الحساب غير مرتبط بفرع أو قسم مصرح به');
        }
        return {
          'routing.assignedBranchId': new Types.ObjectId(user.branchId),
          'routing.assignedDepartmentId': new Types.ObjectId(user.departmentId),
        };

      default:
        throw new ForbiddenException('الصلاحية غير معتمدة للنظام');
    }
  }

  /**
   * Asserts whether the authenticated user has permission to resolve or reject a ticket.
   */
  static assertCanResolve(user: AuthenticatedUser, ticket: any): void {
    if (user.role === AdminRole.ACADEMY_PRESIDENT) {
      if (!ticket.routing?.isEscalatedToPresident) {
        throw new ForbiddenException('رئيس الأكاديمية مخول فقط بالبت في الشكاوى المصعدة لمكتبه');
      }
      return;
    }

    if (user.role === AdminRole.CENTRAL_COMPLAINTS_HEAD) {
      if (!ticket.routing?.isEscalatedToCentralHead) {
        throw new ForbiddenException(
          'الإدارة المركزية مخولة بالبت المباشر فقط في الشكاوى المصعدة إليها تلقائياً بعد تكرار إعادة الفتح',
        );
      }
      return;
    }

    if (ticket.routing?.isEscalatedToCentralHead) {
      throw new ForbiddenException(
        'تم تصعيد هذه الشكوى تلقائياً للإدارة المركزية بعد إعادة فتحها للمرة الثانية ولا يمكن البت فيها من الفرع حالياً',
      );
    }

    if (user.role === AdminRole.BRANCH_DEAN) {
      const assignedBranch = ticket.routing?.assignedBranchId?.toString();
      if (!assignedBranch || assignedBranch !== user.branchId) {
        throw new ForbiddenException('لا تملك صلاحية البت في شكاوى خارج فرعك أو لم يتم توجيهها لفرعك بعد');
      }
      return;
    }

    if (user.role === AdminRole.DEPARTMENT_STAFF) {
      const assignedBranch = ticket.routing?.assignedBranchId?.toString();
      const assignedDept = ticket.routing?.assignedDepartmentId?.toString();

      if (!assignedBranch || assignedBranch !== user.branchId || !assignedDept || assignedDept !== user.departmentId) {
        throw new ForbiddenException('لا تملك صلاحية البت في شكاوى خارج فرعك وقسمك المكلف');
      }
      return;
    }

    throw new ForbiddenException('فقط عميد الفرع أو موظف القسم المختص أو مكتب رئيس الأكاديمية للشكاوى المصعدة يملكون صلاحية البت');
  }

  /**
   * Asserts whether the authenticated user has authority to dispatch or escalate.
   */
  static assertCanDispatch(user: AuthenticatedUser): void {
    if (user.role === AdminRole.CENTRAL_COMPLAINTS_HEAD) {
      return;
    }
    throw new ForbiddenException('رئيسة الإدارة المركزية فقط تملك صلاحية توجيه الشكاوى أو تصعيدها');
  }

  /**
   * Asserts whether the authenticated user can inspect analytics for a specific branch.
   * President & Central Complaints Head can view any branch; Branch Dean can view strictly their own branch.
   */
  static assertCanViewBranchAnalytics(user: AuthenticatedUser, targetBranchId: string): void {
    if (
      user.role === AdminRole.ACADEMY_PRESIDENT ||
      user.role === AdminRole.CENTRAL_COMPLAINTS_HEAD
    ) {
      return;
    }

    if (user.role === AdminRole.BRANCH_DEAN) {
      if (!user.branchId || user.branchId.toString() !== targetBranchId.toString()) {
        throw new ForbiddenException('لا تملك صلاحية الاطلاع على مؤشرات أداء فرع آخر');
      }
      return;
    }

    throw new ForbiddenException('غير مصرح لك بالاطلاع على مؤشرات أداء الفروع');
  }
}

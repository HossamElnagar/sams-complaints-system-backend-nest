import { TenancyScoper, AuthenticatedUser } from './tenancy.scoper.js';
import { AdminRole } from '../../admins/enums/admin-role.enum.js';
import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';

describe('TenancyScoper', () => {
  const branchId = new Types.ObjectId().toString();
  const departmentId = new Types.ObjectId().toString();

  it('SUPER_ADMIN should have empty nationwide query scope', () => {
    const user: AuthenticatedUser = {
      userId: '1',
      email: 'admin@academy.edu',
      role: AdminRole.SUPER_ADMIN,
    };
    const scope = TenancyScoper.getTicketQueryScope(user);
    expect(scope).toEqual({});
  });

  it('CENTRAL_COMPLAINTS_HEAD should have empty nationwide query scope', () => {
    const user: AuthenticatedUser = {
      userId: '2',
      email: 'head@academy.edu',
      role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
    };
    const scope = TenancyScoper.getTicketQueryScope(user);
    expect(scope).toEqual({});
  });

  it('ACADEMY_PRESIDENT query scope should strictly filter escalated tickets', () => {
    const user: AuthenticatedUser = {
      userId: '3',
      email: 'president@academy.edu',
      role: AdminRole.ACADEMY_PRESIDENT,
    };
    const scope = TenancyScoper.getTicketQueryScope(user);
    expect(scope).toEqual({ 'routing.isEscalatedToPresident': true });
  });

  it('BRANCH_DEAN should be strictly scoped to their assigned branch', () => {
    const user: AuthenticatedUser = {
      userId: '4',
      email: 'dean@academy.edu',
      role: AdminRole.BRANCH_DEAN,
      branchId,
    };
    const scope = TenancyScoper.getTicketQueryScope(user);
    expect(scope['routing.assignedBranchId']).toEqual(new Types.ObjectId(branchId));
  });

  it('DEPARTMENT_STAFF should be strictly scoped to assigned branch and department', () => {
    const user: AuthenticatedUser = {
      userId: '5',
      email: 'staff@academy.edu',
      role: AdminRole.DEPARTMENT_STAFF,
      branchId,
      departmentId,
    };
    const scope = TenancyScoper.getTicketQueryScope(user);
    expect(scope['routing.assignedBranchId']).toEqual(new Types.ObjectId(branchId));
    expect(scope['routing.assignedDepartmentId']).toEqual(new Types.ObjectId(departmentId));
  });

  it('BRANCH_DEAN without branchId should throw ForbiddenException', () => {
    const user: AuthenticatedUser = {
      userId: '6',
      email: 'dean@academy.edu',
      role: AdminRole.BRANCH_DEAN,
    };
    expect(() => TenancyScoper.getTicketQueryScope(user)).toThrow(ForbiddenException);
  });

  it('CENTRAL_COMPLAINTS_HEAD can resolve only tickets auto-escalated to Central Head on 2nd reopen', () => {
    const centralHead: AuthenticatedUser = {
      userId: '7',
      email: 'central.head@academy.edu',
      role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
    };

    expect(() =>
      TenancyScoper.assertCanResolve(centralHead, {
        routing: { isEscalatedToCentralHead: true },
      }),
    ).not.toThrow();

    expect(() =>
      TenancyScoper.assertCanResolve(centralHead, {
        routing: { isEscalatedToCentralHead: false },
      }),
    ).toThrow(ForbiddenException);
  });

  it('BRANCH_DEAN and DEPARTMENT_STAFF cannot resolve a ticket auto-escalated to Central Head', () => {
    const dean: AuthenticatedUser = {
      userId: '8',
      email: 'dean@academy.edu',
      role: AdminRole.BRANCH_DEAN,
      branchId,
    };
    const staff: AuthenticatedUser = {
      userId: '9',
      email: 'staff@academy.edu',
      role: AdminRole.DEPARTMENT_STAFF,
      branchId,
      departmentId,
    };
    const centralEscalatedTicket = {
      routing: {
        assignedBranchId: new Types.ObjectId(branchId),
        assignedDepartmentId: new Types.ObjectId(departmentId),
        isEscalatedToCentralHead: true,
      },
    };

    expect(() => TenancyScoper.assertCanResolve(dean, centralEscalatedTicket)).toThrow(
      ForbiddenException,
    );
    expect(() => TenancyScoper.assertCanResolve(staff, centralEscalatedTicket)).toThrow(
      ForbiddenException,
    );
  });

  it('assertCanViewBranchAnalytics scopes BRANCH_DEAN strictly to own branch while allowing executive roles', () => {
    const otherBranchId = new Types.ObjectId().toString();
    const dean: AuthenticatedUser = {
      userId: '10',
      email: 'dean@academy.edu',
      role: AdminRole.BRANCH_DEAN,
      branchId,
    };
    const president: AuthenticatedUser = {
      userId: '11',
      email: 'president@academy.edu',
      role: AdminRole.ACADEMY_PRESIDENT,
    };
    const staff: AuthenticatedUser = {
      userId: '12',
      email: 'staff@academy.edu',
      role: AdminRole.DEPARTMENT_STAFF,
      branchId,
      departmentId,
    };

    expect(() => TenancyScoper.assertCanViewBranchAnalytics(president, otherBranchId)).not.toThrow();
    expect(() => TenancyScoper.assertCanViewBranchAnalytics(dean, branchId)).not.toThrow();
    expect(() => TenancyScoper.assertCanViewBranchAnalytics(dean, otherBranchId)).toThrow(
      ForbiddenException,
    );
    expect(() => TenancyScoper.assertCanViewBranchAnalytics(staff, branchId)).toThrow(
      ForbiddenException,
    );
  });

  it('enforces missing department/unknown roles, branch dean resolve scope, president resolve scope, and dispatch authority', () => {
    const otherBranchId = new Types.ObjectId().toString();
    const staffMissingDept: AuthenticatedUser = {
      userId: '13',
      email: 'staff@academy.edu',
      role: AdminRole.DEPARTMENT_STAFF,
      branchId,
    };
    expect(() => TenancyScoper.getTicketQueryScope(staffMissingDept)).toThrow(ForbiddenException);
    expect(() =>
      TenancyScoper.getTicketQueryScope({
        userId: '14',
        email: 'unknown@academy.edu',
        role: 'INVALID_ROLE' as any,
      }),
    ).toThrow(ForbiddenException);

    const president: AuthenticatedUser = {
      userId: '15',
      email: 'president@academy.edu',
      role: AdminRole.ACADEMY_PRESIDENT,
    };
    expect(() =>
      TenancyScoper.assertCanResolve(president, { routing: { isEscalatedToPresident: true } }),
    ).not.toThrow();
    expect(() =>
      TenancyScoper.assertCanResolve(president, { routing: { isEscalatedToPresident: false } }),
    ).toThrow(ForbiddenException);

    const dean: AuthenticatedUser = {
      userId: '16',
      email: 'dean@academy.edu',
      role: AdminRole.BRANCH_DEAN,
      branchId,
    };
    expect(() =>
      TenancyScoper.assertCanResolve(dean, { routing: { assignedBranchId: new Types.ObjectId(branchId) } }),
    ).not.toThrow();
    expect(() =>
      TenancyScoper.assertCanResolve(dean, { routing: { assignedBranchId: new Types.ObjectId(otherBranchId) } }),
    ).toThrow(ForbiddenException);

    const superAdmin: AuthenticatedUser = {
      userId: '17',
      email: 'admin@academy.edu',
      role: AdminRole.SUPER_ADMIN,
    };
    expect(() => TenancyScoper.assertCanResolve(superAdmin, { routing: {} })).toThrow(ForbiddenException);

    const centralHead: AuthenticatedUser = {
      userId: '18',
      email: 'head@academy.edu',
      role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
    };
    expect(() => TenancyScoper.assertCanDispatch(centralHead)).not.toThrow();
    expect(() => TenancyScoper.assertCanDispatch(dean)).toThrow(ForbiddenException);
  });
});

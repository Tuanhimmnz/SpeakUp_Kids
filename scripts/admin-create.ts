import 'dotenv/config';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { maskEmail } from '../apps/api/src/mail-service.js';
import { validatePasswordStrength } from '../apps/api/src/otp-auth-service.js';
import { hashPassword } from '../apps/api/src/security.js';

export const SYSTEM_ADMIN_CLI_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

const LEGACY_DEMO_EMAIL_RE = /^(?:demo\.[^@]+|[a-z0-9._-]+-demo)@example\.test$/i;

export function isLegacyDemoAccountEmail(email: string | null | undefined): boolean {
  if (typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  return normalized.length > 0 && LEGACY_DEMO_EMAIL_RE.test(normalized);
}

export interface CreateOrPromoteAdminInput {
  email: string;
  password: string;
  displayName?: string;
  now?: Date;
}

export interface CreateOrPromoteAdminResult {
  action: 'CREATED' | 'PROMOTED';
  userId: string;
  maskedEmail: string;
  role: 'ADMIN';
  emailOtpEnabled: boolean;
}

export interface PurgeLegacyDemoResult {
  purgedUsersCount: number;
  purgedChildrenCount: number;
  purgedEmailsMasked: string[];
}

type AdminCliDb = PrismaClient;

async function runInTx<T>(db: AdminCliDb, fn: (tx: AdminCliDb) => Promise<T>): Promise<T> {
  if (typeof (db as { $transaction?: unknown }).$transaction === 'function') {
    return db.$transaction(tx => fn(tx as unknown as AdminCliDb));
  }
  return fn(db);
}

export async function purgeLegacyDemoAccounts(
  db: AdminCliDb,
  options: { now?: Date } = {},
): Promise<PurgeLegacyDemoResult> {
  const now = options.now ?? new Date();
  return runInTx(db, async tx => {
    const candidateUsers = await tx.user.findMany({
      where: {
        OR: [
          { email: { startsWith: 'demo.', endsWith: '@example.test' } },
          { email: { endsWith: '-demo@example.test' } },
        ],
      },
      select: { id: true, email: true },
    });

    const demoUsers = candidateUsers.filter(u => isLegacyDemoAccountEmail(u.email));
    if (demoUsers.length === 0) {
      return {
        purgedUsersCount: 0,
        purgedChildrenCount: 0,
        purgedEmailsMasked: [],
      };
    }

    const demoUserIds = demoUsers.map(u => u.id);
    const purgedEmailsMasked = demoUsers.map(u => maskEmail(u.email));

    const demoChildren =
      typeof (tx.childProfile as { findMany?: unknown })?.findMany === 'function'
        ? await tx.childProfile.findMany({
            where: { guardianId: { in: demoUserIds } },
            select: { id: true },
          })
        : [];
    const childIds = demoChildren.map(c => c.id);

    if (childIds.length > 0) {
      if (typeof (tx.auditEvent as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.auditEvent.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.reviewRevision as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.reviewRevision.deleteMany({ where: { attempt: { childId: { in: childIds } } } });
      }
      if (typeof (tx.practiceAttempt as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.practiceAttempt.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.practiceSession as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.practiceSession.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.consentEvent as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.consentEvent.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.specialistAssignment as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.specialistAssignment.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.practicePlanRevision as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.practicePlanRevision.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.practiceSchedule as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.practiceSchedule.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.stickerUnlock as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.stickerUnlock.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.gameSession as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.gameSession.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.invitation as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.invitation.deleteMany({ where: { childId: { in: childIds } } });
      }
      if (typeof (tx.childProfile as { deleteMany?: unknown })?.deleteMany === 'function') {
        await tx.childProfile.deleteMany({ where: { id: { in: childIds } } });
      }
    }

    if (typeof (tx.auditEvent as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.auditEvent.deleteMany({ where: { actorId: { in: demoUserIds } } });
    }
    if (typeof (tx.reviewRevision as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.reviewRevision.deleteMany({ where: { actorId: { in: demoUserIds } } });
    }
    if (typeof (tx.specialistAssignment as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.specialistAssignment.deleteMany({ where: { specialistId: { in: demoUserIds } } });
    }
    if (typeof (tx.refreshSession as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.refreshSession.deleteMany({ where: { userId: { in: demoUserIds } } });
    }
    if (typeof (tx.notification as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.notification.deleteMany({ where: { userId: { in: demoUserIds } } });
    }
    if (typeof (tx.passwordResetCode as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.passwordResetCode.deleteMany({
        where: { OR: [{ userId: { in: demoUserIds } }, { createdBy: { in: demoUserIds } }] },
      });
    }
    if (typeof (tx.otpChallenge as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.otpChallenge.deleteMany({ where: { userId: { in: demoUserIds } } });
    }
    if (typeof (tx.invitation as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.invitation.deleteMany({ where: { createdBy: { in: demoUserIds } } });
    }
    if (typeof (tx.exercise as { updateMany?: unknown })?.updateMany === 'function') {
      await tx.exercise.updateMany({
        where: { approvedById: { in: demoUserIds } },
        data: { approvedById: null },
      });
      await tx.exercise.updateMany({
        where: { reviewedById: { in: demoUserIds } },
        data: { reviewedById: null },
      });
    }
    if (typeof (tx.contentSampleBatch as { updateMany?: unknown })?.updateMany === 'function') {
      await tx.contentSampleBatch.updateMany({
        where: { reviewerId: { in: demoUserIds } },
        data: { reviewerId: null },
      });
    }

    if (typeof (tx.user as { deleteMany?: unknown })?.deleteMany === 'function') {
      await tx.user.deleteMany({ where: { id: { in: demoUserIds } } });
    } else if (typeof (tx.user as { delete?: unknown })?.delete === 'function') {
      for (const id of demoUserIds) {
        await tx.user.delete({ where: { id } });
      }
    }

    if (typeof (tx.systemAuditEvent as { create?: unknown })?.create === 'function') {
      await tx.systemAuditEvent.create({
        data: {
          actorId: SYSTEM_ADMIN_CLI_ACTOR_ID,
          action: 'LEGACY_DEMO_ACCOUNTS_PURGED',
          targetType: 'UserCatalog',
          targetId: `purged:${demoUserIds.length}`,
          reason: `Purged ${demoUserIds.length} legacy demo account(s) and ${childIds.length} synthetic child profile(s) via admin:create --purge-demo`,
          createdAt: now,
        },
      });
    }

    return {
      purgedUsersCount: demoUserIds.length,
      purgedChildrenCount: childIds.length,
      purgedEmailsMasked,
    };
  });
}

export async function createOrPromoteAdminAccount(
  db: AdminCliDb,
  input: CreateOrPromoteAdminInput,
): Promise<CreateOrPromoteAdminResult> {
  const email = z.string().email().max(254).parse(input.email.trim()).toLowerCase();
  if (isLegacyDemoAccountEmail(email)) {
    throw new Error('DEMO_EMAIL_FORBIDDEN');
  }
  validatePasswordStrength(input.password);

  const now = input.now ?? new Date();
  const passwordHash = hashPassword(input.password);
  const cleanDisplayName = input.displayName?.trim() || undefined;

  return runInTx(db, async tx => {
    const existing = await tx.user.findUnique({ where: { email } });

    if (existing) {
      if (typeof (tx.childProfile as { count?: unknown })?.count === 'function') {
        const activeChildren = await tx.childProfile.count({
          where: { guardianId: existing.id, deletedAt: null },
        });
        if (activeChildren > 0) {
          throw new Error('ACTIVE_CHILDREN_EXIST');
        }
      }
      if (typeof (tx.specialistAssignment as { count?: unknown })?.count === 'function') {
        const activeAssignments = await tx.specialistAssignment.count({
          where: { specialistId: existing.id, active: true },
        });
        if (activeAssignments > 0) {
          throw new Error('REMOVE_ACTIVE_ASSIGNMENTS_FIRST');
        }
      }

      const updated = await tx.user.update({
        where: { id: existing.id },
        data: {
          role: 'ADMIN',
          status: 'ACTIVE',
          passwordHash,
          displayName: cleanDisplayName ?? existing.displayName ?? 'Quản trị viên Hệ thống',
          emailVerifiedAt: existing.emailVerifiedAt ?? now,
          emailOtpEnabled: true,
          failedLoginCount: 0,
          lockedUntil: null,
          tokenVersion: { increment: 1 },
        },
      });

      if (typeof (tx.refreshSession as { updateMany?: unknown })?.updateMany === 'function') {
        await tx.refreshSession.updateMany({
          where: { userId: existing.id, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      if (typeof (tx.systemAuditEvent as { create?: unknown })?.create === 'function') {
        await tx.systemAuditEvent.create({
          data: {
            actorId: updated.id,
            action: 'ADMIN_CLI_PROMOTED',
            targetType: 'User',
            targetId: updated.id,
            reason: 'Promoted existing account to ADMIN via scripts/admin-create.ts',
            createdAt: now,
          },
        });
      }

      return {
        action: 'PROMOTED',
        userId: updated.id,
        maskedEmail: maskEmail(email),
        role: 'ADMIN',
        emailOtpEnabled: true,
      };
    }

    const created = await tx.user.create({
      data: {
        email,
        passwordHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        displayName: cleanDisplayName ?? 'Quản trị viên Hệ thống',
        emailVerifiedAt: now,
        emailOtpEnabled: true,
        createdAt: now,
      },
    });

    if (typeof (tx.systemAuditEvent as { create?: unknown })?.create === 'function') {
      await tx.systemAuditEvent.create({
        data: {
          actorId: created.id,
          action: 'ADMIN_CLI_CREATED',
          targetType: 'User',
          targetId: created.id,
          reason: 'Created initial ADMIN account via scripts/admin-create.ts',
          createdAt: now,
        },
      });
    }

    return {
      action: 'CREATED',
      userId: created.id,
      maskedEmail: maskEmail(email),
      role: 'ADMIN',
      emailOtpEnabled: true,
    };
  });
}

export interface ParsedAdminCliArgs {
  email?: string;
  displayName?: string;
  purgeDemo: boolean;
  purgeOnly: boolean;
}

export function parseAdminCreateArgs(argv: readonly string[]): ParsedAdminCliArgs {
  let email: string | undefined;
  let displayName: string | undefined;
  let purgeDemo = false;
  let purgeOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--password' || arg.startsWith('--password=')) {
      throw new Error('PASSWORD_FLAG_FORBIDDEN_USE_INTERACTIVE_PROMPT');
    }
    if (arg === '--purge-demo') {
      purgeDemo = true;
    } else if (arg === '--purge-only') {
      purgeDemo = true;
      purgeOnly = true;
    } else if (arg === '--email') {
      email = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--email=')) {
      email = arg.slice('--email='.length);
    } else if (arg === '--display-name') {
      displayName = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--display-name=')) {
      displayName = arg.slice('--display-name='.length);
    } else {
      throw new Error(`UNKNOWN_FLAG:${arg}`);
    }
  }

  return { email, displayName, purgeDemo, purgeOnly };
}

function promptLine(question: string): Promise<string> {
  return new Promise((resolvePrompt, rejectPrompt) => {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.on('SIGINT', () => {
      rl.close();
      rejectPrompt(new Error('PROMPT_ABORTED'));
    });
    rl.question(question, answer => {
      rl.close();
      resolvePrompt(answer.trim());
    });
  });
}

function promptMaskedPassword(question: string): Promise<string> {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    return promptLine(question);
  }

  return new Promise((resolvePrompt, rejectPrompt) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolvePrompt(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          rejectPrompt(new Error('PROMPT_ABORTED'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        if (ch >= ' ') {
          value += ch;
          process.stdout.write('*');
        }
      }
    };

    stdin.on('data', onData);
  });
}

async function runCli(): Promise<void> {
  const parsed = parseAdminCreateArgs(process.argv.slice(2));
  const db = new PrismaClient();
  try {
    if (parsed.purgeDemo) {
      const purgeRes = await purgeLegacyDemoAccounts(db);
      console.log(
        `[admin:create] Đã dọn tài khoản mẫu cũ: purgedUsers=${purgeRes.purgedUsersCount}, purgedChildren=${purgeRes.purgedChildrenCount}.`,
      );
      if (parsed.purgeOnly) {
        return;
      }
    }

    const emailInput = parsed.email?.trim() || (await promptLine('Email Quản trị viên (ADMIN): '));
    const password = await promptMaskedPassword('Mật khẩu (>= 12 ký tự, gồm chữ và số): ');
    const confirm = await promptMaskedPassword('Nhập lại mật khẩu: ');
    if (password !== confirm) {
      throw new Error('PASSWORD_CONFIRMATION_MISMATCH');
    }

    const result = await createOrPromoteAdminAccount(db, {
      email: emailInput,
      password,
      displayName: parsed.displayName,
    });

    console.log(
      `[admin:create] ${result.action === 'CREATED' ? 'Đã tạo mới' : 'Đã cập nhật lên'} tài khoản ADMIN (${result.maskedEmail}, userId=${result.userId}, emailOtp2FA=${result.emailOtpEnabled}).`,
    );
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runCli().catch(err => {
    const code = err instanceof Error ? err.message.split(':')[0] : 'ADMIN_CREATE_FAILED';
    console.error(`[admin:create] Không thể thực hiện (${code}).`);
    process.exitCode = 1;
  });
}

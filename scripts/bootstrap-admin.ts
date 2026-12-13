import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { maskEmail } from '../apps/api/src/mail-service.js';
import { validatePasswordStrength } from '../apps/api/src/otp-auth-service.js';
import { hashPassword } from '../apps/api/src/security.js';

export const DEFAULT_ADMIN_EMAIL = 'hihituannee@gmail.com';

export interface BootstrapAdminOptions {
  db?: PrismaClient;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  logger?: (message: string) => void;
}

export interface BootstrapAdminResult {
  userId: string;
  emailMasked: string;
  role: 'ADMIN';
  status: 'ACTIVE';
  emailOtpEnabled: true;
  emailVerifiedAt: string;
}

export async function bootstrapAdmin(options: BootstrapAdminOptions = {}): Promise<BootstrapAdminResult> {
  const env = options.env ?? process.env;
  const now = options.now ? options.now() : new Date();
  const log = options.logger ?? ((msg: string) => console.log(msg));

  const rawEmail = (env.ADMIN_EMAIL ?? DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
  const email = z.string().email().max(254).parse(rawEmail);
  const rawPassword = env.ADMIN_BOOTSTRAP_PASSWORD ?? '';

  if (!rawPassword) {
    throw new Error(
      'ADMIN_BOOTSTRAP_PASSWORD_REQUIRED: Vui lòng đặt biến ADMIN_BOOTSTRAP_PASSWORD trong .env trước khi chạy bootstrap-admin.',
    );
  }

  validatePasswordStrength(rawPassword);

  const ownsClient = !options.db;
  const db = options.db ?? new PrismaClient();

  try {
    const passwordHash = hashPassword(rawPassword);
    const user = await db.$transaction(async tx => {
      const upserted = await tx.user.upsert({
        where: { email },
        create: {
          email,
          passwordHash,
          role: 'ADMIN',
          status: 'ACTIVE',
          emailVerifiedAt: now,
          emailOtpEnabled: true,
          failedLoginCount: 0,
          lockedUntil: null,
          createdAt: now,
        },
        update: {
          passwordHash,
          role: 'ADMIN',
          status: 'ACTIVE',
          emailVerifiedAt: now,
          emailOtpEnabled: true,
          tokenVersion: { increment: 1 },
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      await tx.refreshSession.updateMany({
        where: { userId: upserted.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.systemAuditEvent.create({
        data: {
          actorId: upserted.id,
          action: 'ADMIN_BOOTSTRAPPED',
          targetType: 'User',
          targetId: upserted.id,
          reason: 'Idempotent admin bootstrap script (D-24)',
          createdAt: now,
        },
      });
      return upserted;
    });

    const emailMasked = maskEmail(email);
    log(`[bootstrap-admin] Đã khởi tạo/cập nhật tài khoản ADMIN (${emailMasked}) thành công.`);
    log('[bootstrap-admin] Trạng thái: ACTIVE | Email đã xác thực | Bắt buộc OTP email 2FA mỗi lần đăng nhập.');
    log(
      '[bootstrap-admin] HƯỚNG DẪN BẢO MẬT: Hãy xóa ngay biến ADMIN_BOOTSTRAP_PASSWORD khỏi file .env (local và trên VPS) sau khi hoàn tất bước này.',
    );

    return {
      userId: user.id,
      emailMasked,
      role: 'ADMIN',
      status: 'ACTIVE',
      emailOtpEnabled: true,
      emailVerifiedAt: (user.emailVerifiedAt ?? now).toISOString(),
    };
  } finally {
    if (ownsClient) {
      await db.$disconnect();
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  bootstrapAdmin().catch(error => {
    const code = error instanceof Error ? error.message.split(':')[0] : 'BOOTSTRAP_FAILED';
    console.error(`[bootstrap-admin] Lỗi khởi tạo ADMIN (${code}). Kiểm tra biến môi trường trong .env.`);
    process.exitCode = 1;
  });
}

import { createHash, randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { PrismaClient } from '@prisma/client';
import nodemailer from 'nodemailer';

const EMAIL_PURPOSES = [
  'REGISTER_VERIFY',
  'LOGIN_2FA',
  'PASSWORD_RESET',
  'PASSWORD_CHANGED',
  'NEW_DEVICE_LOGIN',
  'EMAIL_CHANGE',
] as const;

export const FIVE_REQUIRED_EMAIL_PURPOSES = [
  'REGISTER_VERIFY',
  'LOGIN_2FA',
  'PASSWORD_RESET',
  'PASSWORD_CHANGED',
  'NEW_DEVICE_LOGIN',
] as const;

export type MailPurpose = (typeof EMAIL_PURPOSES)[number];
export type OtpMailPurpose = 'REGISTER_VERIFY' | 'LOGIN_2FA' | 'PASSWORD_RESET' | 'EMAIL_CHANGE';
export type EmailDeliveryStatus = 'QUEUED' | 'SENT' | 'FAILED' | 'BOUNCED';

export const SPEAKUP_LOGO_CID = 'speakup-logo@speakup.local';
export const MAX_MAIL_DEVICE_LABEL_CHARS = 120;

const MAIL_HEADER_CONTROL_CHARS_RE = /[\r\n\u0000-\u001F\u007F]/g;

export function sanitizeMailHeaderField(
  rawValue: string | null | undefined,
  maxLength = 512,
): string {
  if (typeof rawValue !== 'string') return '';
  const stripped = rawValue.replace(MAIL_HEADER_CONTROL_CHARS_RE, '').trim();
  const cap = Number.isFinite(maxLength) && maxLength > 0 ? Math.trunc(maxLength) : 512;
  return stripped.length > cap ? stripped.slice(0, cap).trimEnd() : stripped;
}

export function sanitizeMailHeaders(
  headers?: Readonly<Record<string, string>>,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const sanitized: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const cleanKey = sanitizeMailHeaderField(rawKey, 128).replace(/[:\s]+/g, '');
    if (!cleanKey) continue;
    sanitized[cleanKey] = sanitizeMailHeaderField(rawVal, 512);
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
  cid?: string;
  contentDisposition?: 'inline' | 'attachment';
}

export interface MailMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  purpose?: MailPurpose;
  attachments?: MailAttachment[];
  headers?: Record<string, string>;
}

export interface MailTransport {
  sendMail(msg: MailMessage): Promise<{ messageId: string }>;
  close?(): Promise<void> | void;
}

export interface SmtpTransportOptions {
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  connectionTimeout?: number;
  greetingTimeout?: number;
  socketTimeout?: number;
}

function isRfc2606ReservedRecipient(recipient: string): boolean {
  const trimmed = recipient.trim();
  const angleMatch = /<([^<>]+)>/.exec(trimmed);
  const address = (angleMatch ? angleMatch[1]! : trimmed).trim().toLowerCase();
  const atIdx = address.lastIndexOf('@');
  if (atIdx < 0 || atIdx === address.length - 1) return false;
  const domain = address.slice(atIdx + 1).trim();
  if (
    domain === 'example.com' ||
    domain === 'example.org' ||
    domain === 'example.net' ||
    domain === 'example.test' ||
    domain.endsWith('.example.com') ||
    domain.endsWith('.example.org') ||
    domain.endsWith('.example.net')
  ) {
    return true;
  }
  return (
    domain === 'test' ||
    domain.endsWith('.test') ||
    domain === 'invalid' ||
    domain.endsWith('.invalid') ||
    domain === 'localhost' ||
    domain.endsWith('.localhost') ||
    domain === 'example' ||
    domain.endsWith('.example')
  );
}

function isLoopbackSmtpHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1';
}

export class SmtpTransport implements MailTransport {
  readonly smtpHost: string;
  private readonly transporterConfig: {
    readonly pool: true;
    readonly host: string;
    readonly port: number;
    readonly secure: boolean;
    readonly auth?: { readonly user: string; readonly pass: string };
    readonly connectionTimeout: number;
    readonly greetingTimeout: number;
    readonly socketTimeout: number;
  };
  private transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

  constructor(options: SmtpTransportOptions = {}) {
    const host = options.host ?? process.env.SMTP_HOST ?? '127.0.0.1';
    this.smtpHost = host;
    const port = options.port ?? Number(process.env.SMTP_PORT ?? 1025);
    const secure =
      options.secure !== undefined
        ? options.secure
        : process.env.SMTP_SECURE !== undefined
          ? process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === '1'
          : port === 465;
    const user = options.user ?? process.env.SMTP_USER ?? '';
    const pass = options.pass ?? process.env.SMTP_PASS ?? '';
    const auth = user && pass ? { user, pass } : undefined;

    this.transporterConfig = {
      pool: true,
      host,
      port,
      secure,
      auth,
      connectionTimeout: options.connectionTimeout ?? 10_000,
      greetingTimeout: options.greetingTimeout ?? 10_000,
      socketTimeout: options.socketTimeout ?? 10_000,
    };
  }

  private getOrCreateTransporter(): ReturnType<typeof nodemailer.createTransport> {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport(this.transporterConfig);
    }
    return this.transporter;
  }

  async sendMail(msg: MailMessage): Promise<{ messageId: string }> {
    const safeFrom = sanitizeMailHeaderField(msg.from, 320);
    const safeTo = sanitizeMailHeaderField(msg.to, 320);
    const safeSubject = sanitizeMailHeaderField(msg.subject, 256);
    const safeHeaders = sanitizeMailHeaders(msg.headers);
    if (!isLoopbackSmtpHost(this.smtpHost) && isRfc2606ReservedRecipient(safeTo)) {
      return { messageId: `<rfc2606-suppressed-${randomUUID()}@speakup.local>` };
    }
    const info = await this.getOrCreateTransporter().sendMail({
      from: safeFrom,
      to: safeTo,
      subject: safeSubject,
      html: msg.html,
      text: msg.text,
      headers: safeHeaders,
      attachments: msg.attachments?.map(att => ({
        filename: att.filename,
        content: att.content,
        contentType: att.contentType,
        cid: att.cid,
        contentDisposition: att.contentDisposition ?? 'inline',
      })),
    });
    return { messageId: String(info.messageId || `<${randomUUID()}@speakup.local>`) };
  }

  close(): void {
    if (this.transporter) {
      this.transporter.close();
      this.transporter = null;
    }
  }
}

export interface FakeSentMessage extends MailMessage {
  messageId: string;
  sentAt: Date;
}

export class FakeTransport implements MailTransport {
  readonly sentMessages: FakeSentMessage[] = [];
  private _shouldFailCount = 0;
  private _finiteFailMode = false;
  failWithErrorCode: string | null = null;

  constructor(options?: { shouldFailCount?: number; failWithErrorCode?: string | null }) {
    if (options?.shouldFailCount !== undefined) {
      this.shouldFailCount = options.shouldFailCount;
    }
    if (options?.failWithErrorCode !== undefined) {
      this.failWithErrorCode = options.failWithErrorCode;
    }
  }

  get shouldFailCount(): number {
    return this._shouldFailCount;
  }

  set shouldFailCount(value: number) {
    this._shouldFailCount = Math.max(0, Math.floor(value));
    this._finiteFailMode = this._shouldFailCount > 0;
  }

  async sendMail(msg: MailMessage): Promise<{ messageId: string }> {
    if (this._shouldFailCount > 0) {
      this._shouldFailCount -= 1;
      const code = this.failWithErrorCode ?? 'ETIMEDOUT';
      if (this._shouldFailCount === 0 && this._finiteFailMode) {
        this._finiteFailMode = false;
        this.failWithErrorCode = null;
      }
      const error = Object.assign(new Error(`Simulated SMTP error: ${code}`), { code });
      throw error;
    }

    if (this.failWithErrorCode && !this._finiteFailMode) {
      const code = this.failWithErrorCode;
      const error = Object.assign(new Error(`Simulated SMTP failure: ${code}`), { code });
      throw error;
    }

    const messageId = `<fake-${randomUUID()}@speakup.local>`;
    this.sentMessages.push({
      ...msg,
      from: sanitizeMailHeaderField(msg.from, 320),
      to: sanitizeMailHeaderField(msg.to, 320),
      subject: sanitizeMailHeaderField(msg.subject, 256),
      headers: sanitizeMailHeaders(msg.headers),
      messageId,
      sentAt: new Date(),
    });
    return { messageId };
  }

  clear(): void {
    this.sentMessages.length = 0;
    this._shouldFailCount = 0;
    this._finiteFailMode = false;
    this.failWithErrorCode = null;
  }

  lastMessage(): FakeSentMessage | undefined {
    return this.sentMessages.at(-1);
  }
}

/**
 * Masks an email address as `h***e@gmail.com` (first char + `***` + last char of local-part + `@domain`).
 */
export function maskEmail(email: string): string {
  const cleaned = String(email ?? '').trim().toLowerCase();
  const atIndex = cleaned.lastIndexOf('@');
  if (atIndex <= 0 || atIndex >= cleaned.length - 1) {
    return '***';
  }
  const local = cleaned.slice(0, atIndex);
  const domain = cleaned.slice(atIndex + 1);
  if (!local || !domain) {
    return '***';
  }
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function hashEmail(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest('hex');
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Generates an in-memory 48x48 RGBA PNG logo buffer for inline CID embedding (zero external network fetches).
 */
function buildInMemoryLogoPngBuffer(size = 48): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = size * 4 + 1;
  const raw = Buffer.alloc(rowStride * size);
  const center = (size - 1) / 2;
  const radius = size * 0.44;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      const px = rowOffset + 1 + x * 4;
      const dx = x - center;
      const dy = y - center;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= radius) {
        // Brand teal (#0D9488) to sky (#0284C7) gradient with white inner ring
        const innerDist = Math.abs(dist - radius * 0.55);
        if (innerDist < 2.2) {
          raw[px] = 255;
          raw[px + 1] = 255;
          raw[px + 2] = 255;
          raw[px + 3] = 255;
        } else {
          const t = (x + y) / (2 * size);
          raw[px] = Math.round(13 * (1 - t) + 2 * t);
          raw[px + 1] = Math.round(148 * (1 - t) + 132 * t);
          raw[px + 2] = Math.round(136 * (1 - t) + 199 * t);
          raw[px + 3] = 255;
        }
      } else {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
      }
    }
  }

  const idat = deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const CACHED_LOGO_PNG = buildInMemoryLogoPngBuffer(48);

function createInlineLogoAttachment(): MailAttachment {
  return {
    filename: 'speakup-logo.png',
    content: CACHED_LOGO_PNG,
    contentType: 'image/png',
    cid: SPEAKUP_LOGO_CID,
    contentDisposition: 'inline',
  };
}

/**
 * Formats a Date into `HH:mm` in `Asia/Ho_Chi_Minh` timezone.
 */
export function formatVietnamTime(date: Date): string {
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = (parts.find(p => p.type === 'hour')?.value ?? '00').padStart(2, '0');
  const minute = (parts.find(p => p.type === 'minute')?.value ?? '00').padStart(2, '0');
  return `${hour}:${minute}`;
}

function formatVietnamDateTime(date: Date): string {
  const time = formatVietnamTime(date);
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const day = (parts.find(p => p.type === 'day')?.value ?? '01').padStart(2, '0');
  const month = (parts.find(p => p.type === 'month')?.value ?? '01').padStart(2, '0');
  const year = parts.find(p => p.type === 'year')?.value ?? '2026';
  return `${time} ngày ${day}/${month}/${year} (giờ Việt Nam)`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface RenderEmailTemplateInput {
  purpose: MailPurpose;
  otpCode?: string;
  expiresAt?: Date;
  occurredAt?: Date;
  deviceLabel?: string;
  ipAddress?: string;
  newEmailMasked?: string;
}

export interface RenderedEmailTemplate {
  purpose: MailPurpose;
  subject: string;
  preheader: string;
  html: string;
  text: string;
  attachments: MailAttachment[];
}

const DEMO_FOOTER_NOTE = 'Bản demo học thuật – Không chứa dữ liệu trẻ em hoặc thông tin y khoa.';

export function renderEmailTemplate(input: RenderEmailTemplateInput): RenderedEmailTemplate {
  const now = input.occurredAt ?? new Date();
  const expiresAt = input.expiresAt ?? new Date(now.getTime() + 5 * 60_000);
  const expTimeVn = formatVietnamTime(expiresAt);
  const occurredVn = formatVietnamDateTime(now);
  const otpCode = input.otpCode ? escapeHtml(sanitizeMailHeaderField(input.otpCode, 32)) : '';
  const cleanDeviceLabelRaw = sanitizeMailHeaderField(
    input.deviceLabel,
    MAX_MAIL_DEVICE_LABEL_CHARS,
  );
  const safeDeviceText = cleanDeviceLabelRaw || 'Trình duyệt / Thiết bị mới';
  const safePreheaderDevice = cleanDeviceLabelRaw || 'mới';
  const deviceLabel = escapeHtml(safeDeviceText);
  const newEmailMasked = input.newEmailMasked
    ? escapeHtml(sanitizeMailHeaderField(input.newEmailMasked, 256))
    : '';

  let subject = '';
  let preheader = '';
  let badgeTitle = '';
  let heading = '';
  let introParagraph = '';
  let detailHtml = '';
  let textLines: string[] = [];
  const isOtpTemplate =
    input.purpose === 'REGISTER_VERIFY' ||
    input.purpose === 'LOGIN_2FA' ||
    input.purpose === 'PASSWORD_RESET' ||
    input.purpose === 'EMAIL_CHANGE';

  switch (input.purpose) {
    case 'REGISTER_VERIFY': {
      subject = '[SpeakUp Kids] Mã xác thực đăng ký tài khoản của bạn';
      preheader = `Mã xác thực đăng ký SpeakUp Kids của bạn có hiệu lực trong 5 phút (đến ${expTimeVn}).`;
      badgeTitle = 'Xác thực tài khoản';
      heading = 'Hoàn tất đăng ký tài khoản SpeakUp Kids';
      introParagraph =
        'Chào mừng bạn đến với SpeakUp Kids. Vui lòng nhập mã xác thực gồm 6 chữ số dưới đây để kích hoạt tài khoản người lớn của bạn:';
      textLines = [
        'SpeakUp Kids - Hoàn tất đăng ký tài khoản',
        '',
        'Vui lòng nhập mã xác thực 6 chữ số dưới đây để kích hoạt tài khoản của bạn:',
        `Mã OTP: ${input.otpCode ?? ''}`,
        `Mã hết hạn sau 5 phút (lúc ${expTimeVn}, giờ Việt Nam).`,
        'Nếu không phải bạn, hãy bỏ qua email này.',
      ];
      break;
    }

    case 'LOGIN_2FA': {
      subject = '[SpeakUp Kids] Mã xác thực đăng nhập 2 bước (2FA)';
      preheader = `Mã xác thực đăng nhập 2 bước có hiệu lực trong 5 phút (đến ${expTimeVn}).`;
      badgeTitle = 'Bảo mật đăng nhập 2 bước';
      heading = 'Mã xác thực đăng nhập tài khoản';
      introParagraph = `Hệ thống vừa nhận được yêu cầu đăng nhập từ thiết bị "${deviceLabel}". Vui lòng nhập mã OTP 6 chữ số dưới đây để hoàn tất bước xác thực bảo mật:`;
      textLines = [
        'SpeakUp Kids - Mã xác thực đăng nhập 2 bước (2FA)',
        '',
        `Thiết bị yêu cầu: ${safeDeviceText}`,
        `Mã OTP: ${input.otpCode ?? ''}`,
        `Mã hết hạn sau 5 phút (lúc ${expTimeVn}, giờ Việt Nam).`,
        'Nếu không phải bạn, hãy bỏ qua email này.',
      ];
      break;
    }

    case 'PASSWORD_RESET': {
      subject = '[SpeakUp Kids] Mã xác thực đặt lại mật khẩu';
      preheader = `Mã đặt lại mật khẩu SpeakUp Kids có hiệu lực trong 5 phút (đến ${expTimeVn}).`;
      badgeTitle = 'Khôi phục mật khẩu';
      heading = 'Yêu cầu đặt lại mật khẩu tài khoản';
      introParagraph =
        'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản SpeakUp Kids của bạn. Sử dụng mã xác thực một lần dưới đây để thiết lập mật khẩu mới:';
      textLines = [
        'SpeakUp Kids - Yêu cầu đặt lại mật khẩu',
        '',
        'Sử dụng mã xác thực một lần dưới đây để đặt lại mật khẩu mới:',
        `Mã OTP: ${input.otpCode ?? ''}`,
        `Mã hết hạn sau 5 phút (lúc ${expTimeVn}, giờ Việt Nam).`,
        'Nếu không phải bạn, hãy bỏ qua email này.',
      ];
      break;
    }

    case 'EMAIL_CHANGE': {
      subject = '[SpeakUp Kids] Mã xác thực thay đổi địa chỉ email';
      preheader = `Mã xác thực đổi email SpeakUp Kids có hiệu lực trong 5 phút (đến ${expTimeVn}).`;
      badgeTitle = 'Xác nhận đổi email';
      heading = 'Xác thực địa chỉ email mới';
      introParagraph = `Bạn vừa yêu cầu cập nhật địa chỉ email tài khoản${newEmailMasked ? ` sang ${newEmailMasked}` : ''}. Vui lòng nhập mã OTP dưới đây để xác nhận quyền sở hữu hộp thư mới:`;
      textLines = [
        'SpeakUp Kids - Xác thực địa chỉ email mới',
        '',
        `Mã OTP: ${input.otpCode ?? ''}`,
        `Mã hết hạn sau 5 phút (lúc ${expTimeVn}, giờ Việt Nam).`,
        'Nếu không phải bạn, hãy bỏ qua email này.',
      ];
      break;
    }

    case 'PASSWORD_CHANGED': {
      subject = '[SpeakUp Kids] Thông báo mật khẩu tài khoản đã được thay đổi';
      preheader = `Mật khẩu tài khoản SpeakUp Kids của bạn đã được cập nhật lúc ${occurredVn}.`;
      badgeTitle = 'Cảnh báo bảo mật';
      heading = 'Mật khẩu tài khoản đã được thay đổi';
      introParagraph =
        'Mật khẩu đăng nhập tài khoản SpeakUp Kids của bạn vừa được cập nhật thành công. Toàn bộ các phiên đăng nhập trước đó trên thiết bị khác đã được thu hồi để bảo vệ tài khoản.';
      detailHtml = `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin: 20px 0; background-color: #F0FDFA; border: 1px solid #99F6E4; border-radius: 12px;">
          <tr>
            <td style="padding: 16px 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 22px; color: #134E4A;">
              <strong>Thời gian thực hiện:</strong> ${escapeHtml(occurredVn)}<br />
              <strong>Thiết bị:</strong> ${deviceLabel}<br />
              <strong>Trạng thái phiên:</strong> Đã thu hồi các phiên làm việc cũ
            </td>
          </tr>
        </table>
        <p style="margin: 16px 0 0 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 22px; color: #475569;">
          Nếu bạn chính là người thực hiện thay đổi này, bạn không cần làm thêm bất kỳ thao tác nào. Nếu không phải bạn, hãy đặt lại mật khẩu ngay lập tức và kiểm tra danh sách thiết bị đang đăng nhập.
        </p>
      `;
      textLines = [
        'SpeakUp Kids - Mật khẩu tài khoản đã được thay đổi',
        '',
        `Thời gian thực hiện: ${occurredVn}`,
        `Thiết bị: ${safeDeviceText}`,
        'Toàn bộ các phiên đăng nhập trước đó đã được thu hồi để bảo vệ an toàn.',
        'Nếu không phải bạn thực hiện, vui lòng đặt lại mật khẩu ngay lập tức.',
      ];
      break;
    }

    case 'NEW_DEVICE_LOGIN': {
      subject = '[SpeakUp Kids] Cảnh báo đăng nhập từ thiết bị mới';
      preheader = `Phát hiện đăng nhập mới trên thiết bị ${safePreheaderDevice} lúc ${occurredVn}.`;
      badgeTitle = 'Hoạt động đăng nhập mới';
      heading = 'Phát hiện đăng nhập từ thiết bị mới';
      introParagraph =
        'Tài khoản SpeakUp Kids của bạn vừa được đăng nhập thành công trên một trình duyệt hoặc thiết bị mới:';
      detailHtml = `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin: 20px 0; background-color: #F0F9FF; border: 1px solid #BAE6FD; border-radius: 12px;">
          <tr>
            <td style="padding: 16px 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 22px; color: #0C4A6E;">
              <strong>Thiết bị:</strong> ${deviceLabel}<br />
              <strong>Thời gian:</strong> ${escapeHtml(occurredVn)}
            </td>
          </tr>
        </table>
        <p style="margin: 16px 0 0 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 22px; color: #475569;">
          Nếu đây là bạn, bạn có thể yên tâm tiếp tục sử dụng. Nếu bạn không nhận ra hoạt động này, hãy vào mục <strong>Hồ sơ &amp; Thiết bị</strong> để đăng xuất mọi thiết bị và đổi mật khẩu ngay.
        </p>
      `;
      textLines = [
        'SpeakUp Kids - Cảnh báo đăng nhập từ thiết bị mới',
        '',
        `Thiết bị: ${safeDeviceText}`,
        `Thời gian: ${occurredVn}`,
        'Nếu không phải bạn, vui lòng đăng xuất mọi thiết bị và đổi mật khẩu ngay.',
      ];
      break;
    }
  }

  const otpBlockHtml = isOtpTemplate
    ? `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin: 24px 0;">
        <tr>
          <td align="center" style="background-color: #F0FDFA; border: 2px dashed #0D9488; border-radius: 14px; padding: 20px 16px;">
            <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.5px; color: #0F766E; margin-bottom: 8px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
              Mã xác thực một lần (OTP)
            </div>
            <div style="font-size: 32px; letter-spacing: 8px; font-family: monospace; font-weight: 700; color: #0F172A; padding: 4px 0; user-select: all;">
              ${otpCode}
            </div>
            <div style="margin-top: 10px; font-size: 13px; line-height: 20px; color: #0F766E; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
              Mã hết hạn sau 5 phút (lúc ${expTimeVn}, giờ Việt Nam)
            </div>
          </td>
        </tr>
      </table>
      <p style="margin: 16px 0 0 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 22px; color: #64748B;">
        Nếu không phải bạn, hãy bỏ qua email này. Tuyệt đối không chia sẻ mã gồm 6 chữ số này cho bất kỳ ai.
      </p>
    `
    : detailHtml;

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; color: #0F172A; -webkit-font-smoothing: antialiased;">
  <div style="display: none; max-height: 0px; overflow: hidden; opacity: 0; font-size: 1px; line-height: 1px; color: transparent; mso-hide: all;">
    ${escapeHtml(preheader)}
  </div>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: #F1F5F9; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="max-width: 600px; width: 100%; background-color: #FFFFFF; border-radius: 16px; overflow: hidden; border: 1px solid #E2E8F0; box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);">
          <tr>
            <td align="center" style="padding: 28px 24px; background-color: #0D9488; background-image: linear-gradient(135deg, #0D9488 0%, #0284C7 100%); color: #FFFFFF;">
              <img src="cid:${SPEAKUP_LOGO_CID}" alt="SpeakUp Kids" width="48" height="48" style="display: block; width: 48px; height: 48px; margin: 0 auto 12px auto; border: 0; outline: none; text-decoration: none;" />
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.2px; color: #E0F2FE; margin-bottom: 4px;">
                ${escapeHtml(badgeTitle)}
              </div>
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 22px; font-weight: 800; line-height: 30px; color: #FFFFFF;">
                SpeakUp Kids
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 24px;">
              <h1 style="margin: 0 0 12px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 20px; font-weight: 700; line-height: 28px; color: #0F172A;">
                ${escapeHtml(heading)}
              </h1>
              <p style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 24px; color: #334155;">
                ${introParagraph}
              </p>
              ${otpBlockHtml}
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 24px; background-color: #F8FAFC; border-top: 1px solid #E2E8F0; text-align: center;">
              <p style="margin: 0 0 6px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 700; line-height: 18px; color: #0F172A;">
                SpeakUp Kids – Hệ thống đồng hành luyện nói tiếng Việt
              </p>
              <p style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; line-height: 18px; color: #64748B;">
                ${DEMO_FOOTER_NOTE}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [...textLines, '', '---', 'SpeakUp Kids', DEMO_FOOTER_NOTE].join('\n');

  return {
    purpose: input.purpose,
    subject: sanitizeMailHeaderField(subject, 256),
    preheader,
    html,
    text,
    attachments: [createInlineLogoAttachment()],
  };
}

export function renderAllFiveEmailTemplates(
  sampleOtp = '482910',
  baseTime = new Date('2026-10-23T12:00:00.000Z'),
): Record<(typeof FIVE_REQUIRED_EMAIL_PURPOSES)[number], RenderedEmailTemplate> {
  const expiresAt = new Date(baseTime.getTime() + 5 * 60_000);
  return {
    REGISTER_VERIFY: renderEmailTemplate({
      purpose: 'REGISTER_VERIFY',
      otpCode: sampleOtp,
      expiresAt,
      occurredAt: baseTime,
    }),
    LOGIN_2FA: renderEmailTemplate({
      purpose: 'LOGIN_2FA',
      otpCode: sampleOtp,
      expiresAt,
      occurredAt: baseTime,
      deviceLabel: 'Chrome trên Windows',
    }),
    PASSWORD_RESET: renderEmailTemplate({
      purpose: 'PASSWORD_RESET',
      otpCode: sampleOtp,
      expiresAt,
      occurredAt: baseTime,
    }),
    PASSWORD_CHANGED: renderEmailTemplate({
      purpose: 'PASSWORD_CHANGED',
      occurredAt: baseTime,
      deviceLabel: 'Chrome trên Windows',
    }),
    NEW_DEVICE_LOGIN: renderEmailTemplate({
      purpose: 'NEW_DEVICE_LOGIN',
      occurredAt: baseTime,
      deviceLabel: 'Safari trên iPhone',
    }),
  };
}

export interface SafeMailLogEntry {
  mailLogId: string;
  purpose: string;
  recipientMasked: string;
  status: EmailDeliveryStatus;
  attempt: number;
  errorCode: string | null;
}

function sanitizeMailErrorCode(error: unknown): string {
  const rawCode =
    error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : error instanceof Error
        ? error.name || 'SMTP_ERROR'
        : 'SMTP_ERROR';
  const cleaned = rawCode
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, 'REDACTED')
    .replace(/\b\d{4,}\b/g, 'NNN')
    .replace(/[^A-Za-z0-9_:-]/g, '_')
    .slice(0, 64);
  return cleaned || 'SMTP_ERROR';
}

function isBounceErrorCode(errorCode: string, error: unknown): boolean {
  if (/^(550|551|552|553|554|BOUNCE|EENVELOPE)/i.test(errorCode)) {
    return true;
  }
  if (
    error &&
    typeof error === 'object' &&
    'responseCode' in error &&
    typeof (error as { responseCode?: unknown }).responseCode === 'number'
  ) {
    const rc = (error as { responseCode: number }).responseCode;
    return rc >= 550 && rc < 560;
  }
  return false;
}

export interface MailServiceOptions {
  db: PrismaClient;
  transport?: MailTransport;
  from?: string;
  maxAttempts?: number;
  retryBaseDelayMs?: number;
  now?: () => Date;
  logger?: (entry: SafeMailLogEntry) => void;
}

export interface EnqueueMailInput {
  to: string;
  purpose: MailPurpose;
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
  headers?: Record<string, string>;
}

export interface EnqueueMailResult {
  mailLogId: string;
  status: EmailDeliveryStatus;
  recipientMasked: string;
}

export class MailService {
  readonly db: PrismaClient;
  readonly transport: MailTransport;
  readonly from: string;
  readonly maxAttempts: number;
  readonly retryBaseDelayMs: number;
  private nowFn: () => Date;
  private readonly loggerFn?: (entry: SafeMailLogEntry) => void;
  private readonly capturedLogs: SafeMailLogEntry[] = [];
  private readonly pendingJobs = new Set<Promise<void>>();

  constructor(options: MailServiceOptions) {
    this.db = options.db;
    this.transport =
      options.transport ??
      (process.env.MAIL_TRANSPORT === 'fake' ? new FakeTransport() : new SmtpTransport());
    this.from = options.from ?? process.env.MAIL_FROM ?? 'SpeakUp Kids <noreply@speakup.local>';
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 3);
    this.retryBaseDelayMs =
      options.retryBaseDelayMs ?? (this.transport instanceof FakeTransport ? 5 : 250);
    this.nowFn = options.now ?? (() => new Date());
    this.loggerFn = options.logger;
  }

  setClock(now: () => Date): void {
    this.nowFn = now;
  }

  getLogs(): SafeMailLogEntry[] {
    return [...this.capturedLogs];
  }

  private emitSafeLog(entry: SafeMailLogEntry): void {
    const safeEntry: SafeMailLogEntry = {
      mailLogId: entry.mailLogId,
      purpose: entry.purpose,
      recipientMasked: entry.recipientMasked,
      status: entry.status,
      attempt: entry.attempt,
      errorCode: entry.errorCode,
    };
    if (this.capturedLogs.length >= 1_000) {
      this.capturedLogs.shift();
    }
    this.capturedLogs.push(safeEntry);
    if (this.loggerFn) {
      this.loggerFn(safeEntry);
    }
  }

  async enqueueMail(input: EnqueueMailInput): Promise<EnqueueMailResult> {
    const normalizedTo = sanitizeMailHeaderField(input.to, 320).toLowerCase();
    const sanitizedFrom = sanitizeMailHeaderField(this.from, 320);
    const sanitizedSubject = sanitizeMailHeaderField(input.subject, 256);
    const sanitizedHeaders = sanitizeMailHeaders(input.headers);
    const recipientMasked = maskEmail(normalizedTo);
    const recipientHash = hashEmail(normalizedTo);
    const createdAt = this.nowFn();

    const logRecord = await this.db.emailDeliveryLog.create({
      data: {
        purpose: input.purpose,
        recipientMasked,
        recipientHash,
        status: 'QUEUED',
        attempt: 1,
        createdAt,
      },
    });

    this.emitSafeLog({
      mailLogId: logRecord.id,
      purpose: input.purpose,
      recipientMasked,
      status: 'QUEUED',
      attempt: 1,
      errorCode: null,
    });

    let settledStatus: EmailDeliveryStatus = 'QUEUED';

    const jobPromise = (async () => {
      for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
        let sent: { messageId: string } | null = null;
        try {
          sent = await this.transport.sendMail({
            from: sanitizedFrom,
            to: normalizedTo,
            subject: sanitizedSubject,
            html: input.html,
            text: input.text,
            purpose: input.purpose,
            attachments: input.attachments,
            headers: sanitizedHeaders,
          });
        } catch (error) {
          const errorCode = sanitizeMailErrorCode(error);
          const bounced = isBounceErrorCode(errorCode, error);
          if (attempt < this.maxAttempts && !bounced) {
            try {
              await this.db.emailDeliveryLog.update({
                where: { id: logRecord.id },
                data: {
                  status: 'QUEUED',
                  errorCode,
                  attempt,
                },
              });
            } catch {
              // Swallow transient DB log update failure so background retry never rejects unhandled
            }
            this.emitSafeLog({
              mailLogId: logRecord.id,
              purpose: input.purpose,
              recipientMasked,
              status: 'QUEUED',
              attempt,
              errorCode,
            });
            const delayMs = this.retryBaseDelayMs * Math.pow(2, attempt - 1);
            await new Promise(resolve => setTimeout(resolve, delayMs));
            continue;
          }

          const finalStatus: EmailDeliveryStatus = bounced ? 'BOUNCED' : 'FAILED';
          settledStatus = finalStatus;
          try {
            await this.db.emailDeliveryLog.update({
              where: { id: logRecord.id },
              data: {
                status: finalStatus,
                errorCode,
                attempt,
              },
            });
          } catch {
            // Swallow transient DB log update failure so background job never rejects unhandled
          }
          this.emitSafeLog({
            mailLogId: logRecord.id,
            purpose: input.purpose,
            recipientMasked,
            status: finalStatus,
            attempt,
            errorCode,
          });
          return;
        }

        settledStatus = 'SENT';
        try {
          await this.db.emailDeliveryLog.update({
            where: { id: logRecord.id },
            data: {
              status: 'SENT',
              providerMessageId: sent.messageId,
              errorCode: null,
              attempt,
              sentAt: this.nowFn(),
            },
          });
        } catch {
          // Never re-send an already delivered email if post-send DB log update transiently blips
        }
        this.emitSafeLog({
          mailLogId: logRecord.id,
          purpose: input.purpose,
          recipientMasked,
          status: 'SENT',
          attempt,
          errorCode: null,
        });
        return;
      }
    })();

    this.pendingJobs.add(jobPromise);
    void jobPromise
      .catch(() => undefined)
      .finally(() => {
        this.pendingJobs.delete(jobPromise);
      });

    // Settle fast in-memory/test deliveries without blocking slow network SMTP
    await Promise.race([
      jobPromise,
      new Promise<void>(resolve => setTimeout(resolve, 60)),
    ]);

    return {
      mailLogId: logRecord.id,
      status: settledStatus,
      recipientMasked,
    };
  }

  async sendTemplateMail(input: RenderEmailTemplateInput & { to: string }): Promise<EnqueueMailResult> {
    const rendered = renderEmailTemplate(input);
    return this.enqueueMail({
      to: input.to,
      purpose: input.purpose,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      attachments: rendered.attachments,
    });
  }

  async sendOtpMail(params: {
    to: string;
    purpose: OtpMailPurpose;
    otpCode: string;
    expiresAt: Date;
    occurredAt?: Date;
    deviceLabel?: string;
    newEmailMasked?: string;
  }): Promise<EnqueueMailResult> {
    return this.sendTemplateMail({
      to: params.to,
      purpose: params.purpose,
      otpCode: params.otpCode,
      expiresAt: params.expiresAt,
      occurredAt: params.occurredAt ?? this.nowFn(),
      deviceLabel: params.deviceLabel,
      newEmailMasked: params.newEmailMasked,
    });
  }

  async sendPasswordChangedMail(params: {
    to: string;
    occurredAt?: Date;
    deviceLabel?: string;
  }): Promise<EnqueueMailResult> {
    return this.sendTemplateMail({
      to: params.to,
      purpose: 'PASSWORD_CHANGED',
      occurredAt: params.occurredAt ?? this.nowFn(),
      deviceLabel: params.deviceLabel,
    });
  }

  async sendNewDeviceLoginMail(params: {
    to: string;
    occurredAt?: Date;
    deviceLabel: string;
    ipAddress?: string;
  }): Promise<EnqueueMailResult> {
    return this.sendTemplateMail({
      to: params.to,
      purpose: 'NEW_DEVICE_LOGIN',
      occurredAt: params.occurredAt ?? this.nowFn(),
      deviceLabel: params.deviceLabel,
      ipAddress: params.ipAddress,
    });
  }

  async flush(): Promise<void> {
    while (this.pendingJobs.size > 0) {
      await Promise.allSettled([...this.pendingJobs]);
    }
  }

  async close(): Promise<void> {
    await this.flush();
    if (typeof this.transport.close === 'function') {
      await this.transport.close();
    }
  }
}

const SAFE_TEST_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'example.test',
  'speakup.local',
  'localhost',
  'invalid',
]);

function hasUnmaskedRealEmail(text: string): boolean {
  const emailRe = /(?<![A-Za-z0-9._%+*\-])([A-Za-z0-9._%+*\-]+)@([A-Za-z0-9.\-]+\.[A-Za-z]{2,})\b/g;
  for (const match of text.matchAll(emailRe)) {
    const local = (match[1] ?? '').toLowerCase();
    const domain = (match[2] ?? '').toLowerCase();
    if (!local || !domain) continue;
    if (local.includes('*') || local === 'noreply' || local === 'no-reply') continue;
    if (SAFE_TEST_EMAIL_DOMAINS.has(domain) || domain.endsWith('.example.test') || domain.endsWith('.local')) {
      continue;
    }
    return true;
  }
  return false;
}

const RAW_COOKIE_HEADER_LEAK_RE =
  /(?<![A-Za-z0-9_"-])(?:Set-Cookie|Cookie)[ \t]*:(?![ \t]*(?:\[REDACTED_|\\?"|\[))[ \t]*[^\s\r\n][^\r\n]{3,}/i;
const JSON_COOKIE_HEADER_LEAK_RE =
  /(?:\\?")(?:set-cookie|cookie)(?:\\?")[ \t]*:[ \t]*(?:\\?"(?!\[REDACTED_)[^"\r\n]{4,}|\[(?!\s*\])(?!\s*\\?"\[REDACTED_)[^\]]{4,}\])/i;
const SECRET_ASSIGNMENT_KEYS =
  'refreshToken|refresh_token|mfaPendingToken|mfa_pending_token|accessToken|access_token|password|newPassword|currentPassword|passwordHash|totpSecret|totpSecretEnc|totpEncryptionKey|totp_encryption_key|smtp_pass|smtpPass|smtp_password|smtpPassword|s3_secret_key|s3SecretKey|s3_secret_access_key|s3SecretAccessKey|aws_secret_access_key|awsSecretAccessKey|jwt_secret|jwtSecret|jwt_refresh_secret|jwtRefreshSecret|db_password|postgres_password|redis_password|minio_root_password|client_secret|secret_key';
const SECRET_ENV_AND_PASSWORD_LEAK_RE = new RegExp(
  `(?:\\\\?"|(?<![A-Za-z0-9_]))(?:password|newPassword|currentPassword|passwordHash|totpEncryptionKey|totp_encryption_key|smtp_pass|smtpPass|smtp_password|smtpPassword|s3_secret_key|s3SecretKey|s3_secret_access_key|s3SecretAccessKey|aws_secret_access_key|awsSecretAccessKey|jwt_secret|jwtSecret|jwt_refresh_secret|jwtRefreshSecret|db_password|postgres_password|redis_password|minio_root_password|client_secret|secret_key)(?![A-Za-z0-9_])(?:\\\\?")?\\s*[:=](?!\\s*(?:\\\\?"|')?\\[REDACTED_)(?!\\s*(?:null|undefined|true|false)\\b)\\s*(?:\\\\?"[^"\\r\\n]{4,}\\\\?"|'[^'\\r\\n]{4,}'|[^\\s,;}"']{4,})`,
  'i',
);
const ESCAPED_JSON_SECRET_REDACT_RE = new RegExp(
  `(\\\\"(?:${SECRET_ASSIGNMENT_KEYS}|secret)\\\\"\\s*:\\s*)\\\\"(?:[^"\\\\]|\\\\(?!"))*\\\\"`,
  'gi',
);
const SECRET_ASSIGNMENT_REDACT_RE = new RegExp(
  `((?:"|(?<![A-Za-z0-9_\\\\]))(?:${SECRET_ASSIGNMENT_KEYS}|secret)(?![A-Za-z0-9_])"?\\s*[:=]\\s*)(?!null\\b|undefined\\b|true\\b|false\\b)(?:"[^"\\\\]*(?:\\\\.[^"\\\\]*)*"|'[^'\\\\]*(?:\\\\.[^'\\\\]*)*'|[^\\s,;}"']+)`,
  'gi',
);

export function scanLogTextForSensitiveData(text: string, canaries: string[] = []): string[] {
  const findings = new Set<string>();
  const normalizedText = text.normalize('NFC');
  const loweredText = normalizedText.toLowerCase();
  for (const canary of canaries) {
    const cleaned = canary.trim().normalize('NFC');
    if (cleaned && loweredText.includes(cleaned.toLowerCase())) {
      findings.add('CANARY_IDENTIFIER_LEAK');
    }
  }
  if (
    /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(text) ||
    /\bAuthorization\s*:\s*Bearer\s+(?!\[REDACTED_)[A-Za-z0-9._-]{16,}/i.test(text) ||
    RAW_COOKIE_HEADER_LEAK_RE.test(text) ||
    JSON_COOKIE_HEADER_LEAK_RE.test(text) ||
    /otpauth:\/\/totp\/(?!\[REDACTED_)[^\s]+secret=/i.test(text) ||
    /(?:\\?"|\b)(?:refreshToken|refresh_token|mfaPendingToken|mfa_pending_token|accessToken|access_token|totpSecret|totpSecretEnc)(?:\\?")?\s*[:=](?!\s*(?:\\?"|')?\[REDACTED_)\s*\\?"?[A-Za-z0-9._+/=-]{16,}/i.test(
      text,
    ) ||
    SECRET_ENV_AND_PASSWORD_LEAK_RE.test(text) ||
    /\b[a-z][a-z0-9+.-]*:\/\/[^:/@\s]+:(?!\[REDACTED_)[^@\s]{4,}@/i.test(text)
  ) {
    findings.add('JWT_TOKEN_LEAK');
  }
  if (
    /\bAIza[0-9A-Za-z_-]{20,}\b/.test(text) ||
    /\bAQ\.[0-9A-Za-z._-]{20,}\b/.test(text) ||
    /\bya29\.[0-9A-Za-z._-]{20,}\b/.test(text) ||
    /\bx-goog-api-key\s*[:=]\s*(?!\[REDACTED_)[^\s,;}"']{10,}/i.test(text)
  ) {
    findings.add('API_KEY_LEAK');
  }
  if (
    /(?:\\?"|\b)(?:otpCode|otp_code|totpCode|totp_code|code)(?:\\?")?\s*[:=]\s*(?:\\?"?\d{6}\\?"?)(?!\d)/i.test(text) ||
    /(?<![\p{L}\p{N}])(?:mã\s+otp|ma\s+otp|otp\s+code|otp)\s*[:=]\s*\d{6}(?![\p{L}\p{N}])/iu.test(
      normalizedText,
    )
  ) {
    findings.add('OTP_CODE_LEAK');
  }
  if (hasUnmaskedRealEmail(text)) {
    findings.add('UNMASKED_EMAIL_LEAK');
  }
  if (
    /(?:\\?"|\b)(?:transcript|normalizedTranscript|rawTranscript)(?:\\?")?\s*[:=]\s*(?:\\?"(?!\[REDACTED_)[^"\\]+|(?!\[REDACTED_|null\b)[^\s,;}{\]"]{2,})/.test(text)
  ) {
    findings.add('TRANSCRIPT_FIELD_LEAK');
  }
  if (
    /RIFF[\x00-\xff]{4}WAVEfmt/.test(text) ||
    /OggS[\x00-\xff]{0,4}/.test(text) ||
    /\x1a\x45\xdf\xa3/.test(text) ||
    /ftyp(?:M4A|isom|mp42|3gp)/i.test(text) ||
    /data:audio\/[a-z0-9.+-]+;base64,/i.test(text) ||
    /\bUklGR[A-Za-z0-9+/]{12,}/.test(text)
  ) {
    findings.add('RAW_AUDIO_HEADER_LEAK');
  }
  return [...findings];
}

export function redactSensitiveLogText(text: string): string {
  return text
    .replace(/("(?:set-cookie|cookie)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"[REDACTED_COOKIE]"')
    .replace(
      /(\\"(?:set-cookie|cookie)\\"\s*:\s*)\\"(?:[^"\\]|\\(?!"))*\\"/gi,
      '$1\\"[REDACTED_COOKIE]\\"',
    )
    .replace(
      /((?:\\?")(?:set-cookie|cookie)(?:\\?")\s*:\s*)\[(?!\s*\])[^\]]*\]/gi,
      (_match, prefix: string) =>
        prefix.startsWith('\\"')
          ? `${prefix}[\\"[REDACTED_COOKIE]\\"]`
          : `${prefix}["[REDACTED_COOKIE]"]`,
    )
    .replace(
      /((?<![A-Za-z0-9_"-])(?:Set-Cookie|Cookie)[ \t]*:(?![ \t]*(?:\[REDACTED_COOKIE\]|\\?"|\[))[ \t]*)[^\r\n]+/gi,
      '$1[REDACTED_COOKIE]',
    )
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bAQ\.[0-9A-Za-z._-]{20,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bya29\.[0-9A-Za-z._-]{20,}\b/g, '[REDACTED_TOKEN]')
    .replace(/(\bx-goog-api-key\s*[:=]\s*)[^\s,;}"']+/gi, '$1[REDACTED_API_KEY]')
    .replace(/otpauth:\/\/totp\/[^\s"']+/gi, 'otpauth://totp/[REDACTED_TOTP_URI]')
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^:/@\s]+:)[^@\s]+(@)/gi, '$1[REDACTED_SECRET]$2')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[REDACTED_JWT]')
    .replace(/(\bAuthorization\s*:\s*Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED_TOKEN]')
    .replace(ESCAPED_JSON_SECRET_REDACT_RE, '$1\\"[REDACTED_SECRET]\\"')
    .replace(SECRET_ASSIGNMENT_REDACT_RE, '$1"[REDACTED_SECRET]"')
    .replace(
      /((?:\\?"|\b)(?:otpCode|otp_code|totpCode|totp_code|code)(?:\\?")?\s*[:=]\s*\\?"?)(?:\d{6}|[A-Z0-9]{5}-[A-Z0-9]{5})(\\?"?)(?![\dA-Z])/gi,
      '$1[REDACTED_OTP]$2',
    )
    .replace(/((?<![\p{L}\p{N}])(?:mã\s+otp|ma\s+otp|otp\s+code|otp)\s*[:=]\s*)\d{6}(?![\p{L}\p{N}])/giu, '$1[REDACTED_OTP]')
    .replace(
      /((?:\\?"|\b)(?:transcript|normalizedTranscript|rawTranscript)(?:\\?")?\s*[:=]\s*)(?:\\?"[^"\\]*\\?"|[^\s,;}{\]]+)/gi,
      '$1"[REDACTED_TRANSCRIPT]"',
    )
    .replace(/data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, 'data:audio/[REDACTED_AUDIO]')
    .replace(/\bUklGR[A-Za-z0-9+/=]{12,}/g, '[REDACTED_AUDIO]')
    .replace(/(?<![A-Za-z0-9._%+*\-])([A-Za-z0-9._%+*\-]+)@([A-Za-z0-9.\-]+\.[A-Za-z]{2,})\b/g, (_full, localPart: string, domainPart: string) => {
      if (localPart.includes('*')) return `${localPart}@${domainPart}`;
      const prefix = localPart.length <= 2 ? localPart.slice(0, 1) : localPart.slice(0, 2);
      return `${prefix}***@${domainPart}`;
    });
}

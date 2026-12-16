'use client';

import React from 'react';
import type { OtpChallengeSentResponse, OtpPurposeSchema } from '@speakup/contracts';

export type OtpPurposeType = (typeof OtpPurposeSchema)['_output'];
export type OtpChallengeMetadata = (typeof OtpChallengeSentResponse)['_output'];

export function resolveAuthOtpPurpose(
  mode: 'LOGIN' | 'REGISTER' | 'REGISTER_OTP' | 'FORGOT' | 'FORGOT_PASSWORD',
): OtpPurposeType {
  if (mode === 'REGISTER' || mode === 'REGISTER_OTP') return 'REGISTER_VERIFY';
  if (mode === 'FORGOT' || mode === 'FORGOT_PASSWORD') return 'PASSWORD_RESET';
  return 'LOGIN_2FA';
}

export async function postAuthJson<T>(
  apiUrl: string,
  path: string,
  body: unknown,
  token?: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl + path, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error('NETWORK_ERROR');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data.code === 'string' ? data.code : 'NETWORK_ERROR');
  }
  return data as T;
}

export async function requestOtpResend(
  apiUrl: string,
  payload: { email: string; purpose: OtpPurposeType },
  token?: string,
): Promise<Partial<OtpChallengeMetadata>> {
  return postAuthJson<Partial<OtpChallengeMetadata>>(apiUrl, '/auth/otp/resend', payload, token);
}

export async function requestOtpCancel(
  apiUrl: string,
  payload: { email: string; purpose: OtpPurposeType; mfaToken?: string },
  token?: string,
): Promise<Partial<OtpChallengeMetadata>> {
  return postAuthJson<Partial<OtpChallengeMetadata>>(apiUrl, '/auth/otp/cancel', payload, token);
}

export function computeOtpTtlSeconds(
  payload?: { expiresAt?: string; expiresInSeconds?: number } | null,
  fallbackSeconds = 300,
): number {
  if (payload?.expiresAt) {
    const targetMs = Date.parse(payload.expiresAt);
    if (Number.isFinite(targetMs)) {
      const remaining = Math.round((targetMs - Date.now()) / 1000);
      return Math.max(1, remaining);
    }
  }
  if (
    typeof payload?.expiresInSeconds === 'number' &&
    Number.isFinite(payload.expiresInSeconds) &&
    payload.expiresInSeconds > 0
  ) {
    return Math.round(payload.expiresInSeconds);
  }
  return fallbackSeconds;
}

export function PasswordField({
  label,
  name,
  value,
  onChange,
  showPassword,
  onToggleShowPassword,
  required = true,
  minLength,
  autoComplete,
  placeholder,
  inputTestId,
  disabled = false,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (nextValue: string) => void;
  showPassword: boolean;
  onToggleShowPassword: () => void;
  required?: boolean;
  minLength?: number;
  autoComplete?: string;
  placeholder?: string;
  inputTestId?: string;
  disabled?: boolean;
}) {
  return (
    <label>
      <span className="field-label-head">
        <span>{label}</span>
      </span>
      <div className="password-input-wrap">
        <input
          name={name}
          type={showPassword ? 'text' : 'password'}
          required={required}
          minLength={minLength}
          value={value}
          onChange={event => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          data-testid={inputTestId}
          disabled={disabled}
        />
        <button
          type="button"
          className="password-toggle-btn"
          onClick={onToggleShowPassword}
          disabled={disabled}
          aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        >
          {showPassword ? 'Ẩn' : 'Hiện'}
        </button>
      </div>
    </label>
  );
}

'use client';

import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { OtpCodeInput, PasswordStrengthMeter } from './ui-kit';
import {
  PasswordField,
  computeOtpTtlSeconds,
  postAuthJson,
  requestOtpCancel,
  requestOtpResend,
  resolveAuthOtpPurpose,
} from '../_ui/auth-shared';
import { PRACTICE_ERROR_MESSAGES, WORKSPACE_ERROR_MESSAGES } from '../_ui/error-messages';
import { setAdultGateVerified, setAppSession } from '../_ui/session-store';

type Mode = 'LOGIN' | 'REGISTER' | 'FORGOT';

export const ADULT_AUTH_RESEND_COOLDOWN_SEC = 60;

export function normalizeAdultAuthEmail(rawEmail: string): string {
  return rawEmail.trim();
}

export function computeAdultAuthResendRemainingSec(
  deadlineMs: number,
  nowMs: number = Date.now(),
): number {
  if (!Number.isFinite(deadlineMs) || !Number.isFinite(nowMs) || deadlineMs <= nowMs) {
    return 0;
  }
  return Math.min(
    ADULT_AUTH_RESEND_COOLDOWN_SEC,
    Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)),
  );
}

export function formatAdultAuthResendCooldownVi(remainingSec: number): string {
  const safe = Math.max(0, Math.trunc(remainingSec));
  return safe > 0
    ? `Có thể gửi lại mã sau ${safe} giây`
    : 'Đã có thể gửi lại mã OTP mới';
}

export function authErrorMessage(code: string): string {
  return (
    WORKSPACE_ERROR_MESSAGES[code] ??
    PRACTICE_ERROR_MESSAGES[code] ??
    'Có lỗi kỹ thuật, vui lòng thử lại.'
  );
}

/**
 * Đăng nhập / đăng ký người lớn bằng mật khẩu + mã OTP gửi qua email (D-21…D-23).
 * Không dùng endpoint mật khẩu cũ (/auth/login, /auth/register) vì chúng bỏ qua OTP.
 */
export function AdultAuthPanel({
  apiUrl,
  onAuthenticated,
}: {
  apiUrl: string;
  onAuthenticated: (accessToken: string) => void;
}) {
  const [mode, setMode] = useState<Mode>('LOGIN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaPendingToken, setMfaPendingToken] = useState('');
  const [otpStep, setOtpStep] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [recipientMasked, setRecipientMasked] = useState('');
  const [expiresIn, setExpiresIn] = useState(300);
  const [otpInitialCooldownSec, setOtpInitialCooldownSec] = useState(
    ADULT_AUTH_RESEND_COOLDOWN_SEC,
  );
  const [resendCooldownSec, setResendCooldownSec] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const generationRef = useRef(0);
  const resendDeadlineMsRef = useRef(0);
  const mfaExpiresAtMsRef = useRef(0);

  function startResendCooldown(seconds = ADULT_AUTH_RESEND_COOLDOWN_SEC) {
    const safeSec = Math.max(0, Math.trunc(seconds));
    setOtpInitialCooldownSec(safeSec);
    resendDeadlineMsRef.current = safeSec > 0 ? Date.now() + safeSec * 1000 : 0;
    setResendCooldownSec(safeSec);
  }

  function clearResendCooldown() {
    resendDeadlineMsRef.current = 0;
    setResendCooldownSec(0);
  }

  useEffect(() => {
    if (!otpStep || resendDeadlineMsRef.current <= 0) return;
    const syncCooldown = () => {
      setResendCooldownSec(computeAdultAuthResendRemainingSec(resendDeadlineMsRef.current));
    };
    const timerId = setInterval(syncCooldown, 1000);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', syncCooldown);
    }
    return () => {
      clearInterval(timerId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', syncCooldown);
      }
    };
  }, [otpStep, resendCooldownSec > 0]);

  useEffect(() => {
    const onPageHide = () => {
      generationRef.current++;
      setBusy(false);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      generationRef.current++;
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  async function post<T>(path: string, body: unknown): Promise<T> {
    return postAuthJson<T>(apiUrl, path, body);
  }

  function dispatchOtpCancel(targetEmail: string, currentMode: Mode, currentMfaToken: string) {
    if (!targetEmail) return Promise.resolve();
    const purpose = resolveAuthOtpPurpose(currentMode);
    if (purpose === 'LOGIN_2FA' && currentMfaToken.length >= 16) {
      return postAuthJson(apiUrl, '/auth/otp/cancel', {
        email: targetEmail,
        purpose,
        mfaToken: currentMfaToken,
      }).catch(() => undefined);
    }
    return requestOtpCancel(apiUrl, {
      email: targetEmail,
      purpose,
    }).catch(() => undefined);
  }

  function switchMode(next: Mode) {
    const cleanEmail = normalizeAdultAuthEmail(email);
    if (otpStep && cleanEmail) {
      void dispatchOtpCancel(cleanEmail, mode, mfaPendingToken);
    }
    clearResendCooldown();
    mfaExpiresAtMsRef.current = 0;
    setMode(next);
    setOtpStep(false);
    setOtpCode('');
    setMfaPendingToken('');
    setError('');
    setNotice('');
  }

  async function resendOtp(): Promise<boolean> {
    const cleanEmail = normalizeAdultAuthEmail(email);
    const liveCooldown = computeAdultAuthResendRemainingSec(resendDeadlineMsRef.current);
    if (busy || !cleanEmail || liveCooldown > 0) {
      if (liveCooldown !== resendCooldownSec) {
        setResendCooldownSec(liveCooldown);
      }
      return false;
    }
    setError('');
    setNotice('');
    const currentGen = ++generationRef.current;
    setBusy(true);
    try {
      const mfaExpiringSoon =
        mode === 'LOGIN' &&
        password.length > 0 &&
        (!mfaPendingToken || mfaExpiresAtMsRef.current - Date.now() < 90_000);
      if (mfaExpiringSoon) {
        const refreshed = await post<{
          status?: 'AUTHENTICATED' | 'MFA_REQUIRED';
          mfaPendingToken?: string;
          recipientMasked?: string;
          expiresAt?: string;
          accessToken?: string;
        }>('/auth/otp/login', { email: cleanEmail, password });
        if (generationRef.current !== currentGen) return false;
        if (refreshed.accessToken) {
          clearResendCooldown();
          mfaExpiresAtMsRef.current = 0;
          setPassword('');
          setOtpCode('');
          setAppSession(refreshed.accessToken, null, true);
          setAdultGateVerified(true);
          onAuthenticated(refreshed.accessToken);
          return true;
        }
        const ttl = computeOtpTtlSeconds(refreshed);
        mfaExpiresAtMsRef.current = Date.now() + ttl * 1000;
        setMfaPendingToken(refreshed.mfaPendingToken ?? '');
        if (refreshed.recipientMasked) setRecipientMasked(refreshed.recipientMasked);
        setExpiresIn(ttl);
        startResendCooldown(ADULT_AUTH_RESEND_COOLDOWN_SEC);
        setOtpCode('');
        setNotice('Đã làm mới phiên xác thực và gửi mã OTP 6 số mới tới email.');
        return true;
      }
      const resent = await requestOtpResend(apiUrl, {
        email: cleanEmail,
        purpose: resolveAuthOtpPurpose(mode),
      });
      if (generationRef.current !== currentGen) return false;
      if (resent.recipientMasked) setRecipientMasked(resent.recipientMasked);
      setExpiresIn(computeOtpTtlSeconds(resent));
      startResendCooldown(ADULT_AUTH_RESEND_COOLDOWN_SEC);
      setOtpCode('');
      setNotice('Đã gửi lại mã OTP 6 số mới tới email. Mã có hiệu lực 5 phút.');
      return true;
    } catch (cause) {
      if (generationRef.current === currentGen) {
        setError(authErrorMessage((cause as Error).message));
      }
      return false;
    } finally {
      if (generationRef.current === currentGen) setBusy(false);
    }
  }

  async function cancelOtp() {
    const targetEmail = normalizeAdultAuthEmail(email);
    const prevMode = mode;
    const prevMfaToken = mfaPendingToken;
    clearResendCooldown();
    mfaExpiresAtMsRef.current = 0;
    setOtpStep(false);
    setOtpCode('');
    setMfaPendingToken('');
    setError('');
    setNotice('');
    if (targetEmail) {
      await dispatchOtpCancel(targetEmail, prevMode, prevMfaToken);
    }
  }

  async function submitCredentials(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setError('');
    setNotice('');
    const cleanEmail = normalizeAdultAuthEmail(email);
    if (!cleanEmail) {
      setError('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }
    if (cleanEmail !== email) {
      setEmail(cleanEmail);
    }
    if (mode === 'REGISTER' && password !== confirmPassword) {
      setError('Hai lần nhập mật khẩu chưa khớp.');
      return;
    }
    const currentGen = ++generationRef.current;
    setBusy(true);
    try {
      if (mode === 'FORGOT') {
        const sent = await post<{
          recipientMasked?: string;
          expiresAt?: string;
          expiresInSeconds?: number;
        }>('/auth/otp/password-reset/request', { email: cleanEmail });
        if (generationRef.current !== currentGen) return;
        setRecipientMasked(sent.recipientMasked ?? cleanEmail);
        setExpiresIn(computeOtpTtlSeconds(sent));
        startResendCooldown(ADULT_AUTH_RESEND_COOLDOWN_SEC);
        setOtpStep(true);
        setOtpCode('');
        setNotice('Đã gửi mã OTP đặt lại mật khẩu 6 số tới email. Mã có hiệu lực 5 phút.');
        return;
      }
      if (mode === 'REGISTER') {
        const sent = await post<{
          status?: 'AUTHENTICATED' | 'OTP_SENT';
          accessToken?: string;
          recipientMasked?: string;
          expiresAt?: string;
          expiresInSeconds?: number;
        }>('/auth/otp/register', { email: cleanEmail, password });
        if (generationRef.current !== currentGen) return;
        if (sent.accessToken) {
          setPassword('');
          setConfirmPassword('');
          setAppSession(sent.accessToken, null, true);
          setAdultGateVerified(true);
          onAuthenticated(sent.accessToken);
          return;
        }
        setRecipientMasked(sent.recipientMasked ?? cleanEmail);
        setExpiresIn(computeOtpTtlSeconds(sent));
        startResendCooldown(ADULT_AUTH_RESEND_COOLDOWN_SEC);
        setOtpStep(true);
        setOtpCode('');
        setNotice('Đã gửi mã 6 số tới email. Mã có hiệu lực 5 phút.');
        return;
      }
      const result = await post<{
        status?: 'AUTHENTICATED' | 'MFA_REQUIRED';
        mfaPendingToken?: string;
        recipientMasked?: string;
        expiresAt?: string;
        accessToken?: string;
      }>('/auth/otp/login', { email: cleanEmail, password });
      if (generationRef.current !== currentGen) return;
      if (result.accessToken) {
        setPassword('');
        setAppSession(result.accessToken, null, true);
        setAdultGateVerified(true);
        onAuthenticated(result.accessToken);
        return;
      }
      const ttl = computeOtpTtlSeconds(result);
      mfaExpiresAtMsRef.current = Date.now() + ttl * 1000;
      setMfaPendingToken(result.mfaPendingToken ?? '');
      setRecipientMasked(result.recipientMasked ?? cleanEmail);
      setExpiresIn(ttl);
      startResendCooldown(ADULT_AUTH_RESEND_COOLDOWN_SEC);
      setOtpStep(true);
      setOtpCode('');
      setNotice('Đã gửi mã đăng nhập 6 số tới email. Mã có hiệu lực 5 phút.');
    } catch (cause) {
      if (generationRef.current !== currentGen) return;
      const errCode = (cause as Error).message;
      if (mode === 'LOGIN' && errCode === 'EMAIL_VERIFICATION_REQUIRED') {
        mfaExpiresAtMsRef.current = 0;
        setMfaPendingToken('');
        setMode('REGISTER');
        setRecipientMasked(cleanEmail);
        setOtpCode('');
        try {
          const resent = await requestOtpResend(apiUrl, {
            email: cleanEmail,
            purpose: 'REGISTER_VERIFY',
          });
          if (generationRef.current !== currentGen) return;
          if (resent.recipientMasked) setRecipientMasked(resent.recipientMasked);
          setExpiresIn(computeOtpTtlSeconds(resent));
          startResendCooldown(ADULT_AUTH_RESEND_COOLDOWN_SEC);
          setOtpStep(true);
          setNotice(
            'Email chưa xác thực. Đã gửi mã OTP 6 số mới tới hộp thư để hoàn tất kích hoạt tài khoản.',
          );
        } catch (resendErr) {
          if (generationRef.current !== currentGen) return;
          const resendCode = (resendErr as Error).message;
          setExpiresIn(300);
          startResendCooldown(
            resendCode === 'OTP_COOLDOWN' ? ADULT_AUTH_RESEND_COOLDOWN_SEC : 0,
          );
          setOtpStep(true);
          setNotice(
            resendCode === 'OTP_COOLDOWN'
              ? 'Email đang chờ xác thực. Vui lòng nhập mã OTP 6 số đã gửi trong hộp thư của bạn.'
              : 'Email chưa xác thực. Vui lòng nhập mã OTP 6 số trong hộp thư hoặc bấm Gửi lại mã OTP.',
          );
        }
        return;
      }
      if ((mode === 'REGISTER' || mode === 'FORGOT') && errCode === 'OTP_COOLDOWN') {
        setRecipientMasked(cleanEmail);
        setExpiresIn(300);
        startResendCooldown(ADULT_AUTH_RESEND_COOLDOWN_SEC);
        setOtpStep(true);
        setOtpCode('');
        setNotice(
          'Mã OTP 6 số vừa gửi trước đó vẫn còn hiệu lực. Vui lòng kiểm tra hộp thư và nhập mã bên dưới.',
        );
        return;
      }
      setError(authErrorMessage(errCode));
    } finally {
      if (generationRef.current === currentGen) setBusy(false);
    }
  }

  async function verify(code: string) {
    if (busy) return;
    if (code.length !== 6) {
      setError('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }
    if (mode === 'FORGOT' && newPassword.trim().length < 12) {
      setError('Vui lòng nhập mật khẩu mới tối thiểu 12 ký tự trước khi xác nhận mã OTP.');
      return;
    }
    const cleanEmail = normalizeAdultAuthEmail(email);
    const currentGen = ++generationRef.current;
    setBusy(true);
    setError('');
    try {
      if (mode === 'FORGOT') {
        await post('/auth/otp/password-reset/confirm', {
          email: cleanEmail,
          code,
          newPassword,
        });
        if (generationRef.current !== currentGen) return;
        clearResendCooldown();
        setNewPassword('');
        setOtpStep(false);
        setOtpCode('');
        setMode('LOGIN');
        setNotice('Đã đặt lại mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.');
        return;
      }
      const verified =
        mode === 'REGISTER'
          ? await post<{ accessToken: string }>('/auth/otp/register/verify', {
              email: cleanEmail,
              code,
            })
          : await post<{ accessToken: string }>('/auth/otp/login/verify', {
              mfaPendingToken,
              code,
            });
      if (generationRef.current !== currentGen) return;
      clearResendCooldown();
      mfaExpiresAtMsRef.current = 0;
      setPassword('');
      setConfirmPassword('');
      setOtpCode('');
      setAppSession(verified.accessToken, null, true);
      setAdultGateVerified(true);
      onAuthenticated(verified.accessToken);
    } catch (cause) {
      if (generationRef.current === currentGen) {
        const errCode = (cause as Error).message;
        if (errCode === 'MFA_TOKEN_INVALID_OR_EXPIRED' || errCode === 'MFA_TOKEN_INVALID') {
          clearResendCooldown();
          mfaExpiresAtMsRef.current = 0;
          setMfaPendingToken('');
          setOtpCode('');
          setOtpStep(false);
        }
        setError(authErrorMessage(errCode));
      }
    } finally {
      if (generationRef.current === currentGen) setBusy(false);
    }
  }

  const confirmMismatch =
    mode === 'REGISTER' && confirmPassword.length > 0 && password !== confirmPassword;

  return (
    <section className="panel auth auth-card" data-testid="home.auth">
      <div
        className="auth-tabs"
        role="tablist"
        aria-label="Chọn đăng nhập, đăng ký hoặc khôi phục mật khẩu"
        onKeyDown={event => {
          const modes: readonly Mode[] = ['LOGIN', 'REGISTER', 'FORGOT'];
          const currentIndex = modes.indexOf(mode);
          let nextIndex = -1;
          if (event.key === 'ArrowRight') {
            nextIndex = (currentIndex + 1) % modes.length;
          } else if (event.key === 'ArrowLeft') {
            nextIndex = (currentIndex - 1 + modes.length) % modes.length;
          } else if (event.key === 'Home') {
            nextIndex = 0;
          } else if (event.key === 'End') {
            nextIndex = modes.length - 1;
          }
          if (nextIndex >= 0) {
            event.preventDefault();
            const nextMode = modes[nextIndex]!;
            switchMode(nextMode);
            const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            tabs[nextIndex]?.focus();
          }
        }}
      >
        <button
          id="home-auth-tab-login"
          type="button"
          role="tab"
          aria-selected={mode === 'LOGIN'}
          aria-controls="home-auth-tabpanel"
          tabIndex={mode === 'LOGIN' ? 0 : -1}
          className={mode === 'LOGIN' ? 'auth-tab active' : 'auth-tab'}
          onClick={() => switchMode('LOGIN')}
          data-testid="home.auth.tab.login"
        >
          Đăng nhập
        </button>
        <button
          id="home-auth-tab-register"
          type="button"
          role="tab"
          aria-selected={mode === 'REGISTER'}
          aria-controls="home-auth-tabpanel"
          tabIndex={mode === 'REGISTER' ? 0 : -1}
          className={mode === 'REGISTER' ? 'auth-tab active' : 'auth-tab'}
          onClick={() => switchMode('REGISTER')}
          data-testid="home.auth.tab.register"
        >
          Tạo tài khoản
        </button>
        <button
          id="home-auth-tab-forgot"
          type="button"
          role="tab"
          aria-selected={mode === 'FORGOT'}
          aria-controls="home-auth-tabpanel"
          tabIndex={mode === 'FORGOT' ? 0 : -1}
          className={mode === 'FORGOT' ? 'auth-tab active' : 'auth-tab'}
          onClick={() => switchMode('FORGOT')}
          data-testid="home.auth.tab.forgot"
        >
          Quên mật khẩu
        </button>
      </div>
      <div
        id="home-auth-tabpanel"
        role="tabpanel"
        aria-labelledby={
          mode === 'LOGIN'
            ? 'home-auth-tab-login'
            : mode === 'REGISTER'
              ? 'home-auth-tab-register'
              : 'home-auth-tab-forgot'
        }
      >
        {(otpStep || mode !== 'LOGIN') && (
          <>
            <h2>
              {otpStep
                ? 'Nhập mã xác thực 6 số'
                : mode === 'REGISTER'
                  ? 'Tạo tài khoản phụ huynh'
                  : 'Khôi phục mật khẩu qua email'}
            </h2>
            <p className="muted">
              {otpStep
                ? 'Mở hộp thư (kể cả mục Thư rác hoặc Quảng cáo) và nhập mã 6 số vừa gửi.'
                : mode === 'FORGOT'
                  ? 'Nhập địa chỉ email đã đăng ký để nhận mã OTP 6 số đặt lại mật khẩu.'
                  : 'Dành cho bố mẹ. Bảo mật bằng mã gửi qua email.'}
            </p>
          </>
        )}
        {notice && (
          <p className="auth-notice" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="error" role="alert" data-testid="home.auth.error">
            {error}
          </p>
        )}
        {!otpStep ? (
          <form onSubmit={submitCredentials}>
            <label>
              Địa chỉ Email
              <input
                name="email"
                type="email"
                required
                value={email}
                onChange={event => setEmail(event.target.value)}
                autoComplete="username"
                placeholder="ban@example.com"
              />
            </label>
            {mode !== 'FORGOT' && (
              <PasswordField
                label={mode === 'REGISTER' ? 'Mật khẩu mới (từ 12 ký tự)' : 'Mật khẩu'}
                name="password"
                value={password}
                onChange={setPassword}
                showPassword={showPassword}
                onToggleShowPassword={() => setShowPassword(prev => !prev)}
                minLength={mode === 'REGISTER' ? 12 : 8}
                autoComplete={mode === 'REGISTER' ? 'new-password' : 'current-password'}
                placeholder={
                  mode === 'REGISTER'
                    ? 'Tối thiểu 12 ký tự, gồm chữ và số'
                    : 'Nhập mật khẩu của bạn'
                }
              />
            )}
            {mode === 'REGISTER' && (
              <>
                <PasswordStrengthMeter password={password} />
                <label>
                  Nhập lại mật khẩu
                  <input
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={event => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    placeholder="Nhập lại đúng mật khẩu ở trên"
                    aria-invalid={confirmMismatch}
                  />
                  {confirmPassword.length > 0 && (
                    <small className={confirmMismatch ? 'field-hint invalid' : 'field-hint valid'}>
                      {confirmMismatch ? 'Hai mật khẩu chưa khớp.' : 'Mật khẩu xác nhận đã khớp.'}
                    </small>
                  )}
                </label>
              </>
            )}
            <button
              type="submit"
              className="auth-submit"
              disabled={busy || confirmMismatch}
              title={confirmMismatch ? 'Hai mật khẩu nhập vào chưa khớp nhau' : undefined}
              data-testid="home.auth.submit"
            >
              {busy
                ? 'Đang gửi…'
                : mode === 'REGISTER'
                  ? 'Gửi mã xác thực đăng ký'
                  : mode === 'FORGOT'
                    ? 'Gửi mã OTP khôi phục'
                    : 'Đăng nhập'}
            </button>
          </form>
        ) : (
          <>
            {mode === 'FORGOT' && (
              <div className="auth-reset-password-block">
                <PasswordField
                  label="Mật khẩu mới (tối thiểu 12 ký tự)"
                  name="newPassword"
                  value={newPassword}
                  onChange={setNewPassword}
                  showPassword={showPassword}
                  onToggleShowPassword={() => setShowPassword(prev => !prev)}
                  minLength={12}
                  autoComplete="new-password"
                  placeholder="Nhập mật khẩu mới từ 12 ký tự"
                />
                <PasswordStrengthMeter password={newPassword} />
              </div>
            )}
            <OtpCodeInput
              value={otpCode}
              onChange={setOtpCode}
              onSubmit={code => void verify(code)}
              onResend={() => resendOtp()}
              onCancel={() => void cancelOtp()}
              expiresInSeconds={expiresIn}
              resendCooldownSeconds={otpInitialCooldownSec}
              disabled={busy}
              recipientMasked={recipientMasked}
              autoSubmit={mode !== 'FORGOT' || newPassword.trim().length >= 12}
            />
            <p
              className="muted"
              data-testid="adult-auth.resend-cooldown"
              data-cooldown-sec={resendCooldownSec}
            >
              {formatAdultAuthResendCooldownVi(resendCooldownSec)}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

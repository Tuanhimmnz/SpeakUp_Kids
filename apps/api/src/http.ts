import { ArgumentsHost, Body, Catch, Controller, Delete, ExceptionFilter, Get, HttpException, Inject, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { ZodError, z } from 'zod';
import { AssignmentInput, AttemptInput, AttemptQuery, ChildInput, ConsentInput, ErrorResponse, PracticePlanInput, RecommendationQuery, RegisterInput, ReportQuery, ReviewInput, SessionInput, TokenPairInput } from '@speakup/contracts';
import { Platform } from './platform.js';
import { ApiError } from './errors.js';
import { redactSensitiveLogText } from './log-scanner.js';
import { authenticateClaims } from './security.js';

export type ApiRequest = Request & { correlationId: string };

export const REFRESH_COOKIE_NAME = 'speakup_rt';
export const COOKIE_REFRESH_RESTORE_SENTINEL = 'cookie-session-restore-token';
export const COOKIE_REFRESH_LOGOUT_SENTINEL = 'cookie-session-logout-token';
const REFRESH_COOKIE_MAX_AGE_SECONDS = 7 * 86_400;

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    if (key !== name) continue;
    const rawVal = trimmed.slice(eqIdx + 1).trim();
    if (!rawVal) return null;
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }
  return null;
}

function isSecureCookieRequest(request?: ApiRequest): boolean {
  if (request?.secure === true) return true;
  const xfProto = request?.headers?.['x-forwarded-proto'];
  const firstProto = (Array.isArray(xfProto) ? xfProto[0] : xfProto)?.split(',')[0]?.trim().toLowerCase();
  if (firstProto === 'https') return true;
  const appEnv = (process.env.APP_ENV ?? '').trim().toLowerCase();
  if (appEnv === 'production') return true;
  if (appEnv === 'demo' && (process.env.WEB_ORIGIN ?? '').trim().toLowerCase().startsWith('https://')) {
    return true;
  }
  return false;
}

function resolveExpressResponse(request?: ApiRequest, explicitResponse?: Response): Response | undefined {
  return explicitResponse ?? (request as (ApiRequest & { res?: Response }) | undefined)?.res;
}

function setRefreshCookie(
  request: ApiRequest | undefined,
  explicitResponse: Response | undefined,
  refreshToken: string,
): void {
  const res = resolveExpressResponse(request, explicitResponse);
  if (!res || typeof res.setHeader !== 'function') return;
  const secureAttr = isSecureCookieRequest(request) ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}; HttpOnly; Path=/v1/auth; Max-Age=${REFRESH_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureAttr}`,
  );
}

function clearRefreshCookie(request: ApiRequest | undefined, explicitResponse: Response | undefined): void {
  const res = resolveExpressResponse(request, explicitResponse);
  if (!res || typeof res.setHeader !== 'function') return;
  const secureAttr = isSecureCookieRequest(request) ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=; HttpOnly; Path=/v1/auth; Max-Age=0; SameSite=Lax${secureAttr}`,
  );
}

/** Trên VPS demo đặt LEGACY_PASSWORD_AUTH=false: đăng ký/đăng nhập bắt buộc qua /auth/otp/* (D-21…D-23). */
export function assertLegacyPasswordAuthEnabled(env: NodeJS.ProcessEnv = process.env) {
  if (env.LEGACY_PASSWORD_AUTH === 'false') throw new ApiError('OTP_REQUIRED', 403);
}

@Catch()
export class SafeErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<ApiRequest>();
    const response = http.getResponse<Response>();
    if (response.headersSent) return;
    const errObj =
      error && typeof error === 'object'
        ? (error as {
            type?: unknown;
            status?: unknown;
            statusCode?: unknown;
            name?: unknown;
            code?: unknown;
          })
        : null;
    const errType = typeof errObj?.type === 'string' ? errObj.type : '';
    const rawPrismaCode =
      typeof errObj?.code === 'string' && /^P\d{4}$/.test(errObj.code) ? errObj.code : null;
    const rawParserStatus =
      typeof errObj?.status === 'number'
        ? errObj.status
        : typeof errObj?.statusCode === 'number'
          ? errObj.statusCode
          : null;
    const tooLarge = errType === 'entity.too.large' || rawParserStatus === 413;
    const badCharsetOrEncoding = errType === 'charset.unsupported' || errType === 'encoding.unsupported' || rawParserStatus === 415;
    const badJsonBody = errType === 'entity.parse.failed' || rawParserStatus === 400;
    const prismaMappedStatus =
      rawPrismaCode === 'P2025'
        ? 404
        : rawPrismaCode === 'P2002' || rawPrismaCode === 'P2003'
          ? 409
          : rawPrismaCode === 'P2028' || rawPrismaCode === 'P2034'
            ? 503
            : null;
    const status =
      error instanceof ApiError
        ? error.status
        : error instanceof ZodError || badJsonBody
          ? 400
          : badCharsetOrEncoding
            ? 415
            : error instanceof HttpException
              ? error.getStatus()
              : tooLarge
                ? 413
                : (prismaMappedStatus ?? 500);
    const code =
      error instanceof ApiError
        ? error.code
        : error instanceof ZodError || status === 400
          ? 'INVALID_INPUT'
          : status === 415
            ? 'UNSUPPORTED_MEDIA'
            : status === 413
              ? 'PAYLOAD_TOO_LARGE'
              : error instanceof HttpException
                ? status === 404
                  ? 'NOT_FOUND'
                  : 'HTTP_ERROR'
                : rawPrismaCode === 'P2025'
                  ? 'NOT_FOUND'
                  : rawPrismaCode === 'P2002' || rawPrismaCode === 'P2003'
                    ? 'CONFLICT'
                    : rawPrismaCode === 'P2028' || rawPrismaCode === 'P2034'
                      ? 'QUEUE_BUSY'
                      : 'INTERNAL_ERROR';
    const correlationId = request.correlationId ?? randomUUID();
    if (status === 500) {
      const safeName = typeof errObj?.name === 'string' ? errObj.name : 'UnhandledError';
      console.error(
        redactSensitiveLogText(
          JSON.stringify({
            event: 'api.unhandled_500',
            errorName: safeName,
            ...(rawPrismaCode ? { prismaCode: rawPrismaCode } : {}),
            correlationId,
          }),
        ),
      );
    }
    const reasonCode =
      error instanceof ApiError
        ? (error.reasonCode ?? undefined)
        : rawPrismaCode === 'P2028' || rawPrismaCode === 'P2034'
          ? 'DATABASE_BUSY'
          : undefined;
    response.status(status).json(
      ErrorResponse.parse({
        code,
        message: code,
        ...(reasonCode ? { reasonCode } : {}),
        correlationId,
      }),
    );
  }
}

@Controller()
export class ApiController {
  constructor(@Inject(Platform) private readonly platform: Platform) {}

  private async user(request: ApiRequest): Promise<string> {
    const claims = this.claims(request);
    return this.platform.verifyAuthenticatedActor(claims.userId, claims.tokenVersion);
  }
  private claims(request: ApiRequest) {
    return authenticateClaims(request.headers.authorization, this.platform.jwtSecret);
  }
  private id(value: string) { return z.string().uuid().parse(value); }

  @Get('health')
  health() {
    return { status: 'ok', schemaVersion: 1 };
  }

  @Post('auth/register')
  register(@Body() body: unknown) {
    assertLegacyPasswordAuthEnabled();
    const input = RegisterInput.parse(body);
    return this.platform.register(input.email, input.password);
  }

  @Post('auth/login')
  login(@Req() request: ApiRequest, @Body() body: unknown) {
    assertLegacyPasswordAuthEnabled();
    const input = RegisterInput.parse(body);
    return this.platform.login(input.email, input.password, request.ip ?? '127.0.0.1');
  }

  @Post('auth/token')
  async tokenPair(
    @Req() request: ApiRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response?: Response,
  ) {
    assertLegacyPasswordAuthEnabled();
    const parsed = TokenPairInput.parse(body);
    const result = await this.platform.issueTokenPair(
      parsed.email,
      parsed.password,
      parsed.deviceLabel,
      parsed.totpCode,
      request.ip ?? '127.0.0.1',
    );
    setRefreshCookie(request, response, result.refreshToken);
    return result;
  }

  @Post('auth/refresh')
  async refreshToken(
    @Body() body: unknown,
    @Req() request?: ApiRequest,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const res = resolveExpressResponse(request, response);
    const bodyObj =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : null;
    const rawRefreshToken =
      typeof bodyObj?.refreshToken === 'string' ? bodyObj.refreshToken : null;
    const cookieRefreshToken = parseCookieValue(request?.headers?.cookie, REFRESH_COOKIE_NAME);

    if (rawRefreshToken === COOKIE_REFRESH_LOGOUT_SENTINEL) {
      if (cookieRefreshToken) {
        await this.platform.revokeRefreshCookieSession(cookieRefreshToken);
      }
      clearRefreshCookie(request, response);
      if (res && typeof res.status === 'function') {
        res.status(204);
      }
      return undefined;
    }

    if (rawRefreshToken === COOKIE_REFRESH_RESTORE_SENTINEL) {
      if (!cookieRefreshToken) {
        if (res && typeof res.status === 'function') {
          res.status(204);
        }
        return undefined;
      }
      try {
        const rotated = await this.platform.rotateRefreshToken({
          ...bodyObj,
          refreshToken: cookieRefreshToken,
        });
        setRefreshCookie(request, response, rotated.refreshToken);
        return rotated;
      } catch (err) {
        if (
          (err instanceof ApiError && [401, 403, 423].includes(err.status)) ||
          err instanceof ZodError
        ) {
          clearRefreshCookie(request, response);
          if (res && typeof res.status === 'function') {
            res.status(204);
            return undefined;
          }
        }
        throw err;
      }
    }

    try {
      const effectivePayload =
        !rawRefreshToken && cookieRefreshToken
          ? { ...(bodyObj ?? {}), refreshToken: cookieRefreshToken }
          : body;
      const rotated = await this.platform.rotateRefreshToken(effectivePayload);
      setRefreshCookie(request, response, rotated.refreshToken);
      return rotated;
    } catch (err) {
      if (err instanceof ApiError && [401, 403, 423].includes(err.status)) {
        clearRefreshCookie(request, response);
      }
      throw err;
    }
  }

  @Get('auth/devices')
  async devices(@Req() request: ApiRequest) {
    return this.platform.listDevices(await this.user(request));
  }

  @Delete('auth/devices')
  async revokeAllDevices(
    @Req() request: ApiRequest,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const result = await this.platform.revokeDevices(await this.user(request));
    clearRefreshCookie(request, response);
    return result;
  }

  @Delete('auth/devices/:id')
  async revokeDevice(
    @Req() request: ApiRequest,
    @Param('id') id: string,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const result = await this.platform.revokeDevices(await this.user(request), this.id(id));
    clearRefreshCookie(request, response);
    return result;
  }

  @Put('auth/password')
  async changePassword(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.changePassword(await this.user(request), body);
  }

  @Post('auth/password/change')
  async changePasswordPost(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.changePassword(await this.user(request), body);
  }

  @Post('auth/password-reset/issue')
  async issuePasswordReset(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.issuePasswordResetCode(await this.user(request), body);
  }

  @Post('auth/password-reset/redeem')
  redeemPasswordReset(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.redeemPasswordResetCode(body, request?.ip ?? '127.0.0.1');
  }

  @Post('auth/invitations')
  async createInvitation(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.createInvitation(await this.user(request), body);
  }

  @Post('auth/invitations/accept')
  async acceptInvitation(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.acceptInvitation(await this.user(request), body);
  }

  @Post('auth/totp/setup')
  async setupTotp(@Req() request: ApiRequest) {
    return this.platform.setupTotp(await this.user(request));
  }

  @Post('auth/totp/enable')
  async enableTotp(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.enableTotp(await this.user(request), body);
  }

  @Post('auth/otp/register')
  async otpRegister(
    @Req() request: ApiRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const result = await this.platform.otpRegister(body, request.ip ?? '127.0.0.1');
    if ('refreshToken' in result && typeof result.refreshToken === 'string') {
      setRefreshCookie(request, response, result.refreshToken);
    }
    return result;
  }

  @Post('auth/otp/register/verify')
  async otpVerifyRegister(
    @Req() request: ApiRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const result = await this.platform.otpVerifyRegister(body, request?.ip ?? '127.0.0.1');
    if ('refreshToken' in result && typeof result.refreshToken === 'string') {
      setRefreshCookie(request, response, result.refreshToken);
    }
    return result;
  }

  @Post('auth/otp/login')
  async otpLogin(
    @Req() request: ApiRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const result = await this.platform.otpLogin(body, request.ip ?? '127.0.0.1');
    if ('refreshToken' in result && typeof result.refreshToken === 'string') {
      setRefreshCookie(request, response, result.refreshToken);
    }
    return result;
  }

  @Post('auth/otp/login/verify')
  async otpVerifyLogin(
    @Req() request: ApiRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const result = await this.platform.otpVerifyLogin(body, request?.ip ?? '127.0.0.1');
    if ('refreshToken' in result && typeof result.refreshToken === 'string') {
      setRefreshCookie(request, response, result.refreshToken);
    }
    return result;
  }

  @Post('auth/otp/password-reset/request')
  otpRequestPasswordReset(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.otpRequestPasswordReset(body, request.ip ?? '127.0.0.1');
  }

  @Post('auth/otp/password-reset/confirm')
  otpConfirmPasswordReset(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.otpConfirmPasswordReset(body, request?.ip ?? '127.0.0.1');
  }

  @Post('auth/otp/email-change/request')
  async otpRequestEmailChange(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.otpRequestEmailChange(await this.user(request), body, request.ip ?? '127.0.0.1');
  }

  @Post('auth/otp/email-change/confirm')
  async otpConfirmEmailChange(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.otpConfirmEmailChange(
      await this.user(request),
      body,
      request?.ip ?? '127.0.0.1',
    );
  }

  @Post('auth/otp/resend')
  otpResend(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.otpResend(body, request.ip ?? '127.0.0.1');
  }

  @Post('auth/otp/cancel')
  async otpCancel(@Req() request: ApiRequest, @Body() body: unknown) {
    const actorUserId = request.headers.authorization ? await this.user(request) : undefined;
    return this.platform.otpCancel(body, actorUserId);
  }

  @Put('auth/otp/2fa')
  async otpToggle2fa(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.otpToggle2fa(await this.user(request), body);
  }

  @Post('children')
  async child(@Req() request: ApiRequest, @Body() body: unknown) {
    const userId = await this.user(request);
    const input = ChildInput.parse(body);
    return this.platform.createChild(userId, input.nickname, input.ageBand, {
      currentStage: input.currentStage,
      focusPhonemePairs: input.focusPhonemePairs,
      dialectMode: input.dialectMode,
      learnerProfile: input.learnerProfile,
      dailyGoalMinutes: input.dailyGoalMinutes,
    });
  }

  @Put('children/:id/profile')
  async updateChildProfile(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.updateOwnedChildProfile(this.id(id), await this.user(request), body);
  }

  @Get('children')
  async children(@Req() request: ApiRequest) {
    return this.platform.children(await this.user(request));
  }

  @Get('me')
  async userProfile(@Req() request: ApiRequest) {
    const claims = this.claims(request);
    await this.platform.verifyAuthenticatedActor(claims.userId, claims.tokenVersion);
    return this.platform.user(claims.userId, claims.tokenVersion);
  }

  @Delete('me')
  async deleteAccount(
    @Req() request: ApiRequest,
    @Res({ passthrough: true }) response?: Response,
  ) {
    const result = await this.platform.deleteAccount(await this.user(request));
    clearRefreshCookie(request, response);
    return result;
  }

  @Get('children/:id/plan')
  async practicePlan(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.practicePlan(this.id(id), await this.user(request));
  }

  @Put('children/:id/plan/revisions/:revision')
  async updatePracticePlan(@Req() request: ApiRequest, @Param('id') id: string, @Param('revision') revision: string, @Body() body: unknown) {
    const userId = await this.user(request);
    const input = PracticePlanInput.parse(body);
    return this.platform.practicePlan(this.id(id), userId, { ...input, revision: z.coerce.number().int().min(1).max(100).parse(revision) });
  }

  @Get('children/:id/schedule')
  async schedule(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.childSchedule(this.id(id), await this.user(request));
  }

  @Put('children/:id/schedule')
  async updateSchedule(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.childSchedule(this.id(id), await this.user(request), body);
  }

  @Put('children/:id/assent')
  async assent(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.childAssent(this.id(id), await this.user(request), body);
  }

  @Get('children/:id/stickers')
  async stickers(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.childStickers(this.id(id), await this.user(request));
  }

  @Get('children/:id/game-content')
  async gameContent(@Req() request: ApiRequest, @Param('id') id: string, @Query() query: unknown) {
    return this.platform.gameContent(this.id(id), await this.user(request), query);
  }

  @Post('children/:id/game-voice-turn')
  async gameVoiceTurn(@Req() request: ApiRequest, @Param('id') id: string, @Query() query: unknown) {
    const userId = await this.user(request);
    if (!Buffer.isBuffer(request.body)) throw new ApiError('UNSUPPORTED_MEDIA', 415);
    return this.platform.evaluateGameVoiceTurn(
      this.id(id),
      userId,
      request.body,
      String(request.headers['content-type'] ?? ''),
      query,
      request.correlationId,
    );
  }

  @Post('children/:id/game-sessions')
  async recordGameSession(@Req() request: ApiRequest, @Res() response: Response, @Param('id') id: string, @Body() body: unknown) {
    const result = await this.platform.recordGameSession(this.id(id), await this.user(request), body);
    response.status(result.created ? 201 : 200).json(result.session);
  }

  @Get('children/:id/game-summary')
  async gameSummary(@Req() request: ApiRequest, @Param('id') id: string, @Query() query: unknown) {
    return this.platform.gameSummary(this.id(id), await this.user(request), query);
  }

  @Get('children/:id/daily-path')
  async dailyPath(@Req() request: ApiRequest, @Param('id') id: string, @Query() query?: unknown) {
    const parsedQuery = z
      .object({
        unitId: z.preprocess(
          v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
          z.string().trim().min(1).max(80).optional(),
        ),
      })
      .passthrough()
      .parse(query ?? {});
    return this.platform.dailyPath(this.id(id), await this.user(request), undefined, parsedQuery.unitId);
  }

  @Post('children/:id/daily-turn')
  async completeDailyTurn(
    @Req() request: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.platform.completeDailyTurn(this.id(id), await this.user(request), body);
  }

  @Get('children/:id/review-queue')
  async reviewQueue(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.reviewQueue(this.id(id), await this.user(request));
  }

  @Post('children/:id/pronunciation-score')
  async pronunciationScore(
    @Req() request: ApiRequest,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    const userId = await this.user(request);
    if (!Buffer.isBuffer(request.body)) throw new ApiError('UNSUPPORTED_MEDIA', 415);
    return this.platform.pronunciationScore(
      this.id(id),
      userId,
      request.body,
      String(request.headers['content-type'] ?? ''),
      query,
      request.correlationId,
    );
  }

  @Post('children/:id/pronunciation-quick')
  async pronunciationQuick(
    @Req() request: ApiRequest,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    const userId = await this.user(request);
    if (!Buffer.isBuffer(request.body)) throw new ApiError('UNSUPPORTED_MEDIA', 415);
    return this.platform.pronunciationQuick(
      this.id(id),
      userId,
      request.body,
      String(request.headers['content-type'] ?? ''),
      query,
      request.correlationId,
    );
  }

  @Get('children/:id/export')
  async exportChild(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.guardianExport(this.id(id), await this.user(request));
  }

  @Get('children/:id/recommendations')
  async recommendations(@Req() request: ApiRequest, @Param('id') id: string, @Query() query: unknown) {
    const userId = await this.user(request);
    return this.platform.recommendations(this.id(id), userId, RecommendationQuery.parse(query));
  }

  @Get('children/:id/assignments')
  async assignments(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.assignments(this.id(id), await this.user(request));
  }

  @Put('children/:id/assignments/:specialistId')
  async assignment(@Req() request: ApiRequest, @Param('id') id: string, @Param('specialistId') specialistId: string, @Body() body: unknown) {
    const userId = await this.user(request);
    const input = AssignmentInput.parse(body);
    return this.platform.assignments(this.id(id), userId, { specialistId: this.id(specialistId), active: input.active });
  }

  @Put('children/:id/consent')
  async consent(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    const userId = await this.user(request);
    const input = ConsentInput.parse(body);
    return this.platform.consent(this.id(id), userId, input.granted, input.version);
  }

  @Delete('children/:id')
  async deleteChild(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.consent(this.id(id), await this.user(request), false, 'audio-practice-v1', true);
  }

  @Get('exercises')
  async exercises(@Req() request: ApiRequest, @Query() query: unknown) {
    const userId = request.headers.authorization ? await this.user(request) : null;
    return this.platform.queryExercises(userId, query);
  }

  @Get('admin/exercises')
  async adminExercises(@Req() request: ApiRequest) {
    return this.platform.adminExercises(await this.user(request));
  }

  @Post('admin/exercises')
  async createAdminExercise(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.saveAdminExercise(await this.user(request), body);
  }

  @Put('admin/exercises/:id')
  async updateAdminExercise(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.saveAdminExercise(await this.user(request), body, this.id(id));
  }

  @Put('admin/exercises/:id/status')
  async updateAdminExerciseStatus(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.setAdminExerciseStatus(await this.user(request), this.id(id), body);
  }

  @Post('admin/exercises/bulk-status')
  async bulkUpdateAdminExerciseStatus(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.bulkSetAdminExerciseStatus(await this.user(request), body);
  }

  @Get('admin/overview')
  async adminOverview(@Req() request: ApiRequest) {
    return this.platform.adminOverview(await this.user(request));
  }

  @Get('admin/users')
  async adminUsers(@Req() request: ApiRequest) {
    return this.platform.adminUsers(await this.user(request));
  }

  @Post('admin/users')
  async adminCreateUser(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.adminCreateUser(await this.user(request), body);
  }

  @Put('admin/users/:id')
  async adminUpdateUser(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.adminUpdateUser(await this.user(request), this.id(id), body);
  }

  @Get('admin/children')
  async adminChildren(@Req() request: ApiRequest, @Query() query: unknown) {
    return this.platform.adminListChildren(await this.user(request), query);
  }

  @Post('admin/children')
  async adminCreateChild(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.adminCreateChild(await this.user(request), body);
  }

  @Get('admin/children/:id')
  async adminChildDetail(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.adminChildDetail360(await this.user(request), this.id(id));
  }

  @Put('admin/children/:id')
  async adminUpdateChild(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.adminUpdateChild(await this.user(request), this.id(id), body);
  }

  @Delete('admin/children/:id')
  async adminDeleteChild(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.adminDeleteChild(await this.user(request), this.id(id));
  }

  @Put('admin/children/:id/plan')
  async adminSaveChildPlan(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.adminSaveChildPlan(await this.user(request), this.id(id), body);
  }

  @Get('admin/children/:id/attempts/:attemptId/audio')
  async adminStreamChildAttemptAudio(
    @Req() request: ApiRequest,
    @Res() response: Response,
    @Param('id') id: string,
    @Param('attemptId') attemptId: string,
  ) {
    const stream = await this.platform.adminStreamAttemptAudio(
      await this.user(request),
      this.id(id),
      this.id(attemptId),
    );
    response.setHeader('Content-Type', stream.mimeType);
    response.setHeader('Content-Length', String(stream.byteSize));
    response.setHeader('Cache-Control', 'no-store, private, max-age=0');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.status(200).send(stream.bytes);
  }

  @Get('admin/audit-events')
  async systemAuditEvents(@Req() request: ApiRequest) {
    return this.platform.systemAuditEvents(await this.user(request));
  }

  @Get('admin/ops-metrics')
  async opsMetrics(@Req() request: ApiRequest) {
    return this.platform.opsMetrics(await this.user(request));
  }

  @Get('admin/email-logs')
  async adminEmailLogs(@Req() request: ApiRequest, @Query() query: unknown) {
    return this.platform.adminEmailLogs(await this.user(request), query);
  }

  @Get('admin/content-review/queue')
  async contentReviewQueue(@Req() request: ApiRequest, @Query() query: unknown) {
    return this.platform.contentReviewQueue(await this.user(request), query);
  }

  @Put('admin/content-review/items/:id')
  async reviewContentItem(@Req() request: ApiRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.platform.reviewContentItem(await this.user(request), this.id(id), body);
  }

  @Get('admin/content-review/sample-batches')
  async contentSampleBatches(@Req() request: ApiRequest) {
    return this.platform.contentSampleBatches(await this.user(request));
  }

  @Put('admin/content-review/sample-batches/:batchKey')
  async gradeContentSampleBatch(@Req() request: ApiRequest, @Param('batchKey') rawBatchKey: string, @Body() body: unknown) {
    const userId = await this.user(request);
    const batchKey = z.string().trim().min(1).max(80).parse(rawBatchKey);
    return this.platform.gradeContentSampleBatch(userId, batchKey, body);
  }

  @Post('admin/voice-samples')
  async createVoiceSample(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.adminCreateVoiceSample(await this.user(request), body);
  }

  @Get('admin/voice-samples/export')
  async exportVoiceSamples(@Req() request: ApiRequest) {
    return this.platform.adminExportVoiceSamplesManifest(await this.user(request));
  }

  @Get('admin/voice-samples')
  async listVoiceSamples(@Req() request: ApiRequest) {
    return this.platform.adminListVoiceSamples(await this.user(request));
  }

  @Put('admin/voice-samples/:id/audio')
  async uploadVoiceSampleAudio(@Req() request: ApiRequest, @Param('id') id: string) {
    const userId = await this.user(request);
    if (!Buffer.isBuffer(request.body)) throw new ApiError('UNSUPPORTED_MEDIA', 415);
    return this.platform.adminUploadVoiceSampleAudio(
      userId,
      this.id(id),
      request.body,
      String(request.headers['content-type'] ?? ''),
    );
  }

  @Post('ai/content-draft')
  async aiContentDraft(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.aiContentDraft(await this.user(request), body);
  }

  @Post('ai/weekly-summary')
  async aiWeeklySummary(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.aiWeeklySummary(await this.user(request), body);
  }

  @Post('ai/help')
  async aiHelp(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.aiHelp(await this.user(request), body);
  }

  @Post('ai/filter-suggest')
  async aiFilterSuggest(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.aiFilterSuggest(await this.user(request), body);
  }

  @Post('ai/mascot-lines')
  async aiMascotLines(@Req() request: ApiRequest, @Body() body: unknown) {
    return this.platform.aiMascotLines(await this.user(request), body);
  }

  @Post('sessions')
  async session(@Req() request: ApiRequest, @Body() body: unknown) {
    const userId = await this.user(request);
    const input = SessionInput.parse(body);
    return this.platform.createSession(input.childId, input.exerciseId, userId);
  }

  @Get('sessions/:id')
  async readSession(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.session(this.id(id), await this.user(request));
  }

  @Put('sessions/:id/completion')
  async completeSession(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.session(this.id(id), await this.user(request), 'COMPLETED');
  }

  @Put('sessions/:id/cancellation')
  async cancelSession(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.session(this.id(id), await this.user(request), 'CANCELLED');
  }

  @Post('attempts')
  async attempt(@Req() request: ApiRequest, @Body() body: unknown) {
    const userId = await this.user(request);
    const input = AttemptInput.parse(body);
    const key = z.string().uuid().parse(request.headers['idempotency-key']);
    return this.platform.createAttempt(input.sessionId, key, request.correlationId, userId);
  }

  @Put('attempts/:id/audio')
  async upload(@Req() request: ApiRequest, @Param('id') id: string, @Query() query: unknown) {
    const userId = await this.user(request);
    const parsedQuery = AttemptQuery.parse(query ?? {});
    if (!Buffer.isBuffer(request.body)) throw new ApiError('UNSUPPORTED_MEDIA', 415);
    return this.platform.upload(this.id(id), userId, request.body, request.headers['content-type'] ?? '', parsedQuery.view);
  }

  @Get('attempts/:id/audio')
  async streamAudio(@Req() request: ApiRequest, @Res() response: Response, @Param('id') id: string) {
    const stream = await this.platform.streamAttemptAudio(this.id(id), await this.user(request));
    response.setHeader('Content-Type', stream.mimeType);
    response.setHeader('Content-Length', String(stream.byteSize));
    response.setHeader('Cache-Control', 'no-store, private, max-age=0');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.status(200).send(stream.bytes);
  }

  @Get('attempts/:id')
  async result(@Req() request: ApiRequest, @Param('id') id: string, @Query() query: unknown) {
    const userId = await this.user(request);
    const parsedQuery = AttemptQuery.parse(query ?? {});
    return this.platform.getAttempt(this.id(id), userId, parsedQuery.view);
  }

  @Get('children/:id/progress')
  async progress(@Req() request: ApiRequest, @Param('id') id: string, @Query() query: unknown) {
    const userId = await this.user(request);
    const parsedQuery = AttemptQuery.parse(query ?? {});
    return this.platform.legacyProgress(this.id(id), userId, parsedQuery.view);
  }

  @Get('children/:id/report')
  async report(@Req() request: ApiRequest, @Param('id') id: string, @Query() query: unknown) {
    const userId = await this.user(request);
    return this.platform.progressReport(this.id(id), userId, ReportQuery.parse(query));
  }

  @Get('attempts/:id/reviews')
  async reviews(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.platform.reviews(this.id(id), await this.user(request));
  }

  @Put('attempts/:id/reviews/:revision')
  async review(@Req() request: ApiRequest, @Param('id') id: string, @Param('revision') revision: string, @Body() body: unknown) {
    const userId = await this.user(request);
    const input = ReviewInput.parse(body);
    return this.platform.reviews(this.id(id), userId, { ...input, revision: z.coerce.number().int().min(1).max(100).parse(revision) });
  }

}

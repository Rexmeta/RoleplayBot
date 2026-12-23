import { sessionUser, sessionName, identityConfig, localAllowed, digest } from "./services/enterprise/identity";
import { pool } from "./storage/db";
import { isPlayRequestAllowed } from "./services/agentPlayScope";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Express, RequestHandler } from "express";
import { storage } from "./storage";
import { z } from "zod";
import { redis, redisAvailable } from "./redisClient";
import { integrationApplicationSchema, createIntegrationApplication } from "./services/integrationApplication";

/**
 * Detect whether an error originates from the database layer (pg / network).
 * These are transient failures that should be surfaced as HTTP 503 so
 * Cloud Run and clients can retry.
 */
function isDatabaseError(error: any): boolean {
  const msg: string = error?.message || '';
  const code: string = error?.code || '';

  // node-postgres error codes (e.g. ECONNREFUSED, ECONNRESET, ETIMEDOUT)
  if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN'].includes(code)) {
    return true;
  }

  // Connection timeout from pg Pool
  if (msg.includes('timeout') && (msg.includes('connect') || msg.includes('pool') || msg.includes('acquiring'))) {
    return true;
  }

  // Generic connection-related messages from pg
  if (msg.includes('ECONNREFUSED') || msg.includes('ECONNRESET') || msg.includes('ETIMEDOUT')) {
    return true;
  }

  // pg "Connection terminated" (server closed the connection)
  if (msg.includes('Connection terminated') || msg.includes('connection terminated')) {
    return true;
  }

  // Pool ended while a query was running
  if (msg.includes('Cannot use a pool after calling end')) {
    return true;
  }

  return false;
}

// JWT_SECRET - read at module load time but only enforce at first use.
// This prevents the server from crashing before it can open the port.
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error("WARNING: JWT_SECRET environment variable is not set. Auth will fail at request time.");
}

function getJwtSecret(): string {
  if (!JWT_SECRET) {
    throw new Error("JWT_SECRET environment variable is required but not set.");
  }
  return JWT_SECRET;
}
const JWT_EXPIRES_IN = "7d"; // 7일

// Rate Limiting 설정
const RATE_LIMIT_WINDOW_SEC = 5 * 60; // 5분 (초 단위)
const MAX_LOGIN_ATTEMPTS = 5;

// 인메모리 폴백 (Redis 미연결 시)
const loginAttemptsFallback = new Map<string, { count: number; firstAttempt: number }>();

async function checkRateLimit(identifier: string): Promise<{ allowed: boolean; remainingTime?: number }> {
  const key = `rl:login:${identifier}`;

  if (redisAvailable && redis) {
    try {
      const count = await redis.get(key);
      if (!count) return { allowed: true };
      const ttl = await redis.ttl(key);
      if (parseInt(count) >= MAX_LOGIN_ATTEMPTS) {
        return { allowed: false, remainingTime: ttl > 0 ? ttl : 1 };
      }
      return { allowed: true };
    } catch {
      // Redis 오류 시 인메모리 폴백
    }
  }

  // 인메모리 폴백
  const now = Date.now();
  const attempts = loginAttemptsFallback.get(identifier);
  if (!attempts) return { allowed: true };
  if (now - attempts.firstAttempt > RATE_LIMIT_WINDOW_SEC * 1000) {
    loginAttemptsFallback.delete(identifier);
    return { allowed: true };
  }
  if (attempts.count >= MAX_LOGIN_ATTEMPTS) {
    const remainingTime = Math.ceil((RATE_LIMIT_WINDOW_SEC * 1000 - (now - attempts.firstAttempt)) / 1000);
    return { allowed: false, remainingTime };
  }
  return { allowed: true };
}

async function recordLoginAttempt(identifier: string): Promise<void> {
  const key = `rl:login:${identifier}`;

  if (redisAvailable && redis) {
    try {
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, RATE_LIMIT_WINDOW_SEC);
      }
      return;
    } catch {
      // Redis 오류 시 인메모리 폴백
    }
  }

  // 인메모리 폴백
  const now = Date.now();
  const attempts = loginAttemptsFallback.get(identifier);
  if (!attempts || now - attempts.firstAttempt > RATE_LIMIT_WINDOW_SEC * 1000) {
    loginAttemptsFallback.set(identifier, { count: 1, firstAttempt: now });
  } else {
    attempts.count++;
  }
}

async function clearLoginAttempts(identifier: string): Promise<void> {
  const key = `rl:login:${identifier}`;

  if (redisAvailable && redis) {
    try {
      await redis.del(key);
      return;
    } catch {
      // Redis 오류 시 인메모리 폴백
    }
  }

  loginAttemptsFallback.delete(identifier);
}

// 비밀번호 복잡성 검증
const passwordSchema = z.string()
  .min(8, "비밀번호는 최소 8자 이상이어야 합니다")
  .regex(/[A-Z]/, "비밀번호에 대문자를 포함해야 합니다")
  .regex(/[a-z]/, "비밀번호에 소문자를 포함해야 합니다")
  .regex(/[0-9]/, "비밀번호에 숫자를 포함해야 합니다")
  .regex(/[!@#$%^&*(),.?":{}|<>]/, "비밀번호에 특수문자를 포함해야 합니다");

// 회원가입 스키마
const registerSchema = z.object({
  email: z.string().email("유효한 이메일을 입력해주세요"),
  password: passwordSchema,
  name: z.string().min(1, "이름을 입력해주세요").max(50, "이름은 50자 이하여야 합니다"),
  categoryId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),  // 소속 회사
  organizationId: z.string().uuid().optional(),  // 소속 조직
  preferredLanguage: z.enum(['ko', 'en', 'ja', 'zh']).optional().default('ko'),
  integrationAccess: integrationApplicationSchema.optional(),
});

// 로그인 스키마
const loginSchema = z.object({
  email: z.string().email("유효한 이메일을 입력해주세요"),
  password: z.string().min(1, "비밀번호를 입력해주세요"),
  rememberMe: z.boolean().optional().default(false),
});

// JWT 토큰 생성
export function generateToken(userId: string, rememberMe: boolean = false) {
  const expiresIn = rememberMe ? "30d" : JWT_EXPIRES_IN; // 자동로그인시 30일
  return jwt.sign({ userId }, getJwtSecret(), { expiresIn });
}

// 외부 연결 대화창 전용 토큰: 한 개의 대화(playRunId)에만 쓸 수 있고 허용 목록 밖의 API는 거부된다.
export function generatePlayToken(userId: string, binding: { playRunId: string; playScenarioId: string; playSessionId: string }, expiresInSec: number) {
  return jwt.sign({ userId, ...binding }, getJwtSecret(), { expiresIn: Math.max(60, Math.floor(expiresInSec)) });
}

export interface VerifiedToken { userId: string; playRunId?: string; playScenarioId?: string; playSessionId?: string }

// JWT 토큰 검증
export function verifyToken(token: string): VerifiedToken | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as VerifiedToken;
    return decoded;
  } catch (error) {
    return null;
  }
}

// 비밀번호 해시
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

// 비밀번호 검증
export async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  return bcrypt.compare(password, hashedPassword);
}

// 인증 미들웨어
// Populates req.user if a valid token is present, but always calls next().
// Use for endpoints that are public but benefit from user context when available.
async function enterpriseUser(req: any) {
  const config = identityConfig();
  if (!config || !["GET","HEAD","OPTIONS"].includes(req.method) && req.get("origin") !== config.origin) return null;
  const id = await sessionUser(config, req.cookies[sessionName]);
  const user = id && await storage.getUser(id);
  return user && user.isActive && !user.isAnonymized && user.role === "user" && user.organizationId === config.org ? user : null;
}

export const optionalAuth: RequestHandler = async (req: any, res, next) => {
  try {
    if (req.cookies?.[sessionName] && !req.headers.authorization) {
      const current = await enterpriseUser(req);
      if (current) req.user = current;
      return next();
    }
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.substring(7)
      : req.cookies?.token;
    if (token) {
      const decoded = verifyToken(token);
      if (decoded && (!decoded.playRunId || isPlayRequestAllowed(req.originalUrl || req.url, decoded, req.method))) {
        const user = await storage.getUser(decoded.userId);
        if (user && await localAllowed(user)) req.user = user;
      }
    }
  } catch {
    // ignore auth errors — this is optional
  }
  next();
};

export const isAuthenticated: RequestHandler = async (req: any, res, next) => {
  try {
    if (req.cookies?.[sessionName] && (!req.headers.authorization || req.headers.authorization === "Bearer null")) {
      const current = await enterpriseUser(req);
      if (!current) return res.status(401).json({ message: "기업 계정으로 다시 로그인하세요." });
      req.user = current;
      req.enterpriseSession = true;
      return next();
    }
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.startsWith('Bearer ') 
      ? authHeader.substring(7) 
      : req.cookies?.token;

    if (!token) {
      return res.status(401).json({ message: "인증 토큰이 필요합니다" });
    }

    const decoded = verifyToken(token);
    if (!decoded) {
      return res.status(401).json({ message: "유효하지 않은 토큰입니다" });
    }
    if (decoded.playRunId && !isPlayRequestAllowed(req.originalUrl || req.url, decoded, req.method)) {
      return res.status(403).json({ message: "외부 대화창에서는 사용할 수 없는 요청입니다", code: "play_scope_denied" });
    }
    if (decoded.playRunId) req.playBinding = decoded;

    const user = await storage.getUser(decoded.userId);
    if (!user) {
      return res.status(401).json({ message: "사용자를 찾을 수 없습니다" });
    }

    if ((user as any).isAnonymized) {
      return res.status(401).json({ message: "익명화된 계정은 접근할 수 없습니다" });
    }

    if (!(await localAllowed(user))) {
      return res.status(401).json({ message: "비활성화된 계정입니다" });
    }

    req.user = user;
    next();
  } catch (error) {
    console.error("Authentication error:", error);
    res.status(401).json({ message: "인증 오류" });
  }
};

// 기본 회사/조직/카테고리 생성 또는 가져오기 (추후 입력)
const DEFAULT_PLACEHOLDER_NAME = "추후 입력";

async function getOrCreateDefaultHierarchy(): Promise<{ companyId: string; organizationId: string; categoryId: string }> {
  // 기본 회사 가져오기 또는 생성
  let company = await storage.getCompanyByName(DEFAULT_PLACEHOLDER_NAME);
  if (!company) {
    company = await storage.createCompany({
      name: DEFAULT_PLACEHOLDER_NAME,
      code: "TBD",
      description: "기본 회사 - 추후 입력",
      isActive: true,
    });
    console.log(`📦 Created default company: ${DEFAULT_PLACEHOLDER_NAME}`);
  }

  // 기본 조직 가져오기 또는 생성
  const organizations = await storage.getOrganizationsByCompany(company.id);
  let organization = organizations.find(org => org.name === DEFAULT_PLACEHOLDER_NAME);
  if (!organization) {
    organization = await storage.createOrganization({
      companyId: company.id,
      name: DEFAULT_PLACEHOLDER_NAME,
      description: "기본 조직 - 추후 입력",
      isActive: true,
    });
    console.log(`🏢 Created default organization: ${DEFAULT_PLACEHOLDER_NAME}`);
  }

  // 기본 카테고리 가져오기 또는 생성
  const categories = await storage.getCategoriesByOrganization(organization.id);
  let category = categories.find(cat => cat.name === DEFAULT_PLACEHOLDER_NAME);
  if (!category) {
    category = await storage.createCategory({
      organizationId: organization.id,
      name: DEFAULT_PLACEHOLDER_NAME,
      description: "기본 카테고리 - 추후 입력",
      isActive: true,
      order: 0,
    });
    console.log(`📂 Created default category: ${DEFAULT_PLACEHOLDER_NAME}`);
  }

  return {
    companyId: company.id,
    organizationId: organization.id,
    categoryId: category.id,
  };
}

// 인증 라우트 설정
export function setupAuth(app: Express) {
  // 회원가입
  app.post("/api/auth/register", async (req, res) => {
    try {
      const { email, password, name, categoryId, companyId, organizationId, preferredLanguage, integrationAccess } = registerSchema.parse(req.body);

      // 이미 존재하는 사용자 확인
      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        return res.status(400).json({ message: "이미 존재하는 이메일입니다" });
      }

      // 비밀번호 해시
      const hashedPassword = await hashPassword(password);

      // 첫 번째 회원가입자는 자동으로 admin으로 설정
      const allUsers = await storage.getAllUsers();
      const isFirstUser = allUsers.length === 0;

      // 기본 회사/조직/카테고리 가져오기 (지정되지 않은 경우)
      const defaults = await getOrCreateDefaultHierarchy();
      const finalCompanyId = companyId || defaults.companyId;
      const finalOrganizationId = organizationId || defaults.organizationId;
      if (identityConfig()?.org === finalOrganizationId) return res.status(403).json({ message: "기업 계정은 회사에서 배정합니다." });
      const finalCategoryId = categoryId || defaults.categoryId;

      // 사용자 생성 (회사/조직/카테고리는 기본값으로 설정)
      const user = await storage.createUser({
        email,
        password: hashedPassword,
        name,
        assignedCategoryId: finalCategoryId,
        companyId: finalCompanyId,
        organizationId: finalOrganizationId,
        preferredLanguage: preferredLanguage || 'ko',
      });

      // 첫 번째 사용자면 admin으로 업그레이드
      let finalRole = user.role || 'user';
      if (isFirstUser) {
        await storage.adminUpdateUser(user.id, { role: 'admin' });
        finalRole = 'admin';
        console.log(`🔑 First user ${email} automatically set as admin`);
      }

      // 외부 서비스 연동 신청 (관리자 승인 전에는 API 키를 만들 수 없음)
      if (integrationAccess) {
        await createIntegrationApplication(user.id, integrationAccess);
      }

      // JWT 토큰 생성
      const token = generateToken(user.id);

      res.status(201).json({
        message: isFirstUser ? "회원가입이 완료되었습니다. 첫 번째 사용자로 관리자 권한이 부여되었습니다." : "회원가입이 완료되었습니다",
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: finalRole,
        },
        token,
      });
    } catch (error: any) {
      console.error("Registration error:", error);
      if (error instanceof z.ZodError) {
        const errorMessages = error.issues.map(e => e.message);
        return res.status(400).json({
          message: errorMessages.join(', '),
          errors: errorMessages,
        });
      }
      // Detect database / infrastructure errors and surface as 503 so
      // Cloud Run (and clients) know the failure is transient.
      if (isDatabaseError(error)) {
        return res.status(503).json({ message: "데이터베이스에 연결할 수 없습니다. 잠시 후 다시 시도해주세요." });
      }
      res.status(500).json({ message: "서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요." });
    }
  });

  // 로그인
  app.post("/api/auth/login", async (req, res) => {
    try {
      const { email, password, rememberMe } = loginSchema.parse(req.body);
      
      // Rate Limiting 체크 (IP + 이메일 조합)
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      const rateLimitKey = `${clientIp}:${email}`;
      const rateCheck = await checkRateLimit(rateLimitKey);
      
      if (!rateCheck.allowed) {
        return res.status(429).json({ 
          message: `로그인 시도가 너무 많습니다. ${rateCheck.remainingTime}초 후에 다시 시도해주세요.` 
        });
      }

      // 사용자 찾기
      const user = await storage.getUserByEmail(email);
      if (!user) {
        await recordLoginAttempt(rateLimitKey);
        return res.status(400).json({ message: "이메일 또는 비밀번호가 일치하지 않습니다" });
      }

      if (!(await localAllowed(user))) return res.status(401).json({ message: "이 계정은 로그인할 수 없습니다" });
      // 비밀번호 검증
      const isPasswordValid = await verifyPassword(password, user.password);
      if (!isPasswordValid) {
        await recordLoginAttempt(rateLimitKey);
        return res.status(400).json({ message: "이메일 또는 비밀번호가 일치하지 않습니다" });
      }

      // 익명화된 계정 또는 비활성화된 계정은 자격증명이 유출되더라도 로그인 불가
      if ((user as any).isAnonymized || !user.isActive) {
        return res.status(401).json({ message: "이 계정은 로그인할 수 없습니다" });
      }

      // 로그인 성공 시 실패 횟수 초기화
      await clearLoginAttempts(rateLimitKey);

      // JWT 토큰 생성
      const token = generateToken(user.id, rememberMe);

      // 마지막 로그인 시간 업데이트
      await storage.updateUserLastLogin(user.id);

      // 쿠키 설정 - 항상 설정 (rememberMe 여부에 따라 만료 기간만 다름)
      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict', // CSRF 방지
        maxAge: rememberMe
          ? 30 * 24 * 60 * 60 * 1000  // 30일 (자동로그인)
          : 7 * 24 * 60 * 60 * 1000,  // 7일 (JWT와 동일)
      });

      res.json({
        message: "로그인이 완료되었습니다",
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role || 'user',
        },
        token,
      });
    } catch (error) {
      console.error("Login error:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          message: "입력 오류",
          errors: error.issues.map(e => e.message),
        });
      }
      if (isDatabaseError(error)) {
        return res.status(503).json({ message: "데이터베이스에 연결할 수 없습니다. 잠시 후 다시 시도해주세요." });
      }
      res.status(500).json({ message: "서버 오류가 발생했습니다" });
    }
  });

  // 로그아웃
  app.post("/api/auth/logout", async (req, res) => {
    const session = req.cookies?.[sessionName];
    if (session) {
      try {
        await pool.query("delete from enterprise_sessions where digest=$1", [digest(session)]);
      } catch {
        return res.sendStatus(503);
      }
      res.clearCookie(sessionName, { secure: true, httpOnly: true, sameSite: "lax", path: "/" });
    }
    res.clearCookie('token');
    res.json({ message: "로그아웃이 완료되었습니다" });
  });

  // 현재 사용자 정보 조회 (조직 정보 포함)
  app.get("/api/auth/user", isAuthenticated, async (req: any, res) => {
    try {
      const { password, ...userWithoutPassword } = req.user;
      
      let organizationInfo = null;
      let companyInfo = null;
      
      if (userWithoutPassword.assignedOrganizationId) {
        const organization = await storage.getOrganization(userWithoutPassword.assignedOrganizationId);
        if (organization) {
          organizationInfo = { id: organization.id, name: organization.name, code: organization.code };
          
          if (organization.companyId) {
            const company = await storage.getCompany(organization.companyId);
            if (company) {
              companyInfo = { id: company.id, name: company.name, code: company.code };
            }
          }
        }
      }
      
      res.json({
        ...userWithoutPassword,
        organization: organizationInfo,
        company: companyInfo,
      });
    } catch (error) {
      console.error("Error fetching user info:", error);
      const { password, ...userWithoutPassword } = req.user;
      res.json(userWithoutPassword);
    }
  });

  // 사용자 언어 설정 업데이트
  app.patch("/api/auth/user/language", isAuthenticated, async (req: any, res) => {
    try {
      const { language } = req.body;
      
      const validLanguages = ['ko', 'en', 'ja', 'zh'];
      if (!language || !validLanguages.includes(language)) {
        return res.status(400).json({ message: "유효하지 않은 언어 코드입니다" });
      }

      const updatedUser = await storage.updateUserLanguage(req.user.id, language);
      const { password, ...userWithoutPassword } = updatedUser;
      
      res.json(userWithoutPassword);
    } catch (error) {
      console.error("Language update error:", error);
      res.status(500).json({ message: "언어 설정 업데이트 중 오류가 발생했습니다" });
    }
  });

  // 정보 주체 삭제 요구 (self-request anonymization, GDPR Art. 17)
  app.post("/api/auth/anonymize-self", isAuthenticated, async (req: any, res) => {
    try {
      const user = req.user;

      if (user.role !== 'user') {
        return res.status(403).json({ message: "Trainee accounts only can request self-anonymization" });
      }

      if (user.isAnonymized) {
        return res.status(409).json({ message: "Account is already anonymized" });
      }

      await storage.anonymizeUser(user.id, user.id, 'self_request');

      const { db } = await import("./storage/db");
      const { auditLogs } = await import("@shared/schema");
      await db.insert(auditLogs).values({
        actorUserId: user.id,
        action: 'anonymize_user',
        targetType: 'user',
        targetId: user.id,
        metadata: {
          triggerType: 'self_request',
        },
      });

      res.clearCookie('token');
      res.json({ success: true, message: "계정이 익명화되었습니다" });
    } catch (error) {
      console.error("Self-anonymization error:", error);
      res.status(500).json({ message: "익명화 처리 중 오류가 발생했습니다" });
    }
  });

  // 토큰 검증
  app.post("/api/auth/verify", async (req, res) => {
    try {
      const { token } = req.body;
      if (!token) {
        return res.status(400).json({ valid: false, message: "토큰이 필요합니다" });
      }

      const decoded = verifyToken(token);
      if (!decoded) {
        return res.status(401).json({ valid: false, message: "유효하지 않은 토큰입니다" });
      }

      const account = await storage.getUser(decoded.userId);
      if (!account || !(await localAllowed(account))) return res.status(401).json({ valid: false });
      res.json({ valid: true, userId: decoded.userId });
    } catch (error) {
      console.error("Token verification error:", error);
      res.status(500).json({ valid: false, message: "서버 오류" });
    }
  });

  // WebSocket 실시간 통신 전용 단기 토큰 발급
  app.post("/api/auth/realtime-token", isAuthenticated, (req: any, res) => {
    try {
      const user = req.user;
      
      if (req.enterpriseSession) return res.sendStatus(403);
      // 5분 유효 WebSocket 전용 토큰 생성
      const realtimeToken = jwt.sign(
        { userId: user.id, type: 'realtime' },
        getJwtSecret(),
        { expiresIn: '5m' }
      );

      res.json({
        token: realtimeToken,
        expiresIn: 300, // 5분 (초 단위)
      });
    } catch (error) {
      console.error("Realtime token generation error:", error);
      res.status(500).json({ message: "토큰 생성 오류" });
    }
  });

  // 게스트 로그인 (비밀번호 없이 서버에서 직접 세션 생성)
}

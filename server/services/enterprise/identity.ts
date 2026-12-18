import {
  createHash,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify,
} from "node:crypto";
import { z } from "zod";
import { pool } from "../../storage/db";

const uuid = z
  .string()
  .uuid()
  .transform((v) => v.toLowerCase());
const schema = z
  .object({
    org: z.string().trim().min(1),
    tenant: uuid,
    client: uuid,
    secret: z.string().min(1),
    origin: z
      .string()
      .url()
      .refine((s) => s.startsWith("https://") && new URL(s).origin === s),
    scimToken: z.string().regex(/^[a-zA-Z0-9_-]{43,}$/),
  })
  .strict();
export type IdentityConfig = z.infer<typeof schema>;
export function identityConfig() {
  const raw = process.env.ENTERPRISE_IDENTITY;
  if (raw === undefined) return null;
  try {
    return schema.parse(JSON.parse(raw));
  } catch {
    throw new Error("Invalid enterprise identity configuration");
  }
}
export const sessionName = "__Host-roleplay-session";
export const random = () => randomBytes(32).toString("base64url");
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
export const equal = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
const authority = (c: IdentityConfig) =>
  "https://login.microsoftonline.com/" + c.tenant;
const callback = (c: IdentityConfig) => c.origin + "/api/enterprise/callback";
export function challenge(c: IdentityConfig, verifier: string) {
  const binding = [c.tenant, c.client, c.org, c.origin, verifier].join("|");
  return {
    state: digest("state:" + binding),
    nonce: digest("nonce:" + binding),
    code_challenge: digest(verifier),
  };
}
export function authorization(c: IdentityConfig, verifier: string) {
  return (
    authority(c) +
    "/oauth2/v2.0/authorize?" +
    new URLSearchParams({
      client_id: c.client,
      response_type: "code",
      redirect_uri: callback(c),
      response_mode: "query",
      scope: "openid profile",
      code_challenge_method: "S256",
      ...challenge(c, verifier),
    })
  );
}
const keySchema = z.object({
  kty: z.literal("RSA"),
  kid: z.string().min(1),
  n: z.string(),
  e: z.string(),
  use: z.literal("sig"),
  issuer: z.string().optional(),
});
const claims = z.object({
  iss: z.string(),
  aud: z.string(),
  tid: uuid,
  oid: uuid,
  sub: z.string().min(1),
  nonce: z.string(),
  iat: z.number().int(),
  exp: z.number().int(),
  nbf: z.number().int(),
  ver: z.literal("2.0"),
});
export function verifyIdentity(
  c: IdentityConfig,
  token: string,
  jwks: unknown,
  nonce: string,
) {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !p.match(/^[A-Za-z0-9_-]+$/)))
    throw Error("Invalid ID token");
  const decode = (s: string) =>
    JSON.parse(Buffer.from(s, "base64url").toString());
  const header = z
    .object({
      alg: z.literal("RS256"),
      kid: z.string().min(1),
      crit: z.never().optional(),
    })
    .parse(decode(parts[0]));
  const issuer = authority(c) + "/v2.0";
  const key = z
    .object({ keys: z.array(z.unknown()) })
    .parse(jwks)
    .keys.map((k) => keySchema.safeParse(k))
    .find((k) => k.success && k.data.kid === header.kid);
  if (
    !key?.success ||
    (key.data.issuer &&
      key.data.issuer.replace("{tenantid}", c.tenant) !== issuer)
  )
    throw Error("Unknown signing key");
  const publicKey = createPublicKey({
    key: { kty: "RSA", n: key.data.n, e: key.data.e },
    format: "jwk",
  });
  if (
    !verify(
      "RSA-SHA256",
      Buffer.from(parts[0] + "." + parts[1]),
      publicKey,
      Buffer.from(parts[2], "base64url"),
    )
  )
    throw Error("Invalid signature");
  const value = claims.parse(decode(parts[1]));
  const now = Math.floor(Date.now() / 1000);
  if (
    value.iss !== issuer ||
    value.tid !== c.tenant ||
    value.aud !== c.client ||
    !equal(value.nonce, nonce) ||
    value.exp <= now ||
    value.nbf > now + 30 ||
    value.iat > now + 30 ||
    value.iat < now - 600
  )
    throw Error("Invalid identity");
  return value.oid;
}
export async function exchange(
  c: IdentityConfig,
  verifier: string,
  state: string,
  code: string,
) {
  const expected = challenge(c, verifier);
  if (!/^[\w-]{43}$/.test(verifier) || !equal(expected.state, state) || !code)
    throw Error("Invalid login state");
  const options = {
    redirect: "error" as const,
    signal: AbortSignal.timeout(12000),
  };
  const response = await fetch(authority(c) + "/oauth2/v2.0/token", {
    ...options,
    method: "POST",
    body: new URLSearchParams({
      client_id: c.client,
      client_secret: c.secret,
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: callback(c),
    }),
  });
  if (!response.ok) throw Error("Token exchange failed");
  const token = z
    .object({ id_token: z.string() })
    .parse(await response.json()).id_token;
  const keys = await fetch(authority(c) + "/discovery/v2.0/keys", options);
  if (!keys.ok) throw Error("Signing keys unavailable");
  return verifyIdentity(c, token, await keys.json(), expected.nonce);
}

export const activeIdentity = `join users u on u.id=i.user_id and u.organization_id=i.org_id
 join organizations o on o.id=i.org_id and o.company_id=u.company_id
 join companies c on c.id=o.company_id
 where i.org_id=$1 and i.tenant_id=$2 and i.enabled and u.is_active and not u.is_anonymized
 and u.role='user' and o.is_active and c.is_active`;
export async function issueSession(c: IdentityConfig, oid: string) {
  const token = random();
  await pool.query("delete from enterprise_sessions where expires_at <= now()");
  const result = await pool.query(
    `insert into enterprise_sessions(digest,user_id,revision,expires_at)
 select $4,i.user_id,i.revision,now()+interval '8 hours' from enterprise_identities i
 ${activeIdentity} and i.object_id=$3 returning user_id`,
    [c.org, c.tenant, oid, digest(token)],
  );
  if (!result.rowCount) throw Error("Not provisioned");
  return token;
}
export async function sessionUser(c: IdentityConfig, token: string) {
  const result = await pool.query(
    `select i.user_id from enterprise_sessions s
 join enterprise_identities i on i.user_id=s.user_id and s.revision=i.revision
 ${activeIdentity} and s.digest=$3 and s.expires_at>now()`,
    [c.org, c.tenant, digest(token)],
  );
  return result.rows[0]?.user_id as string | undefined;
}
export async function localAllowed(user: {
  id: string;
  organizationId?: string | null;
  isActive: boolean;
  isAnonymized?: boolean;
}) {
  if (!user.isActive || user.isAnonymized) return false;
  const config = identityConfig();
  if (!config) return true;
  if (user.organizationId === config.org) return false;
  return !(
    await pool.query("select 1 from enterprise_identities where user_id=$1", [
      user.id,
    ])
  ).rowCount;
}

import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { vi, it, expect, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import cookieParser from "cookie-parser";
import router, { patchUser } from "../../server/routes/enterpriseIdentity";
import { enterpriseDirectory } from "../../server/routes/enterpriseDirectory";
import {
  authorization,
  challenge,
  random,
  verifyIdentity,
  localAllowed,
  sessionUser,
  exchange,
} from "../../server/services/enterprise/identity";
const m = vi.hoisted(() => ({
  query: vi.fn(),
  release: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("../../server/storage/db", () => ({
  pool: {
    query: m.query,
    connect: async () => ({ query: m.query, release: m.release }),
  },
}));
const c = {
  org: "school",
  tenant: randomUUID(),
  client: randomUUID(),
  origin: "https://training.example",
  secret: random(),
  scimToken: random(),
};
const person = {
  externalId: randomUUID(),
  userName: "staff@example.org",
  displayName: "직원",
  active: true,
};
const path = "/scim/v2/Users";
const app = express();
app.use(cookieParser(), express.json(), router);
app.get(
  "/directory",
  (req: any, _res, next) => {
    req.user = {
      id: "staff",
      role: "operator",
      isActive: true,
      assignedOrganizationId: "school",
      assignedCategoryId: req.get("limited"),
    };
    next();
  },
  enterpriseDirectory,
);
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const jwks = {
  keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test", use: "sig" }],
};
function signed(nonce: string, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  const data =
    encode({ alg: "RS256", kid: "test" }) +
    "." +
    encode({
      nonce,
      ver: "2.0",
      sub: "subject",
      oid: person.externalId,
      tid: c.tenant,
      iss: "https://login.microsoftonline.com/" + c.tenant + "/v2.0",
      aud: c.client,
      exp: now + 600,
      iat: now,
      nbf: now,
      ...extra,
    });
  return (
    data +
    "." +
    sign("RSA-SHA256", Buffer.from(data), privateKey).toString("base64url")
  );
}
beforeEach(() => {
  vi.stubEnv("ENTERPRISE_IDENTITY", JSON.stringify(c));
  vi.stubGlobal("fetch", m.fetch);
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
it("checks signatures, expiry, issuer, tenant, client and nonce", () => {
  expect(verifyIdentity(c, signed("nonce"), jwks, "nonce")).toBe(
    person.externalId,
  );
  for (const extra of [
    { iss: "other" },
    { exp: 1 },
    { tid: randomUUID() },
    { aud: "wrong" },
    { nonce: "other" },
  ])
    expect(() =>
      verifyIdentity(c, signed("nonce", extra), jwks, "nonce"),
    ).toThrow();
  expect(() =>
    verifyIdentity(c, signed("nonce") + "A", jwks, "nonce"),
  ).toThrow();
});
it("binds PKCE and login state to the browser before exchanging a code", async () => {
  const verifier = random();
  const params = new URL(authorization(c, verifier)).searchParams;
  expect(params.get("code_challenge_method")).toBe("S256");
  expect(params.get("code_challenge")).not.toBe(verifier);
  await expect(
    exchange(c, random(), challenge(c, verifier).state, "code"),
  ).rejects.toThrow();
  expect(m.fetch).not.toHaveBeenCalled();
});
it("issues only an opaque cookie for a provisioned account", async () => {
  const start = await request(app).get("/start").expect(302);
  const url = new URL(start.headers.location);
  const cookie = start.headers["set-cookie"][0].split(";")[0];
  const token = signed(url.searchParams.get("nonce")!);
  m.fetch
    .mockResolvedValueOnce(Response.json({ id_token: token }))
    .mockResolvedValueOnce(Response.json(jwks));
  m.query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rowCount: 1 });
  const response = await request(app)
    .get("/callback")
    .query({ state: url.searchParams.get("state"), code: "code" })
    .set("Cookie", cookie)
    .expect(303);
  expect(response.headers.location).toBe("/");
  const result = String(response.headers["set-cookie"]);
  expect(result).toContain("__Host-roleplay-session=");
  expect(result).toContain("HttpOnly");
  expect(result).not.toContain(token);
  expect(m.query.mock.calls[1][1].slice(0, 3)).toEqual([
    c.org,
    c.tenant,
    person.externalId,
  ]);
});
it("denies revoked sessions and rejects local login in a managed organization", async () => {
  m.query.mockResolvedValue({ rows: [] });
  expect(await sessionUser(c, "revoked")).toBeUndefined();
  expect(
    await localAllowed({ id: "u", organizationId: c.org, isActive: true }),
  ).toBe(false);
});
it("rejects unauthorized SCIM and unsupported filters before a query", async () => {
  await request(app).get(path).expect(401);
  await request(app)
    .get(path)
    .set("Authorization", "Bearer " + c.scimToken)
    .query({ filter: 'title eq "leader"' })
    .expect(400);
  expect(m.query).not.toHaveBeenCalled();
});
it("disables and revokes in one transaction using Entra PATCH syntax", async () => {
  const row = {
    id: "u",
    email: person.userName,
    name: "직원",
    object_id: person.externalId,
    enabled: true,
  };
  m.query.mockResolvedValue({ rows: [row] });
  await request(app)
    .patch(path + "/u")
    .set("Authorization", "Bearer " + c.scimToken)
    .type("application/scim+json")
    .send(
      JSON.stringify({
        Operations: [{ op: "Replace", path: "active", value: "False" }],
      }),
    )
    .expect(200);
  const calls = m.query.mock.calls;
  expect(calls[1][1]).toEqual([c.org, c.tenant, "u"]);
  expect(calls[2][1][3]).toBe(false);
  expect(calls[3][0]).toContain("revision=gen_random_uuid()");
  expect(calls[4][0]).toContain("delete from enterprise_sessions");
  expect(calls.at(-1)?.[0]).toBe("commit");
});
it("rolls back conflicting identities without attaching a local user", async () => {
  m.query
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce({ code: "23505" })
    .mockResolvedValueOnce({});
  await request(app)
    .post(path)
    .set("Authorization", "Bearer " + c.scimToken)
    .send(person)
    .expect(409);
  expect(m.query.mock.calls.at(-1)?.[0]).toBe("rollback");
  expect(m.release).toHaveBeenCalledOnce();
});
it("accepts personnel attributes without permitting role or identity reassignment", () => {
  const change = (path: string) =>
    patchUser(person, { Operations: [{ op: "replace", path, value: "영업" }] });
  expect(change("userType").userType).toBe("영업");
  for (const key of ["externalId", "role", "organizationId"])
    expect(() => change(key)).toThrow();
});
it("restricts roster filters to scoped staff", async () => {
  await request(app).get("/directory?org=other").expect(403);
  await request(app).get("/directory").set("limited", "x").expect(403);
  expect(m.query).not.toHaveBeenCalled();
  m.query.mockResolvedValue({ rows: [{ people: [], total: 0 }] });
  await request(app)
    .get("/directory")
    .query({ title: "부장", page: 2 })
    .expect(200);
  expect(m.query.mock.calls[0][1]).toEqual([
    c.org,
    c.tenant,
    null,
    "부장",
    null,
    25,
  ]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { opsAuth } from "../src/middleware/opsAuth.js";

function mockReqRes(authHeader) {
  const req = { get: (name) => (name.toLowerCase() === "authorization" ? authHeader : undefined) };
  let statusCode = null;
  let body = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
  return { req, res, result: () => ({ statusCode, body }) };
}

test("allows all requests through when OPS_API_KEY is unset", () => {
  delete process.env.OPS_API_KEY;
  const middleware = opsAuth();
  const { req, res } = mockReqRes(undefined);
  let nextCalled = false;
  middleware(req, res, () => (nextCalled = true));
  assert.equal(nextCalled, true);
});

test("rejects requests with no token when OPS_API_KEY is set", () => {
  process.env.OPS_API_KEY = "secret123";
  const middleware = opsAuth();
  const { req, res, result } = mockReqRes(undefined);
  let nextCalled = false;
  middleware(req, res, () => (nextCalled = true));
  assert.equal(nextCalled, false);
  assert.equal(result().statusCode, 401);
  delete process.env.OPS_API_KEY;
});

test("rejects requests with the wrong token", () => {
  process.env.OPS_API_KEY = "secret123";
  const middleware = opsAuth();
  const { req, res, result } = mockReqRes("Bearer wrong-token");
  let nextCalled = false;
  middleware(req, res, () => (nextCalled = true));
  assert.equal(nextCalled, false);
  assert.equal(result().statusCode, 401);
  delete process.env.OPS_API_KEY;
});

test("allows requests with the correct token", () => {
  process.env.OPS_API_KEY = "secret123";
  const middleware = opsAuth();
  const { req, res } = mockReqRes("Bearer secret123");
  let nextCalled = false;
  middleware(req, res, () => (nextCalled = true));
  assert.equal(nextCalled, true);
  delete process.env.OPS_API_KEY;
});

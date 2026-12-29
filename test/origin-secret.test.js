require("dotenv").config();

const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const app = require("../src/app");

let baseUrl;
let server;
let originalSecret;

before(async () => {
  originalSecret = process.env.ORIGIN_SECRET;
  process.env.ORIGIN_SECRET = "test-origin-secret";

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (originalSecret === undefined) delete process.env.ORIGIN_SECRET;
  else process.env.ORIGIN_SECRET = originalSecret;

  await new Promise((resolve) => server.close(resolve));
});

test("API routes turn away requests without the origin secret", async () => {
  const response = await fetch(`${baseUrl}/api/no-such-route`);
  assert.equal(response.status, 403);
});

test("API routes turn away a wrong origin secret", async () => {
  const response = await fetch(`${baseUrl}/api/no-such-route`, {
    headers: { "x-origin-secret": "wrong" },
  });
  assert.equal(response.status, 403);
});

test("API routes accept the right origin secret", async () => {
  const response = await fetch(`${baseUrl}/api/no-such-route`, {
    headers: { "x-origin-secret": "test-origin-secret" },
  });
  assert.equal(response.status, 404);
});

test("the root path stays open for the Lambda readiness check", async () => {
  const response = await fetch(`${baseUrl}/`);
  assert.equal(response.status, 200);
});

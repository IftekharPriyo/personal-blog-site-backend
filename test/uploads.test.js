require("dotenv").config();

const assert = require("node:assert/strict");
const { after, before, beforeEach, test } = require("node:test");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-only-secret";

const app = require("../src/app");
const { prisma } = require("../src/config/db");

const admin = {
  id: "02e8b047-06c1-435a-8e67-8a3d50b881d4",
  name: "Test Admin",
  email: "admin@example.com",
  role: "ADMIN",
};

const AWS_ENV_KEYS = [
  "AWS_REGION",
  "AWS_S3_BUCKET",
  "AWS_S3_PUBLIC_URL",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
];

let baseUrl;
let originalFindUnique;
let originalAwsEnv;
let server;

function token() {
  return jwt.sign({ userId: admin.id }, process.env.JWT_SECRET, { expiresIn: "5m" });
}

before(async () => {
  originalFindUnique = prisma.user.findUnique;
  originalAwsEnv = Object.fromEntries(
    AWS_ENV_KEYS.map((key) => [key, process.env[key]]),
  );

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  prisma.user.findUnique = async () => admin;
  for (const key of AWS_ENV_KEYS) delete process.env[key];
});

after(async () => {
  prisma.user.findUnique = originalFindUnique;

  for (const [key, value] of Object.entries(originalAwsEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("cover image upload requires authentication", async () => {
  const response = await fetch(`${baseUrl}/api/uploads/cover-image`, {
    method: "POST",
  });

  assert.equal(response.status, 401);
});

test("cover image upload returns a clear error when S3 is not configured", async () => {
  const formData = new FormData();
  formData.append("image", new Blob(["not really an image"], { type: "image/png" }), "cover.png");

  const response = await fetch(`${baseUrl}/api/uploads/cover-image`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token()}`,
    },
    body: formData,
  });
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.match(body.message, /S3 uploads are not configured/);
});

test("article image upload requires authentication", async () => {
  const response = await fetch(`${baseUrl}/api/uploads/article-image`, {
    method: "POST",
  });

  assert.equal(response.status, 401);
});

test("article image upload returns a clear error when S3 is not configured", async () => {
  const formData = new FormData();
  formData.append(
    "image",
    new Blob(["not really an image"], { type: "image/png" }),
    "article.png",
  );

  const response = await fetch(`${baseUrl}/api/uploads/article-image`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token()}`,
    },
    body: formData,
  });
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.match(body.message, /S3 uploads are not configured/);
});

function requestUploadForm(body, headers = { authorization: `Bearer ${token()}` }) {
  return fetch(`${baseUrl}/api/uploads/form`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function configureS3() {
  // Signing happens locally, so these fake values never reach AWS.
  process.env.AWS_REGION = "ap-southeast-1";
  process.env.AWS_S3_BUCKET = "example-bucket";
  process.env.AWS_S3_PUBLIC_URL = "https://images.example.com/";
  process.env.AWS_ACCESS_KEY_ID = "AKIAEXAMPLEEXAMPLE00";
  process.env.AWS_SECRET_ACCESS_KEY = "example-secret-key-for-tests-only";
}

test("upload form requires authentication", async () => {
  const response = await requestUploadForm(
    { purpose: "cover", contentType: "image/png", size: 1000 },
    {},
  );

  assert.equal(response.status, 401);
});

test("upload form rejects unsupported image types", async () => {
  configureS3();
  const response = await requestUploadForm({
    purpose: "cover",
    contentType: "image/gif",
    size: 1000,
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.match(body.message, /JPG, PNG, and WEBP/);
});

test("upload form rejects images over 5MB", async () => {
  configureS3();
  const response = await requestUploadForm({
    purpose: "article",
    contentType: "image/jpeg",
    size: 5 * 1024 * 1024 + 1,
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.match(body.message, /5MB or smaller/);
});

test("upload form returns a clear error when S3 is not configured", async () => {
  const response = await requestUploadForm({
    purpose: "cover",
    contentType: "image/png",
    size: 1000,
  });
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.match(body.message, /S3 uploads are not configured/);
});

test("upload form signs a policy for one image in the incoming prefix", async () => {
  configureS3();
  const response = await requestUploadForm({
    purpose: "article",
    contentType: "image/png",
    size: 2048,
  });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.match(body.upload.url, /example-bucket/);
  assert.match(body.sourceKey, /^incoming\/articles\/[0-9a-f-]{36}\.png$/);
  assert.match(body.key, /^articles\/content\/[0-9a-f-]{36}\.webp$/);
  assert.equal(body.url, `https://images.example.com/${body.key}`);

  const { fields } = body.upload;
  assert.equal(fields.key, body.sourceKey);
  assert.equal(fields["Content-Type"], "image/png");
  assert.equal(fields["x-amz-meta-target-key"], body.key);
  assert.equal(fields["x-amz-meta-upload-purpose"], "article-content");

  const policy = JSON.parse(Buffer.from(fields.Policy, "base64").toString());
  assert.deepEqual(
    policy.conditions.find((condition) => condition[0] === "content-length-range"),
    ["content-length-range", 1, 5 * 1024 * 1024],
  );
  assert.ok(
    policy.conditions.some(
      (condition) => condition[1] === "$x-amz-meta-target-key" && condition[2] === body.key,
    ),
  );
});

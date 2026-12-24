const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const { SSMClient } = require("@aws-sdk/client-ssm");

const { loadSecretsFromParameterStore } = require("../src/config/secrets");

const originalSend = SSMClient.prototype.send;
const KEYS = ["SSM_PARAMETER_PATH", "TEST_SECRET_ONE", "TEST_SECRET_TWO"];
const savedEnv = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  SSMClient.prototype.send = originalSend;
  for (const key of KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

test("does nothing when no parameter path is set", async () => {
  delete process.env.SSM_PARAMETER_PATH;
  SSMClient.prototype.send = () => {
    throw new Error("Parameter Store should not be called");
  };

  await loadSecretsFromParameterStore();
});

test("loads every page of parameters into the environment", async () => {
  process.env.SSM_PARAMETER_PATH = "/devlog/test";
  const requests = [];

  SSMClient.prototype.send = async (command) => {
    requests.push(command.input);

    if (!command.input.NextToken) {
      return {
        Parameters: [{ Name: "/devlog/test/TEST_SECRET_ONE", Value: "one" }],
        NextToken: "page-2",
      };
    }

    return {
      Parameters: [{ Name: "/devlog/test/TEST_SECRET_TWO", Value: "two" }],
    };
  };

  await loadSecretsFromParameterStore();

  assert.equal(process.env.TEST_SECRET_ONE, "one");
  assert.equal(process.env.TEST_SECRET_TWO, "two");
  assert.equal(requests.length, 2);
  assert.deepEqual(
    requests.map(({ Path, WithDecryption }) => ({ Path, WithDecryption })),
    [
      { Path: "/devlog/test", WithDecryption: true },
      { Path: "/devlog/test", WithDecryption: true },
    ],
  );
});

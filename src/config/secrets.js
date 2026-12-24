const { SSMClient, GetParametersByPathCommand } = require("@aws-sdk/client-ssm");

/**
 * On Lambda, secrets such as DATABASE_URL and JWT_SECRET live in Parameter
 * Store under SSM_PARAMETER_PATH (for example /devlog/lambda). Each parameter
 * becomes an environment variable named after the last part of its name.
 * Locally SSM_PARAMETER_PATH is not set, and .env is used as before.
 */
async function loadSecretsFromParameterStore() {
  const path = process.env.SSM_PARAMETER_PATH;
  if (!path) return;

  const client = new SSMClient({});
  let nextToken;

  do {
    const page = await client.send(
      new GetParametersByPathCommand({
        Path: path,
        WithDecryption: true,
        NextToken: nextToken,
      }),
    );

    for (const parameter of page.Parameters ?? []) {
      const name = parameter.Name.slice(parameter.Name.lastIndexOf("/") + 1);
      process.env[name] = parameter.Value;
    }

    nextToken = page.NextToken;
  } while (nextToken);
}

module.exports = { loadSecretsFromParameterStore };

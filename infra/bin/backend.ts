import { App } from "aws-cdk-lib";

import { BackendStack } from "../lib/backend-stack.js";

const app = new App();

new BackendStack(app, "DevlogBackendLambda", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "ap-southeast-1" },
  description: "DevLog API on Lambda (lambda-deploy branch)",
  // Secrets in Parameter Store: <path>/DATABASE_URL and <path>/JWT_SECRET.
  parameterPath: "/devlog/lambda",
  imagesBucket: "priyos-dev-blog-assets",
  imagesPublicUrl: "https://priyos-dev-blog-assets.s3.ap-southeast-1.amazonaws.com",
  frontendUrl: "https://dev.iftekharpriyo.me",
});

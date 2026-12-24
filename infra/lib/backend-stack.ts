import path from "node:path";

import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { Platform } from "aws-cdk-lib/aws-ecr-assets";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

export interface BackendStackProps extends StackProps {
  /** Parameter Store path that holds DATABASE_URL and JWT_SECRET. */
  parameterPath: string;
  /** Existing bucket where admin image uploads land. */
  imagesBucket: string;
  imagesPublicUrl: string;
  frontendUrl: string;
}

/**
 * The Express API as one Lambda function with a function URL. The container
 * image is built from the Dockerfile at the root of this repo.
 */
export class BackendStack extends Stack {
  constructor(scope: Construct, id: string, props: BackendStackProps) {
    super(scope, id, props);

    const logGroup = new logs.LogGroup(this, "ApiLogs", {
      logGroupName: "/aws/lambda/devlog-backend",
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const api = new lambda.DockerImageFunction(this, "Api", {
      functionName: "devlog-backend",
      code: lambda.DockerImageCode.fromImageAsset(path.join(import.meta.dirname, "../.."), {
        platform: Platform.LINUX_AMD64,
      }),
      architecture: lambda.Architecture.X86_64,
      memorySize: 512,
      timeout: Duration.seconds(30),
      logGroup,
      environment: {
        SSM_PARAMETER_PATH: props.parameterPath,
        AWS_S3_BUCKET: props.imagesBucket,
        AWS_S3_PUBLIC_URL: props.imagesPublicUrl,
        FRONTEND_URL: props.frontendUrl,
        JWT_EXPIRES_IN: "7d",
      },
    });

    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["ssm:GetParametersByPath"],
        resources: [
          `arn:aws:ssm:${this.region}:${this.account}:parameter${props.parameterPath}`,
        ],
      }),
    );

    // Signing upload forms and the older upload endpoints both write here.
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["s3:PutObject"],
        resources: [`arn:aws:s3:::${props.imagesBucket}/incoming/*`],
      }),
    );

    // Public like the API on EC2: admin routes check the login cookie
    // themselves. Only the frontend server calls it.
    const url = api.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
    });

    // Calls the function every 5 minutes so one copy stays running and
    // visitors rarely wait for a cold start. Cheaper than provisioned
    // concurrency, but Lambda may still replace the copy now and then.
    new events.Rule(this, "KeepWarm", {
      description: "Keeps one copy of the function running",
      schedule: events.Schedule.rate(Duration.minutes(5)),
      targets: [
        new targets.LambdaFunction(api, {
          event: events.RuleTargetInput.fromObject({ keepWarm: true }),
          retryAttempts: 0,
          maxEventAge: Duration.minutes(1),
        }),
      ],
    });

    new CfnOutput(this, "BackendUrl", { value: url.url });
  }
}

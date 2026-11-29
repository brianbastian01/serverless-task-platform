#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { TaskPlatformStack } from "./task-platform-stack";

const app = new cdk.App();
new TaskPlatformStack(app, "TaskPlatformStack", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION || "ap-southeast-1" }
});

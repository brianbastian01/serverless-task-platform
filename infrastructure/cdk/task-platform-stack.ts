import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as lambdaNode from "aws-cdk-lib/aws-lambda-nodejs";
import * as apigateway from "aws-cdk-lib/aws-apigatewayv2";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as sources from "aws-cdk-lib/aws-lambda-event-sources";

export class TaskPlatformStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const dlq = new sqs.Queue(this, "TaskDLQ", {
      retentionPeriod: cdk.Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED
    });
    const queue = new sqs.Queue(this, "TaskQueue", {
      visibilityTimeout: cdk.Duration.seconds(90),
      retentionPeriod: cdk.Duration.days(4),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      deadLetterQueue: { queue: dlq, maxReceiveCount: 3 }
    });

    const table = new dynamodb.Table(this, "TasksTable", {
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecovery: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN
    });

    const apiFn = new lambdaNode.NodejsFunction(this, "ApiFunction", {
      entry: "src/functions/api/handler.ts",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: { TASKS_TABLE: table.tableName, TASK_QUEUE_URL: queue.queueUrl },
      bundling: { minify: true, sourceMap: true }
    });
    const workerFn = new lambdaNode.NodejsFunction(this, "WorkerFunction", {
      entry: "src/functions/worker/handler.ts",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(30),
      memorySize: 256,
      environment: { TASKS_TABLE: table.tableName },
      bundling: { minify: true, sourceMap: true }
    });

    table.grantReadWriteData(apiFn);
    table.grantReadWriteData(workerFn);
    queue.grantSendMessages(apiFn);
    queue.grantConsumeMessages(workerFn);
    workerFn.addEventSource(new sources.SqsEventSource(queue, { batchSize: 5, reportBatchItemFailures: true }));

    const httpApi = new apigateway.HttpApi(this, "TaskPlatformApi", {
      corsPreflight: {
        allowOrigins: ["*"],
        allowHeaders: ["content-type", "authorization"],
        allowMethods: [apigateway.CorsHttpMethod.GET, apigateway.CorsHttpMethod.POST, apigateway.CorsHttpMethod.PATCH, apigateway.CorsHttpMethod.DELETE, apigateway.CorsHttpMethod.OPTIONS]
      }
    });
    httpApi.addRoutes({
      path: "/{proxy+}", methods: [apigateway.HttpMethod.ANY],
      integration: new integrations.HttpLambdaIntegration("ApiIntegration", apiFn)
    });
    httpApi.addRoutes({
      path: "/", methods: [apigateway.HttpMethod.ANY],
      integration: new integrations.HttpLambdaIntegration("RootIntegration", apiFn)
    });

    new cdk.CfnOutput(this, "ApiUrl", { value: httpApi.apiEndpoint });
    new cdk.CfnOutput(this, "TasksTableName", { value: table.tableName });
    new cdk.CfnOutput(this, "TaskQueueUrl", { value: queue.queueUrl });
    new cdk.CfnOutput(this, "DeadLetterQueueUrl", { value: dlq.queueUrl });
  }
}

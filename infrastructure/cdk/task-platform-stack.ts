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

    const table = new dynamodb.Table(this, "TasksTable", {
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    const dlq = new sqs.Queue(this, "TaskDLQ", { retentionPeriod: cdk.Duration.days(14) });
    const queue = new sqs.Queue(this, "TaskQueue", {
      visibilityTimeout: cdk.Duration.seconds(60),
      deadLetterQueue: { queue: dlq, maxReceiveCount: 3 }
    });

    const apiFn = new lambdaNode.NodejsFunction(this, "ApiFunction", {
      entry: "src/functions/api/handler.ts",
      runtime: lambda.Runtime.NODEJS_22_X,
      environment: { TASKS_TABLE: table.tableName, TASK_QUEUE_URL: queue.queueUrl }
    });

    const workerFn = new lambdaNode.NodejsFunction(this, "WorkerFunction", {
      entry: "src/functions/worker/handler.ts",
      runtime: lambda.Runtime.NODEJS_22_X
    });

    table.grantReadWriteData(apiFn);
    queue.grantSendMessages(apiFn);
    queue.grantConsumeMessages(workerFn);
    workerFn.addEventSource(new sources.SqsEventSource(queue, { batchSize: 10, reportBatchItemFailures: true }));

    const httpApi = new apigateway.HttpApi(this, "TaskPlatformApi");
    httpApi.addRoutes({
      path: "/{proxy+}",
      methods: [apigateway.HttpMethod.ANY],
      integration: new integrations.HttpLambdaIntegration("ApiIntegration", apiFn)
    });
    httpApi.addRoutes({
      path: "/",
      methods: [apigateway.HttpMethod.ANY],
      integration: new integrations.HttpLambdaIntegration("RootIntegration", apiFn)
    });

    new cdk.CfnOutput(this, "ApiUrl", { value: httpApi.apiEndpoint });
    new cdk.CfnOutput(this, "TasksTableName", { value: table.tableName });
    new cdk.CfnOutput(this, "TaskQueueUrl", { value: queue.queueUrl });
  }
}

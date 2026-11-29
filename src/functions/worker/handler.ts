import { SQSHandler, SQSBatchItemFailure, SQSBatchResponse } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, UpdateCommand } from "@aws-sdk/lib-dynamodb";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE_NAME = process.env.TASKS_TABLE;

export const handler: SQSHandler = async (event): Promise<SQSBatchResponse> => {
  const failures: SQSBatchItemFailure[] = [];
  for (const record of event.Records) {
    try {
      const payload = JSON.parse(record.body) as { taskId?: unknown };
      if (typeof payload.taskId !== "string" || !payload.taskId) throw new Error("Message missing taskId");
      if (!TABLE_NAME) throw new Error("TASKS_TABLE is not configured");
      const now = new Date().toISOString();

      await db.send(new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: `TASK#${payload.taskId}`, SK: "METADATA" },
        UpdateExpression: "SET #status = :inProgress, #updatedAt = :updatedAt",
        ExpressionAttributeNames: { "#status": "status", "#updatedAt": "updatedAt" },
        ExpressionAttributeValues: { ":pending": "PENDING", ":inProgress": "IN_PROGRESS", ":updatedAt": now },
        ConditionExpression: "attribute_exists(PK) AND #status = :pending",
        ReturnValues: "ALL_NEW"
      })).catch(async (e: any) => {
        // Duplicate deliveries for already-progressed tasks are harmless.
        if (e?.name === "ConditionalCheckFailedException") return;
        throw e;
      });

      // Placeholder for real business work. This demo worker completes the task.
      await db.send(new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: `TASK#${payload.taskId}`, SK: "METADATA" },
        UpdateExpression: "SET #status = :completed, #updatedAt = :updatedAt",
        ExpressionAttributeNames: { "#status": "status", "#updatedAt": "updatedAt" },
        ExpressionAttributeValues: { ":completed": "COMPLETED", ":updatedAt": new Date().toISOString() },
        ConditionExpression: "attribute_exists(PK)"
      }));
      console.log("Task processed", { taskId: payload.taskId, messageId: record.messageId });
    } catch (e) {
      console.error("Task processing failed", { messageId: record.messageId, errorName: (e as Error)?.name });
      failures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: failures };
};

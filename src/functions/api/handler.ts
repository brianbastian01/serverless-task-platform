import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { randomUUID } from "crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, GetCommand, ScanCommand, UpdateCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sqs = new SQSClient({});
const TABLE_NAME = process.env.TASKS_TABLE;
const QUEUE_URL = process.env.TASK_QUEUE_URL;
const MAX_TITLE_LENGTH = 200;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

type TaskStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED";
type Task = { taskId: string; title: string; status: TaskStatus; createdAt: string; updatedAt: string };
type ApiError = { error: { code: string; message: string } };

const response = (statusCode: number, body?: object, extraHeaders: Record<string, string> = {}): APIGatewayProxyResultV2 => ({
  statusCode,
  headers: { "content-type": "application/json", ...extraHeaders },
  body: body === undefined ? "" : JSON.stringify(body)
});
const error = (statusCode: number, code: string, message: string): APIGatewayProxyResultV2 =>
  response(statusCode, { error: { code, message } } as ApiError);
const key = (taskId: string) => ({ PK: `TASK#${taskId}`, SK: "METADATA" });
const validStatus = (value: unknown): value is TaskStatus =>
  value === "PENDING" || value === "IN_PROGRESS" || value === "COMPLETED";
const parseBody = (raw: string | undefined): { ok: true; value: Record<string, unknown> } | { ok: false } => {
  try {
    const value = JSON.parse(raw ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false };
    return { ok: true, value };
  } catch { return { ok: false }; }
};
const cursorEncode = (keyValue: Record<string, unknown>): string =>
  Buffer.from(JSON.stringify(keyValue)).toString("base64url");
const cursorDecode = (value: string): Record<string, unknown> | undefined => {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined;
  } catch { return undefined; }
};
const allowed = (body: Record<string, unknown>, fields: string[]) =>
  Object.keys(body).every((field) => fields.includes(field));

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    const path = event.rawPath ?? "/";
    const method = event.requestContext?.http?.method ?? (event as any).httpMethod ?? "GET";

    if (path === "/health" && method === "GET") {
      return response(200, { status: "healthy", service: "serverless-task-platform" });
    }

    if (path === "/tasks" && method === "POST") {
      const parsed = parseBody(event.body);
      if (!parsed.ok) return error(400, "INVALID_JSON", "Request body must be a valid JSON object.");
      const body = parsed.value;
      if (!allowed(body, ["title"])) return error(400, "UNKNOWN_FIELDS", "Only the title field is accepted.");
      if (typeof body.title !== "string" || !body.title.trim()) return error(400, "INVALID_TITLE", "Title is required and must be a non-empty string.");
      const title = body.title.trim();
      if (title.length > MAX_TITLE_LENGTH) return error(400, "TITLE_TOO_LONG", `Title must be ${MAX_TITLE_LENGTH} characters or fewer.`);
      if (!TABLE_NAME || !QUEUE_URL) return error(500, "CONFIGURATION_ERROR", "Service configuration is incomplete.");

      const now = new Date().toISOString();
      const task: Task = { taskId: randomUUID(), title, status: "PENDING", createdAt: now, updatedAt: now };
      await db.send(new PutCommand({ TableName: TABLE_NAME, Item: { ...key(task.taskId), ...task } }));
      try {
        await sqs.send(new SendMessageCommand({ QueueUrl: QUEUE_URL, MessageBody: JSON.stringify({ taskId: task.taskId }) }));
      } catch (sendError) {
        console.error("Failed to enqueue task", { taskId: task.taskId, errorName: (sendError as Error)?.name });
        return error(503, "QUEUE_UNAVAILABLE", "Task was created but could not be queued. Retry processing later.");
      }
      return response(202, task, { "location": `/tasks/${task.taskId}` });
    }

    if (path === "/tasks" && method === "GET") {
      const params = event.queryStringParameters ?? {};
      const requested = Number(params.limit ?? DEFAULT_LIMIT);
      if (!Number.isInteger(requested) || requested < 1) return error(400, "INVALID_LIMIT", "limit must be a positive integer.");
      const limit = Math.min(requested, MAX_LIMIT);
      let exclusiveStartKey: Record<string, unknown> | undefined;
      if (params.cursor) {
        exclusiveStartKey = cursorDecode(params.cursor);
        if (!exclusiveStartKey) return error(400, "INVALID_CURSOR", "cursor is invalid.");
      }
      const result = await db.send(new ScanCommand({
        TableName: TABLE_NAME,
        FilterExpression: "begins_with(PK, :prefix) AND SK = :sk",
        ExpressionAttributeValues: { ":prefix": "TASK#", ":sk": "METADATA" },
        Limit: limit,
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {})
      }));
      return response(200, {
        tasks: result.Items ?? [],
        nextCursor: result.LastEvaluatedKey ? cursorEncode(result.LastEvaluatedKey) : null
      });
    }

    const match = path.match(/^\/tasks\/([^/]+)$/);
    if (match) {
      let taskId: string;
      try { taskId = decodeURIComponent(match[1]); } catch { return error(400, "INVALID_TASK_ID", "Task ID is malformed."); }
      if (!taskId.trim()) return error(400, "INVALID_TASK_ID", "Task ID is required.");

      if (method === "GET") {
        const result = await db.send(new GetCommand({ TableName: TABLE_NAME, Key: key(taskId) }));
        if (!result.Item) return error(404, "TASK_NOT_FOUND", "Task not found.");
        return response(200, result.Item);
      }

      if (method === "PATCH") {
        const parsed = parseBody(event.body);
        if (!parsed.ok) return error(400, "INVALID_JSON", "Request body must be a valid JSON object.");
        const body = parsed.value;
        if (!allowed(body, ["title", "status"])) return error(400, "UNKNOWN_FIELDS", "Only title and status fields may be updated.");
        const updates: string[] = [];
        const values: Record<string, unknown> = { ":updatedAt": new Date().toISOString() };
        const names: Record<string, string> = { "#updatedAt": "updatedAt" };
        if (body.title !== undefined) {
          if (typeof body.title !== "string" || !body.title.trim()) return error(400, "INVALID_TITLE", "Title must be a non-empty string.");
          const title = body.title.trim();
          if (title.length > MAX_TITLE_LENGTH) return error(400, "TITLE_TOO_LONG", `Title must be ${MAX_TITLE_LENGTH} characters or fewer.`);
          names["#title"] = "title"; values[":title"] = title; updates.push("#title = :title");
        }
        if (body.status !== undefined) {
          if (!validStatus(body.status)) return error(400, "INVALID_STATUS", "Status must be PENDING, IN_PROGRESS, or COMPLETED.");
          names["#status"] = "status"; values[":status"] = body.status; updates.push("#status = :status");
        }
        if (!updates.length) return error(400, "EMPTY_UPDATE", "Provide title and/or status to update.");
        updates.push("#updatedAt = :updatedAt");
        try {
          const result = await db.send(new UpdateCommand({
            TableName: TABLE_NAME, Key: key(taskId), UpdateExpression: "SET " + updates.join(", "),
            ExpressionAttributeNames: names, ExpressionAttributeValues: values,
            ConditionExpression: "attribute_exists(PK)", ReturnValues: "ALL_NEW"
          }));
          return response(200, result.Attributes ?? {});
        } catch (e: any) {
          if (e?.name === "ConditionalCheckFailedException") return error(404, "TASK_NOT_FOUND", "Task not found.");
          throw e;
        }
      }

      if (method === "DELETE") {
        try {
          await db.send(new DeleteCommand({ TableName: TABLE_NAME, Key: key(taskId), ConditionExpression: "attribute_exists(PK)" }));
          return response(204);
        } catch (e: any) {
          if (e?.name === "ConditionalCheckFailedException") return error(404, "TASK_NOT_FOUND", "Task not found.");
          throw e;
        }
      }
    }

    return error(404, "ROUTE_NOT_FOUND", "Route not found.");
  } catch (e) {
    console.error("Unhandled API error", { errorName: (e as Error)?.name });
    return error(500, "INTERNAL_ERROR", "An unexpected error occurred.");
  }
};

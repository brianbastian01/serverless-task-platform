import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { randomUUID } from "crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, GetCommand, ScanCommand, UpdateCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE_NAME = process.env.TASKS_TABLE!;

type TaskStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED";
type Task = { taskId: string; title: string; status: TaskStatus; createdAt: string; updatedAt: string };

const response = (statusCode: number, body: object): APIGatewayProxyResultV2 => ({
  statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(body)
});
const key = (taskId: string) => ({ PK: `TASK#${taskId}`, SK: "METADATA" });
const validStatus = (value: unknown): value is TaskStatus => ["PENDING", "IN_PROGRESS", "COMPLETED"].includes(String(value));

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  const path = event.rawPath;
  const method = event.requestContext?.http?.method ?? (event as any).httpMethod;

  if (path === "/health" && method === "GET") {
    return response(200, { status: "healthy", service: "serverless-task-platform" });
  }

  if (path === "/tasks" && method === "POST") {
    let body: any;
    try { body = JSON.parse(event.body ?? "{}"); } catch { return response(400, { message: "Invalid JSON body" }); }
    if (typeof body.title !== "string" || !body.title.trim()) return response(400, { message: "Title is required" });
    const now = new Date().toISOString();
    const task: Task = { taskId: randomUUID(), title: body.title.trim(), status: "PENDING", createdAt: now, updatedAt: now };
    await db.send(new PutCommand({ TableName: TABLE_NAME, Item: { ...key(task.taskId), ...task } }));
    return response(201, task);
  }

  if (path === "/tasks" && method === "GET") {
    const result = await db.send(new ScanCommand({
      TableName: TABLE_NAME,
      FilterExpression: "begins_with(PK, :prefix) AND SK = :sk",
      ExpressionAttributeValues: { ":prefix": "TASK#", ":sk": "METADATA" }
    }));
    return response(200, { tasks: result.Items ?? [] });
  }

  const match = path.match(/^\/tasks\/([^/]+)$/);
  if (match) {
    const taskId = decodeURIComponent(match[1]);
    if (method === "GET") {
      const result = await db.send(new GetCommand({ TableName: TABLE_NAME, Key: key(taskId) }));
      if (!result.Item) return response(404, { message: "Task not found" });
      return response(200, result.Item);
    }

    if (method === "PATCH") {
      let body: any;
      try { body = JSON.parse(event.body ?? "{}"); } catch { return response(400, { message: "Invalid JSON body" }); }
      const updates: string[] = [];
      const values: Record<string, unknown> = { ":updatedAt": new Date().toISOString() };
      const names: Record<string, string> = { "#updatedAt": "updatedAt" };
      if (body.title !== undefined) {
        if (typeof body.title !== "string" || !body.title.trim()) return response(400, { message: "Title must be a non-empty string" });
        names["#title"] = "title"; values[":title"] = body.title.trim(); updates.push("#title = :title");
      }
      if (body.status !== undefined) {
        if (!validStatus(body.status)) return response(400, { message: "Status must be PENDING, IN_PROGRESS, or COMPLETED" });
        names["#status"] = "status"; values[":status"] = body.status; updates.push("#status = :status");
      }
      if (!updates.length) return response(400, { message: "Provide title and/or status to update" });
      updates.push("#updatedAt = :updatedAt");
      try {
        const result = await db.send(new UpdateCommand({
          TableName: TABLE_NAME, Key: key(taskId),
          UpdateExpression: "SET " + updates.join(", "),
          ExpressionAttributeNames: names, ExpressionAttributeValues: values,
          ConditionExpression: "attribute_exists(PK)", ReturnValues: "ALL_NEW"
        }));
        return response(200, result.Attributes ?? {});
      } catch (error: any) {
        if (error?.name === "ConditionalCheckFailedException") return response(404, { message: "Task not found" });
        throw error;
      }
    }

    if (method === "DELETE") {
      try {
        await db.send(new DeleteCommand({
          TableName: TABLE_NAME, Key: key(taskId),
          ConditionExpression: "attribute_exists(PK)"
        }));
        return { statusCode: 204, headers: { "content-type": "application/json" }, body: "" };
      } catch (error: any) {
        if (error?.name === "ConditionalCheckFailedException") return response(404, { message: "Task not found" });
        throw error;
      }
    }
  }

  return response(404, { message: "Route not found" });
};

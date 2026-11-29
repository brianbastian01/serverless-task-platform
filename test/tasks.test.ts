const mockDbSend = jest.fn();
const mockSqsSend = jest.fn();
jest.mock("@aws-sdk/client-dynamodb", () => ({ DynamoDBClient: class {} }));
jest.mock("@aws-sdk/lib-dynamodb", () => {
  class Command { constructor(public input: any) {} }
  return {
    DynamoDBDocumentClient: { from: () => ({ send: mockDbSend }) },
    PutCommand: class PutCommand extends Command {},
    GetCommand: class GetCommand extends Command {},
    ScanCommand: class ScanCommand extends Command {},
    UpdateCommand: class UpdateCommand extends Command {},
    DeleteCommand: class DeleteCommand extends Command {}
  };
});
jest.mock("@aws-sdk/client-sqs", () => ({
  SQSClient: class { send = mockSqsSend; },
  SendMessageCommand: class { constructor(public input: any) {} }
}));

process.env.TASKS_TABLE = "test-table";
process.env.TASK_QUEUE_URL = "test-queue";
import { handler } from "../src/functions/api/handler";
import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";
const invoke = (evt: any) => handler(evt as any) as Promise<APIGatewayProxyStructuredResultV2>;

const event = (method: string, path: string, body?: string, query?: Record<string, string>) => ({
  rawPath: path, body, queryStringParameters: query,
  requestContext: { http: { method } }
} as any);

const parsed = (r: any) => JSON.parse(r.body);

describe("task API", () => {
  beforeEach(() => { mockDbSend.mockReset(); mockSqsSend.mockReset(); });

  test("health", async () => {
    const r = await invoke(event("GET", "/health"));
    expect(r.statusCode).toBe(200);
    expect(parsed(r).status).toBe("healthy");
  });

  test("invalid JSON is a structured 400", async () => {
    const r = await invoke(event("POST", "/tasks", "{"));
    expect(r.statusCode).toBe(400);
    expect(parsed(r).error.code).toBe("INVALID_JSON");
    expect(mockDbSend).not.toHaveBeenCalled();
  });

  test("rejects unknown create fields", async () => {
    const r = await invoke(event("POST", "/tasks", JSON.stringify({ title: "x", extra: true })));
    expect(r.statusCode).toBe(400);
    expect(parsed(r).error.code).toBe("UNKNOWN_FIELDS");
  });

  test("rejects blank title", async () => {
    const r = await invoke(event("POST", "/tasks", JSON.stringify({ title: "  " })));
    expect(r.statusCode).toBe(400);
  });

  test("rejects oversized title", async () => {
    const r = await invoke(event("POST", "/tasks", JSON.stringify({ title: "x".repeat(201) })));
    expect(r.statusCode).toBe(400);
    expect(parsed(r).error.code).toBe("TITLE_TOO_LONG");
  });

  test("creates and enqueues task", async () => {
    mockDbSend.mockResolvedValue({});
    mockSqsSend.mockResolvedValue({});
    const r = await invoke(event("POST", "/tasks", JSON.stringify({ title: "  Demo  " })));
    expect(r.statusCode).toBe(202);
    expect(r.headers?.location).toMatch(/^\/tasks\//);
    expect(parsed(r).title).toBe("Demo");
    expect(parsed(r).status).toBe("PENDING");
    expect(mockDbSend).toHaveBeenCalledTimes(1);
    expect(mockSqsSend).toHaveBeenCalledTimes(1);
    const message = JSON.parse(mockSqsSend.mock.calls[0][0].input.MessageBody);
    expect(message.taskId).toBe(parsed(r).taskId);
  });

  test("queue failure returns 503", async () => {
    mockDbSend.mockResolvedValue({});
    mockSqsSend.mockRejectedValue(new Error("queue unavailable"));
    const r = await invoke(event("POST", "/tasks", JSON.stringify({ title: "task" })));
    expect(r.statusCode).toBe(503);
    expect(parsed(r).error.code).toBe("QUEUE_UNAVAILABLE");
  });

  test("list supports cursor and clamps limit", async () => {
    mockDbSend.mockResolvedValue({ Items: [], LastEvaluatedKey: { PK: "TASK#x", SK: "METADATA" } });
    const r = await invoke(event("GET", "/tasks", undefined, { limit: "500" }));
    expect(r.statusCode).toBe(200);
    expect(parsed(r).nextCursor).toBeTruthy();
    expect(mockDbSend.mock.calls[0][0].input.Limit).toBe(100);
  });

  test("rejects invalid cursor", async () => {
    const r = await invoke(event("GET", "/tasks", undefined, { cursor: "invalid" }));
    expect(r.statusCode).toBe(400);
  });

  test("rejects invalid limit", async () => {
    const r = await invoke(event("GET", "/tasks", undefined, { limit: "0" }));
    expect(r.statusCode).toBe(400);
  });

  test("returns 404 when task missing", async () => {
    mockDbSend.mockResolvedValue({ Item: undefined });
    const r = await invoke(event("GET", "/tasks/not-found"));
    expect(r.statusCode).toBe(404);
    expect(parsed(r).error.code).toBe("TASK_NOT_FOUND");
  });

  test("rejects invalid patch status", async () => {
    const r = await invoke(event("PATCH", "/tasks/a", JSON.stringify({ status: "WRONG" })));
    expect(r.statusCode).toBe(400);
    expect(mockDbSend).not.toHaveBeenCalled();
  });

  test("rejects empty patch", async () => {
    const r = await invoke(event("PATCH", "/tasks/a", JSON.stringify({})));
    expect(r.statusCode).toBe(400);
    expect(parsed(r).error.code).toBe("EMPTY_UPDATE");
  });

  test("rejects unknown patch fields", async () => {
    const r = await invoke(event("PATCH", "/tasks/a", JSON.stringify({ title: "ok", other: 1 })));
    expect(r.statusCode).toBe(400);
  });

  test("updates task", async () => {
    mockDbSend.mockResolvedValue({ Attributes: { taskId: "a", status: "COMPLETED" } });
    const r = await invoke(event("PATCH", "/tasks/a", JSON.stringify({ status: "COMPLETED" })));
    expect(r.statusCode).toBe(200);
    expect(parsed(r).status).toBe("COMPLETED");
  });

  test("delete returns 204", async () => {
    mockDbSend.mockResolvedValue({});
    const r = await invoke(event("DELETE", "/tasks/a"));
    expect(r.statusCode).toBe(204);
    expect(r.body).toBe("");
  });

  test("unknown route returns standardized 404", async () => {
    const r = await invoke(event("GET", "/nope"));
    expect(r.statusCode).toBe(404);
    expect(parsed(r).error.code).toBe("ROUTE_NOT_FOUND");
  });

  test("unexpected DB error returns standardized 500", async () => {
    mockDbSend.mockRejectedValue(new Error("sensitive internals"));
    const r = await invoke(event("GET", "/tasks"));
    expect(r.statusCode).toBe(500);
    expect(parsed(r).error.message).not.toContain("sensitive");
  });
});

const mockSend = jest.fn();
jest.mock("@aws-sdk/client-dynamodb", () => ({ DynamoDBClient: class {} }));
jest.mock("@aws-sdk/lib-dynamodb", () => {
  class Command { constructor(public input: any) {} }
  return {
    DynamoDBDocumentClient: { from: () => ({ send: mockSend }) },
    PutCommand: class PutCommand extends Command {},
    GetCommand: class GetCommand extends Command {},
    ScanCommand: class ScanCommand extends Command {},
    UpdateCommand: class UpdateCommand extends Command {},
    DeleteCommand: class DeleteCommand extends Command {}
  };
});

import { handler } from "../src/functions/api/handler";

const event = (method: string, path: string, body?: string) => ({
  rawPath: path,
  body,
  requestContext: { http: { method } }
} as any);

describe("task endpoints", () => {
  beforeEach(() => mockSend.mockReset());

  test("health endpoint remains healthy", async () => {
    const result: any = await handler(event("GET", "/health"));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body).status).toBe("healthy");
  });

  test("rejects missing title", async () => {
    const result: any = await handler(event("POST", "/tasks", JSON.stringify({})));
    expect(result.statusCode).toBe(400);
    expect(mockSend).not.toHaveBeenCalled();
  });

  test("creates a task", async () => {
    mockSend.mockResolvedValue({});
    const result: any = await handler(event("POST", "/tasks", JSON.stringify({ title: "  Demo task " })));
    const task = JSON.parse(result.body);
    expect(result.statusCode).toBe(201);
    expect(task.title).toBe("Demo task");
    expect(task.status).toBe("PENDING");
    expect(task.taskId).toBeTruthy();
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  test("lists tasks", async () => {
    mockSend.mockResolvedValue({ Items: [{ taskId: "abc" }] });
    const result: any = await handler(event("GET", "/tasks"));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body).tasks).toHaveLength(1);
  });

  test("returns 404 for a missing task", async () => {
    mockSend.mockResolvedValue({ Item: undefined });
    const result: any = await handler(event("GET", "/tasks/nope"));
    expect(result.statusCode).toBe(404);
  });

  test("rejects invalid status updates", async () => {
    const result: any = await handler(event("PATCH", "/tasks/abc", JSON.stringify({ status: "BAD" })));
    expect(result.statusCode).toBe(400);
    expect(mockSend).not.toHaveBeenCalled();
  });

  test("updates a task", async () => {
    mockSend.mockResolvedValue({ Attributes: { taskId: "abc", status: "COMPLETED" } });
    const result: any = await handler(event("PATCH", "/tasks/abc", JSON.stringify({ status: "COMPLETED" })));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body).status).toBe("COMPLETED");
  });

  test("deletes a task", async () => {
    mockSend.mockResolvedValue({});
    const result: any = await handler(event("DELETE", "/tasks/abc"));
    expect(result.statusCode).toBe(204);
  });
});

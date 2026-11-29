const mockSend = jest.fn();
jest.mock("@aws-sdk/client-dynamodb", () => ({ DynamoDBClient: class {} }));
jest.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: { from: () => ({ send: mockSend }) },
  UpdateCommand: class { constructor(public input: any) {} }
}));
process.env.TASKS_TABLE = "test-table";
import { handler } from "../src/functions/worker/handler";
import type { SQSBatchResponse } from "aws-lambda";
const invoke = (evt: any) => handler(evt as any, {} as any, undefined as any) as Promise<SQSBatchResponse>;

describe("SQS worker", () => {
  beforeEach(() => mockSend.mockReset());
  test("updates task through processing to completed", async () => {
    mockSend.mockResolvedValue({});
    const result = await invoke({ Records: [{ messageId: "m1", body: JSON.stringify({ taskId: "t1" }) }] } as any);
    expect(result.batchItemFailures).toEqual([]);
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSend.mock.calls[0][0].input.ExpressionAttributeValues[":inProgress"]).toBe("IN_PROGRESS");
    expect(mockSend.mock.calls[1][0].input.ExpressionAttributeValues[":completed"]).toBe("COMPLETED");
  });
  test("returns partial batch failure when processing fails", async () => {
    mockSend.mockRejectedValue(new Error("db error"));
    const result = await invoke({ Records: [{ messageId: "m2", body: JSON.stringify({ taskId: "t2" }) }] } as any);
    expect(result.batchItemFailures).toEqual([{ itemIdentifier: "m2" }]);
  });
  test("malformed message is returned as failure", async () => {
    const result = await invoke({ Records: [{ messageId: "m3", body: "bad json" }] } as any);
    expect(result.batchItemFailures).toEqual([{ itemIdentifier: "m3" }]);
  });
});

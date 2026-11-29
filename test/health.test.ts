import { handler } from "../src/functions/api/handler";

describe("health endpoint", () => {
  it("returns healthy", async () => {
    const result: any = await handler({
      rawPath: "/health",
      requestContext: { http: { method: "GET" } }
    } as any);
    expect(result).toMatchObject({ statusCode: 200 });
    expect(JSON.parse(result.body)).toEqual({
      status: "healthy",
      service: "serverless-task-platform"
    });
  });
});

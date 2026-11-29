import { handler } from "../src/functions/api/handler";

describe("health endpoint", () => {
  it("returns healthy", async () => {
    const result = await handler({ rawPath: "/health" } as any);
    expect(result).toMatchObject({ statusCode: 200 });
    expect(JSON.parse((result as any).body)).toEqual({
      status: "healthy",
      service: "serverless-task-platform"
    });
  });
});

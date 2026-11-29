# Serverless Task Platform

A portfolio-grade serverless task API built with TypeScript, Node.js 22, AWS Lambda, API Gateway HTTP API, DynamoDB, SQS, AWS CDK v2 and Jest.

## Architecture

```mermaid
flowchart LR
  Client --> API[API Gateway HTTP API]
  API --> Lambda[API Lambda]
  Lambda --> DDB[(DynamoDB)]
  Lambda --> SQS[SQS Task Queue]
  SQS --> Worker[Worker Lambda]
  Worker --> DDB
  SQS --> DLQ[Dead Letter Queue]
```

## Features

- CRUD task API and health endpoint
- Request validation and consistent error envelopes
- Async task processing through SQS
- Worker status lifecycle: `PENDING` → `IN_PROGRESS` → `COMPLETED`
- SQS retry and dead-letter queue
- Cursor-based list pagination (limit 1–100)
- DynamoDB point-in-time recovery and managed encryption
- AWS CDK infrastructure as code
- Unit tests for API and worker paths
- GitHub Actions build, test and infrastructure synthesis

## API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/tasks` | Create and enqueue task |
| GET | `/tasks?limit=20&cursor=...` | List tasks |
| GET | `/tasks/{taskId}` | Retrieve task |
| PATCH | `/tasks/{taskId}` | Update title/status |
| DELETE | `/tasks/{taskId}` | Delete task |

Statuses: `PENDING`, `IN_PROGRESS`, `COMPLETED`.

### Create task

```http
POST /tasks
Content-Type: application/json
```

```json
{ "title": "Generate monthly report" }
```

Returns `202 Accepted` with task data and a `Location` header. The worker processes the queued task asynchronously.

### Error format

```json
{
  "error": {
    "code": "INVALID_TITLE",
    "message": "Title is required and must be a non-empty string."
  }
}
```

## Local development

Prerequisites: Node.js 22 and npm.

```bash
npm ci
npm run build
npm test -- --runInBand
npm run synth
```

No AWS deployment is needed to build, test or synthesize the infrastructure.

## AWS deployment (optional)

Default region: `ap-southeast-1`.

```bash
npx cdk bootstrap
npm run deploy
```

Deploy only when you intentionally want to provision real AWS resources and incur potential costs. The stack retains the DynamoDB table by default.

## Design notes

- API Lambda validates and persists a task before enqueueing it.
- The worker is idempotency-aware for duplicate deliveries when a task has already moved beyond `PENDING`.
- SQS partial batch responses allow failed records to retry independently.
- DynamoDB uses on-demand billing, managed encryption and point-in-time recovery.
- The list endpoint uses Scan pagination. For a larger production workload, replace this with a Query-based access pattern/index to avoid table scans.
- The worker currently represents business processing with a simple completion transition; replace that section with real task-specific logic for an actual product.

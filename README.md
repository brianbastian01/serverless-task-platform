# Serverless Task Platform

A production-minded serverless backend built with **TypeScript, AWS CDK, AWS Lambda, API Gateway, Amazon SQS, and DynamoDB**.

The platform exposes a REST API for managing tasks and uses an asynchronous queue-based workflow to process tasks reliably. Infrastructure is defined as code with AWS CDK, and the project includes automated tests for API and worker behavior.

## Architecture

```mermaid
flowchart LR
    Client[Client] --> API[Amazon API Gateway HTTP API]
    API --> ApiLambda[API Lambda]
    ApiLambda --> DB[(Amazon DynamoDB)]
    ApiLambda --> Queue[Amazon SQS Task Queue]
    Queue --> Worker[Worker Lambda]
    Worker --> DB
    Queue --> DLQ[Dead-Letter Queue]
```

### Request and processing flow

1. A client sends a request to the HTTP API.
2. API Gateway routes the request to the API Lambda.
3. The API validates the request and persists task data in DynamoDB.
4. For tasks requiring processing, the API places a message on SQS.
5. The Worker Lambda consumes messages and processes tasks asynchronously.
6. Failed messages are retried and eventually moved to the dead-letter queue (DLQ) after the configured retry limit.

## Technology Stack

| Technology | Purpose |
|---|---|
| TypeScript | Application code and type safety |
| Node.js 22 | Lambda runtime |
| AWS CDK | Infrastructure as Code |
| Amazon API Gateway HTTP API | REST API entry point |
| AWS Lambda | API and background worker compute |
| Amazon SQS | Asynchronous task processing |
| Amazon SQS DLQ | Failed-message isolation |
| Amazon DynamoDB | Persistent task storage |
| Jest | Automated testing |

## Key Design Decisions

- **Asynchronous processing:** API requests do not need to wait for background task execution.
- **Queue-based decoupling:** API and worker components can scale independently.
- **Retry and failure isolation:** SQS retries failed messages and routes repeatedly failing messages to a DLQ.
- **Partial batch failure handling:** the worker reports individual message failures so successful messages in the same batch do not need to be retried.
- **Serverless architecture:** managed services reduce infrastructure operational overhead and scale based on demand.
- **Infrastructure as Code:** AWS resources are defined and synthesized through CDK.
- **DynamoDB on-demand capacity:** the table uses `PAY_PER_REQUEST` billing.
- **Data protection:** DynamoDB encryption at rest and point-in-time recovery are enabled.
- **Data retention:** the DynamoDB table is configured to be retained when the stack is removed.

## AWS Configuration

The synthesized infrastructure currently includes:

| Resource | Configuration |
|---|---|
| API Lambda | Node.js 22, 256 MB memory, 15-second timeout |
| Worker Lambda | Node.js 22, 256 MB memory, 30-second timeout |
| Main SQS queue | 4-day message retention |
| Queue visibility timeout | 90 seconds |
| Maximum receive attempts | 3 |
| SQS batch size | 5 |
| DLQ retention | 14 days |
| DynamoDB | On-demand billing, encryption, point-in-time recovery |
| API Gateway | HTTP API, `$default` stage, auto-deploy |

> These values reflect the current synthesized stack and can be changed in the CDK configuration.

## API

The API is exposed through API Gateway and routed to the API Lambda.

The current implementation supports task-oriented operations, including:

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/health` | Health check |
| `POST` | `/tasks` | Create and enqueue a task |
| `GET` | `/tasks` | Retrieve tasks |
| `GET` | `/tasks/{taskId}` | Retrieve a task by ID |
| `PATCH` | `/tasks/{taskId}` | Update a task |
| `DELETE` | `/tasks/{taskId}` | Delete a task |

> Confirm the exact route set and request/response schemas against the API handler before publishing this README.

### Example: Create a task

```bash
curl -X POST "$API_URL/tasks" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Example task",
    "description": "Process this task asynchronously"
  }'
```

A successful create request returns an accepted response and a task identifier. The task is then processed asynchronously by the worker.

## Project Structure

```text
.
├── src/
│   ├── functions/
│   │   ├── api/          # API Lambda handler
│   │   └── worker/       # SQS-triggered worker
│   └── ...
├── test/                 # Jest tests
├── infra/                # CDK infrastructure (if organized separately)
├── cdk.json
├── package.json
└── tsconfig.json
```

> Adjust this tree to match the repository's actual directory structure before publishing.

## Prerequisites

- Node.js 22 recommended
- npm
- AWS CLI configured with credentials for your target AWS account and region
- AWS CDK CLI (or use `npx cdk`)

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Build

```bash
npm run build
```

### 3. Run tests

```bash
npm test
```

### 4. Synthesize the infrastructure

```bash
npx cdk synth
```

### 5. Deploy (optional)

Bootstrap the target AWS environment if it has not already been bootstrapped:

```bash
npx cdk bootstrap
```

Deploy the stack:

```bash
npx cdk deploy
```

> Deployment is intentionally optional. The project can be built, tested, and synthesized locally without deploying AWS resources.

## Testing

The automated tests cover the API and worker behavior, including success paths and error scenarios.

Run the test suite:

```bash
npm test
```

Build the TypeScript project:

```bash
npm run build
```

Synthesize the AWS infrastructure:

```bash
npx cdk synth
```

## Reliability and Failure Handling

- SQS provides buffering between API requests and background processing.
- Messages are retried when processing fails.
- Messages exceeding the retry limit are moved to the DLQ.
- The worker uses partial batch response handling to isolate failures within a batch.
- API errors are returned with structured responses rather than exposing internal exception details.

## Security Considerations

- Lambda functions use IAM roles with service-specific permissions.
- DynamoDB is encrypted at rest.
- API Gateway CORS is configured in the CDK stack.
- Avoid committing secrets, credentials, environment files, or AWS account-specific values.
- Before production use, add authentication/authorization, request throttling, monitoring/alerting, and any required input validation or rate-limiting controls.

## Future Improvements

- Add authentication and authorization (for example, JWT-based access).
- Add API throttling and stronger abuse protection.
- Add structured logging, metrics, dashboards, and alarms.
- Add integration and end-to-end tests.
- Add CI/CD with automated build, test, synth, and deployment stages.
- Add idempotency protections for task creation and processing.
- Add API documentation with OpenAPI/Swagger.
- Add operational runbooks for DLQ inspection and replay.

## Portfolio Highlights

This project demonstrates:

- Designing an event-driven, serverless architecture
- Building REST APIs with TypeScript and AWS Lambda
- Decoupling synchronous API requests from asynchronous workloads
- Implementing queue retry strategies and dead-letter handling
- Handling partial failures in SQS batch processing
- Modeling and persisting data with DynamoDB
- Defining cloud infrastructure using AWS CDK
- Testing serverless application behavior with Jest

---

**Status:** Local build and CDK synthesis have been verified. The main test suites reported 32 passing tests; the earlier full test command also discovered obsolete backup directories containing outdated tests. Remove those backup directories from the local workspace or configure Jest to exclude them before treating the full test run as clean.

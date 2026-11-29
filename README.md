# Serverless Task Platform

Portfolio project demonstrating a cloud-native task backend using TypeScript, AWS Lambda, API Gateway HTTP API, DynamoDB, SQS, AWS CDK, and Jest.

## API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/tasks` | Create a task (`{ "title": "..." }`) |
| GET | `/tasks` | List tasks |
| GET | `/tasks/{taskId}` | Get a task |
| PATCH | `/tasks/{taskId}` | Update `title` and/or `status` |
| DELETE | `/tasks/{taskId}` | Delete a task |

Task statuses: `PENDING`, `IN_PROGRESS`, `COMPLETED`.

## Local validation

Requires Node.js 22 and npm.

\`\`\`bash
npm install
npm run build
npm test
\`\`\`

## AWS

Default region: `ap-southeast-1`. `npm run synth` synthesizes the CDK stack. `npm run deploy` deploys it; do not run deploy unless intentionally provisioning AWS resources.

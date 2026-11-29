# Serverless Task Platform
A portfolio project demonstrating a cloud-native, event-driven task backend using TypeScript and AWS.

## Architecture
- API Gateway HTTP API
- AWS Lambda (Node.js 22)
- DynamoDB
- SQS + dead-letter queue
- AWS CDK v2
- Jest tests and GitHub Actions CI

## Local
Requirements: Node.js 22, npm.
\`\`\`bash
npm install
npm run build
npm test
\`\`\`

## AWS
Configure credentials first. Default region: ap-southeast-1.
\`\`\`bash
npm run synth
npm run deploy
\`\`\`
No deployment is performed by the setup script.

## Endpoint
- GET /health

## Roadmap
- [x] Initial infrastructure scaffold and health endpoint
- [ ] CRUD tasks
- [ ] Authentication / tenant isolation
- [ ] Async task processing, idempotency, retries
- [ ] Observability and integration tests

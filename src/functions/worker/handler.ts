import { SQSHandler } from "aws-lambda";

export const handler: SQSHandler = async (event) => {
  for (const record of event.Records) {
    console.log("Processing task message", { messageId: record.messageId, body: record.body });
  }
};

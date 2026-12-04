import type { ErrorCode, ErrorResponse, VndAmount } from "@auction/contracts";
import type { FastifyReply, FastifyRequest } from "fastify";

export class AppError extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly extras?: { minimum?: VndAmount; fields?: Record<string, string> },
  ) {
    super(message);
  }
}

export function sendError(
  req: FastifyRequest,
  reply: FastifyReply,
  httpStatus: number,
  code: ErrorCode,
  message: string,
  extras?: { minimum?: VndAmount; fields?: Record<string, string> },
): FastifyReply {
  const body: ErrorResponse = {
    error: {
      code,
      message,
      correlationId: String(req.id),
      ...(extras?.minimum ? { minimum: extras.minimum } : {}),
      ...(extras?.fields ? { fields: extras.fields } : {}),
    },
  };
  return reply.status(httpStatus).send(body);
}

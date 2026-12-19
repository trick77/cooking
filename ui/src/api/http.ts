// The fetch wrapper every API module goes through: same-origin requests with
// cookies, JSON in and out, and typed errors (see the error classes below).

// ApiError is any non-2xx answer; `message` is the server's German error text
// or the caller's German fallback.
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

// AuthRequiredError signals a 401: the caller needs a session.
export class AuthRequiredError extends ApiError {
  constructor() {
    super(401, "Du bist nicht angemeldet.");
    this.name = "AuthRequiredError";
  }
}

// SaveConflictError is the 409 on recipe creation: either similar titles
// (no force) or the same source URL.
export class SaveConflictError extends ApiError {
  readonly similar?: { id: number; title: string }[];
  readonly duplicateOf?: { id: number; title: string };

  constructor(
    message: string,
    similar?: { id: number; title: string }[],
    duplicateOf?: { id: number; title: string },
  ) {
    super(409, message);
    this.name = "SaveConflictError";
    this.similar = similar;
    this.duplicateOf = duplicateOf;
  }
}

export const API_BASE = "/api/v1";

// RequestOptions is RequestInit plus `json`: a body that is stringified and
// sent as Content-Type: application/json. Pass `body` for anything else
// (multipart uploads).
export type RequestOptions = Omit<RequestInit, "body"> & {
  json?: unknown;
  body?: BodyInit | null;
};

interface ErrorBody {
  error?: string;
  similar?: { id: number; title: string }[];
  duplicate_of?: { id: number; title: string };
}

async function readErrorBody(response: Response): Promise<ErrorBody> {
  try {
    return (await response.json()) as ErrorBody;
  } catch {
    // Empty or not JSON: no server text.
    return {};
  }
}

async function toApiError(response: Response, fallback: string) {
  const body = await readErrorBody(response);
  if (response.status === 401) return new AuthRequiredError();
  const message = body.error ? body.error : fallback;
  if (response.status === 409) {
    return new SaveConflictError(message, body.similar, body.duplicate_of);
  }
  return new ApiError(response.status, message);
}

function withJSONBody(init: RequestInit, json: unknown): RequestInit {
  const headers = Object.fromEntries(new Headers(init.headers));
  delete headers["content-type"];
  headers["Content-Type"] = "application/json";
  return { ...init, headers, body: JSON.stringify(json) };
}

// request sends the call and throws ApiError (or a subclass) on non-2xx;
// `fallback` is the German message used when the body has none. It returns
// the response for callers that read a body themselves.
export async function request(
  path: string,
  fallback: string,
  options?: RequestOptions,
): Promise<Response> {
  const { json, ...init } = options ?? {};
  const response = await fetch(
    path,
    json === undefined ? init : withJSONBody(init, json),
  );
  if (!response.ok) throw await toApiError(response, fallback);
  return response;
}

// requestJSON is request plus decoding the JSON answer.
export async function requestJSON<T>(
  path: string,
  fallback: string,
  options?: RequestOptions,
): Promise<T> {
  const response = await request(path, fallback, options);
  return (await response.json()) as T;
}

// requestVoid is request for endpoints that answer 204 without a body.
export async function requestVoid(
  path: string,
  fallback: string,
  options?: RequestOptions,
): Promise<void> {
  await request(path, fallback, options);
}

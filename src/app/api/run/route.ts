import { handleServerRun } from "@/lib/code-runner/server-runner";
import { authorizeApiRequest } from "@/lib/api-auth";

export async function POST(request: Request) {
  const auth = await authorizeApiRequest(request, { scope: "run" });
  if (!auth.ok) return auth.response;
  return handleServerRun(request);
}

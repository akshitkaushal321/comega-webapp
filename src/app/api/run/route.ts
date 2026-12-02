import { handleServerRun } from "@/lib/code-runner/server-runner";

export async function POST(request: Request) {
  return handleServerRun(request);
}

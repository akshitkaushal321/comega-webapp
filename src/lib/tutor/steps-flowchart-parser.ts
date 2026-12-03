import type { StepsFlowchartStep } from "@/components/tutor/steps-flowchart";

export interface StepsFlowchartBlock {
  steps: StepsFlowchartStep[];
  nodes: unknown[];
}

const DEFAULT_NODE_IDS = [
  ["question", "intent"],
  ["decision"],
  ["web", "knowledge"],
  ["response"],
];

/** Finds a complete JSON object in the response and accepts only our tagged block. */
export function parseStepsFlowchartBlock(response: string): StepsFlowchartBlock | null {
  for (let start = response.indexOf("{"); start !== -1; start = response.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let end = start; end < response.length; end++) {
      const char = response[end];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === "{") depth++;
      else if (char === "}" && --depth === 0) {
        const block = parseCandidate(response.slice(start, end + 1));
        if (block) return block;
        break;
      }
    }
  }
  return null;
}

function parseCandidate(json: string): StepsFlowchartBlock | null {
  try {
    const value: unknown = JSON.parse(json);
    if (!isRecord(value) || value.type !== "steps_flowchart" || !Array.isArray(value.steps) || !Array.isArray(value.nodes)) return null;

    const steps = value.steps.map((step, index): StepsFlowchartStep | null => {
      if (!isRecord(step)) return null;
      const title = typeof step.title === "string" ? step.title : typeof step.label === "string" ? step.label : null;
      const list = Array.isArray(step.subSteps) ? step.subSteps : Array.isArray(step.substeps) ? step.substeps : null;
      if (!title || !list || !list.every((item) => typeof item === "string")) return null;
      const refs = Array.isArray(step.nodeIds) ? step.nodeIds : Array.isArray(step.nodes) ? step.nodes : null;
      const nodeIds = refs
        ? refs.map((node) => typeof node === "string" ? node : isRecord(node) && typeof node.id === "string" ? node.id : "").filter(Boolean)
        : DEFAULT_NODE_IDS[index] ?? [];
      return { title, subSteps: list as string[], nodeIds };
    });

    if (steps.length === 0 || steps.some((step) => step === null)) return null;
    return { steps: steps as StepsFlowchartStep[], nodes: value.nodes };
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

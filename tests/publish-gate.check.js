import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The production job is allowed to start only for the explicit publish step.
// Expectations below are the current workflow, not a second copy of its if.

const DEV_PUSH_IS_ALLOWED = false;
const DISPATCH_OFF_MAIN_IS_ALLOWED = true;

const source = readFileSync(
  new URL("../.github/workflows/deploy.yml", import.meta.url),
  "utf8",
);

const CONDITIONS = {
  "github.event_name == 'workflow_dispatch' || github.ref_name != 'main'": (event, ref) =>
    event === "workflow_dispatch" || ref !== "main",
  "github.event_name == 'workflow_dispatch'": (event) => event === "workflow_dispatch",
  "github.event_name == 'workflow_dispatch' && github.ref_name == 'main'": (event, ref) =>
    event === "workflow_dispatch" && ref === "main",
};

function starts(text, event, ref) {
  const jobsAt = text.indexOf("\njobs:\n");
  if (jobsAt < 0) {
    throw new Error("deploy workflow has no jobs block");
  }
  const trigger = text.slice(0, jobsAt);
  if (!new RegExp("^ {2}" + event + ":", "m").test(trigger)) {
    return false;
  }
  if (event === "push") {
    const start = trigger.search(/^ {2}push:/m);
    const rest = trigger.slice(start);
    const boundary = rest.slice(1).search(/\n {2}[a-z]/);
    const block = boundary < 0 ? rest : rest.slice(0, boundary + 1);
    const bracket = block.match(/branches:\s*\[([^\]]+)\]/);
    if (!bracket) {
      throw new Error("push trigger has no branch list");
    }
    const names = bracket[1].split(",").map((name) => name.trim().replace(/['"]/g, ""));
    if (!names.includes(ref)) {
      return false;
    }
  }
  const conditionMatch = text.slice(jobsAt).match(/\n {4}if: \$\{\{([^}]+)\}\}/);
  if (!conditionMatch) {
    return true;
  }
  const condition = conditionMatch[1].replace(/\s+/g, " ").trim().replaceAll('"', "'");
  const rule = CONDITIONS[condition];
  if (!rule) {
    throw new Error(`unrecognised publish condition: ${condition}`);
  }
  return rule(event, ref);
}

function usesPublishGate(text) {
  return (
    text.includes("require_publish_checks.py") ||
    text.includes("/.github/workflows/deploy-worker.yml@") ||
    text.includes("/.github/workflows/validate-static.yml@")
  );
}

test("a valid production publish is allowed", () => {
  assert.equal(starts(source, "workflow_dispatch", "main"), true);
  assert.equal(usesPublishGate(source), true);
  assert.match(
    source,
    /ref: d1b1b308301c1413788a201bbcc128e117495f8d # atlas-infra production publish gate; waits for in-progress CI/,
  );
  assert.doesNotMatch(source, /c129326d68fcec0481eb475c4b101d6a3ffe7eb7/);
  assert.match(source, /ATLAS_PUBLISH_WAIT_SECONDS: "1800"/);
  assert.match(source, /timeout-minutes: 35/);
  const trigger = source.slice(0, source.indexOf("\njobs:\n"));
  assert.match(trigger, /^ {2}workflow_dispatch:/m);
  assert.doesNotMatch(trigger, /^ {2}push:/m);
});

test("a push to main is refused", () => {
  assert.equal(starts(source, "push", "main"), false);
  assert.equal(decisionDeploys(source, "skip"), false);
});

test("any other main event is refused", () => {
  for (const event of ["pull_request", "workflow_run", "schedule"]) {
    assert.equal(starts(source, event, "main"), false, event);
  }
});

test("a push to dev is refused", () => {
  assert.equal(starts(source, "push", "dev"), DEV_PUSH_IS_ALLOWED);
});

test("a dispatch off main still starts the deploy job", () => {
  assert.equal(starts(source, "workflow_dispatch", "dev"), DISPATCH_OFF_MAIN_IS_ALLOWED);
});

test("a push-to-main workflow is detected", () => {
  const invalid = [
    "on:",
    "  push:",
    "    branches: [main]",
    "jobs:",
    "  deploy:",
    "    uses: AtlasReaper311/atlas-infra/.github/workflows/deploy-worker.yml@example",
    "",
  ].join("\n");
  assert.equal(starts(invalid, "push", "main"), true);
  assert.equal(starts(source, "push", "main"), false);
});

function decisionDeploys(text, decision) {
  const gateRefuses = text.includes("steps.gate.outputs.decision == 'refuse'");
  const decideBlocksOthers = text.includes("steps.decide.outputs.decision != 'publish'");
  if (!gateRefuses && !decideBlocksOthers) {
    throw new Error("deploy workflow does not block a refused publish");
  }
  if (gateRefuses && decision === "refuse") {
    return false;
  }
  if (decideBlocksOthers && decision !== "publish") {
    return false;
  }
  if (text.includes("steps.gate.outputs.decision == 'publish'")) {
    return decision === "publish";
  }
  return decision === "publish";
}

test("a passed publish decision is allowed to deploy", () => {
  assert.equal(decisionDeploys(source, "publish"), true);
});

test("a refused publish decision does not deploy", () => {
  assert.match(source, /exit 1/);
  assert.match(source, /steps\.decide\.outputs\.decision != 'publish'/);
  assert.match(source, /Production was not published\./);
  assert.equal(decisionDeploys(source, "refuse"), false);
  assert.equal(decisionDeploys(source, "skip"), false);
});

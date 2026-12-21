import { withWorkflow } from "workflow/next";

// Keep local runs and pending approvals when Next rebuilds its output directory.
if (!process.env.VERCEL_DEPLOYMENT_ID && !process.env.WORKFLOW_TARGET_WORLD) {
  process.env.WORKFLOW_TARGET_WORLD = "local";
}
if (process.env.WORKFLOW_TARGET_WORLD === "local") {
  process.env.WORKFLOW_LOCAL_DATA_DIR ??= ".workflow-data";
}

export default withWorkflow({});

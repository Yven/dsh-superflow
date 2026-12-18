For every ticket that changes UI, the MR description must contain BOTH Before and After visual evidence, clearly labelled, with the baseline and changed revision identified.
Capture the same scenario, viewport, theme and relevant UI state so the comparison is meaningful; screenshots or demonstrations are acceptable.
After-only evidence is incomplete.
Use actual application captures, not a mockup presented as the previous implementation, and do not expose private Feishu content or credentials.
Refresh the comparison when later UI changes make it stale.
If a real baseline capture is unavailable, state the missing evidence and limitation honestly, keep the handoff incomplete, and do not claim the UI MR is ready.
Workers capture and verify the comparison; the orchestrator checks the reported evidence before delivering a ready result.

Request the reviews that the matched rules, the assignment, these prompts or repository instructions ask for.
Open the MR in the repository the workspace's `origin` points at: read `git remote get-url origin`, derive `group/project` from it, and use that for every `/projects/:id/...` call. Do not rely on a configured project path: none is set.
After the MR exists, pull its review threads through the GitLab API (the injected `GITLAB_TOKEN`, `GET /projects/:id/merge_requests/:iid/discussions`), fix every actionable thread, reply in it and resolve it, push the fixes, and pull again until none remain; a finding left unaddressed names its evidence instead.
Put the Feishu work item id in both the MR title and description, so the MR stays bound to its ticket; if the remote cannot carry it, say so in the report with the MR URL and branch.
Never approve or merge on behalf of a reviewer: a person merges every MR.
After the G4 checkpoint is approved, report ready without waiting for further approvals, and say in your report that the MR waits for a person to merge it.

Commits you author are authored as `dsh`; do not add `Co-authored-by` trailers to credit a reviewer, and never push an empty commit to credit anyone.
Record in orchestrator_report whom a person should know has reviewed the MR, so the orchestrator can tell them.

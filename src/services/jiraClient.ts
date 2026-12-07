import api, { route } from "@forge/api";
import { classifyIssueRole } from "../core/traceability";
import { ArtifactRole, JiraIssueSummary, ROLE_LABELS } from "../types";

const ISSUE_FIELDS = [
  "summary",
  "description",
  "status",
  "reporter",
  "assignee",
  "issuetype",
  "labels",
  "issuelinks",
  "updated",
] as const;

const ROLE_LABEL_VALUES = new Set<string>(Object.values(ROLE_LABELS));

interface AdfNode {
  type?: string;
  version?: number;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
}

interface RawJiraIssueLink {
  inwardIssue?: { key?: string };
  outwardIssue?: { key?: string };
}

interface RawJiraIssue {
  id?: string;
  key: string;
  fields?: {
    summary?: string | null;
    description?: unknown;
    status?: { name?: string } | null;
    issuetype?: { name?: string; subtask?: boolean } | null;
    labels?: unknown;
    issuelinks?: RawJiraIssueLink[] | null;
    reporter?: { accountId?: string; displayName?: string } | null;
    assignee?: { accountId?: string; displayName?: string } | null;
    updated?: string | null;
  };
}

interface SearchJqlResponse {
  issues?: RawJiraIssue[];
  nextPageToken?: string;
  isLast?: boolean;
}

interface LegacySearchResponse {
  issues?: RawJiraIssue[];
  total?: number;
}

interface ProjectIssueType {
  id?: string;
  name?: string;
  subtask?: boolean;
}

const INLINE_CONTAINER_TYPES = new Set([
  "paragraph",
  "heading",
  "codeBlock",
  "tableCell",
  "tableHeader",
]);

function extractAdfNodeText(node: AdfNode): string {
  switch (node.type) {
    case "text":
      return node.text ?? "";
    case "hardBreak":
      return "\n";
    case "mention":
      return typeof node.attrs?.text === "string" ? node.attrs.text : "";
    case "emoji":
      if (typeof node.attrs?.text === "string") return node.attrs.text;
      if (typeof node.attrs?.shortName === "string") return node.attrs.shortName;
      return "";
    case "inlineCard":
      return typeof node.attrs?.url === "string" ? node.attrs.url : "";
    case "date":
      return typeof node.attrs?.timestamp === "string"
        ? node.attrs.timestamp
        : "";
    case "status":
      return typeof node.attrs?.text === "string" ? node.attrs.text : "";
    default:
      break;
  }

  const children = Array.isArray(node.content) ? node.content : [];
  if (children.length === 0) {
    return typeof node.text === "string" ? node.text : "";
  }

  if (node.type && INLINE_CONTAINER_TYPES.has(node.type)) {
    return children.map(extractAdfNodeText).join("");
  }

  if (node.type === "tableRow") {
    return children
      .map(extractAdfNodeText)
      .filter((part) => part.length > 0)
      .join(" | ");
  }

  return children
    .map(extractAdfNodeText)
    .filter((part) => part.length > 0)
    .join("\n");
}

function extractTextFromAdf(description: unknown): string {
  if (description == null) {
    return "";
  }
  if (typeof description === "string") {
    return description.trim();
  }
  if (typeof description !== "object") {
    return "";
  }
  return extractAdfNodeText(description as AdfNode).trim();
}

function textToAdf(text: string): AdfNode {
  const lines = text.length > 0 ? text.split(/\r?\n/) : [""];
  return {
    type: "doc",
    version: 1,
    content: lines.map((line) => ({
      type: "paragraph",
      content: line.length > 0 ? [{ type: "text", text: line }] : [],
    })),
  };
}

function extractLinkedKeys(
  issueKey: string,
  links: RawJiraIssueLink[] | null | undefined
): string[] {
  const keys = new Set<string>();
  for (const link of links ?? []) {
    const inward = link.inwardIssue?.key;
    const outward = link.outwardIssue?.key;
    if (inward && inward !== issueKey) {
      keys.add(inward);
    }
    if (outward && outward !== issueKey) {
      keys.add(outward);
    }
  }
  return Array.from(keys).sort();
}

function normalizeJiraIssue(raw: RawJiraIssue): JiraIssueSummary {
  const fields = raw.fields ?? {};
  const labels = Array.isArray(fields.labels)
    ? fields.labels.filter((label): label is string => typeof label === "string")
    : [];

  return {
    key: raw.key,
    id: String(raw.id ?? raw.key),
    summary: fields.summary ?? "",
    description: extractTextFromAdf(fields.description),
    status: fields.status?.name ?? "Unknown",
    issueType: fields.issuetype?.name ?? "Task",
    labels,
    role: classifyIssueRole(labels),
    linkedKeys: extractLinkedKeys(raw.key, fields.issuelinks),
    reporterAccountId: fields.reporter?.accountId ?? "",
    reporterDisplayName: fields.reporter?.displayName,
    assigneeAccountId: fields.assignee?.accountId,
    assigneeDisplayName: fields.assignee?.displayName,
    updatedAt: fields.updated ?? undefined,
  };
}

async function assertOk(
  response: {
    ok: boolean;
    status: number;
    statusText: string;
    text: () => Promise<string>;
  },
  context: string
): Promise<void> {
  if (response.ok) {
    return;
  }
  const detail = await response.text().catch(() => "");
  throw new Error(
    `${context} failed (${response.status} ${response.statusText})${detail ? `: ${detail}` : ""}`
  );
}

async function searchIssuesViaLegacyEndpoint(
  jql: string
): Promise<JiraIssueSummary[]> {
  const collected: JiraIssueSummary[] = [];
  let startAt = 0;
  const maxResults = 100;

  while (true) {
    const params = new URLSearchParams({
      jql,
      fields: ISSUE_FIELDS.join(","),
      maxResults: String(maxResults),
      startAt: String(startAt),
    });
    const response = await api
      .asUser()
      .requestJira(route`/rest/api/3/search?${params}`, {
        headers: { Accept: "application/json" },
      });
    await assertOk(response, "Jira legacy issue search");

    const data = (await response.json()) as LegacySearchResponse;
    const page = data.issues ?? [];
    for (const issue of page) {
      collected.push(normalizeJiraIssue(issue));
    }

    const total = data.total ?? collected.length;
    if (page.length === 0 || collected.length >= total) {
      break;
    }
    startAt += page.length;
  }

  return collected;
}

async function findFallbackIssueTypeName(
  projectKey: string,
  excludeName: string
): Promise<string | null> {
  const projectRes = await api
    .asUser()
    .requestJira(route`/rest/api/3/project/${projectKey}`, {
      headers: { Accept: "application/json" },
    });

  if (projectRes.ok) {
    const projectData = (await projectRes.json()) as {
      issueTypes?: ProjectIssueType[];
    };
    const match = (projectData.issueTypes ?? []).find(
      (it) => !it.subtask && it.name && it.name !== excludeName
    );
    if (match?.name) {
      return match.name;
    }
  }

  const metaRes = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`,
      { headers: { Accept: "application/json" } }
    );

  if (metaRes.ok) {
    const metaData = (await metaRes.json()) as {
      issueTypes?: ProjectIssueType[];
      values?: ProjectIssueType[];
    };
    const candidates = metaData.issueTypes ?? metaData.values ?? [];
    const match = candidates.find(
      (it) => !it.subtask && it.name && it.name !== excludeName
    );
    if (match?.name) {
      return match.name;
    }
  }

  return null;
}

/**
 * Fetches and normalizes all issues for a Jira project using REST API v3.
 */
export async function getProjectIssues(
  projectKey: string
): Promise<JiraIssueSummary[]> {
  const escapedKey = projectKey.trim().replace(/"/g, '\\"');
  const jql = `project = "${escapedKey}" ORDER BY key ASC`;
  const collected: JiraIssueSummary[] = [];
  let nextPageToken: string | undefined;

  while (true) {
    const payload: Record<string, unknown> = {
      jql,
      maxResults: 100,
      fields: [...ISSUE_FIELDS],
    };
    if (nextPageToken) {
      payload.nextPageToken = nextPageToken;
    }

    const response = await api
      .asUser()
      .requestJira(route`/rest/api/3/search/jql`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

    if (
      !nextPageToken &&
      (response.status === 404 ||
        response.status === 405 ||
        response.status === 410)
    ) {
      return searchIssuesViaLegacyEndpoint(jql);
    }

    await assertOk(response, `Jira search/jql for project ${projectKey}`);

    const data = (await response.json()) as SearchJqlResponse;
    const page = data.issues ?? [];
    for (const issue of page) {
      collected.push(normalizeJiraIssue(issue));
    }

    if (!data.nextPageToken || data.isLast === true || page.length === 0) {
      break;
    }
    nextPageToken = data.nextPageToken;
  }

  return collected;
}

/**
 * Fetches and normalizes a single Jira issue by key.
 */
export async function getIssue(issueKey: string): Promise<JiraIssueSummary> {
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}`, {
      headers: { Accept: "application/json" },
    });
  await assertOk(response, `Jira getIssue(${issueKey})`);

  const raw = (await response.json()) as RawJiraIssue;
  return normalizeJiraIssue(raw);
}

/**
 * Updates a Jira issue's labels so it carries at most one MedTrace role label.
 */
export async function setIssueRoleLabel(
  issueKey: string,
  role: ArtifactRole
): Promise<void> {
  const current = await getIssue(issueKey);
  const filteredLabels = current.labels.filter(
    (label) => !ROLE_LABEL_VALUES.has(label.trim().toLowerCase())
  );

  if (role !== "unclassified") {
    filteredLabels.push(ROLE_LABELS[role]);
  }

  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}`, {
      method: "PUT",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          labels: filteredLabels,
        },
      }),
    });
  await assertOk(response, `Jira setIssueRoleLabel(${issueKey}, ${role})`);
}

/**
 * Creates a Jira issue with an ADF description and returns its issue key.
 */
export async function createIssue(params: {
  projectKey: string;
  summary: string;
  description: string;
  labels: string[];
  issueTypeName?: string;
}): Promise<string> {
  const primaryType = params.issueTypeName ?? "Task";

  const postIssue = (issueTypeName: string) =>
    api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          project: { key: params.projectKey },
          summary: params.summary,
          description: textToAdf(params.description),
          issuetype: { name: issueTypeName },
          labels: params.labels,
        },
      }),
    });

  let response = await postIssue(primaryType);

  if (!response.ok && !params.issueTypeName) {
    const fallbackType = await findFallbackIssueTypeName(
      params.projectKey,
      primaryType
    );
    if (fallbackType) {
      response = await postIssue(fallbackType);
    }
  }

  await assertOk(response, `Jira createIssue(${params.projectKey})`);

  const created = (await response.json()) as { key?: string };
  if (!created.key) {
    throw new Error("Jira createIssue succeeded but returned no issue key.");
  }
  return created.key;
}

/**
 * Links two Jira issues using the specified link type (defaults to "Relates").
 */
export async function linkIssues(
  inwardKey: string,
  outwardKey: string,
  typeName = "Relates"
): Promise<void> {
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issueLink`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        type: { name: typeName },
        inwardIssue: { key: inwardKey },
        outwardIssue: { key: outwardKey },
      }),
    });
  await assertOk(
    response,
    `Jira linkIssues(${inwardKey} -> ${outwardKey}, ${typeName})`
  );
}

/**
 * Returns the acting Jira user's accountId and displayName.
 */
export async function getCurrentUser(): Promise<{
  accountId: string;
  displayName: string;
}> {
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/myself`, {
      headers: { Accept: "application/json" },
    });
  await assertOk(response, "Jira getCurrentUser");

  const data = (await response.json()) as {
    accountId?: string;
    displayName?: string;
    emailAddress?: string;
  };
  return {
    accountId: String(data.accountId ?? ""),
    displayName: String(data.displayName ?? data.emailAddress ?? "Unknown User"),
  };
}

export const jiraClient = {
  getProjectIssues,
  getIssue,
  setIssueRoleLabel,
  createIssue,
  linkIssues,
  getCurrentUser,
};

import { DEMO_LABEL, SAMPLE_MEDTECH_DATASET } from "../core/sampleData";
import { jiraClient } from "./jiraClient";
import { ROLE_LABELS, type JiraIssueSummary } from "../types";

export interface SeederJiraClient {
  getProjectIssues: (projectKey: string) => Promise<JiraIssueSummary[]>;
  createIssue: (params: {
    projectKey: string;
    summary: string;
    description: string;
    labels: string[];
    issueTypeName?: string;
  }) => Promise<string>;
  linkIssues: (
    inwardKey: string,
    outwardKey: string,
    typeName?: string
  ) => Promise<void>;
}

export interface SeedSampleProjectResult {
  alreadySeeded: boolean;
  createdKeys: string[];
  existingCount: number;
}

function hasDemoLabel(issue: JiraIssueSummary): boolean {
  return issue.labels.some(
    (label) => label.trim().toLowerCase() === DEMO_LABEL
  );
}

/**
 * Seeds a Jira project with the 12-artifact Smart Insulin Pump Firmware v2.4
 * sample dataset in an idempotent manner. If any issue in the project already
 * carries the `medtrace-demo` label, returns early without creating or linking.
 */
export async function seedSampleMedTechProject(
  projectKey: string,
  jira: SeederJiraClient = jiraClient
): Promise<SeedSampleProjectResult> {
  const normalizedProjectKey = projectKey.trim();
  if (!normalizedProjectKey) {
    throw new Error("A non-empty Jira project key is required to seed sample data.");
  }

  const existingIssues = await jira.getProjectIssues(normalizedProjectKey);
  const existingDemoIssues = existingIssues.filter(hasDemoLabel);

  if (existingDemoIssues.length > 0) {
    return {
      alreadySeeded: true,
      createdKeys: [],
      existingCount: existingDemoIssues.length,
    };
  }

  const idToKey = new Map<string, string>();
  const createdKeys: string[] = [];

  for (const artifact of SAMPLE_MEDTECH_DATASET.artifacts) {
    const createdKey = await jira.createIssue({
      projectKey: normalizedProjectKey,
      summary: artifact.summary,
      description: artifact.description,
      labels: [DEMO_LABEL, ROLE_LABELS[artifact.role]],
    });
    idToKey.set(artifact.id, createdKey);
    createdKeys.push(createdKey);
  }

  for (const link of SAMPLE_MEDTECH_DATASET.links) {
    const fromKey = idToKey.get(link.fromId);
    const toKey = idToKey.get(link.toId);
    if (!fromKey || !toKey) {
      throw new Error(
        `Sample dataset link references unknown artifact ID (${link.fromId} -> ${link.toId}).`
      );
    }
    await jira.linkIssues(fromKey, toKey, link.typeName ?? "Relates");
  }

  return {
    alreadySeeded: false,
    createdKeys,
    existingCount: 0,
  };
}

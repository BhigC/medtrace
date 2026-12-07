import api, { route } from "@forge/api";

interface ConfluenceSpaceItem {
  id?: string;
  key?: string;
  name?: string;
}

interface ConfluenceSpacesResponse {
  results?: ConfluenceSpaceItem[];
}

interface ConfluencePageResponse {
  id?: string;
  _links?: {
    base?: string;
    webui?: string;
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

/**
 * Lists accessible Confluence spaces using REST API v2.
 */
export async function listSpaces(): Promise<
  Array<{ id: string; key: string; name: string }>
> {
  const response = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/spaces?limit=25`, {
      headers: { Accept: "application/json" },
    });
  await assertOk(response, "Confluence listSpaces");

  const data = (await response.json()) as ConfluenceSpacesResponse;
  return (data.results ?? []).map((space) => ({
    id: String(space.id ?? ""),
    key: String(space.key ?? ""),
    name: String(space.name ?? space.key ?? ""),
  }));
}

/**
 * Publishes a Design History File (DHF) page in Confluence storage format.
 */
export async function createDhfPage(
  spaceId: string,
  title: string,
  htmlBody: string
): Promise<{ id: string; url: string }> {
  const response = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/pages`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        spaceId,
        status: "current",
        title,
        body: {
          representation: "storage",
          value: htmlBody,
        },
      }),
    });
  await assertOk(response, `Confluence createDhfPage(${spaceId})`);

  const data = (await response.json()) as ConfluencePageResponse;
  const base =
    typeof data._links?.base === "string"
      ? data._links.base.replace(/\/+$/, "")
      : "";
  const webui = typeof data._links?.webui === "string" ? data._links.webui : "";
  const url =
    base && webui
      ? `${base}${webui.startsWith("/") ? "" : "/"}${webui}`
      : webui;

  return {
    id: String(data.id ?? ""),
    url,
  };
}

export const confluenceClient = {
  listSpaces,
  createDhfPage,
};

/**
 * Khalsa Agent Spec - client-side utilities for loading, saving, compiling,
 * and publishing Khalsa source bundles through the Onyx backend.
 */

export interface KhalsaSourceBundle {
  slug: string;
  persona_md: string;
  behavior_md: string;
  agent_card: Record<string, unknown>;
}

export interface KhalsaCompileResult {
  name: string;
  description: string;
  system_prompt: string;
  task_prompt: string;
  starter_messages: string[];
}

export interface KhalsaPublishResult {
  persona_id: number;
  name: string;
  slug: string;
  published: boolean;
}

const BASE = "/api/persona/khalsa-spec";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Khalsa API ${res.status}: ${body}`);
  }
  return res.json();
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 63);
}

export async function listAgents(): Promise<string[]> {
  return fetchJson<string[]>(`${BASE}/agents`);
}

export async function loadSource(slug: string): Promise<KhalsaSourceBundle> {
  return fetchJson<KhalsaSourceBundle>(`${BASE}/${encodeURIComponent(slug)}`);
}

export async function compileSource(
  slug: string
): Promise<KhalsaCompileResult> {
  return fetchJson<KhalsaCompileResult>(
    `${BASE}/${encodeURIComponent(slug)}/compile`
  );
}

export async function saveSource(
  slug: string,
  bundle: Omit<KhalsaSourceBundle, "slug">
): Promise<KhalsaSourceBundle> {
  return fetchJson<KhalsaSourceBundle>(
    `${BASE}/${encodeURIComponent(slug)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bundle),
    }
  );
}

export async function publishToPersona(
  slug: string,
  personaId?: number
): Promise<KhalsaPublishResult> {
  const url = new URL(`${BASE}/${encodeURIComponent(slug)}/publish`, window.location.origin);
  if (personaId !== undefined) {
    url.searchParams.set("persona_id", String(personaId));
  }
  return fetchJson<KhalsaPublishResult>(url.toString(), { method: "POST" });
}

"use client";

import { useState, useEffect, useCallback } from "react";
import { useFormikContext } from "formik";
import SimpleCollapsible from "@/refresh-components/SimpleCollapsible";
import * as GeneralLayouts from "@/layouts/general-layouts";
import { Card } from "@/refresh-components/cards";
import * as InputLayouts from "@/layouts/input-layouts";
import Button from "@/refresh-components/buttons/Button";
import Text from "@/refresh-components/texts/Text";
import Message from "@/refresh-components/messages/Message";
import {
  listAgents,
  loadSource,
  compileSource,
  KhalsaSourceBundle,
  KhalsaCompileResult,
} from "@/lib/khalsaAgentSpec";

interface Props {
  existingPersonaId?: number;
}

export default function KhalsaSourceSection({ existingPersonaId }: Props) {
  const { setFieldValue } = useFormikContext<Record<string, unknown>>();

  const [slugs, setSlugs] = useState<string[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>("");
  const [bundle, setBundle] = useState<KhalsaSourceBundle | null>(null);
  const [compiled, setCompiled] = useState<KhalsaCompileResult | null>(null);
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    listAgents()
      .then((s) => {
        setSlugs(s);
        if (s.length > 0 && !selectedSlug) setSelectedSlug(s[0]);
      })
      .catch(() => setAvailable(false));
  }, []);

  const handleLoad = useCallback(async () => {
    if (!selectedSlug) return;
    setLoading(true);
    setError("");
    try {
      const b = await loadSource(selectedSlug);
      setBundle(b);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load source");
    } finally {
      setLoading(false);
    }
  }, [selectedSlug]);

  const handleCompileAndApply = useCallback(async () => {
    if (!selectedSlug) return;
    setLoading(true);
    setError("");
    try {
      const c = await compileSource(selectedSlug);
      setCompiled(c);
      setFieldValue("name", c.name);
      setFieldValue("description", c.description);
      setFieldValue("system_prompt", c.system_prompt);
      setFieldValue("task_prompt", c.task_prompt);
      if (c.starter_messages?.length) {
        setFieldValue(
          "starter_messages",
          c.starter_messages.map((m) => [{ message: m }])
        );
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Compile failed");
    } finally {
      setLoading(false);
    }
  }, [selectedSlug, setFieldValue]);

  useEffect(() => {
    if (selectedSlug) {
      handleLoad();
    }
  }, [selectedSlug, handleLoad]);

  if (!available) return null;

  return (
    <SimpleCollapsible>
      <SimpleCollapsible.Header
        title="Khalsa Source of Truth"
        description="Load agent specs from Khalsa source bundles and compile into this persona."
      />
      <SimpleCollapsible.Content>
        <GeneralLayouts.Section>
          <Card>
            <InputLayouts.Horizontal
              title="Agent Spec"
              description="Select a Khalsa source bundle to load."
            >
              <select
                value={selectedSlug}
                onChange={(e) => setSelectedSlug(e.target.value)}
                className="rounded border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-800"
              >
                {slugs.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </InputLayouts.Horizontal>

            {error && (
              <Message
                static
                close={false}
                className="w-full"
                text={error}
              />
            )}

            {bundle && (
              <>
                <InputLayouts.Horizontal
                  title="PERSONA.md"
                  description={`${bundle.persona_md.length} chars`}
                >
                  <Text text03 secondaryBody>
                    Loaded
                  </Text>
                </InputLayouts.Horizontal>

                <InputLayouts.Horizontal
                  title="BEHAVIOR.md"
                  description={`${bundle.behavior_md.length} chars`}
                >
                  <Text text03 secondaryBody>
                    Loaded
                  </Text>
                </InputLayouts.Horizontal>

                <InputLayouts.Horizontal
                  title="agent-card.json"
                  description={bundle.agent_card?.name as string ?? bundle.slug}
                >
                  <Text text03 secondaryBody>
                    {(bundle.agent_card?.layer as string) ?? "—"}
                  </Text>
                </InputLayouts.Horizontal>
              </>
            )}
          </Card>

          <div className="flex gap-2">
            <Button
              onClick={handleCompileAndApply}
              disabled={loading || !selectedSlug}
            >
              {loading ? "Compiling..." : "Compile & Apply to Form"}
            </Button>
          </div>

          {compiled && (
            <Card>
              <InputLayouts.Horizontal
                title="Compiled"
                description={`${compiled.name} - ready to save`}
              >
                <Text text03 secondaryBody>
                  {compiled.starter_messages.length} starter messages
                </Text>
              </InputLayouts.Horizontal>
            </Card>
          )}
        </GeneralLayouts.Section>
      </SimpleCollapsible.Content>
    </SimpleCollapsible>
  );
}

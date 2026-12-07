import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@forge/bridge";
import ForgeReconciler, {
  Box,
  Button,
  Code,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
  xcss,
} from "@forge/react";
import {
  SIGNATURE_MEANINGS,
  type ArtifactRole,
  type IssueContextResponse,
  type SignatureStatus,
} from "../../types";

interface SelectOption<T extends string = string> {
  label: string;
  value: T;
}

const ROLE_OPTIONS: SelectOption<ArtifactRole>[] = [
  { label: "Unclassified", value: "unclassified" },
  { label: "User Need", value: "need" },
  { label: "Software Requirement", value: "req" },
  { label: "Risk / FMEA", value: "risk" },
  { label: "Verification Test", value: "test" },
];

const ROLE_DISPLAY: Record<
  ArtifactRole,
  {
    label: string;
    appearance: "default" | "inprogress" | "new" | "removed" | "success";
  }
> = {
  unclassified: { label: "Unclassified", appearance: "default" },
  need: { label: "User Need", appearance: "new" },
  req: { label: "Software Requirement", appearance: "inprogress" },
  risk: { label: "Risk / FMEA", appearance: "removed" },
  test: { label: "Verification Test", appearance: "success" },
};

const STATUS_DISPLAY: Record<
  SignatureStatus,
  { label: string; appearance: "default" | "removed" | "success" }
> = {
  VALID: { label: "VALID", appearance: "success" },
  TAMPERED: { label: "TAMPERED", appearance: "removed" },
  UNSIGNED: { label: "UNSIGNED", appearance: "default" },
};

const MEANING_OPTIONS: SelectOption[] = SIGNATURE_MEANINGS.map((meaning) => ({
  label: meaning,
  value: meaning,
}));

const cardStyles = xcss({
  backgroundColor: "color.background.neutral.subtle",
  borderColor: "color.border",
  borderStyle: "solid",
  borderWidth: "border.width",
  borderRadius: "radius.small",
  padding: "space.150",
});

const historyItemStyles = xcss({
  backgroundColor: "elevation.surface.sunken",
  borderColor: "color.border",
  borderStyle: "solid",
  borderWidth: "border.width",
  borderRadius: "radius.small",
  padding: "space.100",
});

function shortHash(hash: string | undefined | null, length = 12): string {
  if (!hash) {
    return "—";
  }
  return hash.length > length ? `${hash.slice(0, length)}…` : hash;
}

function formatTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === "string" && err.trim()) {
    return err;
  }
  return fallback;
}

const App = () => {
  const [data, setData] = useState<IssueContextResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingRole, setUpdatingRole] = useState<boolean>(false);
  const [meaning, setMeaning] = useState<string>(SIGNATURE_MEANINGS[0]);
  const [reason, setReason] = useState<string>("");
  const [signing, setSigning] = useState<boolean>(false);

  const loadIssueContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await invoke<IssueContextResponse>("getIssueContext");
      setData(response);
    } catch (err) {
      setError(getErrorMessage(err, "Failed to load MedTrace issue context."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIssueContext();
  }, [loadIssueContext]);

  const handleRoleChange = async (nextRole: ArtifactRole) => {
    if (!data || nextRole === data.role) {
      return;
    }
    setUpdatingRole(true);
    setError(null);
    try {
      const updated = await invoke<
        { role: ArtifactRole },
        IssueContextResponse
      >("setArtifactRole", { role: nextRole });
      setData(updated);
    } catch (err) {
      setError(getErrorMessage(err, "Failed to update regulatory role."));
    } finally {
      setUpdatingRole(false);
    }
  };

  const handleSignIssue = async () => {
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError("Please enter a reason or attestation before signing.");
      return;
    }
    setSigning(true);
    setError(null);
    try {
      const updated = await invoke<
        { meaning: string; reason: string },
        IssueContextResponse
      >("signIssue", {
        meaning,
        reason: trimmedReason,
      });
      setData(updated);
      setReason("");
    } catch (err) {
      setError(getErrorMessage(err, "Failed to record SHA-256 signature."));
    } finally {
      setSigning(false);
    }
  };

  if (loading && !data) {
    return (
      <Box padding="space.200">
        <Inline alignBlock="center" space="space.100">
          <Spinner size="medium" label="Loading MedTrace compliance context" />
          <Text>Loading MedTrace compliance context...</Text>
        </Inline>
      </Box>
    );
  }

  if (!data) {
    return (
      <Stack space="space.150">
        <SectionMessage
          appearance="error"
          title="Unable to load MedTrace compliance context"
        >
          <Text>{error ?? "An unexpected error occurred."}</Text>
        </SectionMessage>
        <Inline>
          <Button appearance="default" onClick={() => void loadIssueContext()}>
            Retry
          </Button>
        </Inline>
      </Stack>
    );
  }

  const {
    issue,
    role,
    linkedIssues,
    verification,
    signatures,
    gaps,
    currentUser,
    sodWouldTrigger,
  } = data;

  const roleMeta = ROLE_DISPLAY[role];
  const statusMeta = STATUS_DISPLAY[verification.status];
  const latestSignature = verification.latestSignature;
  const selectedRoleOption =
    ROLE_OPTIONS.find((opt) => opt.value === role) ?? ROLE_OPTIONS[0];
  const selectedMeaningOption =
    MEANING_OPTIONS.find((opt) => opt.value === meaning) ?? MEANING_OPTIONS[0];

  const resolvedLinkedMap = new Map(linkedIssues.map((item) => [item.key, item]));
  const orderedLinkedKeys =
    issue.linkedKeys.length > 0
      ? issue.linkedKeys
      : linkedIssues.map((item) => item.key);
  const orderedSignatures = [...signatures].reverse();

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center" shouldWrap>
        <Inline space="space.100" alignBlock="center">
          <Heading size="small">MedTrace Compliance</Heading>
          <Lozenge appearance={statusMeta.appearance} isBold>
            {statusMeta.label}
          </Lozenge>
        </Inline>
        <Text size="small" color="color.text.subtlest">
          21 CFR Part 11 / IEC 62304
        </Text>
      </Inline>

      {error ? (
        <SectionMessage appearance="error" title="Action failed">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      {verification.status === "TAMPERED" ? (
        <SectionMessage
          appearance="error"
          title="SIGNATURE INVALIDATED — RE-SIGN REQUIRED"
        >
          <Stack space="space.075">
            <Text>
              This artifact no longer matches its recorded 21 CFR Part 11
              cryptographic signature.
            </Text>
            <Inline space="space.100" shouldWrap>
              <Text size="small">
                Expected SHA-256:{" "}
                <Code>{shortHash(latestSignature?.contentHash, 16)}</Code>
              </Text>
              <Text size="small">
                Actual SHA-256:{" "}
                <Code>{shortHash(verification.currentContentHash, 16)}</Code>
              </Text>
            </Inline>
            {verification.reason ? (
              <Text size="small" color="color.text.subtle">
                {verification.reason}
              </Text>
            ) : null}
          </Stack>
        </SectionMessage>
      ) : null}

      {latestSignature?.sodWarning ? (
        <SectionMessage
          appearance="warning"
          title="Segregation-of-Duties (SoD) Warning"
        >
          <Text>
            The latest signature on {issue.key} was recorded by{" "}
            {latestSignature.displayName}, who is also the Jira issue reporter.
            Independent QA or peer re-signing is recommended for FDA 21 CFR Part
            11 compliance.
          </Text>
        </SectionMessage>
      ) : null}

      {verification.status === "VALID" && latestSignature ? (
        <SectionMessage
          appearance="success"
          title="Electronic Signature Verified"
        >
          <Stack space="space.050">
            <Text>
              Signed by {latestSignature.displayName} ({latestSignature.meaning})
              on {formatTimestamp(latestSignature.timestamp)}
            </Text>
            <Text size="small">
              Chain Hash: <Code>{shortHash(latestSignature.chainHash, 16)}</Code>
            </Text>
          </Stack>
        </SectionMessage>
      ) : null}

      {verification.status === "UNSIGNED" ? (
        <SectionMessage appearance="information" title="Artifact Unsigned">
          <Text>
            No SHA-256 electronic signature has been recorded for {issue.key}.
          </Text>
        </SectionMessage>
      ) : null}

      <Box xcss={cardStyles}>
        <Stack space="space.100">
          <Inline spread="space-between" alignBlock="center">
            <Heading size="xsmall">Regulatory Role</Heading>
            <Lozenge appearance={roleMeta.appearance} isBold>
              {roleMeta.label}
            </Lozenge>
          </Inline>
          <Label labelFor="medtrace-role-select">
            IEC 62304 / Design History File Classification
          </Label>
          <Select
            inputId="medtrace-role-select"
            name="artifactRole"
            options={ROLE_OPTIONS}
            value={selectedRoleOption}
            isDisabled={updatingRole}
            isLoading={updatingRole}
            onChange={(selected) => {
              const option = selected as SelectOption<ArtifactRole> | null;
              if (option?.value) {
                void handleRoleChange(option.value);
              }
            }}
          />
        </Stack>
      </Box>

      <Box xcss={cardStyles}>
        <Stack space="space.100">
          <Inline spread="space-between" alignBlock="center">
            <Heading size="xsmall">Connected Traceability Context</Heading>
            <Text size="small" color="color.text.subtlest">
              {orderedLinkedKeys.length} linked
            </Text>
          </Inline>
          {orderedLinkedKeys.length > 0 ? (
            <Inline space="space.075" shouldWrap>
              {orderedLinkedKeys.map((linkedKey) => {
                const linked = resolvedLinkedMap.get(linkedKey);
                const linkedRole = linked
                  ? ROLE_DISPLAY[linked.role]
                  : ROLE_DISPLAY.unclassified;
                return (
                  <Lozenge
                    key={linkedKey}
                    appearance={linkedRole.appearance}
                  >
                    {linked ? `${linked.key} · ${linkedRole.label}` : linkedKey}
                  </Lozenge>
                );
              })}
            </Inline>
          ) : (
            <Text size="small" color="color.text.subtle">
              No linked Jira artifacts found. Link upstream or downstream issues
              (User Need → Software Requirement → Risk / FMEA → Verification
              Test) to complete traceability.
            </Text>
          )}
          {gaps.length > 0 ? (
            <Stack space="space.050">
              {gaps.map((gap) => (
                <Text key={gap.id} size="small" color="color.text.warning">
                  [{gap.severity}] {gap.message}
                </Text>
              ))}
            </Stack>
          ) : null}
        </Stack>
      </Box>

      <Box xcss={cardStyles}>
        <Stack space="space.100">
          <Heading size="xsmall">21 CFR Part 11 Electronic Sign-Off</Heading>
          <Text size="small" color="color.text.subtle">
            Signing as {currentUser.displayName || currentUser.accountId}
          </Text>
          {sodWouldTrigger ? (
            <Text size="small" color="color.text.warning">
              Note: You are the reporter of {issue.key}; signing will record a
              Segregation-of-Duties warning.
            </Text>
          ) : null}
          <Stack space="space.050">
            <Label labelFor="medtrace-meaning-select">Signature Meaning</Label>
            <Select
              inputId="medtrace-meaning-select"
              name="signatureMeaning"
              options={MEANING_OPTIONS}
              value={selectedMeaningOption}
              isDisabled={signing}
              onChange={(selected) => {
                const option = selected as SelectOption | null;
                if (option?.value) {
                  setMeaning(option.value);
                }
              }}
            />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="medtrace-reason-input">
              Reason / Attestation
            </Label>
            <Textfield
              id="medtrace-reason-input"
              name="signatureReason"
              placeholder="Enter attestation statement for audit ledger"
              value={reason}
              isDisabled={signing}
              onChange={(event) => {
                const next =
                  typeof event?.target?.value === "string"
                    ? event.target.value
                    : "";
                setReason(next);
              }}
            />
          </Stack>
          <Inline>
            <Button
              appearance="primary"
              isDisabled={signing || !reason.trim()}
              onClick={() => void handleSignIssue()}
            >
              {signing ? "Signing..." : "Sign with SHA-256"}
            </Button>
          </Inline>
        </Stack>
      </Box>

      <Box xcss={cardStyles}>
        <Stack space="space.100">
          <Inline spread="space-between" alignBlock="center">
            <Heading size="xsmall">Signature History</Heading>
            <Text size="small" color="color.text.subtlest">
              {orderedSignatures.length}{" "}
              {orderedSignatures.length === 1 ? "record" : "records"}
            </Text>
          </Inline>
          {orderedSignatures.length === 0 ? (
            <Text size="small" color="color.text.subtle">
              No electronic signatures recorded on this issue yet.
            </Text>
          ) : (
            <Stack space="space.075">
              {orderedSignatures.map((sig) => (
                <Box key={sig.id} xcss={historyItemStyles}>
                  <Stack space="space.050">
                    <Inline spread="space-between" alignBlock="center" shouldWrap>
                      <Inline space="space.075" alignBlock="center">
                        <Text weight="semibold" size="small">
                          {sig.displayName}
                        </Text>
                        <Lozenge appearance="inprogress">{sig.meaning}</Lozenge>
                        {sig.sodWarning ? (
                          <Lozenge appearance="moved">SoD</Lozenge>
                        ) : null}
                      </Inline>
                      <Code>{shortHash(sig.chainHash, 10)}</Code>
                    </Inline>
                    <Text size="small" color="color.text.subtle">
                      {formatTimestamp(sig.timestamp)} — {sig.reason}
                    </Text>
                  </Stack>
                </Box>
              ))}
            </Stack>
          )}
        </Stack>
      </Box>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

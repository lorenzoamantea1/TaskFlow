"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { useCreateProject } from "@/hooks/useProjects";
import { useTeams } from "@/hooks/useTeams";
import { PRIORITIES, type Priority } from "@/types/api";
import { PRIORITY_LABELS } from "@/utils/labels";

export function ProjectFormModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const create = useCreateProject();
  const teamsQuery = useTeams({ page_size: 100 });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [teamId, setTeamId] = useState<number | 0>(0);
  const [startDate, setStartDate] = useState("");
  const [deadline, setDeadline] = useState("");
  const [errors, setErrors] = useState<{ name?: string; deadline?: string }>({});

  const reset = () => {
    setName("");
    setDescription("");
    setPriority("medium");
    setTeamId(0);
    setStartDate("");
    setDeadline("");
    setErrors({});
  };

  const dismiss = () => {
    reset();
    onClose();
  };

  const submit = () => {
    const nextErrors: typeof errors = {};
    if (name.trim().length < 3) nextErrors.name = "Name must be at least 3 characters.";
    if (startDate && deadline && deadline < startDate) {
      nextErrors.deadline = "Deadline cannot be before the start date.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    create.mutate(
      {
        name: name.trim(),
        description: description.trim() || null,
        priority,
        team_id: teamId || null,
        start_date: startDate || null,
        deadline: deadline || null,
      },
      { onSuccess: dismiss },
    );
  };

  return (
    <Modal
      open={open}
      onClose={dismiss}
      title="New project"
      description="Projects group tasks, tags and people."
      footer={
        <>
          <button type="button" onClick={dismiss} className="btn btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={create.isPending}
            className="btn btn-primary"
          >
            {create.isPending ? "Creating…" : "Create project"}
          </button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label="Name" htmlFor="project-name" required error={errors.name}>
          <Input
            id="project-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Website relaunch"
            // API_CONTRACT project name limit (1-160) (audit-3 F9): UI caps match the contract.
            maxLength={160}
            invalid={Boolean(errors.name)}
          />
        </Field>
        <Field label="Description" htmlFor="project-description">
          <Textarea
            id="project-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What is this project about?"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Team" htmlFor="project-team" hint="Optional — groups projects under a team.">
            <Select
              id="project-team"
              value={teamId}
              disabled={teamsQuery.isLoading}
              onChange={(event) => setTeamId(Number(event.target.value))}
            >
              <option value={0}>No team</option>
              {(teamsQuery.data?.items ?? []).map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="project-priority">
            <Select
              id="project-priority"
              value={priority}
              onChange={(event) => setPriority(event.target.value as Priority)}
            >
              {PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {PRIORITY_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Start date" htmlFor="project-start">
            <Input
              id="project-start"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </Field>
          <Field label="Deadline" htmlFor="project-deadline" error={errors.deadline}>
            <Input
              id="project-deadline"
              type="date"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
              invalid={Boolean(errors.deadline)}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

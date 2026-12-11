"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { TagInput } from "@/components/ui/TagInput";
import { useCreateTask } from "@/hooks/useTasks";
import { useProjectTags } from "@/hooks/useProjects";
import { PRIORITIES, TASK_STATUSES, type Priority, type ProjectMember, type TaskStatus } from "@/types/api";
import { COLUMN_TITLES } from "@/utils/kanban";
import { PRIORITY_LABELS } from "@/utils/labels";

export function TaskFormModal({
  projectId,
  members,
  open,
  onClose,
  defaultStatus = "todo",
}: {
  projectId: number;
  members: ProjectMember[];
  open: boolean;
  onClose: () => void;
  defaultStatus?: TaskStatus;
}) {
  const create = useCreateTask(projectId);
  const tagsQuery = useProjectTags(projectId);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<TaskStatus>(defaultStatus);
  const [priority, setPriority] = useState<Priority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [assigneeId, setAssigneeId] = useState<number | 0>(0);
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const dismiss = () => {
    setTitle("");
    setDescription("");
    setStatus(defaultStatus);
    setPriority("medium");
    setDueDate("");
    setAssigneeId(0);
    setTags([]);
    setError(null);
    onClose();
  };

  const submit = () => {
    if (title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    create.mutate(
      {
        project_id: projectId,
        title: title.trim(),
        description: description.trim() || null,
        status,
        priority,
        due_date: dueDate || null,
        assigned_user_id: assigneeId || null,
        tags,
      },
      { onSuccess: dismiss },
    );
  };

  return (
    <Modal
      open={open}
      onClose={dismiss}
      title="New task"
      description="Task cards can be reordered on the board afterwards."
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
            {create.isPending ? "Creating…" : "Create task"}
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
        <Field label="Title" htmlFor="task-title" required error={error ?? undefined}>
          <Input
            id="task-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Design the landing page"
            // API_CONTRACT task title limit (1-255) (audit-3 F9): UI caps match the contract.
            maxLength={255}
            invalid={Boolean(error)}
          />
        </Field>
        <Field label="Description" htmlFor="task-description">
          <Textarea
            id="task-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Markdown-ish details…"
            // Server cap (audit-7 F4): descriptions are Field(max_length=65536).
            maxLength={65536}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status" htmlFor="task-status">
            <Select
              id="task-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as TaskStatus)}
            >
              {TASK_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {COLUMN_TITLES[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="task-priority">
            <Select
              id="task-priority"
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
          <Field label="Due date" htmlFor="task-due">
            <Input
              id="task-due"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </Field>
          <Field label="Assignee" htmlFor="task-assignee">
            <Select
              id="task-assignee"
              value={assigneeId}
              onChange={(event) => setAssigneeId(Number(event.target.value))}
            >
              <option value={0}>Unassigned</option>
              {members.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.username}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Tags" htmlFor="task-tags" hint="Press Enter to add a tag.">
          <TagInput
            id="task-tags"
            value={tags}
            onChange={setTags}
            suggestions={(tagsQuery.data?.items ?? []).map((tag) => tag.name)}
          />
        </Field>
      </form>
    </Modal>
  );
}
